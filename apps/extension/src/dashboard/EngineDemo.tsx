import { useState } from "react";
import type { TransferJob } from "@adaptix/shared-types";
import { engine_version as engineVersion } from "../wasm/pkg/transfer_engine.js";
import { EngineBridgeError, TransferEngineBridge } from "../services/transfer/engine-bridge";

const DEMO_JOB: TransferJob = {
  id: "demo-job-1",
  operation: "move",
  sourceAccountSubject: "demo-source-subject",
  destinationAccountSubject: "demo-destination-subject",
  sourceFileId: "demo-file-id",
  destinationFolderId: "demo-folder-id",
  status: "pending",
  bytesTransferred: 0,
  retryCount: 0,
};

/**
 * Phase 3 proof-of-concept per IMPLEMENTATION_ROADMAP.md: proves the
 * TypeScript host can actually invoke the compiled WASM engine, and that
 * Move-safety (ARCHITECTURE.md ADR-007: copy → verify → delete) is enforced
 * inside the Rust state machine itself, not just by UI convention — an
 * attempt to delete the source before verification is rejected by the
 * engine with `INVALID_TRANSITION`.
 */
export function EngineDemo() {
  const [log, setLog] = useState<string[]>([]);
  const [version, setVersion] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  function appendLog(line: string) {
    setLog((prev) => [...prev, line]);
  }

  async function runDemo() {
    setRunning(true);
    setLog([]);

    setVersion(engineVersion());

    const bridge = new TransferEngineBridge();
    await bridge.ready();
    bridge.createJob(DEMO_JOB);
    appendLog(`created job "${DEMO_JOB.id}" (operation=${DEMO_JOB.operation}, status=${DEMO_JOB.status})`);

    for (const step of ["preparing", "downloading", "uploading"] as const) {
      bridge.transition(DEMO_JOB.id, step);
      appendLog(`transitioned -> ${step}`);
    }

    try {
      bridge.transition(DEMO_JOB.id, "deleting_source");
      appendLog("UNEXPECTED: engine allowed deleting_source before verification");
    } catch (error) {
      const engineError = error as EngineBridgeError;
      appendLog(`rejected deleting_source before verification (${engineError.code}) — Move safety held`);
    }

    bridge.transition(DEMO_JOB.id, "verifying");
    appendLog("transitioned -> verifying");
    bridge.transition(DEMO_JOB.id, "deleting_source");
    appendLog("transitioned -> deleting_source (now allowed, after verification)");

    setRunning(false);
  }

  return (
    <section style={{ fontSize: 13 }}>
      <h2 style={{ fontSize: 14 }}>Rust/WASM transfer engine</h2>
      <button disabled={running} onClick={runDemo}>
        {running ? "Running…" : "Run engine demo"}
      </button>
      {version && <p>Engine version: {version}</p>}
      <ul>
        {log.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
