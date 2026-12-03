import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

export default tseslint.config(
  { ignores: ["dist", "src/wasm/pkg"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: globals.node },
  },
  {
    // Plain script loaded by the sandboxed Picker iframe (manifest.json
    // "sandbox") — not bundled by Vite, uses Google's `gapi`/`google.picker`
    // globals loaded by a sibling <script> tag in picker-sandbox.html.
    files: ["public/picker-sandbox.js"],
    languageOptions: { globals: { ...globals.browser, gapi: "readonly", google: "readonly" } },
  },
  {
    rules: {
      // Allows the `const { secret: _secret, ...rest } = value` pattern for
      // deliberately dropping a sensitive field before it leaves a module.
      "@typescript-eslint/no-unused-vars": ["error", { varsIgnorePattern: "^_", argsIgnorePattern: "^_" }],
    },
  },
);
