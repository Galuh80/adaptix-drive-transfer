export interface DriveFileMetadata {
  id: string;
  name: string;
  mimeType: string;
  /** Google returns `size` as a decimal string in the Drive API v3 JSON. */
  size?: string;
  md5Checksum?: string;
}

const WORKSPACE_MIME_PREFIX = "application/vnd.google-apps.";

export function isWorkspaceNativeFile(mimeType: string): boolean {
  return mimeType.startsWith(WORKSPACE_MIME_PREFIX);
}
