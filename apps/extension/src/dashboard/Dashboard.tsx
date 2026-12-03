import { useState } from "react";
import type { TransferOperation } from "@adaptix/shared-types";
import type { AdaptixMessage, AdaptixResponse } from "../shared/messages";
import type { AccountSlot } from "../services/auth/types";
import type { TransferJobResult } from "../services/transfer/transfer-coordinator";
import { openPickerPopup, runPicker, type PickedItem } from "../services/google-drive/picker";
import { Button } from "../components/ui/button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "../components/ui/card";
import { Accounts } from "./Accounts";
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

    // Must happen synchronously, before any `await`, or the browser treats
    // it as not triggered by this click and blocks it as a popup.
    const popup = openPickerPopup();
    if (!popup) {
      setPickerError("Popup blocked — allow popups for this extension and try again.");
      return [];
    }

    const tokenResponse = await sendMessage({ v: 1, type: "PICKER_ACCESS_TOKEN_REQUESTED", slot });
    if (!tokenResponse.ok || tokenResponse.type !== "PICKER_ACCESS_TOKEN") {
      popup.close();
      setPickerError(!tokenResponse.ok ? tokenResponse.message : "Could not get a Picker access token");
      return [];
    }

    try {
      return await runPicker(popup, { accessToken: tokenResponse.accessToken, mode, multiSelect });
    } catch (error) {
      setPickerError(error instanceof Error ? error.message : "Failed to open Google Picker");
      return [];
    }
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
    <main className="mx-auto max-w-2xl space-y-6 p-6">
      <div>
        <h1 className="text-xl font-semibold">Adaptix Drive Transfer</h1>
        <p className="text-sm text-muted-foreground">Copy or move files between two Google Drive accounts.</p>
      </div>

      <Accounts />

      <Card>
        <CardHeader>
          <CardTitle>Transfer</CardTitle>
          <CardDescription>Pick source file(s), a destination folder, and run the transfer.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" checked={operation === "copy"} onChange={() => selectOperation("copy")} />
              Copy
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" checked={operation === "move"} onChange={() => selectOperation("move")} />
              Move
            </label>
          </div>

          {operation === "move" && (
            <label className="flex items-start gap-2 text-xs text-destructive">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={moveConfirmed}
                onChange={(event) => setMoveConfirmed(event.target.checked)}
              />
              I understand Move deletes the source file from the Source account, only after the copy in
              Destination is verified. If deletion fails, the copy is kept and reported as a partial result.
            </label>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={pickSourceFiles}>
              Pick source file(s)…
            </Button>
            <span className="text-sm text-muted-foreground">
              {sourceFiles.length > 0 ? sourceFiles.map((file) => file.name).join(", ") : "No files picked"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={pickDestinationFolder}>
              Pick destination folder…
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setDestinationFolder(DESTINATION_ROOT)}>
              Use My Drive root
            </Button>
            <span className="text-sm text-muted-foreground">
              {(destinationFolder ?? { name: "No folder picked" }).name}
            </span>
          </div>

          {pickerError && <p className="text-xs text-destructive">{pickerError}</p>}

          <Button disabled={pending || !canRun} onClick={runTransfer}>
            {pending ? "Running…" : operation === "copy" ? "Copy" : "Move"}
          </Button>

          {transferError && <p className="text-xs text-destructive">{transferError}</p>}

          {results && (
            <ul className="space-y-1 text-sm">
              {results.map((result) => (
                <li key={result.jobId}>
                  {result.sourceFileId}: {result.outcome.status}
                  {result.outcome.status !== "failed" ? ` (destination: ${result.outcome.destinationFileId})` : ""}
                  {"error" in result.outcome ? ` — ${result.outcome.error}` : ""}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <RecoverableJobs />
      <EngineDemo />
    </main>
  );
}
