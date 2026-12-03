# Adaptix Drive Transfer

## Description

A local-first Chrome extension that copies or moves files between two
Google Drive accounts, entirely in your browser — no backend server. File
content flows directly between your browser and Google's servers; it
never touches any infrastructure operated by this project.

## Features

- Connect two independent Google accounts — **Source** and
  **Destination** — with separate OAuth authorization.
- Pick file(s) from Source and a destination folder in Destination
  through Google Picker, then **Copy** or **Move** them.
- **Move is copy → verify → delete**, in that order, enforced by a
  compiled Rust state machine — not just application code.
- Resumable upload with a streaming SHA-256 checksum.
- Multiple files transfer with bounded concurrency; one file's failure
  never affects another's result.
- Interrupted jobs (browser restart, service worker suspension) are
  recovered from IndexedDB and can be retried without duplicating data.

## How It Works

```
Drive account A  ──(download)──▶  your browser  ──(upload)──▶  Drive account B
```

| Layer | Tech | Role |
|---|---|---|
| UI | React + TypeScript | Popup (connect accounts) + dashboard (transfer, recovery) |
| Background | Chrome MV3 service worker | Message routing, OAuth, Drive API calls |
| Transfer engine | Rust → WebAssembly | State machine, transition validation, checksum |
| Storage | `chrome.storage` + IndexedDB | Account tokens (session-only), durable job records |
| Google integration | Drive API v3 + Google Picker | File access scoped to `drive.file` — only files you explicitly pick |

1. You connect Source and Destination accounts via Google OAuth — each
   gets its own isolated token.
2. You pick file(s) via Google Picker, which also grants this extension
   per-file Drive access under its narrow `drive.file` scope.
3. The background service worker downloads from Source and uploads to
   Destination using Drive's resumable upload protocol, computing a
   checksum as it goes.
4. The destination file is verified before the job is marked complete.
5. For Move, the source is deleted **only after** verification succeeds —
   enforced by the Rust/WASM engine's state machine, which rejects the
   deletion step from any other state.
6. Job progress is checkpointed to IndexedDB so an interrupted transfer
   can be recovered and safely retried later.

---

For setup instructions, development commands, and known limitations, see
[`SETUP.md`](SETUP.md). For design rationale and requirements, see
[`ARCHITECTURE.md`](ARCHITECTURE.md), [`TECHNICAL_SPEC.md`](TECHNICAL_SPEC.md),
[`REQUIREMENTS.md`](REQUIREMENTS.md), and
[`IMPLEMENTATION_ROADMAP.md`](IMPLEMENTATION_ROADMAP.md).
