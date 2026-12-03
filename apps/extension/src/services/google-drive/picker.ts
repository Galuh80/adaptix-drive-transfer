import { GOOGLE_CLOUD_PROJECT_NUMBER, GOOGLE_PICKER_API_KEY, PICKER_BRIDGE_URL } from "../../shared/config";

export interface PickedItem {
  id: string;
  name: string;
  mimeType: string;
}

export type PickerMode = "files" | "folder";

export interface OpenPickerOptions {
  /**
   * A raw OAuth access token, forwarded to the Picker bridge popup (see
   * `picker.ts` module doc and the `gh-pages` branch). Deliberate, scoped
   * exception to ARCHITECTURE.md §9's "avoid carrying access tokens"
   * message rule: Picker is Google's own UI and requires the token
   * client-side to authorize what it shows and to grant the picked
   * file(s) to this app under `drive.file` scope. The token must only
   * ever reach here via the narrow `PICKER_ACCESS_TOKEN_REQUESTED`
   * message (`background/message-router.ts`), never persisted.
   */
  accessToken: string;
  mode: PickerMode;
  multiSelect?: boolean;
}

interface BridgeResponse {
  requestId?: string;
  bridgeReady?: boolean;
  docs?: PickedItem[];
  error?: string;
}

export class PickerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PickerError";
  }
}

const BRIDGE_READY_TIMEOUT_MS = 15_000;

/**
 * Opens the Picker bridge popup. Must be called synchronously from a user
 * gesture (e.g. directly in an onClick handler, before any `await`) —
 * browsers only allow `window.open` without popup-blocking inside that
 * window, and any `await` before this call would forfeit it.
 */
export function openPickerPopup(): Window | null {
  return window.open(PICKER_BRIDGE_URL, "adaptix-drive-transfer-picker", "width=960,height=720");
}

function waitForBridgeReady(popup: Window): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      window.removeEventListener("message", onMessage);
      reject(new PickerError("Timed out waiting for the Picker bridge page to load."));
    }, BRIDGE_READY_TIMEOUT_MS);

    function onMessage(event: MessageEvent<BridgeResponse>) {
      if (event.source !== popup || !event.data?.bridgeReady) return;
      clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
      resolve();
    }
    window.addEventListener("message", onMessage);
  });
}

/**
 * Runs one Picker session in an already-open bridge popup (from
 * `openPickerPopup`) and resolves with the picked item(s), or an empty
 * array if the user cancels or closes the popup. Per FR-03/FR-04, this is
 * the primary selection flow (not Drive DOM scraping) given the
 * `drive.file` scope decision: picking a file here is what grants this
 * app access to it.
 */
export async function runPicker(popup: Window, options: OpenPickerOptions): Promise<PickedItem[]> {
  if (!GOOGLE_PICKER_API_KEY) {
    popup.close();
    throw new PickerError(
      "VITE_GOOGLE_PICKER_API_KEY is not set. Add it to apps/extension/.env (see SETUP.md) and rebuild.",
    );
  }
  if (!GOOGLE_CLOUD_PROJECT_NUMBER) {
    popup.close();
    throw new PickerError(
      "VITE_GOOGLE_CLOUD_PROJECT_NUMBER is not set. Without it, Picker lets you pick a file but the " +
        "drive.file grant won't attach to this app, and the Drive API will 404 on it afterward. " +
        "Add it to apps/extension/.env (see SETUP.md) and rebuild.",
    );
  }

  await waitForBridgeReady(popup);
  const requestId = crypto.randomUUID();

  return new Promise((resolve, reject) => {
    const closeWatcher = setInterval(() => {
      if (popup.closed) {
        cleanup();
        resolve([]);
      }
    }, 500);

    function cleanup() {
      clearInterval(closeWatcher);
      window.removeEventListener("message", handleMessage);
    }

    function handleMessage(event: MessageEvent<BridgeResponse>) {
      if (event.source !== popup) return;
      if (event.data?.requestId !== requestId) return;
      cleanup();
      if (event.data.error) {
        reject(new PickerError(event.data.error));
        return;
      }
      resolve(event.data.docs ?? []);
    }
    window.addEventListener("message", handleMessage);

    popup.postMessage(
      {
        requestId,
        accessToken: options.accessToken,
        mode: options.mode,
        multiSelect: options.multiSelect ?? false,
        apiKey: GOOGLE_PICKER_API_KEY,
        appId: GOOGLE_CLOUD_PROJECT_NUMBER,
      },
      PICKER_BRIDGE_URL,
    );
  });
}
