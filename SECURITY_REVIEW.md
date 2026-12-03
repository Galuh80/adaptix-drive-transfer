# Adaptix Drive Transfer — Security & Permissions Review

**Status:** Phase 6 self-review by the implementer. This is a code-level
review against REQUIREMENTS.md NFR-02 and ARCHITECTURE.md §10 — it is not
a substitute for an independent security audit, penetration test, or
Google's own OAuth verification review, none of which have happened yet.

## 1. OAuth and token storage

| Check | Finding |
|---|---|
| No client secret embedded | ✅ Confirmed by grep across `apps/extension/src` — none present. Implicit grant flow (`src/services/auth/oauth-manager.ts`) never needs one. |
| Tokens never persisted to disk | ✅ Access tokens live only in `chrome.storage.session` (`src/storage/account-store.ts`), which Chrome keeps in memory and clears on browser close. Non-secret profiles (subject, email) go to `chrome.storage.local`. |
| Tokens never logged | ✅ No `console.*` calls remain in `apps/extension/src` as of this review (checked by grep; the one that existed, in the now-deleted content script, never touched a token anyway). |
| Tokens never in job records | ✅ `storage/job-store.ts`'s `PersistedTransferJob` has no token field. It does persist `resumableUploadUrl` — a Drive upload *capability*, not an OAuth token, but still treated as sensitive (never sent to the UI; see §3). |
| Same-account rejection | ✅ `oauth-manager.ts`'s `connect()` compares the new account's verified `subject` against the other slot's and throws `AccountMismatchError` before storing anything. |
| Identity verified independently | ✅ Identity comes from Google's `userinfo` endpoint using the token just obtained, not from any DOM or caller-supplied claim. |
| **One deliberate exception** | `PICKER_ACCESS_TOKEN_REQUESTED` sends a raw access token over the runtime message bus — required because Google Picker is a client-side widget. Restricted to the dashboard page only via `isAllowedSender()` in `message-router.ts`, covered by `message-router.test.ts`. This is the single highest-value thing to re-verify if this code is ever touched again. |

**Known gap, not yet addressed:** token lifetime relies entirely on the
implicit grant's ~1h expiry; there is no refresh flow, and revocation is
only exercised via the explicit `disconnect()` path (which does call
Google's revoke endpoint). Revocation initiated from Google's account
settings (outside this extension) is not detected until the next API call
fails with `AUTH_EXPIRED`.

## 2. Message validation (ARCHITECTURE.md §9)

- Every message has a version tag and is parsed through
  `parseAdaptixMessage()`, which returns `null` (fail closed) for anything
  that doesn't match the current schema — confirmed by `messages.test.ts`
  (20 cases covering malformed/oversized/wrong-type input).
- File/folder IDs and job IDs are bounded to 256 characters and checked
  for non-emptiness before ever reaching a URL built for the Drive API or
  IndexedDB.
- `TRANSFER_REQUESTED` bounds the file list to 20 items — prevents a
  single message from fanning out an unbounded number of concurrent Drive
  API calls.
- There is no content script (removed in this review, see §4), so there is
  no cross-origin message source to validate beyond popup/dashboard, both
  of which are this extension's own pages.

## 3. Capability-bearing data handling

`resumableUploadUrl` (an upload session URL) is functionally a bearer
capability: anyone holding it can upload to that Drive slot. It is:
- Persisted in IndexedDB (`job-store.ts`), which is only accessible to this
  extension's own origin — not readable by web pages or other extensions.
- Stripped before being sent to the UI: `message-router.ts`'s
  `toRecoverableJobSummary()` destructures it out of every
  `RECOVERABLE_JOBS` response.
- Never logged.

## 4. Permissions and host permissions review

This review removed two unused grants found during the pass:

| Removed | Why |
|---|---|
| `contextMenus` permission | Never called anywhere in the codebase — Phase 4 settled on Google Picker instead of a Drive-page context-menu action, and the permission was never cleaned up after that pivot. |
| `https://drive.google.com/*` host permission + its content script | The content script was a `console.log` placeholder left over from before the Phase 4 pivot; nothing in the product depends on Drive DOM access. Removing both shrinks the permission prompt the user sees on install. |

**Remaining permissions, justified:**

| Permission | Why it's needed |
|---|---|
| `storage` | `chrome.storage.local`/`.session` for account profiles, tokens, and settings. |
| `identity` | `chrome.identity.launchWebAuthFlow` / `getRedirectURL()` for OAuth. |
| `host_permissions: www.googleapis.com` | All Drive API + userinfo calls. |
| `host_permissions: oauth2.googleapis.com` | Token revocation on disconnect. |
| CSP `script-src https://apis.google.com` | Loading Google's Picker loader script from the dashboard page only. |

No `scripting`, `tabs`, or broad `<all_urls>` permission is requested.
`chrome.tabs.create` (used by the popup's "Open dashboard" button) does not
require the `tabs` permission for creating a tab to the extension's own
page.

## 5. Not yet done (explicitly out of scope for this review)

- No independent/external security audit or penetration test.
- No Google OAuth verification / CASA assessment (not required for
  `drive.file` scope, but also not something this review can confirm —
  that determination is Google's, made when the OAuth consent screen is
  submitted for verification).
- No fuzzing or adversarial testing of the Drive API response parsing.
- Manifest/CSP behavior has not been confirmed in a loaded, real Chrome
  instance — only via the build output's static shape.
