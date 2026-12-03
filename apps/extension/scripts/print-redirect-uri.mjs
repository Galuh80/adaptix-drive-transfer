import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

// Reproduces Chrome's extension-ID derivation (first 16 bytes of SHA-256 of
// the DER public key, nibble-mapped to a-p) so the OAuth redirect URI can be
// registered in Google Cloud Console before ever loading the unpacked
// extension.
const manifestPath = fileURLToPath(new URL("../public/manifest.json", import.meta.url));
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

if (!manifest.key) {
  console.error('No "key" field in manifest.json — extension ID would be unstable across reloads.');
  process.exit(1);
}

const der = Buffer.from(manifest.key, "base64");
const digest = createHash("sha256").update(der).digest().subarray(0, 16);
const extensionId = Array.from(digest, (byte) => {
  const high = (byte >> 4) & 0xf;
  const low = byte & 0xf;
  return String.fromCharCode(97 + high) + String.fromCharCode(97 + low);
}).join("");

console.log(`Extension ID:  ${extensionId}`);
console.log(`Redirect URI:  https://${extensionId}.chromiumapp.org/`);
