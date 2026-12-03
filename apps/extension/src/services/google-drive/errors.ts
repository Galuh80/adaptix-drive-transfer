/**
 * Error codes per TECHNICAL_SPEC.md §9. Only the subset reachable from the
 * Drive API client lives here; Move-specific and engine-internal codes are
 * added where those flows are implemented.
 */
export type DriveErrorCode =
  | "AUTH_EXPIRED"
  | "SOURCE_NOT_FOUND"
  | "SOURCE_NOT_DOWNLOADABLE"
  | "DESTINATION_NOT_WRITABLE"
  | "QUOTA_EXCEEDED"
  | "RATE_LIMITED"
  | "NETWORK_ERROR"
  | "EXPORT_UNSUPPORTED"
  | "VERIFICATION_FAILED"
  | "INTERNAL_ERROR";

export class DriveApiError extends Error {
  constructor(
    public readonly code: DriveErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DriveApiError";
  }
}

/** Maps a failed Drive API HTTP response to a typed, user-safe error. */
export async function mapResponseError(response: Response): Promise<DriveApiError> {
  switch (response.status) {
    case 401:
      return new DriveApiError("AUTH_EXPIRED", "Google account authorization expired; reconnect required.");
    case 403: {
      const reason = await readErrorReason(response);
      if (reason === "storageQuotaExceeded") {
        return new DriveApiError("QUOTA_EXCEEDED", "Destination Google account has run out of storage.");
      }
      return new DriveApiError("DESTINATION_NOT_WRITABLE", "Access denied by Google Drive (insufficient permission).");
    }
    case 404:
      return new DriveApiError("SOURCE_NOT_FOUND", "The requested Drive file was not found or is not accessible.");
    case 429:
      return new DriveApiError("RATE_LIMITED", "Google Drive API rate limit exceeded; retry later.");
    default:
      if (response.status >= 500) {
        return new DriveApiError("NETWORK_ERROR", `Google Drive API returned a server error (${response.status}).`);
      }
      return new DriveApiError("INTERNAL_ERROR", `Unexpected Google Drive API response (${response.status}).`);
  }
}

async function readErrorReason(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.clone().json()) as { error?: { errors?: { reason?: string }[] } };
    return body.error?.errors?.[0]?.reason;
  } catch {
    return undefined;
  }
}
