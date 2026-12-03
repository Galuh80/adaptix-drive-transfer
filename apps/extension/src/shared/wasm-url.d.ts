// `?url` is Vite's built-in "give me the resolved asset URL instead of
// transforming the import" suffix. It isn't covered by vite/client's
// ambient types for the `.wasm` extension specifically (that one is
// reserved for the `?init` helper), so it's declared here.
declare module "*.wasm?url" {
  const url: string;
  export default url;
}
