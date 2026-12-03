/**
 * Phase 1 OAuth config. The client ID is a public identifier, not a secret —
 * see REQUIREMENTS.md FR-02. Its value comes from `.env` (gitignored) so a
 * real Google Cloud client ID never needs to be hardcoded in source.
 */
export const GOOGLE_OAUTH_CLIENT_ID = import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID;

/**
 * `drive.file` per the product decision: narrow scope, no Google sensitive
 * -scope verification required, but only grants access to files the user
 * explicitly picks through Google Picker or creates through this app — not
 * arbitrary files selected via Drive DOM scraping. `userinfo.email` and
 * `openid` are used only to verify which Google account a slot resolved to.
 */
export const GOOGLE_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/userinfo.email",
  "openid",
] as const;

export const GOOGLE_OAUTH_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_USERINFO_ENDPOINT = "https://www.googleapis.com/oauth2/v3/userinfo";

/**
 * Phase 4: Google Picker is the primary file/folder selection flow (not
 * Drive DOM scraping) — a direct consequence of the `drive.file` scope
 * decision from Phase 1. Picker needs a browser API key in addition to the
 * OAuth access token; see README "Google Picker setup". The Picker loader
 * script itself (`https://apis.google.com/js/api.js`) is loaded from
 * `public/picker-sandbox.html`, not from here — Manifest V3 forbids a
 * remote host in an extension page's own `script-src`.
 */
export const GOOGLE_PICKER_API_KEY = import.meta.env.VITE_GOOGLE_PICKER_API_KEY;
