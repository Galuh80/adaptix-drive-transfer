import { describe, expect, it } from "vitest";
import { mapResponseError } from "../src/services/google-drive/errors";

function fakeResponse(status: number, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), { status });
}

describe("mapResponseError", () => {
  it("maps 401 to AUTH_EXPIRED", async () => {
    expect((await mapResponseError(fakeResponse(401))).code).toBe("AUTH_EXPIRED");
  });

  it("maps 403 with storageQuotaExceeded reason to QUOTA_EXCEEDED", async () => {
    const response = fakeResponse(403, { error: { errors: [{ reason: "storageQuotaExceeded" }] } });
    expect((await mapResponseError(response)).code).toBe("QUOTA_EXCEEDED");
  });

  it("maps a plain 403 to DESTINATION_NOT_WRITABLE", async () => {
    expect((await mapResponseError(fakeResponse(403))).code).toBe("DESTINATION_NOT_WRITABLE");
  });

  it("maps 404 to SOURCE_NOT_FOUND", async () => {
    expect((await mapResponseError(fakeResponse(404))).code).toBe("SOURCE_NOT_FOUND");
  });

  it("maps 429 to RATE_LIMITED", async () => {
    expect((await mapResponseError(fakeResponse(429))).code).toBe("RATE_LIMITED");
  });

  it("maps 5xx to NETWORK_ERROR", async () => {
    expect((await mapResponseError(fakeResponse(503))).code).toBe("NETWORK_ERROR");
  });

  it("falls back to INTERNAL_ERROR for unmapped statuses", async () => {
    expect((await mapResponseError(fakeResponse(418))).code).toBe("INTERNAL_ERROR");
  });
});
