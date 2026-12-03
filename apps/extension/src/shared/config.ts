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
 * OAuth access token; see SETUP.md "Configure Google Picker".
 */
export const GOOGLE_PICKER_API_KEY = import.meta.env.VITE_GOOGLE_PICKER_API_KEY;

/**
 * Google Cloud project *number* (numeric, distinct from the project ID) —
 * required by Picker's `setAppId()` for the `drive.file` scope's
 * grant-on-pick to actually attach to this OAuth client. Without it,
 * Picker still renders and lets the user pick a file (it has its own
 * privileged access for showing the UI), but the picked file stays
 * inaccessible to this app's token afterward (404 from the Drive API).
 * Find it in Google Cloud Console: IAM & Admin → Settings → Project
 * number. See SETUP.md "Configure Google Picker".
 */
export const GOOGLE_CLOUD_PROJECT_NUMBER = import.meta.env.VITE_GOOGLE_CLOUD_PROJECT_NUMBER;

/**
 * Google Picker cannot run inside the extension package at all: loading
 * it requires a manifest "sandbox" page (the only way to allow a remote
 * `<script src>`), but Chrome disallows `allow-same-origin` for those
 * pages, so the page — and any iframe Picker creates inside it — is stuck
 * with an opaque ("null") origin. Picker's own same-origin requests then
 * fail CORS. A genuine external https:// page sidesteps this entirely.
 * This one is static (no server logic) and hosted on GitHub Pages; see
 * `picker.ts` and the repository's `gh-pages` branch.
 */
export const PICKER_BRIDGE_URL =
  import.meta.env.VITE_PICKER_BRIDGE_URL ?? "https://galuh80.github.io/adaptix-drive-transfer/";
