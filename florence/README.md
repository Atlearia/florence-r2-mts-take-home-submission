# Florence care workspace

Florence serves the [mobile interface](../ledger/index.html) at every width. See the [controls](../documentation/controls.md) and [architecture](../documentation/architecture.md#connected-care-workspace). Use fictional details only.

## Start locally

For a phone walkthrough with fictional notes, tasks and simulated email, use the [developer fixtures](../documentation/controls.md#developer-fixtures). The demo and the personal workspace below use the same mobile layout. A wider browser centers the phone view.

To set up an independent machine, install Python 3.12 and the pinned dependencies in a virtual environment. For example, with uv installed, run the following from the repository root.

```powershell
uv venv --python 3.12 .local/runtime
uv pip install --python .local/runtime/Scripts/python.exe -r requirements.txt pytest ruff
```

Start the local workspace from the repository root in PowerShell.

```powershell
$env:FLORENCE_DEMO = "0"
$env:FLORENCE_STORAGE = "sqlite"
& .local/runtime/Scripts/python.exe -m uvicorn app:app --host 127.0.0.1 --port 8748 --no-proxy-headers --no-access-log --log-level warning
```

Open [Florence](http://127.0.0.1:8748/). On a fresh installation, select **Create account**. Returning users can choose **Log in**. Tap **Care recipients** to see the people in your care and select a name to expand their tools.

**Create account** asks who you care for and saves that layout for future logins. Use a fictional first name, a new username and a password of at least 12 characters. There is no password recovery. New local accounts have separate records and cannot use the owner's cloud services.

Reloading the main app returns you to the login form. Loading a fresh page also ends the previous session in tabs sharing the cookie. To update notes without logging out, use **Refresh record** in Notes.

- Choose **Notes → Add note**. Questions written here remain part of your note. Under **Note details**, choose the category, event time and handoff pin. Review and confirm. Reopen a note to correct it or inspect its history.
- Use **Notes → Handoff** for flagged records. In **Home → Type → Open conversation** or the Home command bar, try “Show me documents for one of my care recipients”, “Open my calendar”, “Add a note, Packed a blue bag” or “What helped during the fire drill?” Choose a profile when prompted. You can search PDF titles and numbers, open a cited source and ask a follow-up. Search options apply to notes only. To end the session, use **My profile → Sign out**.
- With OpenAI enabled, Astra receives each typed or spoken conversation turn, including familiar commands and follow-ups during review. It receives current controls, tool descriptions, permitted profile names, note coverage, search filters, visible input labels and requirements, PDF titles and field labels, appointment availability and up to six recent server-verified exchanges. It may answer directly or request one available tool. Start Talk or type directly in a connected tool. Florence can enter several draft fields in one request. Check the changed values before confirming. After an action, a second model request uses the outcome and new screen to answer without repeating the action. This can add time and cost. Record questions use checked sources. Model prose is neither a verified record nor a save receipt. The microphone stop control acts immediately. **Dictate** transcribes directly into the draft. New chat and profile changes clear conversation context. Local commands and note lookup remain available without cloud access.
- During Talk, cloud voice speaks signed conversational replies directly. Florence prepares at most one additional clip while the current one plays. Stop cancels both. Local navigation recordings cover fixed prompts only. Recognition, conversation, ranking and synthesis may incur provider charges. Florence no longer searches the wording for names, numbers or action phrases. The model can repeat sensitive details or make mistakes. Use a private setting for Talk.
- Choose **What needs my attention?** in either view to check for priorities across the selected profile’s available notes. Opening Handoff alone does not call AI. For eligible accounts with OpenAI configured, a briefing sends bounded excerpts, event times and entry times to Astra Healthcare, including unpinned routine notes. Ranking can incur charges for up to eight requests. Review [test results and limits](../documentation/priorities.md) before trying it with fictional notes.
- Tap the microphone on Home, allow microphone access and say “Open my calendar.” Pause for the reply, then say “Go into email” or “Show my notes.” Say “Stop listening” to finish. When configured and authorized, ElevenLabs processes voice automatically, OpenAI handles conversation, tool requests and ranking, and LiveKit delivers playback. Usage can incur charges. Without cloud voice the prepared local app uses Whisper. **My profile → Voice settings** controls spoken prompts. **Voice and playback** adjusts voice, pace, delivery and routine quote playback.
- Choose **Calendar → Add appointment** and check the care recipient before entering details. Switching people clears a draft. The local workspace saves confirmed appointments for that person. Reminders use the exercise clock.
- Choose **Email → Write email**. Check the recipient, subject and message on review. With a configured sender you can send and reopen outgoing copies. Otherwise download an unsent draft for your email app. Incoming mail is unavailable.
- Circle, ride requests and practice documents remain in memory. Confirmed care notes and approved admin PDF revisions persist in the local database. Simulated contacts cannot grant access.

### Try a live PDF edit

1. This walkthrough requires a separately provisioned local owner account. A fresh checkout has no owner credentials. Log in as `admin` on that installation. Under **All Documents**, choose a recipient folder. **Templates** holds [hospital-issued blanks](../resources/hospital_forms/catalog.json) and **Other documents** holds unassigned [fictional records](../test%20data/README.md).
2. Choose **Odel Fennick → Paediatric Clinic Services Referral Form**. The viewer offers **Download PDF** and **Edit**. Odel’s local copy starts with a fictional October 15 appointment.
3. Tap **Edit**, select an outlined field or use the field menu, then tap **Review changes**. For a voice exercise, start the Home microphone and say "Edit Odel's student care plan", "Change the date" and "October sixteenth". Check the person and the proposed change before saying "Yeah". Say "Cancel" to revise it or "Download PDF" after saving. The microphone stays active until you stop it, leave the app or the session ends.
4. **Revision** reopens earlier copies. **Download PDF** exports the selected revision. Hospital practice copies have a fictional-data warning and interactive administrative fields. Hospital submission and signing are unavailable. The five sample layouts export as searchable fixed pages. Downloads remain on the device after sign-out.

On another local machine, initialize the admin workspace before adding the optional hospital catalog. After installing the pinned dependencies, run these commands at the repository root. The script checks published files against the inspected versions and stops if the hospital changes a PDF.

```powershell
python resources/hospital_forms/download.py
& .local/runtime/Scripts/python.exe -c "from florence.db import Store, ROOT; from florence import forms; s=Store(local=ROOT/'.local/florence/workspace.sqlite',personal=True); print(forms.install_hospitals(s)); s.close()"
```

Each child has two independent hospital copies and one matching sample. The Home library keeps the original blank files. Work only with fictional information.

The local store is `.local/florence/workspace.sqlite`. It starts empty and persists across restarts. It is unencrypted and does not sync with Supabase. Use only a trusted computer. Keep the server on loopback without proxying or port forwarding. Omit provider keys for fully offline use.

If `.local/florence/workspace.admin.scrypt` is present, the admin username also accepts the configured alternate password with the same access. Keep the file private. Remove it to disable that password, then lock any open sessions. The original owner password continues to work with the admin username.

## Local voice setup

For optional offline speech on Windows, install the speech dependencies in the app environment and fetch the verified model.

```powershell
uv pip install --python .local/runtime/Scripts/python.exe numpy==2.4.4 onnxruntime==1.27.0 faster-whisper==1.2.1 av==19.1.0 ctranslate2==4.9.3
& .local/runtime/Scripts/python.exe -m voice_intake.transcribe --fetch
```

For optional NVIDIA acceleration on Windows, install `uv pip install --python .local/runtime/Scripts/python.exe nvidia-cublas-cu12==12.9.1.4`. The local server loads the model at startup. Machines without the optional GPU library use the CPU.

Start Florence on 8748 after installing the model. With authorization for ElevenLabs charges and the owner's local login, run `.local/runtime/Scripts/python.exe -m florence.local_voice --prepare-paid-cues` once. This uses the running server to synthesize and verify fixed phrases. Only generic clips and their checksums go in `.local/florence/navigation`. Refresh the page to pick them up. Without the model, Florence tries the browser's local English pack. Without prepared clips, enable live voice for spoken prompts.

Run `.local/runtime/Scripts/python.exe tests/local_browser.py acoustic` to test a synthetic Windows voice through Chrome capture, local recognition, navigation and playback. The test uses a disposable login and no external services.

## Practice login

[Practice](http://127.0.0.1:8748/practice/) uses the same mobile page with its own local SQLite store and cookie. Cloud providers are disabled. To initialize a new practice file, run `.local/runtime/Scripts/python.exe -m florence.practice setup` before starting the local server. Setup refuses to overwrite an existing file. Use fictional details only. Choose a strong, unique practice passphrase.

## Developer fixtures only

The following exercises require a separate development server with `FLORENCE_DEMO=1`, `FLORENCE_STORAGE=sqlite` and port `8746`. It uses `.local/florence/dev.sqlite` with simulated roles and may expose configured providers to local callers. Keep it off in the ordinary workspace.

1. As Lead caregiver, open **Home → Type → Open conversation**. Ask “What helped Kit settle during the fire drill?” Open **Source** and inspect the highlighted passage.
2. Check the first profile has the folded blue map. Verify the second Kit’s wooden train separately with the synthetic record tests.
3. On Orchard 01 ask “Is there a sesame allergy on file?” Inspect both sources. Ask “Was Kit coughing on the evening of March 6?” The morning entry cannot answer it.
4. Set **Search options → As recorded through** to March 2, 2026 at 18:00 UTC, converted to local time. Compare the library visit with and without this cutoff.
5. Choose **My profile → Sign out** to return to the demo entrance. Check that the Visitor sees only authorized routine records.

### Ask a question

Tap **Talk to Florence** on Home or in Ask Florence. Try “All right. Anything new?” When Florence asks for a topic, say “The fire drill.” Stop the microphone and type “Who wrote that?” in Ask Florence. Try “Any updates?” and “The same one” to check again. Use **View source** to inspect a match. When Florence asks for a date, try “March the sixth, 2026.” A partial request may lead to a suggested tool. Say yes to open it, or keep talking. Select a profile by saying its name or list position. Dictation is available in the note editor.

The latest 32 exchanges stay in memory while you use the same profile. You can pause the microphone, switch between speech and typing and leave Ask and come back. Choose **New chat** to start over. Changing the search filters, saving or refreshing the record, changing profiles, locking, signing out or reloading the page also clears the conversation. If the sources change elsewhere, Florence hides earlier excerpts when it rechecks the record.

Ask “Who am I caring for?” to see the authorized care recipient roster without changing profiles. Ask “What context do you know?” or “What do you have access to?” to see the selected person, permitted note counts, saved document and appointment availability, and missing external connections. These inventory answers work offline. General explanations and brainstorming use the conversation model; care-history questions retrieve checked passages. The roster and private details appear on screen. During Talk the model can introduce the results aloud. Ask “What happened yesterday?” and edit the date in place. A missing answer leaves the question open. Note review keeps specific cautions, one question at a time and the exact draft. **Listen** plays a neutral voice sample. Synthesis may cost credits.

## Optional services

**Outgoing email** is disabled by default. A provisioned local owner can use authenticated SMTP over TLS on port 465. The server reads `FLORENCE_SMTP_HOST`, `FLORENCE_SMTP_USER`, `FLORENCE_SMTP_PASSWORD` and `FLORENCE_SMTP_FROM` from its private environment at startup. Keep secrets outside the repository. The sender name comes from the owner profile. The app has no inbox permission. **Sent** means the SMTP server accepted the message. If submission is unconfirmed, **Check status** reads the stored outcome without retrying delivery. Verify with the provider before creating a new message. Use fictional records and a test mailbox only.

Store development settings only in the ignored root `.env` or the process environment. Never paste credentials into logs, source files or a browser prompt. Rotate any exposed credentials before wider use.

| Service | Configuration and behavior |
| --- | --- |
| Supabase | Runtime reads `NEXT_PUBLIC_SUPABASE_URL` and `FLORENCE_DB_PASSWORD`. The optional `FLORENCE_DB_HOST` defaults to the Canada Central session pooler in [db.py](db.py). Confirm the host for a new project. Hosted sign-in also uses `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. |
| OpenAI | `OPENAI_API_KEY` enables general conversation, tool selection and ranking for permitted accounts. Search sends the question and bounded candidate excerpts for ranking. Sol handles shorter lists, Astra longer ones and the healthcare configuration health records. Embeddings can suggest related routine sources after an abstention. Exact recall works with all providers disabled. |
| ElevenLabs | `ELEVEN_API_KEY` and `ELEVENLABS_VOICE_ID` enable **Voice settings**. The configured default here is Sarah. Alice and Bella require matching stock voices on the account. Change pace and delivery, then choose **Listen**. Choose Dictate and Finish in the note editor. Typing interrupts capture. Review the result before submitting. |
| LiveKit | `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` enable automatic room delivery of generated audio. The browser is a listener. Dictation uses the ElevenLabs transcription endpoint through the server. |

Voice requests can incur fees. Routine quote playback requires a separate opt-in. Try the fire drill question and **Listen to this excerpt**. Short, single, current routine passages with allowed wording may be spoken. Scribe transcribes the synthesized clip before release and the server compares the words. Health, unresolved and historical passages stay visual. This check can miss pronunciation and transcription mistakes. No physical microphone, enrolled voice or assessment by a human listener is part of the automated checks.

### Provisioning a fresh Supabase project

Only on an authorized, empty development project, configure the URL, host and setup-only `SUPABASE_DB_PASSWORD`. Run `python -m florence.setup --install-synthetic` using the environment above. This adds the private `florence_v1` schema, fixtures and restricted `florence_runtime` login. It writes its generated runtime password to the ignored file. Existing installations are left unchanged. This installer is not a migration system. Keep the owner password out of the runtime environment when hosting. No service-role API key is required.

[app.py](../app.py) is the Vercel entry point. Hosting has not been tested. Vercel disables simulated roles, ignores the local secret file and needs server-side configuration. Hosted sign-in requires a Supabase Auth identity and explicit grants for its UUID in the private permissions table. Multiple profiles require an explicit choice. The fixtures do not create external accounts. Hosted authentication has only been exercised with a stub identity provider. Before a public pilot, test sign-in and revocation end to end, enforce provider budgets and abuse controls, review logging, retention, backups and recovery, and validate the privacy terms of each data flow.

## Verification

Run from the repository root. The Python suite uses synthetic records, temporary local stores and mocked providers. It checks same-name subjects, changes of authorization, missing evidence, contradictions, date cutoffs, prompt-like note text and retry safety. The PDF tests compare fields on all 50 fictional originals and regenerated copies. The Chrome tests use the sibling project’s Playwright installation and a local Chrome browser.

```powershell
python resources/verify.py
& .local/runtime/Scripts/python.exe -m pytest tests -q -p no:cacheprovider
& .local/runtime/Scripts/ruff.exe check --no-cache florence tests app.py
npm ci --prefix ledger
node tests/voice.cjs
node tests/form_commands.mjs
node --test tests/intent.mjs tests/followup.mjs tests/screen_actions.mjs tests/pdf_actions.mjs
& .local/runtime/Scripts/python.exe tests/local_browser.py conversation
& .local/runtime/Scripts/python.exe tests/local_browser.py assistant
& .local/runtime/Scripts/python.exe tests/local_browser.py forms
& .local/runtime/Scripts/python.exe tests/local_browser.py handsfree
& .local/runtime/Scripts/python.exe tests/local_browser.py dialogue
& .local/runtime/Scripts/python.exe tests/local_browser.py control_access
& .local/runtime/Scripts/python.exe tests/local_browser.py interface
& .local/runtime/Scripts/python.exe tests/local_browser.py mobile
& .local/runtime/Scripts/python.exe tests/local_browser.py resident
& .local/runtime/Scripts/python.exe tests/local_browser.py connected
& .local/runtime/Scripts/python.exe tests/local_browser.py switch
```

The browser runner uses disposable SQLite stores and mocked services. It checks review and confirmation, profile selection, sign-out, evidence, interruption, dictation and small screens. Set `$env:FLORENCE_TEST_HOSPITAL_FORMS = "1"` to include the locally downloaded hospital PDFs in the forms and acoustic suites. The PDF tests also exercise all mapped hospital fields when those files are present. See the [local intake tests](../voice_intake/README.md) for separate acoustic checks.

On a prepared Windows machine with the local speech model and verified prompts, run this optional check with synthesized audio through Chrome’s simulated microphone.

```powershell
$env:FLORENCE_TEST_PDF_VOICE = "1"
& .local/runtime/Scripts/python.exe tests/local_browser.py acoustic
Remove-Item Env:FLORENCE_TEST_PDF_VOICE
```

### Testing conversation with paid models

For an interactive end-to-end check with the configured Astra, ElevenLabs and LiveKit services, run `& .local/runtime/Scripts/python.exe tests/live_session.py --live --port 8763`, then open `http://127.0.0.1:8763/`. It creates a disposable fictional workspace. Start Talk, enter synthetic speech in the test panel and press **Speak into virtual microphone**. Windows stock synthesis supplies the waveform through a real MediaStream. Recognition, model responses, output synthesis and playback remain real. The trace distinguishes microphone recognition from any output transcription. This incurs provider charges. Synthetic traces go to ignored `.local/florence/live-check.jsonl`. No provider credentials are printed. Do not enter real records into this test.

In a later fictional exercise, a spoken translation and a follow-up repeated wording that previously looked like a file action. No document changed. Florence navigated to Calendar and then selected the control mentioned in its last reply. Its first answer invented a Location field. With field context the next run identified Appointment, Date and Time as required.

Across ten spoken requests in that run, the nine completed clips used exactly the model text sent for synthesis. The caregiver interrupted the remaining story. The conversation continued with the solution to its first riddle and a Spanish translation. Other turns covered missing notes, a creative detour mid-form, the last person on a roster, and opening their only PDF by reference. No outgoing audio was transcribed. This was a browser test using synthetic speech, with no physical microphone or pronunciation assessment.

In the December 13 screen and voice check, Florence continued an arithmetic scenario on the list of people, opened a referral from a spoken name variant, and started a browser download. A second run showed the saved field and added a suggested sentence to the proposed change. The model also followed a typed story with a spoken answer. One invented title failed the old audio check. After removing that step, the same title played aloud. An ordinary answer containing “my phone is on the kitchen counter” exposed a separate false match for a phone number. The corrected version completed the sentence, a two-tip reply, the roster introduction, the referral cue after “Zoe” and an explanation of the PDF controls.

In a fresh session the model told a story about a scarf. The browser finished two audio clips lasting 26.28 and 15.22 seconds. The next spoken question relied on the story’s thirty scarves, and the model worked out ninety dollars at three dollars each. A roster question then displayed the three fictional profiles. The trace showed three microphone transcriptions, three Astra calls, four completed clips and no output transcription. The [live harness](../tests/live_session.py) uses a virtual microphone. Playback events establish completion in the browser. They cannot establish acoustic quality on a phone.

In the December 13 live check, “Zoya, pull up the document” initially led to a repeating picker, including after a new-topic request. After the changes, spoken “Zoe, pull up the document” opened Zoya Elmwell’s Specialist referral, and conversation continued from that PDF. “Do you remember who I am looking after?” returned Zoya, Odel and Temi. A fox story and “Make that story funnier” retained the subject. After “What do her care notes say?” prompted for a person, “Never mind. Why is the sky blue?” produced an answer and completed 11.61 seconds of real playback. An eighty-word story completed 30.68 seconds of playback. “Actually, I meant Temi. Open her document” was recognized as “Tammy”; the model still resolved Temi and the final retest opened her Student care plan. A subsequent arithmetic question from that PDF answered “Four” and completed playback. These are observed examples, not estimated accuracy. The test uses synthesized input, not a physical microphone; human listening and pronunciation remain unverified.

The commands below use fictional records in disposable stores. Each `--live` run incurs OpenAI charges. Omit that flag to exercise the offline paths. The conversation suite injects final recognition events. The speech suite also needs Windows speech synthesis, the local Whisper model and verified local prompts. It sends the synthetic waveform only to the loopback server. Playback events can confirm an interruption but cannot establish pronunciation or human comprehension.

On December 13, 2026, the first Sol run passed 12 of 16 requests. The misses were three unnecessary profile prompts and a shift briefing. After revisions, the full rerun passed 19 of 19 with a median of 1.20 seconds per routing request. All 17 recall scenarios passed. Fourteen used Sol, Astra or Astra Healthcare and three stopped at local checks.

Before general Astra conversation was added, the browser passed 28 turns with paid models enabled. These included asking for updates, resuming a subject by voice, confirming a return to an earlier question, declining a topic and responding “I don’t know.” Florence asked before checking a care note overview. The audio suite passed ten turns with five completed Sol requests and one Astra Healthcare request. The opener “All right. Anything new?” stayed together after adjusting the pause threshold. These runs used synthetic inputs and excluded ElevenLabs and LiveKit. They do not estimate success rates for other speakers or questions.

```powershell
& .local/runtime/Scripts/python.exe tests/live_understand.py --live
& .local/runtime/Scripts/python.exe tests/live_recall.py --live
& .local/runtime/Scripts/python.exe tests/local_browser.py conversation --live
& .local/runtime/Scripts/python.exe tests/local_browser.py speech_realism --live
```

### Database policy checks

On the installed fictional Supabase project, run the [database policy checks](../tests/supabase_synthetic.py) explicitly. These use the restricted runtime login. They select synthetic identifiers and counts, verify that the database filters rows even without application filters, and roll back every test insert.

```powershell
& .local/runtime/Scripts/python.exe -m pytest tests/supabase_synthetic.py -q --tb=short -p no:cacheprovider
```

## Limits and integration points

- A current snapshot is scanned on each search. Large deployments will need measured paging and indexing. Related suggestions use up to 28 distinct eligible routine notes chosen by word overlap and recency. They cannot establish completeness.
- Event and conflict detection use English rules and can miss a qualifier. Handoff priority comes from explicit pins and review flags. Source text may itself be incorrect. Florence cannot certify clinical safety or guarantee perfect recall.
- Hosted workspaces use preconfigured children and grants. There is no hosted self-service enrollment, complete retention workflow or clinical deployment approval.
- The workspace shares [voice_intake.extract](../voice_intake/extract.py) for review prompts. [createVoice](web/voice.js) accepts request, onText and onStatus callbacks. The [server adapter](voice.py) accepts bounded turns through `/api/voice`. The [action registry](web/actions.js) routes final commands into [the shared coordinator](web/coordinator.js). Retrieved text cannot issue commands. Saving and sending require a separate confirmation of the displayed review. The voice controls accept explicit final commands in a signed-in session. Anyone within microphone range could speak, so use a private space and stop listening when finished.
