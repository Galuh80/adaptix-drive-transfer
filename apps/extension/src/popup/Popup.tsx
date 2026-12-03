import { useEffect, useState } from "react";
import type { AdaptixMessage, AdaptixResponse } from "../shared/messages";
import type { AccountProfile, AccountSlot } from "../services/auth/types";

type SlotState = {
  profile: AccountProfile | null;
  pending: boolean;
  error: string | null;
};

const EMPTY_SLOT: SlotState = { profile: null, pending: false, error: null };

function sendMessage(message: AdaptixMessage): Promise<AdaptixResponse> {
  return chrome.runtime.sendMessage(message);
}

export function Popup() {
  const [slots, setSlots] = useState<Record<AccountSlot, SlotState>>({
    source: EMPTY_SLOT,
    destination: EMPTY_SLOT,
  });

  useEffect(() => {
    sendMessage({ v: 1, type: "ACCOUNT_STATUS_REQUESTED" }).then((response) => {
      if (response.ok && response.type === "ACCOUNT_STATUS") {
        setSlots({
          source: { profile: response.profiles.source, pending: false, error: null },
          destination: { profile: response.profiles.destination, pending: false, error: null },
        });
      }
    });
  }, []);

  async function connect(slot: AccountSlot) {
    setSlots((prev) => ({ ...prev, [slot]: { ...prev[slot], pending: true, error: null } }));
    const response = await sendMessage({ v: 1, type: "ACCOUNT_CONNECT_REQUESTED", slot });
    setSlots((prev) => ({
      ...prev,
      [slot]:
        response.ok && response.type === "ACCOUNT_CONNECTED"
          ? { profile: response.profile, pending: false, error: null }
          : { ...prev[slot], pending: false, error: response.ok ? null : response.message },
    }));
  }

  async function disconnect(slot: AccountSlot) {
    setSlots((prev) => ({ ...prev, [slot]: { ...prev[slot], pending: true, error: null } }));
    await sendMessage({ v: 1, type: "ACCOUNT_DISCONNECT_REQUESTED", slot });
    setSlots((prev) => ({ ...prev, [slot]: { profile: null, pending: false, error: null } }));
  }

  return (
    <main style={{ padding: 16, width: 280, fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 16, margin: "0 0 12px" }}>Adaptix Drive Transfer</h1>
      <AccountSlotRow label="Source" slot="source" state={slots.source} onConnect={connect} onDisconnect={disconnect} />
      <AccountSlotRow
        label="Destination"
        slot="destination"
        state={slots.destination}
        onConnect={connect}
        onDisconnect={disconnect}
      />
      <button onClick={() => chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") })}>
        Open dashboard
      </button>
    </main>
  );
}

function AccountSlotRow({
  label,
  slot,
  state,
  onConnect,
  onDisconnect,
}: {
  label: string;
  slot: AccountSlot;
  state: SlotState;
  onConnect: (slot: AccountSlot) => void;
  onDisconnect: (slot: AccountSlot) => void;
}) {
  return (
    <section style={{ marginBottom: 12, fontSize: 13 }}>
      <div style={{ fontWeight: 600 }}>{label}</div>
      {state.profile ? (
        <>
          <div style={{ color: "#333" }}>{state.profile.email ?? state.profile.subject}</div>
          <button disabled={state.pending} onClick={() => onDisconnect(slot)}>
            Disconnect
          </button>
        </>
      ) : (
        <button disabled={state.pending} onClick={() => onConnect(slot)}>
          {state.pending ? "Connecting…" : "Connect Google account"}
        </button>
      )}
      {state.error && <div style={{ color: "#b00020", marginTop: 4 }}>{state.error}</div>}
    </section>
  );
}
