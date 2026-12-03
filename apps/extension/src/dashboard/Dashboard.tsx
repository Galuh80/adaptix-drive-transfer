import { useState } from "react";
import type { TransferOperation } from "@adaptix/shared-types";
import type { AdaptixMessage, AdaptixResponse } from "../shared/messages";
import type { AccountSlot } from "../services/auth/types";
import type { TransferJobResult } from "../services/transfer/transfer-coordinator";
import { openPicker, type PickedItem } from "../services/google-drive/picker";
import { EngineDemo } from "./EngineDemo";
import { RecoverableJobs } from "./RecoverableJobs";

const DESTINATION_ROOT: PickedItem = { id: "root", name: "My Drive (root)", mimeType: "" };

function sendMessage(message: AdaptixMessage): Promise<AdaptixResponse> {
  return chrome.runtime.sendMessage(message);
}

/**
 * Phase 5: real Copy/Move through `TransferEngineBridge` + `GoogleDriveClient`
 * (see `transfer-coordinator.ts`), replacing Phase 2's single-file PoC.
 * Supports multiple source files (bounded concurrency in the background);
 * Move requires an explicit confirmation per FR-06 before it's enabled.
 */
export function Dashboard() {
  const [operation, setOperation] = useState<TransferOperation>("copy");
  const [moveConfirmed, setMoveConfirmed] = useState(false);
  const [sourceFiles, setSourceFiles] = useState<PickedItem[]>([]);
  const [destinationFolder, setDestinationFolder] = useState<PickedItem | null>(null);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [results, setResults] = useState<TransferJobResult[] | null>(null);
  const [transferError, setTransferError] = useState<string | null>(null);

  async function pick(slot: AccountSlot, mode: "files" | "folder", multiSelect: boolean): Promise<PickedItem[]> {
    setPickerError(null);
    const tokenResponse = await sendMessage({ v: 1, type: "PICKER_ACCESS_TOKEN_REQUESTED", slot });

    if (!tokenResponse.ok || tokenResponse.type !== "PICKER_ACCESS_TOKEN") {
      setPickerError(!tokenResponse.ok ? tokenResponse.message : "Could not get a Picker access token");
      return [];
    }

    return openPicker({ accessToken: tokenResponse.accessToken, mode, multiSelect });
  }

  async function pickSourceFiles() {
    const files = await pick("source", "files", true);
    if (files.length > 0) setSourceFiles(files);
  }

  async function pickDestinationFolder() {
    const [folder] = await pick("destination", "folder", false);
    if (folder) setDestinationFolder(folder);
  }

  function selectOperation(next: TransferOperation) {
    setOperation(next);
    if (next === "copy") setMoveConfirmed(false);
  }

  const canRun = sourceFiles.length > 0 && (operation === "copy" || moveConfirmed);

  async function runTransfer() {
    if (!canRun) return;
    setPending(true);
    setResults(null);
    setTransferError(null);

    const response = await sendMessage({
      v: 1,
      type: "TRANSFER_REQUESTED",
      operation,
      sourceFileIds: sourceFiles.map((file) => file.id),
      destinationFolderId: (destinationFolder ?? DESTINATION_ROOT).id,
    });

    if (response.ok && response.type === "TRANSFER_RESULTS") {
      setResults(response.results);
    } else if (!response.ok) {
      setTransferError(response.message);
    }
    setPending(false);
  }

  return (
    <main style={{ padding: 24, fontFamily: "system-ui, sans-serif", maxWidth: 560 }}>
      <h1>Adaptix Drive Transfer — Dashboard</h1>

      <section style={{ marginTop: 12 }}>
        <label>
          <input type="radio" checked={operation === "copy"} onChange={() => selectOperation("copy")} />
          Copy
        </label>
        <label style={{ marginLeft: 16 }}>
          <input type="radio" checked={operation === "move"} onChange={() => selectOperation("move")} />
          Move
        </label>
        {operation === "move" && (
          <p style={{ fontSize: 12, color: "#b00020" }}>
            <label>
              <input
                type="checkbox"
                checked={moveConfirmed}
                onChange={(event) => setMoveConfirmed(event.target.checked)}
              />{" "}
              I understand Move deletes the source file from the Source account, only after the copy in
              Destination is verified. If deletion fails, the copy is kept and reported as a partial result.
            </label>
          </p>
        )}
      </section>

      <section style={{ marginTop: 12 }}>
        <button onClick={pickSourceFiles}>Pick source file(s)…</button>
        <span style={{ marginLeft: 8 }}>
          {sourceFiles.length > 0 ? sourceFiles.map((file) => file.name).join(", ") : "No files picked"}
        </span>
      </section>

      <section style={{ marginTop: 12 }}>
        <button onClick={pickDestinationFolder}>Pick destination folder…</button>
        <button style={{ marginLeft: 8 }} onClick={() => setDestinationFolder(DESTINATION_ROOT)}>
          Use My Drive root
        </button>
        <span style={{ marginLeft: 8 }}>{(destinationFolder ?? { name: "No folder picked" }).name}</span>
      </section>

      {pickerError && <p style={{ color: "#b00020" }}>{pickerError}</p>}

      <button style={{ marginTop: 12 }} disabled={pending || !canRun} onClick={runTransfer}>
        {pending ? "Running…" : operation === "copy" ? "Copy" : "Move"}
      </button>

      {transferError && <p style={{ color: "#b00020" }}>{transferError}</p>}

      {results && (
        <ul style={{ marginTop: 12 }}>
          {results.map((result) => (
            <li key={result.jobId}>
              {result.sourceFileId}: {result.outcome.status}
              {result.outcome.status !== "failed" ? ` (destination: ${result.outcome.destinationFileId})` : ""}
              {"error" in result.outcome ? ` — ${result.outcome.error}` : ""}
            </li>
          ))}
        </ul>
      )}

      <hr style={{ margin: "24px 0" }} />
      <RecoverableJobs />

      <hr style={{ margin: "24px 0" }} />
      <EngineDemo />
    </main>
  );
}
