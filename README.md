# Adaptix Drive Transfer

A local-first Chrome extension that copies or moves files between two
Google Drive accounts — entirely in your browser, with no Adaptix
backend. File content flows directly between your browser and Google's
servers; it never touches a server operated by this project.

```
Drive account A  ──(download)──▶  your browser  ──(upload)──▶  Drive account B
```

## Status

**MVP code-complete** — Phases 0 through 6 of
[`IMPLEMENTATION_ROADMAP.md`](IMPLEMENTATION_ROADMAP.md) are all done as
code and covered by automated tests (Rust + TypeScript).

**Not yet validated against two real Google accounts.** Every manual
exit-gate test in the roadmap — actually connecting two accounts,
actually picking a file, actually moving it — is still outstanding. Treat
this as a working prototype to test, not a released product. See
[Known limitations](#known-limitations) below.

## What it does

- Connects two independent Google accounts — **Source** and
  **Destination** — with separate OAuth authorization. Being signed into
  Gmail is never treated as Drive access.
- Lets you pick file(s) from Source and a destination folder in
  Destination through Google Picker, then **Copy** or **Move** them.
- **Move is copy → verify → delete**, and that order is enforced by a
  compiled Rust state machine (compiled to WASM), not just application
  code — an attempt to delete the source before the destination copy is
  verified is rejected by the engine itself.
- Uses Google Drive's resumable upload protocol and computes a streaming
  SHA-256 digest as data moves through it.
- Transfers multiple files with bounded concurrency; one file's failure
  never corrupts or stops another's result.
- Persists job state to IndexedDB and recovers interrupted jobs after a
  browser restart or service worker suspension — checking with Google
  first so a transfer that actually finished isn't silently duplicated.

## Architecture at a glance

| Layer | Tech | Role |
|---|---|---|
| UI | React + TypeScript | Popup (account connection) + dashboard (transfer, recovery, engine demo) |
| Background | Chrome MV3 service worker | Message routing, OAuth, Drive API calls |
| Transfer engine | Rust → WebAssembly | State machine, transition validation, streaming checksum |
| Storage | `chrome.storage` + IndexedDB | Account profiles/tokens (session-only), durable job records |
| Google integration | Drive API v3 + Google Picker | File access scoped to `drive.file` — only files you explicitly pick |

Full design rationale lives in
[`ARCHITECTURE.md`](ARCHITECTURE.md) and
[`TECHNICAL_SPEC.md`](TECHNICAL_SPEC.md); product requirements in
[`REQUIREMENTS.md`](REQUIREMENTS.md); the phase-by-phase delivery plan in
[`IMPLEMENTATION_ROADMAP.md`](IMPLEMENTATION_ROADMAP.md).

Two product decisions made along the way, worth knowing before reading
the code:

- **`drive.file` OAuth scope**, not a broader one. This avoids Google's
  sensitive-scope verification process, but means Google Picker is the
  *primary* file-selection flow — not Drive-page DOM scraping as
  originally sketched — because `drive.file` only grants access to files
  you pick through Picker (or that this app creates).
- **OAuth implicit grant**, not an authorization-code + PKCE exchange.
  Google's token endpoint requires a client secret for "Web application"
  OAuth clients even with PKCE, and this extension must never embed one.
  Tradeoff: no refresh token — a connected account's session ends when
  its ~1h access token expires, and you reconnect.

## Getting started

### Prerequisites

- Node.js ≥ 20, pnpm ≥ 9
- Rust stable with the `wasm32-unknown-unknown` target, and `wasm-pack`

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
```

### Install and build

```bash
pnpm install
pnpm run wasm:build   # builds crates/transfer-engine to apps/extension/src/wasm/pkg
pnpm run build        # type-checks and builds the extension to apps/extension/dist
```

`pnpm run build` requires `apps/extension/src/wasm/pkg` to exist (it's
gitignored). Always run `wasm:build` first after a clean checkout or any
change under `crates/transfer-engine`.

### Configure Google OAuth

1. In Google Cloud Console, create an OAuth consent screen (External,
   with test users) requesting the `drive.file`, `userinfo.email`, and
   `openid` scopes, and an OAuth client of type **Web application**.
2. Print the redirect URI this extension's build will use (derived from
   the `key` committed in `apps/extension/public/manifest.json`, which
   keeps the extension ID — and the redirect URI — stable across
   reloads):
   ```bash
   pnpm run oauth:redirect-uri
   ```
   Add the printed URI as an authorized redirect URI on the OAuth client.
3. Copy `apps/extension/.env.example` to `apps/extension/.env` and set
   `VITE_GOOGLE_OAUTH_CLIENT_ID`. No client secret is used anywhere.

### Configure Google Picker

4. In the same Google Cloud project: **APIs & Services → Credentials →
   Create Credentials → API key**, restricted to the **Picker API**.
5. Add it to `apps/extension/.env` as `VITE_GOOGLE_PICKER_API_KEY`.

### Load the extension

```bash
pnpm run wasm:build && pnpm run build
```

Open `chrome://extensions`, enable Developer mode, **Load unpacked**, and
select `apps/extension/dist`. Open the popup, connect **Source** with one
Google account and **Destination** with a different one (connecting the
same account to both is rejected), then **Open dashboard** to pick files
and run a transfer.

### Development

```bash
pnpm run dev          # Vite dev server (popup/dashboard only; load dist/ for full MV3 testing)
pnpm run test         # Vitest (48 tests)
pnpm run lint         # ESLint
pnpm run rust:test    # cargo test for transfer-engine (17 tests)
pnpm run rust:fmt     # cargo fmt
pnpm run rust:clippy  # cargo clippy -D warnings
```

## Known limitations

Documented rather than hidden:

- **No manual exit-gate testing yet.** OAuth, Picker, and Copy/Move have
  only been exercised through automated tests against fakes/mocks, never
  against two real Google accounts in a real browser.
- **Download buffers the whole file into memory** before the chunked
  resumable upload begins. True end-to-end bounded-memory streaming
  (pumping bytes from download directly into upload chunks) isn't
  implemented yet.
- **No true mid-session upload resume.** An interrupted upload is
  detected and restarted (after confirming with Google it didn't already
  finish, to avoid a duplicate), but restarts from byte 0 rather than
  continuing from where it left off.
- **Google Workspace files (Docs, Sheets, Slides) are rejected**, not
  exported — only ordinary binary files are supported.
- `queue.rs`/`retry.rs` (Rust) are unit-tested but not yet wired through
  the WASM boundary; concurrency and retry/backoff run in TypeScript for
  now. Only the Move-safety state machine is enforced by Rust today.
- No independent security audit, no Google OAuth verification, no Chrome
  Web Store listing assets, no closed beta. See
  [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md) and
  [`PRIVACY.md`](PRIVACY.md) (the latter is a draft needing a real
  contact and a legal pass before publishing).

## Repository layout

```text
apps/extension/         Chrome MV3 extension (React + TypeScript)
  src/background/       Service worker, message routing
  src/services/auth/     OAuth account-slot management
  src/services/google-drive/  Drive API client + Google Picker
  src/services/transfer/      Transfer orchestration, engine bridge, recovery
  src/storage/           chrome.storage + IndexedDB persistence
  src/dashboard/         Transfer UI, recovery UI, engine demo
  src/popup/             Account connection UI
crates/transfer-engine/  Provider-neutral Rust transfer core, compiled to WASM
packages/shared-types/   TypeScript types shared across the TS/WASM boundary
```

See [`TECHNICAL_SPEC.md`](TECHNICAL_SPEC.md) for the full layout and
design rationale.
