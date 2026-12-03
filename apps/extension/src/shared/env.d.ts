interface ImportMetaEnv {
  readonly VITE_GOOGLE_OAUTH_CLIENT_ID: string;
  readonly VITE_GOOGLE_PICKER_API_KEY: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
