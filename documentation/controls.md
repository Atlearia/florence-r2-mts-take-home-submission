# Florence controls, version 1

[Decision log](README.md) · [System architecture](architecture.md) · [Server catalog](../florence/capabilities.py) · [Coordinator](../florence/web/coordinator.js)

## Mobile preview

Open [Ledger](../ledger/index.html) and select a role. Use the Home microphone for on-device recognition or the keyboard icon to type a command. Tap the square to stop listening. Try “Book a dentist appointment tomorrow at 3 pm”, then “Review appointment”. The [mobile adapter](../ledger/mobile.js) populates an editable calendar draft on the fictional clock. More opens secondary tools. Circle, invitations and handoffs are available only to caregivers. The file preview uses only in-memory data. Start the server for persistent notes and optional voice services.

## Using Florence

Open [Florence](http://127.0.0.1:8748/) after [starting the server](../florence/README.md#start-locally). Use fictional data only. Log in with your username and password. Tap **Care recipients** at the bottom and choose a name to see that person’s tools. **Home** returns to your workspace. Reloading the page signs you out. Use **Notes → Refresh record** to update the list while signed in. Start a conversation on Home with the microphone or keyboard icon. Voice can continue when Florence opens a screen. Tap the square to stop. Use **My profile → Sign out** to end the session.

- Try “Open calendar”, “Go into email”, “Draft an email to my doctor” and “Review email”. Check the address and its source. These are simulations. Calendar and email changes are session-only.
- Open **Notes → Ask Florence** or type a record question. Inspect **Source**. Try **Notes → Add note → Note details → Next shift**, review and confirm. The server stores accepted notes and corrections. Check **Notes → Handoff** afterward.
- Configured services run automatically for authorized accounts. ElevenLabs handles voice, OpenAI can route unclear commands and rank note excerpts, and LiveKit can deliver verified speech. Charges may apply. Without cloud voice the microphone uses local recognition when available. **My profile → Voice settings** controls spoken prompts, delivery and routine quote playback. Excerpts stay private by default.
- Run the [synthetic browser checks](../florence/README.md#verification) for small-screen layout, permissions, revision history, evidence and interruption. These use temporary records. Physical sound and real provider performance remain unverified.

## Developer fixtures

To start an isolated fixture server without provider keys, use a free loopback port.

```powershell
& .local/runtime/Scripts/python.exe -c "from florence.server import create_app; import uvicorn; uvicorn.run(create_app(config={'FLORENCE_STORAGE':'sqlite'},demo=True),host='127.0.0.1',port=8746,proxy_headers=False,access_log=False)"
```

## Coverage by screen family

The list groups detail, edit, review, empty and recovery variants with their parent. Voice and typed commands share the same reversible operations. Final confirmations, exports and access changes stay manual. A simulation changes only the fictional Ledger session.

| Surface | Navigation and inspection | Actions available from Talk to Florence | Manual controls and limits |
| --- | --- | --- | --- |
| Sign-in and My profile | Home greets the caregiver | Open an authorized care record by hand | Use My profile to sign out |
| Handoff, records, filters, Ask, results and sources | Handoff, records, search, ask, source and revision history | Filter records, ask for cited evidence, inspect a unique source, request permitted playback | Category, cutoff, ambiguous source and refresh by hand |
| Note editor, correction, review, persistence and recovery | Start note, open correction on a current source | Dictate, append, replace text, review, return to editing | Check event time, pin, category, commit and check an uncertain save by hand |
| Voice settings, dictation and playback | Open settings when configured | Listen, stop, interrupt, ask for a checked excerpt | Choose pace, delivery and private playback preferences. One-shot Dictate stays available |
| Ledger welcome, supports, account, care list, access requests, invites, revoke, lock | Display and accessibility settings from active Ledger | Use supported speech or typing after profile choice | Onboarding, settings changes, scanning, role, grants and simulated responses by hand. Simulated grants cannot authorize record access |
| Home, records, plans, shortcuts, examples, search and question results | Today, Record, Tasks, shortcuts, filter and ask | Open a draft, type or dictate, review | Standalone Record and questions use Ledger's local search. Connected record questions use the workspace. Examples are optional in the note editor |
| Notes, revisions, personal details, documents, samples and activity | List notes and documents, select a numbered private note or document, inspect profile and activity | Open a selected note or details for editing, change supported fields and review | Import sample, browse old versions, save or discard by hand |
| Calendar, appointment, review, calendar copy, follow-ups and completed items | Open calendar, follow-ups and a numbered current item | Start/edit an appointment, set title, ISO date and 24-hour time, prepare a reminder, plan an eligible selected task and review | Verify timing, reminder choice, save, complete, reopen and copy by hand. Calendar sync and notifications are simulated |
| Pickup, history, ride, circle, handoff recipients, preview and receipt | Open pickup, history, ride and circle | Start a pickup edit and review the draft | Recipient selection, handoff contents, transport request, sharing and receipts are manual simulations |
| Forms, school, intake, support, letter, field editor, review, filed copies | Open forms and start an applicable template | Select supported fields, dictate proposed wording and request review | Apply, undo, discard, stale recovery, download, attachments and submission by hand |
| Email, inbox, thread, editor and review | Open Email, numbered enabled message, active circle contact or doctor | Resolve a recipient, draft or reply, change fields, append, review and return to editing | Inbox access is manual. The older Voice email exercise simulates delivery separately. No connected workspace send goes outside the demo |
| Gmail authorization, review, result, copies and disconnect | Separate [loopback setup](../ledger/GMAIL.md) for Kit | Prepare and revise in Ledger before entering Gmail | Authenticated sender, exact message review and Send via Gmail by hand. No inbox read. Provider and delivery untested outside mocks |

The demo maps sample activities only to the authorized lead on Orchard 01. Other profiles use their own record scope. Opening the HTML file directly starts the isolated offline study. Always use the server for persistence or provider features.

## Adapter contract and redesign checklist

1. Define a stable operation ID and narrow description in [catalog](../florence/capabilities.py). Scope it by server-side authorization and relevant focus. Keep commit, grant, export, send and account operations outside the proposal set. Use the same catalog for `/api/controls` and `/api/navigate`.
2. Register the ID with [the coordinator](../florence/web/coordinator.js) and map it to the existing application handler in the [workspace adapter](../florence/web/connected.js) or [Ledger adapter](../ledger/control.js). Local literal commands use the [shared parser](../ledger/resident.js). Keep DOM field bindings, rendering, focus and highlights within the UI adapter. Never turn a transcript or model output into an executable selector.
3. Return `{version:1,surface,screen,revision,focus}` from the adapter snapshot. Change the local revision on selection, draft or view replacement. Keep the exact selected item inside the adapter. Send only validated item kind, draft kind, stage and missing field. The server supplies an authorized profile ordinal, purpose and edit flag. No name, email, body, child identifier, screen text, history or record excerpt is needed for routing. The submitted utterance can itself contain sensitive text.
4. The coordinator takes `current`, `snapshot`, `authorize(signal,focus)`, `navigate(body,signal)` and `execute(surface,{type,value},signal)`. Check current scope and revision before execution. Abort on takeover and dispose the coordinator on a scope change. The authorization response has version 1, model choices in `actions` and local-only operations in `local`. A model may propose one ID. Only Ask can reuse its original question. The adapter validates current eligibility again and returns visible feedback. Incompatible changes require coordinated version and test updates.
5. Run `node tests/control_contract.mjs` and `& .local/runtime/Scripts/python.exe -m pytest tests/test_control_contract.py tests/test_navigation_context.py -q`. Cover denied scope, stale selection, cancellation, malformed provider output, ambiguous commands and zero implicit writes. Recheck the inventory above.
6. After UI changes rerun `& .local/runtime/Scripts/python.exe tests/local_browser.py resident` and the same command with `interface`, then `node tests/voice.cjs`, `npm test --prefix ledger`, `& .local/runtime/Scripts/python.exe -m ledger.tests.gmail_browser` and `python resources/verify.py`. The Gmail mock acquires port 8765 itself.
7. Use phone widths for UI acceptance. At 320 and 390 CSS pixels, check that Stop and manual input remain reachable with the keyboard open. Check reduced motion, focus after navigation, evidence, interruption and exact draft review on the redesigned screens. Keep any locator updates in the UI smoke tests. Physical sound, real devices, live provider intent quality and production authorization require separate evaluation.
