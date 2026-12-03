# Adaptix Drive Transfer — Requirements

**Document type:** Product requirements  
**Status:** Initial baseline / pre-development  
**Product:** Adaptix Drive Transfer  
**Target platform:** Chromium-based browsers, starting with Google Chrome  
**Architecture direction:** Local-first Chrome Extension, TypeScript + React + Rust/WebAssembly  
**Backend:** Not required for MVP

## 1. Product overview

Adaptix Drive Transfer is a browser extension that helps a user copy or move files from one Google Drive account to another. The user selects files in the Google Drive web interface, invokes an Adaptix action, chooses a destination account and folder, and monitors the transfer.

The product is designed for users who have multiple Google accounts signed in to their browser. A Gmail login session alone is not considered authorization: each Drive account must be explicitly authorized through Google OAuth.

## 2. Product goals

1. Make cross-account Google Drive file transfer straightforward.
2. Support both **Copy** and **Move** operations.
3. Keep file processing local to the user's browser; do not route file contents through Adaptix servers.
4. Use separate authorization contexts for source and destination accounts.
5. Provide reliable transfer progress, error handling, retry, and recovery.
6. Establish a reusable transfer core that could support additional storage providers in future releases.

## 3. Non-goals for MVP

- A hosted cloud migration service or server-side file relay.
- Continuous background transfer after the browser is closed.
- Full preservation of Google Drive ownership, permissions, comments, revision history, or all metadata.
- Guaranteed support for every Google Workspace file type and export format.
- OneDrive, Dropbox, or local filesystem providers.
- Scheduled transfers, team administration, billing, or a multi-user SaaS control plane.
- Circumventing Google Drive access controls or relying on Gmail cookies.

## 4. Primary user journey

1. User installs Adaptix Drive Transfer.
2. User connects a Google account as **Source (A)**.
3. User connects a different Google account as **Destination (B)**.
4. User opens Google Drive in Chrome and selects one or more files.
5. User invokes **Transfer with Adaptix** from a supported context action.
6. Extension shows selected items and the source account.
7. User chooses **Copy** or **Move**.
8. User chooses a destination folder in Account B.
9. User reviews the operation and confirms.
10. Extension transfers the file(s), displays progress, and verifies destination results.
11. For Move, extension deletes the source only after successful destination verification and any required user confirmation.
12. Extension displays a per-file result and retains a recoverable job record.

## 5. Functional requirements

### FR-01 — Account connection
- The extension shall support two independently authorized Google account slots: Source and Destination.
- Each slot shall display the authorized account identity where available.
- The user shall be able to disconnect and reconnect either account independently.
- The extension shall never assume that being signed in to Gmail grants Drive API access.
- The implementation shall prove that requests for Account A use A's credentials and requests for Account B use B's credentials.

### FR-02 — OAuth and token handling
- Authorization shall use Google's supported OAuth flow for a Chrome extension/public client.
- The implementation shall not embed a client secret in the extension.
- The OAuth design shall account for account selection and prevent accidental reuse of the same account for both slots.
- Access tokens shall be kept in memory where practical and persisted only where strictly necessary.
- Tokens and authorization codes shall never appear in logs, analytics, error reports, or transfer records.
- Revocation, expiry, and reauthorization shall be handled gracefully.
- The exact scopes must be validated against the chosen file-selection approach and Google verification requirements before release.

### FR-03 — Drive file selection
- The MVP shall support selecting file(s) from the Google Drive web UI through a content-script adapter.
- The adapter shall isolate DOM-dependent logic from the rest of the application.
- The extension shall validate that selected file IDs are accessible through the authorized Source account.
- A Google Picker or another supported selection flow shall be evaluated as a fallback if Drive DOM integration is unreliable or does not provide the required OAuth file grants.
- Unsupported or ambiguous selections shall fail safely with an actionable message.

### FR-04 — Destination selection
- The user shall be able to browse or select a destination folder in Account B.
- The extension shall validate destination folder access before starting a transfer.
- The root of the destination account shall be available as a destination.

### FR-05 — Copy
- The extension shall download/export the source content and create a new file in Account B.
- The source file shall remain unchanged.
- The destination file shall be verified before the job is marked complete.
- The UI shall explain that permissions, ownership, comments, revision history, and some metadata may not be preserved.

### FR-06 — Move
- Move shall be implemented as **copy, verify, then delete source**, not as a cross-account ownership transfer.
- The source shall not be deleted if download, upload, or verification fails.
- Source deletion shall occur only after destination verification succeeds.
- The UI shall clearly disclose that Move may not preserve source permissions, ownership, comments, or revision history.
- If source deletion fails, the destination copy shall remain and the job shall report a partial outcome rather than claiming full success.
- The user shall be able to configure or confirm source deletion behavior.

### FR-07 — File type support
- MVP shall prioritize ordinary binary files such as PDF, images, archives, and office files.
- Google Workspace-native files (Docs, Sheets, Slides, etc.) shall be treated separately using supported export operations and explicit output formats.
- Unsupported MIME types, export failures, and export-size limits shall produce clear errors.
- Shortcuts, shared-drive files, Google Forms, and other special cases shall be explicitly tested and either supported or declared unsupported in MVP.

### FR-08 — Transfer execution
- The extension shall support multiple selected files, subject to a configurable concurrency limit.
- Large uploads shall use Google Drive resumable upload where appropriate.
- Download and upload shall use bounded-memory streaming/chunk processing where browser APIs permit.
- The transfer engine shall expose progress and state events to the UI.
- Retry shall use bounded exponential backoff with jitter and respect API rate limits and `Retry-After` responses.
- The system shall avoid creating duplicate destination files when recovering from ambiguous upload outcomes, to the extent supported by persisted upload state and API responses.

### FR-09 — Integrity and verification
- For binary files, the extension shall calculate a streaming SHA-256 digest where practical.
- Destination verification shall include file identity, expected size, and available checksum metadata.
- If the destination API does not expose a comparable checksum, the UI and job result shall not claim cryptographic end-to-end verification.
- Workspace exports shall use a verification strategy appropriate to the exported representation.

### FR-10 — Job persistence and recovery
- Transfer jobs, checkpoints, and user preferences shall be stored locally.
- IndexedDB shall be used for durable job state and larger structured records.
- `chrome.storage.local` shall be used for small extension settings and non-sensitive preferences.
- The extension shall recover interrupted jobs when possible.
- The UI shall explain that a browser extension cannot guarantee uninterrupted transfer after the browser is closed.
- Expired resumable-upload sessions shall be detected and handled by restarting the upload safely where possible.

### FR-11 — Context integration
- The extension shall provide a **Transfer with Adaptix** action for supported selections in Google Drive.
- The context integration shall be isolated behind a `DriveContextAdapter`.
- A toolbar/popup or Picker fallback shall be available if DOM changes break selection detection.
- DOM selectors shall be treated as unstable implementation details, not as a public API.

### FR-12 — User interface
- The UI shall show Source and Destination account identities.
- The UI shall show selected file names, file sizes, operation type, and destination folder.
- The UI shall show per-file and aggregate progress.
- The UI shall distinguish completed, failed, skipped, interrupted, and partially completed jobs.
- The UI shall provide clear retry, cancel, and recovery actions where safe.

## 6. Non-functional requirements

### NFR-01 — Privacy
- File contents shall not be sent to Adaptix infrastructure.
- No file contents shall be stored permanently by the extension beyond temporary transfer buffers and browser-managed upload/download state.
- The extension shall not inspect unrelated Drive content.
- Privacy disclosures shall accurately describe Google API access and local processing.

### NFR-02 — Security
- Apply least-privilege Chrome permissions and Google OAuth scopes.
- Validate message sender, origin, payload schema, and file IDs across content-script/background boundaries.
- Do not trust data extracted from the Drive DOM; verify access using Drive API.
- Prevent token leakage through console logs, exceptions, URLs, or persisted job records.
- Use HTTPS for all Google API requests.
- Treat filenames and metadata as untrusted input.

### NFR-03 — Reliability
- A failed destination upload must never trigger source deletion.
- Jobs must have explicit states and recoverable transitions.
- Retry must be bounded and must not silently duplicate data.
- Partial outcomes must be represented honestly.

### NFR-04 — Performance
- Use bounded memory for large files.
- Avoid loading entire large files into a single JavaScript or WASM allocation.
- Make concurrency configurable and conservative by default.
- Report progress without excessive UI or storage writes.

### NFR-05 — Maintainability
- Keep provider-specific API code separate from transfer orchestration.
- Keep Rust core independent of Google Drive and browser APIs.
- Keep DOM-dependent Drive integration isolated.
- Use shared, versioned TypeScript/WASM interface types.

### NFR-06 — Compatibility
- Target current stable Google Chrome first.
- Test on supported Chromium versions before claiming broader compatibility.
- Browser restart recovery shall be best-effort and documented.

## 7. MVP acceptance criteria

1. Source and Destination can be connected as two distinct Google accounts.
2. The UI displays the correct identity for each account slot.
3. A selected binary file in Drive A can be copied to a chosen folder in Drive B.
4. A selected binary file can be moved using copy-verify-delete.
5. Failed download, upload, or verification never deletes the source.
6. A source deletion failure is reported as a partial outcome.
7. Multiple files can be queued and transferred.
8. Progress and per-file status are visible.
9. A transient network failure can be retried without silently creating duplicates.
10. An interrupted job can be recovered where its upload session and checkpoint remain valid.
11. OAuth tokens are not exposed in logs or job records.
12. The extension operates without an Adaptix backend.

## 8. Key risks and proof-of-concepts

| Risk | Required proof |
|---|---|
| Two-account OAuth | Authorize A and B independently; prove token isolation and correct API identity |
| OAuth scope suitability | Confirm selected Drive files are accessible with the chosen scope |
| Drive DOM integration | Detect selected file IDs reliably across relevant Drive views |
| Large-file handling | Stream a representative large file with bounded memory |
| Resumable upload | Recover from interrupted upload and expired session |
| Workspace-native files | Validate export formats, limits, and metadata behavior |
| Move safety | Prove source deletion is impossible before destination verification |

## 9. Future opportunities (out of MVP)

- Google Drive ↔ OneDrive.
- Google Drive ↔ Dropbox.
- Additional cloud-storage providers.
- Desktop companion using a native Rust engine.
- Folder migration with recursive traversal.
- Advanced conflict resolution and duplicate detection.
- Scheduled and recurring transfers.
- Enterprise migration reporting.

## 10. Product decisions

| Decision | Baseline |
|---|---|
| Product name | Adaptix Drive Transfer |
| Primary interaction | Google Drive context action |
| Operations | Copy and Move |
| Runtime | Local browser extension |
| Frontend | React + TypeScript |
| Browser platform | Chrome Manifest V3 |
| Transfer core | Rust compiled to WebAssembly |
| API provider | Google Drive API v3 |
| Persistence | IndexedDB + `chrome.storage.local` |
| Backend | None for MVP |
| Transfer method | Download/export → upload → verify → optional delete |
