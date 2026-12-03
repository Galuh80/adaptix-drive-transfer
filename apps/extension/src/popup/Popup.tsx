import { ExternalLink } from "lucide-react";
import { Button } from "../components/ui/button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "../components/ui/card";

/**
 * Deliberately minimal: account connection and the transfer UI live in
 * the dashboard tab (see `Accounts.tsx`), not here. Chrome's `action`
 * popup auto-closes the instant it loses focus — which happens the
 * moment an OAuth sign-in tab or the Google Picker opens — so the popup
 * can't reliably host either flow. See README/SETUP.md.
 */
export function Popup() {
  return (
    <main className="w-72 p-3">
      <Card>
        <CardHeader>
          <CardTitle>Adaptix Drive Transfer</CardTitle>
          <CardDescription>Copy or move files between two Google Drive accounts.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            className="w-full"
            onClick={() => chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") })}
          >
            Open dashboard
            <ExternalLink className="h-4 w-4" />
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
