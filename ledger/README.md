# Florence Ledger

[Start Florence](../florence/README.md#start-locally) and open [the mobile web app](http://127.0.0.1:8748/). The phone layout and controls live here. Authenticated records, permissions, recall and optional providers come from the same origin. Use fictional data only. Opening [index.html](index.html) directly runs only the disposable sample flows described below. File mode has no server and loses changes on reload. Local fonts and icons include their [licenses](fonts/).

## Talk to Florence

Choose **Myself** for personal appointments and notes or **Someone else** for pickup, handoff and Circle. Open **My profile** to adjust accessibility or **Sign out**. On wide screens a frame surrounds the phone.

On Home, tap the microphone for on-device English or the keyboard to type a command. Tap the square to stop listening. Try “Book a dentist appointment tomorrow at 3 pm”, “Change time to 4 pm” and “Review appointment”. Check the details before confirming. This adds a fictional calendar entry only. For email try “Draft an email to Elm Centre about my visit”, “Change subject to Visit” and “Review email”. The [control inventory](../documentation/controls.md) explains which actions require manual confirmation.

## Try it

- Open **Accessibility** before choosing a role or from My profile. Choose larger controls, text, reduced motion, editable phrases or switch access. Space starts scanning on the welcome heading. Escape pauses it.
- **Add note** or **Care note** opens a draft. Examples are optional. Tap the date to see Calendar. **More** opens forms, documents, records, email, plans and reminders.
- From a caregiver profile choose **Add a person** to try the adult or guardian permission flow. An approved person appears in **People I care for**. Use **Circle** to preview a handoff for an authorized recipient and **Manage access** to remove access.
- **More → Forms and letters** opens editable forms. Review and download a Word copy, or save the email and attachment for this session. Copies disappear on lock or reload. Downloaded files stay on the device.

## Voice email

Open [Ledger](index.html), select a fictional profile and choose **More → Email → Voice email**. Voice email keeps copies in the current session.

Choose **Start mic** for on-device English. If offered, **Download English** asks the browser to prepare its language pack. Start the mic again when ready. You can also type each command and press Enter.

1. Say “Open compose”, then “To Elm Centre”. Check the address that appears.
2. Say “Subject Bus pass”, then “Message Is the pass ready?” Wait for the field to update between commands.
3. Say “Review email”. For optional local playback in private, say “Read draft” or choose **Read aloud**. Check the wording on screen. Recognition pauses during playback.
4. Say “Change subject to Travel” or edit a field directly to take over. Review again after a change. Say “Cancel” to discard the draft.
5. After checking the review, say “Save copy” as a separate command or choose **Save local copy**.

Browser support for local recognition and local voices varies. The [browser tests](tests/email-actions.cjs) simulate final transcripts, microphone failures and playback callbacks. They check the words passed to synthesis. Actual recognition accuracy and audible output remain unverified.

## Limits

Sam’s own record and the initial permission to care for Kit are fictional fixtures. The other people and all invitation replies are scripted. No real proof of guardianship, identity verification, invitations or proxy grants occur. The demo clock stays at 9:41 am on March 10, 2026. The demo uses keyword search, templates and a few English date and action patterns. They can miss items or suggest the wrong one. Use the source to check. Previous questions search the current record again. Lock and reload clear the session. Downloads remain on the device.

Opening the file directly keeps all sending simulated. The [optional Gmail server](GMAIL.md) enables real sending for the separate manual workflow after Google consent and review. Ledger has no care database, calendar connection or background notification.

## Checks

With Node.js and Chrome installed, run these from the repository root.

```powershell
npm ci --prefix ledger
npm test --prefix ledger
python resources/verify.py
```

The browser checks use fictional inputs and exercise keyboard navigation, review and cancellation, corrected sources, email permissions, calendar copies, lock and narrow layouts. Automated accessibility checks cover selected states. They cannot establish screen reader usability, clinical accuracy or production readiness.
