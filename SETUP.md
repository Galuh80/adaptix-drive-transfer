# Setup, Development, and Known Limitations

See [`README.md`](README.md) for what this project is. This document
covers how to actually run it.

## Prerequisites

- Node.js ≥ 20, pnpm ≥ 9
- Rust stable with the `wasm32-unknown-unknown` target, and `wasm-pack`

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
```

## Install and build

```bash
pnpm install
pnpm run wasm:build   # builds crates/transfer-engine to apps/extension/src/wasm/pkg
pnpm run build        # type-checks and builds the extension to apps/extension/dist
```

`pnpm run build` requires `apps/extension/src/wasm/pkg` to exist (it's
gitignored). Always run `wasm:build` first after a clean checkout or any
change under `crates/transfer-engine`.

## Configure Google OAuth

1. In Google Cloud Console, create an OAuth consent screen (External,
   with test users — add the exact Gmail addresses you'll test with,
   since the app can't be used by anyone else until it passes Google's
   verification) requesting the `drive.file`, `userinfo.email`, and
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

## Configure Google Picker

4. In the same Google Cloud project: **APIs & Services → Credentials →
   Create Credentials → API key**. Under "Select API restrictions", enable
   the **Picker API** first if it isn't listed yet (via the "API Library"
   link), then restrict the key to it. Leave "Application restrictions" as
   **None**.
5. Add it to `apps/extension/.env` as `VITE_GOOGLE_PICKER_API_KEY`.
6. In the same project: **IAM & Admin → Settings**, copy the numeric
   **Project number** (not the project ID), and add it to
   `apps/extension/.env` as `VITE_GOOGLE_CLOUD_PROJECT_NUMBER`. Without
   this, Picker still opens and lets you pick a file, but the `drive.file`
   grant never attaches to the OAuth client — the Drive API 404s on the
   picked file right afterward.

Google Picker cannot run inside the extension package at all: it needs a
manifest "sandbox" page to load a remote script, but Chrome disallows
`allow-same-origin` for those pages, so Picker's own requests get stuck
with an unusable opaque origin. The fix is a static (no server logic)
bridge page hosted on GitHub Pages, opened as a popup window — see
`apps/extension/src/services/google-drive/picker.ts` and this
repository's `gh-pages` branch. The default URL baked into
`shared/config.ts` points at this repo's own Pages site; override it with
`VITE_PICKER_BRIDGE_URL` in `.env` if you host your own copy.

## Load the extension

```bash
pnpm run wasm:build && pnpm run build
```

Open `chrome://extensions`, enable Developer mode, **Load unpacked**, and
select `apps/extension/dist`. Open the popup, connect **Source** with one
Google account and **Destination** with a different one (connecting the
same account to both is rejected), then **Open dashboard** to pick files
and run a transfer.

## Development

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
- **Picker requires allowing popups** for the extension. The bridge page
  it opens (hosted on GitHub Pages, publicly reachable by URL) contains
  no server logic and stores no data — it exists purely to give Google's
  Picker a real origin that Manifest V3's sandboxed pages can't provide —
  but it is public, by GitHub Pages' nature.
- `queue.rs`/`retry.rs` (Rust) are unit-tested but not yet wired through
  the WASM boundary; concurrency and retry/backoff run in TypeScript for
  now. Only the Move-safety state machine is enforced by Rust today.
- No independent security audit, no Google OAuth verification, no Chrome
  Web Store listing assets, no closed beta. See `SECURITY_REVIEW.md` and
  `PRIVACY.md` (a draft needing a real contact and a legal pass before
  publishing) — neither is published in this repository.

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

The privacy policy draft, security review, and internal design docs
(architecture, requirements, roadmap) are kept out of this repository.
