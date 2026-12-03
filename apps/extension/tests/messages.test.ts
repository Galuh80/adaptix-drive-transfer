import { describe, expect, it } from "vitest";
import { parseAdaptixMessage } from "../src/shared/messages";

describe("parseAdaptixMessage", () => {
  it("accepts a well-formed status request", () => {
    expect(parseAdaptixMessage({ v: 1, type: "ACCOUNT_STATUS_REQUESTED" })).toEqual({
      v: 1,
      type: "ACCOUNT_STATUS_REQUESTED",
    });
  });

  it("accepts a connect request with a valid slot", () => {
    expect(parseAdaptixMessage({ v: 1, type: "ACCOUNT_CONNECT_REQUESTED", slot: "source" })).toEqual({
      v: 1,
      type: "ACCOUNT_CONNECT_REQUESTED",
      slot: "source",
    });
  });

  it("rejects an unknown message type instead of passing it through", () => {
    expect(parseAdaptixMessage({ v: 1, type: "DELETE_EVERYTHING" })).toBeNull();
  });

  it("rejects a mismatched schema version", () => {
    expect(parseAdaptixMessage({ v: 2, type: "ACCOUNT_STATUS_REQUESTED" })).toBeNull();
  });

  it("rejects an invalid account slot", () => {
    expect(
      parseAdaptixMessage({ v: 1, type: "ACCOUNT_CONNECT_REQUESTED", slot: "attacker-controlled" }),
    ).toBeNull();
  });

  it("accepts a well-formed transfer request", () => {
    expect(
      parseAdaptixMessage({
        v: 1,
        type: "TRANSFER_REQUESTED",
        operation: "copy",
        sourceFileIds: ["file-123", "file-456"],
        destinationFolderId: "folder-456",
      }),
    ).toEqual({
      v: 1,
      type: "TRANSFER_REQUESTED",
      operation: "copy",
      sourceFileIds: ["file-123", "file-456"],
      destinationFolderId: "folder-456",
    });
  });

  it("accepts move as a valid operation", () => {
    expect(
      parseAdaptixMessage({
        v: 1,
        type: "TRANSFER_REQUESTED",
        operation: "move",
        sourceFileIds: ["file-123"],
        destinationFolderId: "folder-456",
      }),
    ).not.toBeNull();
  });

  it("rejects an invalid operation", () => {
    expect(
      parseAdaptixMessage({
        v: 1,
        type: "TRANSFER_REQUESTED",
        operation: "delete",
        sourceFileIds: ["file-123"],
        destinationFolderId: "folder-456",
      }),
    ).toBeNull();
  });

  it("rejects an empty source file list", () => {
    expect(
      parseAdaptixMessage({
        v: 1,
        type: "TRANSFER_REQUESTED",
        operation: "copy",
        sourceFileIds: [],
        destinationFolderId: "folder-456",
      }),
    ).toBeNull();
  });

  it("rejects a source file list over the per-transfer limit", () => {
    expect(
      parseAdaptixMessage({
        v: 1,
        type: "TRANSFER_REQUESTED",
        operation: "copy",
        sourceFileIds: Array.from({ length: 21 }, (_, i) => `file-${i}`),
        destinationFolderId: "folder-456",
      }),
    ).toBeNull();
  });

  it("rejects a transfer request with an invalid file ID in the list", () => {
    expect(
      parseAdaptixMessage({
        v: 1,
        type: "TRANSFER_REQUESTED",
        operation: "copy",
        sourceFileIds: ["file-123", ""],
        destinationFolderId: "folder-456",
      }),
    ).toBeNull();
  });

  it("rejects a transfer request with an empty destination folder ID", () => {
    expect(
      parseAdaptixMessage({
        v: 1,
        type: "TRANSFER_REQUESTED",
        operation: "copy",
        sourceFileIds: ["file-123"],
        destinationFolderId: "",
      }),
    ).toBeNull();
  });

  it("accepts a well-formed picker token request", () => {
    expect(parseAdaptixMessage({ v: 1, type: "PICKER_ACCESS_TOKEN_REQUESTED", slot: "destination" })).toEqual({
      v: 1,
      type: "PICKER_ACCESS_TOKEN_REQUESTED",
      slot: "destination",
    });
  });

  it("rejects a picker token request with an invalid slot", () => {
    expect(
      parseAdaptixMessage({ v: 1, type: "PICKER_ACCESS_TOKEN_REQUESTED", slot: "attacker-controlled" }),
    ).toBeNull();
  });

  it("rejects non-object input", () => {
    expect(parseAdaptixMessage("not a message")).toBeNull();
    expect(parseAdaptixMessage(null)).toBeNull();
    expect(parseAdaptixMessage(undefined)).toBeNull();
  });
});
