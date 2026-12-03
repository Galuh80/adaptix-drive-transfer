/**
 * Hosted on GitHub Pages as a genuine https:// origin, deliberately
 * outside the Chrome extension package. Chrome disallows
 * `allow-same-origin` for manifest-sandboxed extension pages, so a
 * sandboxed iframe can never give Google Picker's own same-origin
 * requests a real origin to work with — a real external page has one
 * by construction. No server logic here: static files only, opened as
 * a plain popup window from the extension, talking back over
 * `postMessage`.
 *
 * Source: https://github.com/Galuh80/adaptix-drive-transfer
 * (see apps/extension/src/services/google-drive/picker.ts)
 */
let pickerApiReady = null;
let replyOrigin = null;

function loadPickerApi() {
  if (!pickerApiReady) {
    pickerApiReady = new Promise((resolve, reject) => {
      if (typeof gapi === "undefined") {
        reject(new Error("Google's api.js did not load"));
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

function respond(payload) {
  if (window.opener && replyOrigin) {
    window.opener.postMessage(payload, replyOrigin);
  }
  window.close();
}

window.addEventListener("message", async (event) => {
  if (!window.opener || event.source !== window.opener) return;
  const request = event.data;
  if (!request || !request.requestId) return;
  replyOrigin = event.origin;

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
          respond({ requestId: request.requestId, docs: data.docs || [] });
        } else if (data.action === google.picker.Action.CANCEL) {
          respond({ requestId: request.requestId, docs: [] });
        }
      });

    if (request.multiSelect) {
      builder.enableFeature(google.picker.Feature.MULTISELECT_ENABLED);
    }
    // Required for the drive.file scope's grant-on-pick to attach to the
    // OAuth client identified by appId (the Cloud project number) -- without
    // it, Picker still lets the user pick a file, but the app's token has
    // no usable access to it afterward.
    if (request.appId) {
      builder.setAppId(request.appId);
    }

    builder.build().setVisible(true);
  } catch (error) {
    respond({ requestId: request.requestId, error: (error && error.message) || String(error) });
  }
});

// Non-sensitive readiness ping; we don't know the opener's exact origin
// yet, but this carries no data worth protecting.
if (window.opener) {
  window.opener.postMessage({ bridgeReady: true }, "*");
}
