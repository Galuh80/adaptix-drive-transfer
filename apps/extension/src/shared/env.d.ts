interface ImportMetaEnv {
  readonly VITE_GOOGLE_OAUTH_CLIENT_ID: string;
  readonly VITE_GOOGLE_PICKER_API_KEY: string;
  readonly VITE_PICKER_BRIDGE_URL?: string;
  readonly VITE_GOOGLE_CLOUD_PROJECT_NUMBER: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
