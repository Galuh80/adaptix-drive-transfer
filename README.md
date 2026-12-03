# Adaptix Drive Transfer

Local-first Chrome extension to copy or move files between two Google Drive
accounts. No Adaptix backend; file content never leaves the user's browser.

See `../REQUIREMENTS.md`, `../ARCHITECTURE.md`, `../TECHNICAL_SPEC.md`, and
`../IMPLEMENTATION_ROADMAP.md` for the product and engineering baseline this
repository implements.

## Status

Phase 6 (reliability, security, release prep) per
`IMPLEMENTATION_ROADMAP.md` — the last phase in the roadmap. Phases 0-5 are
code-complete, but **none has been exercised against two real Google
accounts yet** — that manual test is the actual exit gate for Phases 1, 2,
4, and 5; do it before relying on this for anything real.

### Phase 6: reliability, security, release prep

Done, as code:

- **Job persistence and recovery** (`src/storage/job-store.ts`,
  `src/services/transfer/recovery.ts`): every job checkpoints to IndexedDB
  at each state transition. On service worker startup, any job left
  non-terminal by the previous instance (browser restart, service worker
  killed mid-transfer) is marked `interrupted` and surfaced in the
  dashboard's **Interrupted jobs** list with a **Retry** button — per the
  roadmap's own fallback for this ("Jobs recover safely" / no-go:
  "require manual restart"), this does not silently auto-resume.
- **Ambiguous-outcome handling on retry**: before restarting an
  interrupted upload, `queryResumableUploadStatus` asks Drive whether the
  session actually finished server-side. If it did, the retry finalizes
  using the existing file instead of uploading a second copy (NFR-03).
  If the session expired or truly stalled, it restarts cleanly with a
  fresh job rather than guessing at partial byte state.
- **Permissions review** (`SECURITY_REVIEW.md`): removed the `contextMenus`
  permission and the `drive.google.com` content script/host permission —
  both unused leftovers from before Phase 4's pivot to Google Picker. No
  `scripting`, `tabs`, or broad host permission is requested.
- **Security review** (`SECURITY_REVIEW.md`): a self-review against
  NFR-02 — token storage, the one message that carries a raw token, and
  message validation. Explicitly **not** a substitute for an independent
  audit, which has not happened.
- **Privacy policy draft** (`PRIVACY.md`): needs a real contact
  email/support URL and a legal pass before it's actually submittable.

Explicitly **not** done (manual-only or needs real infrastructure this
agent doesn't have access to):
- Testing actual browser restart, service-worker suspension, network
  throttling, or an expired resumable session against live Chrome and a
  real Google Drive account.
- Chrome Web Store listing assets (screenshots, promotional images) —
  these need a real loaded extension and real accounts to capture.
- A closed beta with real test accounts.
- Any of the exit-gate manual tests from Phases 1, 2, 4, and 5.

### Phase 5: Copy and Move workflows

`src/services/transfer/transfer-coordinator.ts` replaces Phase 2's
`copy-poc.ts` — Copy and Move now run through the real Rust/WASM engine
(`TransferEngineBridge`) and Drive's resumable upload protocol, not simple
multipart. Reachable from the dashboard's **Copy**/**Move** toggle, which
now accepts multiple files (bounded concurrency, default 3 at once, via
`queue-runner.ts`) and requires an explicit confirmation checkbox before
Move is enabled (FR-06).

**What's structurally guaranteed, not just conventionally true:** source
deletion only happens after `sourceClient.delete` is reached by a code path
that is itself only reachable once the engine has accepted a
`"verifying" -> "deleting_source"` transition — and the compiled Rust state
machine rejects that transition for anything but a verified Move. A failed
upload, a failed verification, or a Copy operation can never reach the
delete call. If deletion then fails anyway, the job reports
`destination_created_source_delete_failed` (the destination copy is kept,
nothing is silently lost) instead of a false "completed". All of this is
covered by `tests/transfer-coordinator.test.ts` against a fake engine that
reproduces the same transition rule as `state.rs`, not just a trust-me mock.

**What's still simplified, documented rather than silently skipped:**
- The source file is downloaded fully into memory (as a `Blob`) before the
  chunked resumable upload begins. True end-to-end bounded-memory streaming
  (pumping bytes from the download stream directly into upload chunks) is
  not implemented yet.
- An interrupted upload is *detected and restarted* by Phase 6's recovery
  (see below) once its session is confirmed not already complete — but it
  restarts from byte 0 with a fresh session, not a true mid-session
  byte-level resume (that would need the original content to still be in
  memory, which it isn't after a restart).
- `queue.rs`/`retry.rs` are tested in Rust but not yet wired through the
  WASM boundary; the coordinator's bounded concurrency and retry/backoff
  are implemented in TypeScript for now (`queue-runner.ts`'s admit/complete
  semantics mirror what `queue.rs` already does, just not sharing the code).
  Only the state-machine invariant above — the one correctness property
  that must never be wrong — is actually enforced by Rust today.
- Workspace-native files (Docs, Sheets, Slides) are still explicitly
  rejected (`EXPORT_UNSUPPORTED`), not yet exported.

### Phase 4: Google Picker instead of Drive DOM scraping

Per the `drive.file` scope decision locked in during Phase 1, this phase
implements Google Picker (`src/services/google-drive/picker.ts`) as the
**primary** selection flow, not a fallback — `REQUIREMENTS.md` FR-03/FR-11
originally sketched Drive DOM scraping as primary with Picker as a
fallback; that's inverted here because `drive.file` scope only grants
access to files the user picks through Picker (or creates through this
app), so a DOM-scraped file ID would never be usable anyway. No
`DriveContentScript`/`DriveContextAdapter` was built as a result — there's
nothing for it to feed.

Picker only works in a page with a DOM, never the background service
worker, so it's wired into the dashboard (`src/dashboard/Dashboard.tsx`),
which the popup now links to via an **Open dashboard** button.

**Deliberate security exception, documented where it lives:** Picker is a
Google-hosted widget that needs the raw OAuth access token client-side to
authorize itself — this is the one case where a token crosses the
message bus, via `PICKER_ACCESS_TOKEN_REQUESTED`
(`src/shared/messages.ts`). The background message router
(`isAllowedSender` in `src/background/message-router.ts`) refuses this
message from anything but the dashboard page, so the popup and any future
content script can never receive a token. The dashboard never persists it.

### Google Picker setup

In addition to the OAuth client from Phase 1:

1. In the same (or another) Google Cloud project, go to **APIs & Services
   > Credentials > Create Credentials > API key**. Restrict it to the
   **Picker API**.
2. Add it to `apps/extension/.env` as `VITE_GOOGLE_PICKER_API_KEY`.
3. `pnpm run build`, reload the unpacked extension, open the popup, connect
   both account slots, click **Open dashboard**, then **Pick source
   file…** and **Pick destination folder…** (or **Use My Drive root**).

### Phase 3: Rust/WASM transfer engine

`crates/transfer-engine` now exports a real `TransferEngineHandle` WASM
class (`createJob`, `getJob`, `transition`, `reportProgress`), wrapped by
`src/services/transfer/engine-bridge.ts`. The Move-safety invariant (copy →
verify → delete) is enforced inside the compiled Rust state machine, not
just by UI convention — an attempt to transition to `deleting_source`
before `verifying` is rejected by the engine itself with `INVALID_TRANSITION`.

To see this proven in a real browser (not just unit tests): open the
dashboard, scroll to **Rust/WASM transfer engine**, and click **Run engine
demo**. It loads the compiled `.wasm`, prints the engine version, and logs
each transition — including the rejected one.

**Important:** `pnpm run build` now requires `apps/extension/src/wasm/pkg`
to exist (it's gitignored, generated by `pnpm run wasm:build`). Always run
`pnpm run wasm:build` before `pnpm run build` or `pnpm run dev` after a
clean checkout or any change to `crates/transfer-engine`. CI builds the WASM
package in the `rust` job and passes it to the `typescript` job as an
artifact.

The transfer orchestration in `copy-poc.ts` does **not** go through this
engine yet — wiring the Phase 2 Copy flow (and the not-yet-built Move flow)
through `TransferEngineBridge` for real progress/state tracking is Phase 5
work, once Phase 4 (Drive/Picker selection) exists to feed it real jobs.

### Product decisions locked in during Phase 1

- **Drive scope:** `drive.file` only. This is least-privilege and avoids
  Google's sensitive-scope verification process, but it only grants access
  to files the user explicitly picks through Google Picker (or creates
  through this app) — not arbitrary files selected via Drive DOM scraping.
  Google Picker becomes the **primary** file-selection flow for later
  phases, not a fallback as originally sketched in `REQUIREMENTS.md` FR-03.
- **Token lifecycle:** OAuth 2.0 implicit grant (`response_type=token`) via
  `chrome.identity.launchWebAuthFlow`, not an authorization-code + PKCE
  exchange — Google's token endpoint requires a client secret for "Web
  application" OAuth clients even with PKCE, and this extension must never
  embed one. Tradeoff: no refresh token: a slot's session ends when its
  access token expires (~1h) and the user reconnects. See
  `src/services/auth/oauth-manager.ts` for the full rationale.

## OAuth setup (required before connecting any account)

1. In Google Cloud Console, create (or reuse) a project and configure the
   OAuth consent screen for **External** users with test users added, using
   the `drive.file`, `userinfo.email`, and `openid` scopes.
2. Create an OAuth client of type **Web application**.
3. Get the redirect URI this extension's dev build will use (derived from
   the `key` committed in `apps/extension/public/manifest.json`, which keeps
   the extension ID — and therefore the redirect URI — stable across
   reloads):
   ```bash
   pnpm run oauth:redirect-uri
   ```
   Add the printed URI as an **Authorized redirect URI** on the OAuth client.
4. Copy `apps/extension/.env.example` to `apps/extension/.env` and set
   `VITE_GOOGLE_OAUTH_CLIENT_ID` to the client ID from step 2. Never put a
   client secret here — none is used.
5. `pnpm run build`, load `apps/extension/dist` unpacked, open the popup, and
   connect **Source** with one Google account and **Destination** with a
   different one. Connecting the same account to both slots is rejected
   (`AccountMismatchError`) per `ARCHITECTURE.md` §4.

## Prerequisites

- Node.js >= 20, pnpm >= 9
- Rust stable with the `wasm32-unknown-unknown` target
- `wasm-pack`

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
```

## Setup

```bash
pnpm install
pnpm run wasm:build   # builds crates/transfer-engine to apps/extension/src/wasm/pkg
pnpm run build        # type-checks and builds the extension to apps/extension/dist
```

## Load unpacked in Chrome

1. `pnpm run wasm:build && pnpm run build`
2. Open `chrome://extensions`, enable Developer mode.
3. "Load unpacked" and select `apps/extension/dist`.

## Development

```bash
pnpm run dev          # Vite dev server (popup/dashboard only; load dist/ for full MV3 testing)
pnpm run test         # Vitest
pnpm run lint         # ESLint
pnpm run rust:test    # cargo test for transfer-engine
pnpm run rust:fmt     # cargo fmt
pnpm run rust:clippy  # cargo clippy -D warnings
```

## Repository layout

```text
apps/extension/       Chrome MV3 extension (React + TypeScript)
crates/transfer-engine/  Provider-neutral Rust transfer core, compiled to WASM
packages/shared-types/   Shared TypeScript types across apps/packages
```

See `TECHNICAL_SPEC.md` for the full layout and design rationale.
