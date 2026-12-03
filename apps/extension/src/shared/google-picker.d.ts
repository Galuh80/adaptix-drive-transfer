// Minimal ambient types for the subset of Google's `gapi`/Picker globals
// this extension actually uses. There's no official @types package for the
// Picker API; these describe only what `services/google-drive/picker.ts`
// calls, not the full surface.

interface Window {
  gapi?: {
    load(api: string, options: { callback: () => void; onerror?: () => void }): void;
  };
}

declare namespace google.picker {
  enum ViewId {
    DOCS = "all",
    FOLDERS = "folders",
  }

  enum Action {
    PICKED = "picked",
    CANCEL = "cancel",
  }

  enum Feature {
    MULTISELECT_ENABLED = "multiselectEnabled",
  }

  interface PickerDocument {
    id: string;
    name: string;
    mimeType: string;
  }

  interface PickerResponseObject {
    action: Action;
    docs?: PickerDocument[];
  }

  class DocsView {
    constructor(viewId?: ViewId);
    setIncludeFolders(include: boolean): DocsView;
    setSelectFolderEnabled(enabled: boolean): DocsView;
    setMimeTypes(mimeTypes: string): DocsView;
  }

  class PickerBuilder {
    addView(view: DocsView | ViewId): PickerBuilder;
    setOAuthToken(token: string): PickerBuilder;
    setDeveloperKey(key: string): PickerBuilder;
    setCallback(callback: (data: PickerResponseObject) => void): PickerBuilder;
    enableFeature(feature: Feature): PickerBuilder;
    build(): Picker;
  }

  class Picker {
    setVisible(visible: boolean): void;
  }
}
