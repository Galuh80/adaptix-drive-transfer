/**
 * Runs inside the sandboxed iframe (see picker-sandbox.html / manifest.json
 * "sandbox"). Plain script, not part of the Vite/React bundle — sandboxed
 * pages can't import extension modules, so the dashboard passes everything
 * this needs (access token, Picker API key, mode) over postMessage.
 */
let pickerApiReady = null;

function loadPickerApi() {
  if (!pickerApiReady) {
    pickerApiReady = new Promise((resolve, reject) => {
      if (typeof gapi === "undefined") {
        reject(new Error("Google's api.js did not load (blocked, offline, or CSP issue)"));
        return;
      }
      gapi.load("picker", {
        callback: resolve,
        onerror: () => reject(new Error("gapi.load('picker') failed")),
      });
    });
  }
  return pickerApiReady;
}

window.addEventListener("message", async (event) => {
  const request = event.data;
  if (!request || !request.requestId) return;

  try {
    await loadPickerApi();

    const view =
      request.mode === "folder"
        ? new google.picker.DocsView(google.picker.ViewId.FOLDERS)
            .setIncludeFolders(true)
            .setSelectFolderEnabled(true)
        : new google.picker.DocsView(google.picker.ViewId.DOCS);

    const builder = new google.picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(request.accessToken)
      .setDeveloperKey(request.apiKey)
      .setCallback((data) => {
        if (data.action === google.picker.Action.PICKED) {
          window.parent.postMessage({ requestId: request.requestId, docs: data.docs ?? [] }, "*");
        } else if (data.action === google.picker.Action.CANCEL) {
          window.parent.postMessage({ requestId: request.requestId, docs: [] }, "*");
        }
      });

    if (request.multiSelect) {
      builder.enableFeature(google.picker.Feature.MULTISELECT_ENABLED);
    }

    builder.build().setVisible(true);
  } catch (error) {
    window.parent.postMessage({ requestId: request.requestId, error: String(error) }, "*");
  }
});
