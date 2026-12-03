# Adaptix Drive Transfer — Privacy Policy (Draft)

**Status:** Draft prepared for Chrome Web Store submission. This is not
reviewed by a lawyer. Before publishing, have it checked against your
jurisdiction's requirements and Google's current Chrome Web Store
[User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)
and [Limited Use policy](https://developer.chrome.com/docs/webstore/program-policies/limited-use/),
since those policies change independently of this document.

_Last updated: [fill in before publishing]_

## What this extension does

Adaptix Drive Transfer copies or moves files between two Google Drive
accounts that you connect yourself ("Source" and "Destination"). It runs
entirely in your browser. There is no Adaptix server, and no file content
or account data is ever sent to any server operated by the developer of
this extension.

## What data this extension accesses

| Data | Source | Purpose | Where it goes |
|---|---|---|---|
| Google account identity (a stable account identifier and, if you grant it, your email address) | Google's `userinfo` endpoint, after you authorize | Show which account is connected to each slot; prevent connecting the same account to both slots | Stored locally in your browser (`chrome.storage.local`); never transmitted anywhere else |
| OAuth access token | Google's OAuth consent flow | Authorize API calls to Google Drive on your behalf | Held only in memory for the current browser session (`chrome.storage.session`); never transmitted to the developer; never persisted to disk |
| Content and metadata of files you explicitly select | Google Drive API, for files you pick through Google Picker (or create through this extension) | Copy/move the file to the Destination account | Flows directly between your browser and Google's servers; not sent to the developer |
| Transfer job records (file names, IDs, byte counts, status) | Generated locally while a transfer runs | Show progress and let you recover an interrupted transfer | Stored locally in your browser (IndexedDB); never transmitted anywhere |

## What this extension does **not** do

- It does not operate a backend server. No data this extension handles is
  ever sent to infrastructure operated by the developer.
- It does not access Google Drive files you have not explicitly selected
  through Google Picker (this extension requests the narrow `drive.file`
  OAuth scope, which only grants access file-by-file as you pick them).
- It does not read your Gmail, contacts, calendar, or any other Google
  product's data.
- It does not sell or share your data with third parties. There is no
  analytics or tracking SDK in this extension.
- It does not use your data for any purpose other than performing the
  transfer you requested.

## Permissions this extension requests, and why

| Permission | Why |
|---|---|
| `storage` | Store account connection state and transfer job records locally in your browser. |
| `identity` | Run Google's OAuth sign-in flow (`chrome.identity.launchWebAuthFlow`). |
| Host access to `www.googleapis.com` | Call the Google Drive API and Google's user-identity endpoint. |
| Host access to `oauth2.googleapis.com` | Revoke an OAuth token when you disconnect an account. |

## Data retention and deletion

- Account connection state and transfer job records are stored only in
  your local browser profile. Uninstalling the extension, or clearing the
  extension's storage via Chrome's settings, removes this data.
- Disconnecting an account ("Disconnect" in the popup) revokes that
  account's access token with Google and removes its locally stored
  profile and token immediately.
- This extension never has a copy of your data to delete from a server,
  because it never had a server-side copy in the first place.

## Changes to this policy

If this policy changes, the updated version will be published at this
same location, with the "Last updated" date revised.

## Contact

[Fill in a contact email or support URL before publishing — Chrome Web
Store listings require one.]
