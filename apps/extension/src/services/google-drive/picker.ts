import { GOOGLE_PICKER_API_KEY } from "../../shared/config";

export interface PickedItem {
  id: string;
  name: string;
  mimeType: string;
}

export type PickerMode = "files" | "folder";

export interface OpenPickerOptions {
  /**
   * A raw OAuth access token, forwarded into the sandboxed Picker iframe
   * (see `public/picker-sandbox.{html,js}`). Deliberate, scoped exception
   * to ARCHITECTURE.md §9's "avoid carrying access tokens" message rule:
   * Picker is Google's own UI and requires the token client-side to
   * authorize what it shows and to grant the picked file(s) to this app
   * under `drive.file` scope. The token must only ever reach here via the
   * narrow `PICKER_ACCESS_TOKEN_REQUESTED` message
   * (`background/message-router.ts`), never persisted, and must be run
   * from a page with a DOM — never the background service worker, which
   * has none.
   */
  accessToken: string;
  mode: PickerMode;
  multiSelect?: boolean;
}

interface SandboxResponse {
  requestId: string;
  docs?: PickedItem[];
  error?: string;
}

export class PickerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PickerError";
  }
}

/**
 * Manifest V3 forbids any remote host in an extension page's `script-src`
 * — Chrome rejects the manifest outright. Google only ships the Picker
 * loader as a remote `<script src>`, so it can only run inside a
 * sandboxed page with its own relaxed CSP
 * (`content_security_policy.sandbox` in manifest.json), never directly in
 * the dashboard. This module bridges to that sandbox over `postMessage`.
 */
let sandboxFrame: HTMLIFrameElement | null = null;
let sandboxReadyPromise: Promise<Window> | null = null;

function ensureSandboxFrame(): Promise<Window> {
  sandboxReadyPromise ??= new Promise((resolve) => {
    const iframe = document.createElement("iframe");
    iframe.src = chrome.runtime.getURL("picker-sandbox.html");
    iframe.style.display = "none";
    iframe.addEventListener("load", () => resolve(iframe.contentWindow!), { once: true });
    document.body.appendChild(iframe);
    sandboxFrame = iframe;
  });
  return sandboxReadyPromise;
}

/**
 * Opens the Google Picker UI and resolves with the picked item(s), or an
 * empty array if the user cancels. Per FR-03/FR-04, this is the primary
 * selection flow (not Drive DOM scraping) given the `drive.file` scope
 * decision: picking a file here is what grants this app access to it.
 */
export async function openPicker(options: OpenPickerOptions): Promise<PickedItem[]> {
  if (!GOOGLE_PICKER_API_KEY) {
    throw new PickerError(
      "VITE_GOOGLE_PICKER_API_KEY is not set. Add it to apps/extension/.env (see SETUP.md) and rebuild.",
    );
  }

  const sandboxWindow = await ensureSandboxFrame();
  const requestId = crypto.randomUUID();

  return new Promise((resolve, reject) => {
    function handleMessage(event: MessageEvent<SandboxResponse>) {
      // Checked by `event.source` (must be our own iframe) rather than
      // `event.origin` — simpler than hardcoding this extension's own
      // chrome-extension:// origin, and still exact since `source` is a
      // direct window reference.
      if (event.source !== sandboxFrame?.contentWindow) return;
      if (event.data?.requestId !== requestId) return;
      window.removeEventListener("message", handleMessage);
      if (event.data.error) {
        reject(new PickerError(event.data.error));
        return;
      }
      resolve(event.data.docs ?? []);
    }
    window.addEventListener("message", handleMessage);

    sandboxWindow.postMessage(
      {
        requestId,
        accessToken: options.accessToken,
        mode: options.mode,
        multiSelect: options.multiSelect ?? false,
        apiKey: GOOGLE_PICKER_API_KEY,
      },
      "*",
    );
  });
}
