# Adaptix Drive Transfer — Implementation Roadmap

**Status:** Proposed delivery plan  
**Approach:** Risk-first, proof-of-concept driven  
**MVP target:** Local-first Chrome extension with Google Drive A → Google Drive B Copy and Move

## 1. Delivery strategy

Do not begin by implementing every feature. The two highest-risk areas are:

1. **OAuth for two independent Google accounts**, including the correct Drive API scope for selected files.
2. **Google Drive selection integration**, because the Drive web UI DOM is not a stable public API.

Prove these before investing heavily in the Rust engine or UI.

## 2. Phase overview

| Phase | Focus | Main deliverable | Exit gate |
|---|---|---|---|
| 0 | Project foundation | Repository and build pipeline | Extension and WASM build locally |
| 1 | OAuth POC | Two independently authorized accounts | Correct identity and token isolation |
| 2 | Drive API POC | One binary file A → B | File appears in destination |
| 3 | Rust/WASM core | State machine and checksum | Rust tests and JS bridge pass |
| 4 | Context integration | Drive selection action | Selected IDs reliably reach extension |
| 5 | Copy and Move | Safe end-to-end operations | Copy-verify-delete works |
| 6 | Reliability and release | Recovery, testing, store preparation | MVP acceptance criteria pass |

## 3. Phase 0 — Repository foundation

### Tasks
- Create the Git repository `adaptix-drive-transfer`.
- Initialize pnpm workspace.
- Initialize Vite + React + TypeScript extension app.
- Create Chrome Manifest V3 development build.
- Initialize Cargo workspace and `transfer-engine` crate.
- Configure formatting, linting, and test scripts.
- Add CI checks for TypeScript and Rust.
- Add the initial architecture and security documents.

### Deliverables
- Extension loads unpacked in Chrome.
- Popup renders.
- Background service worker starts.
- Rust crate compiles for native tests.
- Rust crate compiles to `wasm32-unknown-unknown`.
- Development instructions are documented.

### Exit criteria
- A clean checkout can install dependencies and build the extension and WASM module using documented commands.

## 4. Phase 1 — OAuth two-account proof-of-concept

### Tasks
- Create Google Cloud project.
- Configure OAuth consent screen and test users.
- Determine the appropriate OAuth client type for a Chrome extension/public client.
- Implement the candidate `launchWebAuthFlow` flow.
- Test account selection for Source and Destination.
- Verify each account identity using an appropriate Google identity endpoint/API.
- Call a minimal Drive API endpoint with each token.
- Test same-account rejection or warning.
- Test token expiry, revocation, disconnect, and reconnect.
- Determine the minimum usable Drive scope for files selected through the planned UX.
- Review Google verification requirements for the selected scope.

### Deliverable
A minimal screen showing two different connected Google accounts and successful, correctly attributed API calls.

### Exit gate — mandatory
Do not proceed to full product implementation until:
- Account A and B can be authorized independently.
- The identity of each slot is verified.
- A's token is used only for Source operations.
- B's token is used only for Destination operations.
- The proposed scope can access a selected file through the intended flow.
- No client secret is embedded in the extension.

## 5. Phase 2 — Google Drive API transfer proof-of-concept

### Tasks
- Implement `GoogleDriveClient` with explicit account-slot injection.
- Read source metadata.
- Validate destination folder.
- Download one small binary file from Account A.
- Upload it to Account B.
- Verify destination metadata and size.
- Test duplicate filename behavior.
- Test permission-denied and quota errors.
- Document behavior for Workspace-native files separately.

### Deliverable
A small PDF or image can be copied from Account A to Account B using the extension, without an Adaptix backend.

### Exit criteria
- Destination file is accessible in Account B.
- Source remains unchanged.
- Correct credentials are used.
- Failure leaves the source intact.

## 6. Phase 3 — Rust/WASM transfer engine

### Tasks
- Define provider-neutral transfer models.
- Implement state machine and validated transitions.
- Implement bounded queue and concurrency policy.
- Implement retry/backoff decisions.
- Implement streaming SHA-256 digest logic.
- Define TypeScript/WASM bridge.
- Send progress and error events from TypeScript host to Rust.
- Test cancellation and invalid transitions.
- Benchmark bounded-memory behavior with representative file sizes.

### Deliverable
A tested Rust/WASM core that coordinates transfer state and reports progress without holding entire files in WASM memory.

### Exit criteria
- `cargo test` passes.
- WASM build succeeds.
- TypeScript can invoke the engine.
- State transitions and error classification are deterministic.
- Large-file test does not allocate the full file in WASM memory.

## 7. Phase 4 — Google Drive context integration

### Tasks
- Build `DriveContextAdapter`.
- Detect single-file selection.
- Detect multi-file selection.
- Validate candidate file IDs with Account A.
- Add Adaptix context action or supported toolbar action.
- Route selected items to the extension dashboard.
- Add fallback selection UX if DOM detection fails.
- Add test fixtures for supported Drive UI layouts.

### Deliverable
A user can select files in Drive and invoke Transfer with Adaptix.

### Exit criteria
- Correct IDs are detected for supported views.
- Ambiguous selections fail safely.
- No unrelated Drive content is collected.
- The rest of the application does not depend on DOM selectors.

## 8. Phase 5 — Copy and Move workflows

### Tasks
- Implement destination folder browser.
- Implement Copy confirmation and queueing.
- Implement binary streaming download.
- Implement resumable upload.
- Implement destination verification.
- Implement Move confirmation.
- Implement source deletion only after verification.
- Implement partial outcome for source deletion failure.
- Implement multiple-file queue and bounded concurrency.
- Implement cancel, retry, and per-file results.

### Deliverable
End-to-end Copy and Move for supported binary files.

### Exit criteria
- Upload failure never deletes source.
- Verification failure never deletes source.
- Delete failure is reported as partial completion.
- Successful Move leaves a verified destination copy and removes source.
- Multiple files report independent results.

## 9. Phase 6 — Reliability, security, and release

### Tasks
- Add durable IndexedDB job records.
- Add checkpoint and recovery handling.
- Test browser restart and service-worker suspension.
- Test expired resumable upload sessions.
- Test network throttling and offline transitions.
- Test large files with bounded memory.
- Review OAuth and token storage.
- Review content-script message validation.
- Review permissions and host permissions.
- Complete privacy policy and user-facing disclosures.
- Prepare Chrome Web Store listing and screenshots.
- Run a closed beta with test accounts.

### Deliverable
An MVP release candidate suitable for controlled beta testing.

### Exit criteria
All MVP acceptance criteria in `REQUIREMENTS.md` pass, and known limitations are documented.

## 10. Suggested task breakdown

### Foundation
- [ ] Repository initialization
- [ ] pnpm workspace
- [ ] Vite React extension scaffold
- [ ] MV3 manifest and service worker
- [ ] Cargo workspace
- [ ] WASM build pipeline
- [ ] CI and quality checks

### OAuth
- [ ] Google Cloud project and consent screen
- [ ] OAuth client configuration
- [ ] Source account authorization
- [ ] Destination account authorization
- [ ] Identity verification
- [ ] Token isolation tests
- [ ] Scope/access POC
- [ ] Revocation and expiry handling

### Drive API
- [ ] Source metadata
- [ ] Destination folder listing
- [ ] Binary download
- [ ] Destination upload
- [ ] Destination verification
- [ ] Error mapping

### Rust engine
- [ ] Transfer domain types
- [ ] State machine
- [ ] Queue
- [ ] Retry policy
- [ ] Checksum
- [ ] WASM bridge
- [ ] Progress events

### Context integration
- [ ] Drive selection detector
- [ ] Context action
- [ ] Multi-selection
- [ ] Message validation
- [ ] Fallback selection UI

### Copy and Move
- [ ] Copy flow
- [ ] Move flow
- [ ] Delete safety guard
- [ ] Resumable upload
- [ ] Retry and cancellation
- [ ] Partial outcome reporting

### Release
- [ ] IndexedDB recovery
- [ ] Large-file tests
- [ ] OAuth security review
- [ ] Permissions review
- [ ] Privacy policy
- [ ] Chrome Web Store preparation

## 11. Definition of Done

A feature is complete only when:
- Its behavior and failure modes are documented.
- TypeScript and Rust types are validated at boundaries.
- Unit tests cover normal and failure paths.
- No secrets or file contents leak into logs.
- User-facing errors are actionable.
- Relevant permissions are justified.
- The feature passes a packaged-extension test in Chrome.

## 12. MVP release scope

### Included
- Two Google account slots.
- Google Drive file selection through supported context integration.
- Destination folder selection.
- Copy and Move for supported binary files.
- Multi-file queue.
- Progress and per-file status.
- Retry and best-effort recovery.
- Local-first operation without Adaptix backend.

### Deferred
- Recursive folder migration.
- Full Workspace document conversion matrix.
- OneDrive and Dropbox.
- Desktop companion.
- Scheduled transfers.
- Enterprise administration.
- Full metadata, permission, comment, and revision preservation.

## 13. Go/no-go checkpoints

| Checkpoint | Go condition | No-go response |
|---|---|---|
| OAuth | Two distinct accounts work with correct identity | Revisit OAuth client and account model |
| Scope | Selected files are accessible through supported authorization | Change selection UX or scope strategy |
| Drive UI | Selection IDs are reliable enough | Use Picker or extension-side file browser |
| Transfer | One binary file copies A → B | Fix API and streaming path |
| Rust/WASM | Core works without full-file allocation | Keep transfer orchestration in TypeScript temporarily |
| Move | Verification precedes deletion in all tested paths | Disable Move; ship Copy-only beta |
| Recovery | Jobs recover safely | Limit session claims and require manual restart |

## 14. Recommended first sprint

The first sprint should focus only on:
1. Repository scaffold and MV3 extension loading.
2. Google OAuth two-account proof-of-concept.
3. Source and destination identity display.
4. A minimal Drive API read using each account.

Do not spend the first sprint building a polished UI or the complete Rust engine. Resolve the OAuth and scope risks first.
