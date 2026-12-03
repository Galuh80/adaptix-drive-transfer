import type { AccountSlot, OAuthManager } from "../auth/types";
import { DriveApiError, mapResponseError } from "./errors";
import type { DriveFileMetadata } from "./types";

const DRIVE_FILES_ENDPOINT = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_ENDPOINT = "https://www.googleapis.com/upload/drive/v3/files";
const METADATA_FIELDS = "id,name,mimeType,size,md5Checksum";

export interface UploadBinaryFileInput {
  name: string;
  mimeType: string;
  parentFolderId: string;
  content: Blob;
}

export interface ResumableUploadSession {
  uploadUrl: string;
  totalBytes: number;
}

export type ResumableUploadStatus =
  | { state: "in_progress"; bytesReceived: number }
  | { state: "complete"; file: DriveFileMetadata }
  | { state: "expired" };

/** 8 MiB, matching `crates/transfer-engine/src/chunk.rs`'s `ChunkPolicy` default. */
export const RESUMABLE_CHUNK_SIZE_BYTES = 8 * 1024 * 1024;

/**
 * Narrow contract transfer orchestration depends on, per NFR-05 ("keep
 * provider-specific API code separate from transfer orchestration"). Lets
 * `transfer-coordinator.ts` be tested against a fake implementation
 * instead of a real `GoogleDriveClient` and live network.
 */
export interface DriveTransferClient {
  getMetadata(fileId: string): Promise<DriveFileMetadata>;
  validateFolderAccess(folderId: string): Promise<void>;
  download(fileId: string): Promise<Blob>;
  uploadBinaryFile(input: UploadBinaryFileInput): Promise<DriveFileMetadata>;
  startResumableUpload(input: Omit<UploadBinaryFileInput, "content"> & { totalBytes: number }): Promise<ResumableUploadSession>;
  uploadResumableChunk(
    session: ResumableUploadSession,
    chunk: Uint8Array<ArrayBuffer>,
    rangeStart: number,
    rangeEnd: number,
  ): Promise<DriveFileMetadata | null>;
  verify(fileId: string, expectedSizeBytes: number): Promise<boolean>;
  delete(fileId: string): Promise<void>;
  queryResumableUploadStatus(session: ResumableUploadSession): Promise<ResumableUploadStatus>;
}

/**
 * Explicit account-slot-injected Drive API client. Every request is
 * authorized with the slot's own token — a client bound to "source" can
 * never accidentally act as "destination", because it never holds the
 * other slot's token at all.
 *
 * `uploadBinaryFile` (simple multipart) is kept for small files and tests;
 * `startResumableUpload`/`uploadResumableChunk` implement Drive's resumable
 * upload protocol (TECHNICAL_SPEC.md §7.2) for the real Copy/Move path.
 * `queryResumableUploadStatus` lets Phase 6 recovery check whether an
 * interrupted session actually finished server-side before deciding to
 * restart the job — restarting without checking first is exactly the
 * "ambiguous upload outcome" NFR-03 warns can silently duplicate data.
 */
export class GoogleDriveClient implements DriveTransferClient {
  constructor(
    private readonly slot: AccountSlot,
    private readonly oauthManager: OAuthManager,
  ) {}

  async getMetadata(fileId: string): Promise<DriveFileMetadata> {
    const response = await this.authorizedFetch(
      `${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}?fields=${METADATA_FIELDS}`,
    );
    return response.json() as Promise<DriveFileMetadata>;
  }

  async validateFolderAccess(folderId: string): Promise<void> {
    await this.authorizedFetch(`${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(folderId)}?fields=id,mimeType`);
  }

  async download(fileId: string): Promise<Blob> {
    const response = await this.authorizedFetch(`${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}?alt=media`);
    return response.blob();
  }

  /** Multipart simple upload — not resumable. See class doc for scope. */
  async uploadBinaryFile(input: UploadBinaryFileInput): Promise<DriveFileMetadata> {
    const boundary = `adaptix-${crypto.randomUUID()}`;
    const metadataPart = JSON.stringify({ name: input.name, parents: [input.parentFolderId] });
    const contentBuffer = await input.content.arrayBuffer();

    const body = buildMultipartBody(boundary, metadataPart, input.mimeType, contentBuffer);

    const response = await this.authorizedFetch(
      `${DRIVE_UPLOAD_ENDPOINT}?uploadType=multipart&fields=${METADATA_FIELDS}`,
      {
        method: "POST",
        headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
        body,
      },
    );
    return response.json() as Promise<DriveFileMetadata>;
  }

  /** Opens a resumable upload session. Returns the session URL to PUT chunks to. */
  async startResumableUpload(
    input: Omit<UploadBinaryFileInput, "content"> & { totalBytes: number },
  ): Promise<ResumableUploadSession> {
    const response = await this.authorizedFetch(`${DRIVE_UPLOAD_ENDPOINT}?uploadType=resumable`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": input.mimeType,
        "X-Upload-Content-Length": String(input.totalBytes),
      },
      body: JSON.stringify({ name: input.name, parents: [input.parentFolderId] }),
    });
    const uploadUrl = response.headers.get("Location");
    if (!uploadUrl) {
      throw new DriveApiError("INTERNAL_ERROR", "Drive did not return a resumable upload session URL");
    }
    return { uploadUrl, totalBytes: input.totalBytes };
  }

  /**
   * Uploads one chunk. `rangeStart`/`rangeEnd` are inclusive byte offsets
   * into the full file. Returns the created file's metadata once Drive
   * accepts the final chunk, or `null` while more chunks are expected.
   */
  async uploadResumableChunk(
    session: ResumableUploadSession,
    chunk: Uint8Array<ArrayBuffer>,
    rangeStart: number,
    rangeEnd: number,
  ): Promise<DriveFileMetadata | null> {
    const accessToken = await this.oauthManager.getAccessToken(this.slot);
    const response = await fetch(session.uploadUrl, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Range": `bytes ${rangeStart}-${rangeEnd}/${session.totalBytes}`,
      },
      body: new Blob([chunk]),
    });

    // Drive's "more chunks expected" response has no Location header, so
    // the Fetch spec never treats it as a redirect to follow — this reads
    // as a normal 308 response. `opaqueredirect` is handled defensively in
    // case a browser's fetch implementation disagrees.
    if (response.status === 308 || response.type === "opaqueredirect") {
      return null;
    }
    if (response.ok) {
      return response.json() as Promise<DriveFileMetadata>;
    }
    throw await mapResponseError(response);
  }

  /**
   * Asks Drive how much of a resumable session it actually has, without
   * sending any bytes. Used before restarting an interrupted upload so a
   * session that in fact completed (the client just never saw the
   * response) isn't re-uploaded as a duplicate file.
   */
  async queryResumableUploadStatus(session: ResumableUploadSession): Promise<ResumableUploadStatus> {
    const accessToken = await this.oauthManager.getAccessToken(this.slot);
    const response = await fetch(session.uploadUrl, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Range": `bytes */${session.totalBytes}`,
      },
    });

    if (response.status === 404 || response.status === 410) {
      return { state: "expired" };
    }
    if (response.status === 308 || response.type === "opaqueredirect") {
      const range = response.headers.get("Range");
      const bytesReceived = range ? Number(range.split("-")[1]) + 1 : 0;
      return { state: "in_progress", bytesReceived };
    }
    if (response.ok) {
      const file = (await response.json()) as DriveFileMetadata;
      return { state: "complete", file };
    }
    throw await mapResponseError(response);
  }

  /**
   * Verifies the uploaded file against the expected size from the source.
   * Drive does not always return a comparable checksum for every upload
   * path, so per FR-09 this only claims what it actually checked.
   */
  async verify(fileId: string, expectedSizeBytes: number): Promise<boolean> {
    const metadata = await this.getMetadata(fileId);
    if (metadata.size === undefined) return false;
    return Number(metadata.size) === expectedSizeBytes;
  }

  async delete(fileId: string): Promise<void> {
    await this.authorizedFetch(`${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}`, { method: "DELETE" });
  }

  private async authorizedFetch(url: string, init: RequestInit = {}): Promise<Response> {
    const accessToken = await this.oauthManager.getAccessToken(this.slot);
    const response = await fetch(url, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) {
      throw await mapResponseError(response);
    }
    return response;
  }
}

function buildMultipartBody(
  boundary: string,
  metadataJson: string,
  contentMimeType: string,
  content: ArrayBuffer,
): Blob {
  const header = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataJson}\r\n--${boundary}\r\nContent-Type: ${contentMimeType}\r\n\r\n`;
  const footer = `\r\n--${boundary}--`;
  return new Blob([header, content, footer]);
}
