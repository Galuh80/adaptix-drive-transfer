import { GOOGLE_API_LOADER_SCRIPT_URL, GOOGLE_PICKER_API_KEY } from "../../shared/config";

export interface PickedItem {
  id: string;
  name: string;
  mimeType: string;
}

export type PickerMode = "files" | "folder";

export interface OpenPickerOptions {
  /**
   * A raw OAuth access token, passed directly to the Google-hosted Picker
   * widget. Deliberate, scoped exception to ARCHITECTURE.md §9's "avoid
   * carrying access tokens" message rule: Picker is Google's own UI and
   * requires the token client-side to authorize what it shows and to grant
   * the picked file(s) to this app under `drive.file` scope. The token
   * must only ever reach here via the narrow `PICKER_ACCESS_TOKEN_REQUESTED`
   * message (see `background/message-router.ts`), never persisted, and
   * must be run from a page with a DOM — never the background service
   * worker, which has none.
   */
  accessToken: string;
  mode: PickerMode;
  multiSelect?: boolean;
}

let pickerApiReadyPromise: Promise<void> | null = null;

/** Loads Google's `api.js` loader and the Picker module once per page lifetime. */
export function loadGooglePickerApi(): Promise<void> {
  pickerApiReadyPromise ??= new Promise<void>((resolve, reject) => {
    if (window.gapi?.load) {
      window.gapi.load("picker", { callback: resolve, onerror: reject });
      return;
    }

    const script = document.createElement("script");
    script.src = GOOGLE_API_LOADER_SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      window.gapi?.load("picker", { callback: resolve, onerror: reject });
    };
    script.onerror = () => reject(new Error("Failed to load Google API loader script"));
    document.head.appendChild(script);
  });
  return pickerApiReadyPromise;
}

/**
 * Opens the Google Picker UI and resolves with the picked item(s), or an
 * empty array if the user cancels. Per FR-03/FR-04, this is the primary
 * selection flow (not Drive DOM scraping) given the `drive.file` scope
 * decision: picking a file here is what grants this app access to it.
 */
export async function openPicker(options: OpenPickerOptions): Promise<PickedItem[]> {
  await loadGooglePickerApi();

  return new Promise((resolve) => {
    const view =
      options.mode === "folder"
        ? new google.picker.DocsView(google.picker.ViewId.FOLDERS)
            .setIncludeFolders(true)
            .setSelectFolderEnabled(true)
        : new google.picker.DocsView(google.picker.ViewId.DOCS);

    const builder = new google.picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(options.accessToken)
      .setDeveloperKey(GOOGLE_PICKER_API_KEY)
      .setCallback((data) => {
        if (data.action === google.picker.Action.PICKED) {
          resolve((data.docs ?? []).map((doc) => ({ id: doc.id, name: doc.name, mimeType: doc.mimeType })));
        } else if (data.action === google.picker.Action.CANCEL) {
          resolve([]);
        }
      });

    if (options.multiSelect) {
      builder.enableFeature(google.picker.Feature.MULTISELECT_ENABLED);
    }

    builder.build().setVisible(true);
  });
}
