import {
  GOOGLE_OAUTH_AUTH_ENDPOINT,
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_SCOPES,
  GOOGLE_USERINFO_ENDPOINT,
} from "../../shared/config";
import {
  clearProfile,
  clearToken,
  readProfile,
  readToken,
  writeProfile,
  writeToken,
} from "../../storage/account-store";
import { AccountMismatchError, type AccountProfile, type AccountSlot, type OAuthManager } from "./types";

/**
 * Phase 1 proof-of-concept implementation per ARCHITECTURE.md §5 / ADR-010.
 *
 * Uses `chrome.identity.launchWebAuthFlow` with the OAuth 2.0 implicit
 * grant (`response_type=token`) rather than an authorization-code exchange:
 * Google's token endpoint requires a client secret for "Web application"
 * OAuth clients even when PKCE is used, and this extension must never embed
 * one (FR-02). The tradeoff is accepted for MVP: no refresh token, so a
 * slot's session ends when its ~1h access token expires and the user must
 * reconnect — consistent with NFR-06's "browser restart recovery is
 * best-effort" and the product's non-goal of continuous background
 * transfer. Revisit auth-code+PKCE if a client type that supports public
 * -client token exchange is adopted later.
 */
export class GoogleDriveOAuthManager implements OAuthManager {
  async connect(slot: AccountSlot): Promise<AccountProfile> {
    const redirectUri = chrome.identity.getRedirectURL();
    const state = crypto.randomUUID();

    const authUrl = new URL(GOOGLE_OAUTH_AUTH_ENDPOINT);
    authUrl.searchParams.set("client_id", GOOGLE_OAUTH_CLIENT_ID);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "token");
    authUrl.searchParams.set("scope", GOOGLE_OAUTH_SCOPES.join(" "));
    authUrl.searchParams.set("prompt", "select_account consent");
    authUrl.searchParams.set("state", state);

    const responseUrl = await chrome.identity.launchWebAuthFlow({
      url: authUrl.toString(),
      interactive: true,
    });
    if (!responseUrl) {
      throw new Error("OAuth flow was cancelled or returned no result");
    }

    const { accessToken, expiresInSeconds, returnedState } = parseImplicitGrantFragment(responseUrl);
    if (returnedState !== state) {
      throw new Error("OAuth state mismatch; discarding response");
    }

    const identity = await fetchVerifiedIdentity(accessToken);

    const otherSlot: AccountSlot = slot === "source" ? "destination" : "source";
    const otherProfile = await readProfile(otherSlot);
    if (otherProfile && otherProfile.subject === identity.subject) {
      throw new AccountMismatchError(
        `The account you selected for "${slot}" is already connected as "${otherSlot}". Source and Destination must be different Google accounts.`,
      );
    }

    const profile: AccountProfile = {
      slot,
      provider: "google-drive",
      subject: identity.subject,
      email: identity.email,
      connectedAt: Date.now(),
    };

    await writeToken(slot, {
      accessToken,
      expiresAt: Date.now() + expiresInSeconds * 1000,
    });
    await writeProfile(profile);

    return profile;
  }

  async getAccessToken(slot: AccountSlot): Promise<string> {
    const token = await readToken(slot);
    if (!token || token.expiresAt <= Date.now()) {
      throw new Error(`No valid access token for slot "${slot}"; reconnect required`);
    }
    return token.accessToken;
  }

  async disconnect(slot: AccountSlot): Promise<void> {
    const token = await readToken(slot);
    if (token) {
      // Best-effort revoke; failure here must not block local disconnect.
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token.accessToken)}`, {
        method: "POST",
      }).catch(() => undefined);
    }
    await clearToken(slot);
    await clearProfile(slot);
  }

  async getProfile(slot: AccountSlot): Promise<AccountProfile | null> {
    return readProfile(slot);
  }
}

function parseImplicitGrantFragment(responseUrl: string): {
  accessToken: string;
  expiresInSeconds: number;
  returnedState: string | null;
} {
  const fragment = new URL(responseUrl).hash.replace(/^#/, "");
  const params = new URLSearchParams(fragment);

  const accessToken = params.get("access_token");
  if (!accessToken) {
    throw new Error(params.get("error_description") ?? params.get("error") ?? "No access token in OAuth response");
  }

  return {
    accessToken,
    expiresInSeconds: Number(params.get("expires_in") ?? "0"),
    returnedState: params.get("state"),
  };
}

async function fetchVerifiedIdentity(accessToken: string): Promise<{ subject: string; email?: string }> {
  const response = await fetch(GOOGLE_USERINFO_ENDPOINT, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    throw new Error(`Failed to verify Google account identity (HTTP ${response.status})`);
  }
  const body = (await response.json()) as { sub: string; email?: string };
  return { subject: body.sub, email: body.email };
}
