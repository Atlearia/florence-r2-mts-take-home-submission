# Send from Gmail in Florence Ledger

The [offline demo](index.html) stays offline. These steps enable a real Gmail send from the local copy of Ledger. Use only fictional content and a recipient who expects the test. Switching records clears the local Gmail connection and its displayed copies. Circle invitations always stay simulated. Ledger has no connection to the clinical record service.

## Configure Google once

1. Choose a Google Cloud project for testing and [enable the Gmail API](https://developers.google.com/workspace/guides/enable-apis). Use a separate project to avoid combining permissions from other apps.
2. In [Google Auth Platform](https://console.cloud.google.com/auth/overview), complete **Branding** with the app name and support and contact emails. Choose **Audience → External**, keep the project in **Testing**, and add the authorized sender under **Test users**. Follow Google's [consent setup](https://developers.google.com/workspace/guides/configure-oauth-consent).
3. Under **Data Access**, select `openid`, `https://www.googleapis.com/auth/userinfo.email` and `https://www.googleapis.com/auth/gmail.send`. The first two verify the sender. The [Gmail permission](https://developers.google.com/workspace/gmail/api/auth/scopes) allows sending. Florence rejects missing permissions and broader grants.
4. Under **Clients → Create client**, select **Web application**. Add the exact authorized redirect URI `http://127.0.0.1:8765/gmail/callback` and create the [OAuth client](https://developers.google.com/workspace/guides/create-credentials). Keep the client ID and secret in a secure place outside this repository. Never paste credentials into a chat, browser form in Florence or a shell command.

## Start and review

Run from the repository root in a terminal with Python, FastAPI, Uvicorn and HTTPX. These packages are in the project's [requirements](../requirements.txt). If needed, install them into the active virtual environment with `python -m pip install -r requirements.txt`.

```powershell
python -m ledger.gmail_server --configure
```

Enter the client ID and the secret at the terminal prompts. The secret prompt hides input. Alternatively, the command without `--configure` reads `FLORENCE_GOOGLE_CLIENT_ID` and `FLORENCE_GOOGLE_CLIENT_SECRET` from the server process environment. It does not load a file of secrets. Use this launcher on a private device. It disables request logging, listens on loopback and keeps sessions in a single process. Avoid proxies or access logs that capture callback URLs.

1. Open [local Ledger](http://127.0.0.1:8765/). Choose **Tasks → Email → Write email** or **Tasks → Forms**. The sample inbox is a simulation and never reads Gmail.
2. Enter one recipient. Replace any demo address ending in `.example`. Review the draft and choose **Use Gmail**. The separate **Send demo email** button only simulates delivery.
3. Choose **Connect Gmail** and complete Google consent in the new window. Return and choose **Check connection** if the screen hasn't updated. Connection alone sends nothing.
4. Check **From**, **To**, **Subject**, the entire message and any attached document. Go back to make changes. Only **Send via Gmail** submits the reviewed message. View sent email reopens Florence’s copy. **Outlook copy (.eml)** saves a file you can [open in Outlook](https://support.microsoft.com/en-us/outlook/mail/open-eml-msg-and-oft-files-in-new-outlook-and-outlook-on-the-web).

## Recovery and privacy

- If Gmail is unavailable, check the two client settings and exact redirect URI. Missing or expired consent requires sign-in again. The connection lasts up to 30 minutes with no refresh token.
- **Send unconfirmed** means the outcome is unknown. **Check status** only checks the server's existing operation. Check Sent in the correct Gmail account before considering another send. A successful Gmail API response confirms submission and cannot establish delivery or that anyone read the message.
- **Disconnect Gmail** drops the local connection and Gmail copies. **Lock** also clears local drafts and demo copies. Previously downloaded files and messages already handed to Gmail remain outside Florence. Stop the server with Ctrl+C. To remove the Google grant, use your Google account’s third-party connections.
- Consent and send outcomes are held in memory. A restart loses those outcomes. This implementation is for the local fictional Ledger workflow only.

## Test without Google

With Node.js, Chrome and the Python dependencies installed, run from the root. The last command temporarily binds port 8765 to a mock provider. Stop any existing preview on that port first.

```powershell
npm ci --prefix ledger
npm test --prefix ledger
python -m unittest discover -s ledger/tests -p "test_gmail*.py"
python -m ledger.tests.gmail_browser
python resources/verify.py
```
