# Adaptix Drive Transfer — Architecture

**Status:** Proposed baseline  
**Scope:** MVP architecture  
**Architecture style:** Local-first modular extension with a provider-independent transfer core

## 1. Architecture principles

1. **Local-first:** file content travels between Google APIs through the user's browser; no Adaptix file relay.
2. **Explicit authorization:** Source and Destination are separate OAuth account slots.
3. **Least privilege:** request only the browser permissions and OAuth scopes required by the selected UX.
4. **Safe Move:** Move is copy → verify → delete, never delete-first.
5. **Provider separation:** transfer orchestration does not depend on Google Drive API details.
6. **Recoverability:** jobs and checkpoints are durable, while recognizing MV3 lifecycle limits.
7. **Rust where it adds value:** Rust owns deterministic transfer logic, state transitions, checksums, and retry policy; TypeScript owns browser APIs and Google API transport.

## 2. System context

```mermaid
flowchart TB
    U[User]
    C[Chrome Browser]
    E[Adaptix Drive Transfer Extension]
    GA[Google Drive Account A]
    GB[Google Drive Account B]
    U --> C
    C --> E
    E <-->|OAuth and Drive API| GA
    E <-->|OAuth and Drive API| GB
```

The extension does not require an Adaptix backend in the MVP. Google OAuth and Drive API calls are made directly from the extension using the appropriate account credential.

## 3. Runtime components

```mermaid
flowchart TB
    subgraph Browser["Chrome Browser — Manifest V3"]
      subgraph UI["Presentation"]
        Popup[Popup UI]
        Dashboard[Transfer Dashboard Page]
      end
      subgraph TS["TypeScript Application"]
        Content[Drive Content Script]
        Adapter[Drive Context Adapter]
        SW[Service Worker / Message Router]
        Auth[OAuth and Account Manager]
        Drive[Google Drive API Clients]
        Coordinator[Transfer Coordinator]
        Persistence[Persistence Repositories]
      end
      subgraph Rust["Rust WebAssembly"]
        Engine[Transfer State Machine]
        Queue[Queue and Scheduling]
        Retry[Retry Policy]
        Hash[Streaming Checksum]
      end
      IDB[(IndexedDB)]
      Storage[(chrome.storage.local)]
    end
    A[Google Drive A]
    B[Google Drive B]
    Content --> Adapter
    Adapter --> SW
    Popup --> SW
    Dashboard <--> SW
    SW --> Auth
    SW --> Coordinator
    Coordinator --> Drive
    Coordinator <--> Engine
    Persistence --> IDB
    Persistence --> Storage
    Drive <-->|Token A| A
    Drive <-->|Token B| B
```

### 3.1 Presentation layer
- **Popup:** connection status, quick actions, and dashboard entry.
- **Dashboard:** active transfer view, queue, per-file results, recovery and settings.
- UI must not hold OAuth secrets in component state longer than necessary.

### 3.2 Content integration
- `DriveContentScript` observes supported Google Drive pages.
- `DriveContextAdapter` detects selected file identifiers and relevant UI context.
- It sends a validated message to the extension runtime.
- DOM parsing is isolated and versioned because Google Drive's DOM is not a stable public API.
- API authorization is verified independently; a DOM-derived file ID is never proof of access.

### 3.3 Background/service worker
- Registers context menu entries and extension event listeners.
- Routes validated messages.
- Coordinates short-lived lifecycle events.
- Does not own long-running transfer execution because Manifest V3 service workers can be suspended.

### 3.4 Transfer dashboard
A dedicated extension page is the preferred active execution host for the MVP. It can keep the transfer UI open and coordinate fetch streams while the user is transferring files. It still cannot guarantee execution after the browser closes or the page is terminated.

### 3.5 OAuth manager
- Manages independent Source and Destination account slots.
- Associates each token with a stable local slot and verified account identity.
- Exposes scoped API clients, not raw tokens, to application consumers where possible.
- Handles expiry, revocation, reauthorization, and disconnect.
- Never writes tokens to logs or transfer job records.

### 3.6 Google Drive provider
The provider layer implements:
- Metadata lookup.
- File download.
- Workspace file export.
- Destination file creation.
- Resumable upload.
- Destination verification.
- Source deletion.
- Folder listing and destination selection.

The provider layer is responsible for API-specific details and maps them into provider-neutral application types.

### 3.7 Rust/WASM transfer core
Rust is responsible for:
- Transfer state machine and transition validation.
- Queue policy and concurrency decisions.
- Chunk orchestration metadata.
- Retry/backoff decisions.
- Streaming digest calculation where supported.
- Progress aggregation and typed error classification.

Rust does **not** own:
- Google OAuth.
- Chrome APIs.
- DOM inspection.
- Persistent token storage.
- Direct assumptions about Google Drive endpoints.

The TypeScript host performs browser Fetch and stream operations, then reports progress and outcomes to Rust through a narrow WASM interface. Do not copy an entire large file into a single WASM memory buffer.

## 4. Account and credential model

Two logical slots are maintained:

```text
AccountSlot
├── source
│   ├── provider: google-drive
│   ├── accountSubject
│   ├── displayEmail
│   └── authorization reference
└── destination
    ├── provider: google-drive
    ├── accountSubject
    ├── displayEmail
    └── authorization reference
```

Rules:
- Source API operations always use Source credentials.
- Destination API operations always use Destination credentials.
- A transfer must be rejected if both slots resolve to the same account when the product flow requires distinct accounts.
- Account identity should be verified from a trusted Google identity/API response, not inferred from a Gmail tab.
- Tokens must not be stored in ordinary job metadata.

## 5. OAuth architecture decision

The exact OAuth implementation is a **Phase 1 proof-of-concept**, not an assumed solved detail.

Evaluate:
1. `chrome.identity.launchWebAuthFlow()` with Google's supported OAuth authorization flow for an installed/public extension client.
2. Account-selection behavior (`prompt=select_account`) and explicit account identity verification.
3. PKCE support and redirect URI requirements for the selected Google OAuth client type.
4. Token renewal and revocation behavior.
5. Google consent-screen and verification requirements for the requested Drive scopes.

Do not embed a client secret in extension code. Do not assume `chrome.identity.getAuthToken()` alone provides two independently selectable Gmail identities. Do not scrape Gmail cookies.

The account manager should expose an abstraction such as:

```ts
interface AccountAuthorization {
  connect(slot: "source" | "destination"): Promise<AccountProfile>;
  getDriveClient(slot: "source" | "destination"): DriveClient;
  disconnect(slot: "source" | "destination"): Promise<void>;
}
```

This is an architectural interface, not a claim that a particular OAuth grant or refresh-token strategy has already been validated.

## 6. Transfer flows

### 6.1 Copy

```mermaid
sequenceDiagram
    actor User
    participant UI as Extension UI
    participant C as Transfer Coordinator
    participant A as Drive A
    participant B as Drive B
    participant R as Rust Engine

    User->>UI: Select file and choose Copy
    UI->>C: Create transfer job
    C->>A: Get metadata and validate access
    A-->>C: Source metadata
    C->>R: Start job
    C->>A: Download/export content
    A-->>C: Content stream
    C->>B: Create/upload destination
    B-->>C: Destination file ID
    C->>B: Verify destination metadata
    B-->>C: Verification result
    C->>R: Complete job
    C-->>UI: Copy completed
```

### 6.2 Move

```mermaid
flowchart TD
    A[Validate source and destination] --> B[Download or export source]
    B --> C[Upload destination]
    C --> D[Verify destination]
    D --> E{Verification passed?}
    E -->|No| F[Keep source; mark failed]
    E -->|Yes| G{Deletion authorized?}
    G -->|No| H[Keep source; report copy completed]
    G -->|Yes| I[Delete source using Account A]
    I --> J{Delete succeeded?}
    J -->|Yes| K[Move completed]
    J -->|No| L[Partial: destination exists and source remains]
```

The application must never delete the source merely because the upload request returned success. It must first confirm the destination object and the chosen verification criteria.

## 7. Transfer state model

Recommended states:

```text
pending
  -> preparing
  -> downloading
  -> uploading
  -> verifying
  -> deleting_source (Move only)
  -> completed

Any active state may transition to:
  -> retry_wait
  -> paused
  -> failed
  -> cancelled
  -> interrupted
```

A partial outcome should be represented explicitly, for example:
- `copy_completed_source_retained`
- `destination_created_source_delete_failed`
- `verification_failed_source_retained`

State transitions must be validated in Rust and mirrored in persisted job records.

## 8. Data persistence

### IndexedDB
Use for:
- Transfer jobs.
- Per-file state and progress checkpoints.
- Destination IDs.
- Resumable upload session metadata, subject to security review.
- Retry counts and timestamps.
- Non-secret file metadata required for recovery.

### chrome.storage.local
Use for:
- UI preferences.
- Non-sensitive settings.
- Account slot references or non-secret account display metadata.

Avoid persisting OAuth tokens in either store unless the selected OAuth library/platform requires it and the security design explicitly approves the approach. Prefer in-memory token handling where feasible.

## 9. Messaging boundaries

All messages between content script, service worker, dashboard, and UI must:
- Have a versioned message type.
- Be validated against a schema.
- Validate sender and expected origin.
- Reject unknown message types.
- Avoid carrying access tokens.
- Treat file names, IDs, and DOM-derived metadata as untrusted inputs.

Suggested message categories:
- `DRIVE_SELECTION_CHANGED`
- `TRANSFER_REQUESTED`
- `ACCOUNT_STATUS_REQUESTED`
- `TRANSFER_PROGRESS`
- `TRANSFER_STATE_CHANGED`
- `TRANSFER_CANCEL_REQUESTED`

## 10. Security boundaries

| Boundary | Control |
|---|---|
| Google OAuth | Public-client-safe flow; no client secret |
| Account A/B | Isolated credential slots and clients |
| Content script | Narrow message contract; validate all payloads |
| Drive DOM | Never trusted for API authorization |
| Rust/WASM | No OAuth tokens or unnecessary personal data |
| Persistence | No tokens in job records; minimize metadata |
| Network | HTTPS and correct account credential per request |
| Move | Delete only after destination verification |

## 11. Failure and recovery strategy

- Network/API transient errors: bounded exponential backoff with jitter.
- Rate limiting: respect `Retry-After` and Google API quota guidance.
- Token expiry: pause affected job and request reauthorization.
- Upload session expiry: restart upload safely if resumable session is no longer valid.
- Browser closure: restore job state on next extension/dashboard launch; resume only when valid.
- Ambiguous upload response: reconcile destination state before retrying to reduce duplicates.
- Destination verification failure: retain source.
- Source deletion failure: retain both copies and report partial completion.

## 12. Future provider architecture

The transfer core should use provider-neutral interfaces so other providers can be added without rewriting state orchestration.

```ts
interface StorageProvider {
  listChildren(folderId: string): Promise<StorageItem[]>;
  getMetadata(fileId: string): Promise<StorageItem>;
  download(fileId: string): AsyncIterable<Uint8Array>;
  createUploadSession(input: UploadInput): Promise<UploadSession>;
  uploadChunk(session: UploadSession, chunk: Uint8Array): Promise<UploadProgress>;
  verify(fileId: string, expected: ExpectedFile): Promise<VerificationResult>;
  delete(fileId: string): Promise<void>;
}
```

The exact interface may evolve to support browser `ReadableStream`, provider-specific export, resumable upload, and special file types. Avoid forcing every provider into identical semantics where the underlying APIs differ.

Potential future adapters:
- Google Drive.
- OneDrive.
- Dropbox.
- Local filesystem through a desktop companion.

## 13. Architecture decisions

| ID | Decision |
|---|---|
| ADR-001 | Chrome Manifest V3 extension for MVP |
| ADR-002 | React + TypeScript for UI and browser integration |
| ADR-003 | Rust compiled to WASM for provider-independent transfer logic |
| ADR-004 | No Adaptix backend for MVP |
| ADR-005 | Separate Source and Destination OAuth slots |
| ADR-006 | Copy/Move via download/export and upload |
| ADR-007 | Move is copy → verify → delete |
| ADR-008 | IndexedDB for durable transfer jobs |
| ADR-009 | Content-script DOM integration isolated behind an adapter |
| ADR-010 | OAuth two-account behavior and scope suitability must pass POC before full implementation |
