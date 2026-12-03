import { describe, expect, it } from "vitest";
import { isAllowedSender } from "../src/background/message-router";

describe("isAllowedSender", () => {
  it("allows PICKER_ACCESS_TOKEN_REQUESTED only from the dashboard page", () => {
    expect(
      isAllowedSender("PICKER_ACCESS_TOKEN_REQUESTED", "chrome-extension://abc123/dashboard.html"),
    ).toBe(true);
  });

  it("rejects PICKER_ACCESS_TOKEN_REQUESTED from the popup", () => {
    expect(isAllowedSender("PICKER_ACCESS_TOKEN_REQUESTED", "chrome-extension://abc123/popup.html")).toBe(
      false,
    );
  });

  it("rejects PICKER_ACCESS_TOKEN_REQUESTED from a content script on an arbitrary page", () => {
    expect(isAllowedSender("PICKER_ACCESS_TOKEN_REQUESTED", "https://drive.google.com/drive/my-drive")).toBe(
      false,
    );
  });

  it("rejects PICKER_ACCESS_TOKEN_REQUESTED with no sender URL at all", () => {
    expect(isAllowedSender("PICKER_ACCESS_TOKEN_REQUESTED", undefined)).toBe(false);
  });

  it("does not restrict other message types", () => {
    expect(isAllowedSender("ACCOUNT_STATUS_REQUESTED", undefined)).toBe(true);
    expect(isAllowedSender("COPY_FILE_REQUESTED", "chrome-extension://abc123/popup.html")).toBe(true);
  });
});
