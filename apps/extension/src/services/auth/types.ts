export type AccountSlot = "source" | "destination";

export interface AccountProfile {
  slot: AccountSlot;
  provider: "google-drive";
  /** Verified Google `sub` claim — the stable identity key, not `email`. */
  subject: string;
  email?: string;
  displayName?: string;
  connectedAt: number;
}

export class AccountMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccountMismatchError";
  }
}

/**
 * Architectural interface from ARCHITECTURE.md §5 / TECHNICAL_SPEC.md §4.2.
 * Implementations must keep Source and Destination tokens isolated and
 * never let a caller read a raw token for the wrong slot.
 */
export interface OAuthManager {
  connect(slot: AccountSlot): Promise<AccountProfile>;
  getAccessToken(slot: AccountSlot): Promise<string>;
  disconnect(slot: AccountSlot): Promise<void>;
  getProfile(slot: AccountSlot): Promise<AccountProfile | null>;
}
