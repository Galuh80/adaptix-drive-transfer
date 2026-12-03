import { useEffect, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import type { AccountProfile, AccountSlot } from "../services/auth/types";
import type { AdaptixMessage, AdaptixResponse } from "../shared/messages";
import { Button } from "../components/ui/button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "../components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../components/ui/dialog";

type SlotState = {
  profile: AccountProfile | null;
  pending: boolean;
  error: string | null;
};

const EMPTY_SLOT: SlotState = { profile: null, pending: false, error: null };
const SLOT_LABEL: Record<AccountSlot, string> = { source: "Source", destination: "Destination" };

function sendMessage(message: AdaptixMessage): Promise<AdaptixResponse> {
  return chrome.runtime.sendMessage(message);
}

/**
 * Account connection UI lives in the dashboard tab, not the popup. Chrome
 * auto-closes `action` popups the instant they lose focus — which is
 * exactly what happens when `chrome.identity.launchWebAuthFlow` opens its
 * sign-in tab. There is no API to prevent that, so the popup is the wrong
 * place to run OAuth; the dashboard, a normal tab, isn't affected.
 */
export function Accounts() {
  const [slots, setSlots] = useState<Record<AccountSlot, SlotState>>({
    source: EMPTY_SLOT,
    destination: EMPTY_SLOT,
  });
  const [justConnected, setJustConnected] = useState<{ slot: AccountSlot; profile: AccountProfile } | null>(null);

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
    if (response.ok && response.type === "ACCOUNT_CONNECTED") {
      setSlots((prev) => ({ ...prev, [slot]: { profile: response.profile, pending: false, error: null } }));
      setJustConnected({ slot, profile: response.profile });
    } else {
      setSlots((prev) => ({
        ...prev,
        [slot]: { ...prev[slot], pending: false, error: response.ok ? null : response.message },
      }));
    }
  }

  async function disconnect(slot: AccountSlot) {
    setSlots((prev) => ({ ...prev, [slot]: { ...prev[slot], pending: true, error: null } }));
    await sendMessage({ v: 1, type: "ACCOUNT_DISCONNECT_REQUESTED", slot });
    setSlots((prev) => ({ ...prev, [slot]: { profile: null, pending: false, error: null } }));
  }

  return (
    <section>
      <div className="grid gap-4 sm:grid-cols-2">
        {(["source", "destination"] as const).map((slot) => (
          <AccountCard key={slot} slot={slot} state={slots[slot]} onConnect={connect} onDisconnect={disconnect} />
        ))}
      </div>

      <Dialog open={justConnected !== null} onOpenChange={(open) => !open && setJustConnected(null)}>
        <DialogContent>
          <DialogHeader>
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-green-100">
              <CheckCircle2 className="h-6 w-6 text-green-600" />
            </div>
            <DialogTitle className="text-center">
              {justConnected && `${SLOT_LABEL[justConnected.slot]} connected`}
            </DialogTitle>
            <DialogDescription className="text-center">
              {justConnected?.profile.email ?? justConnected?.profile.subject}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button className="w-full" onClick={() => setJustConnected(null)}>
              Continue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function AccountCard({
  slot,
  state,
  onConnect,
  onDisconnect,
}: {
  slot: AccountSlot;
  state: SlotState;
  onConnect: (slot: AccountSlot) => void;
  onDisconnect: (slot: AccountSlot) => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{SLOT_LABEL[slot]}</CardTitle>
        <CardDescription>
          {state.profile ? state.profile.email ?? state.profile.subject : "Not connected"}
        </CardDescription>
      </CardHeader>
      {state.error && (
        <CardContent className="pt-0">
          <p className="text-xs text-destructive">{state.error}</p>
        </CardContent>
      )}
      <CardFooter>
        {state.profile ? (
          <Button variant="outline" size="sm" disabled={state.pending} onClick={() => onDisconnect(slot)}>
            {state.pending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Disconnect"}
          </Button>
        ) : (
          <Button size="sm" disabled={state.pending} onClick={() => onConnect(slot)}>
            {state.pending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Connect Google account"}
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
