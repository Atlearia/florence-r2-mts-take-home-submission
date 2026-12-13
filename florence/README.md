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
- Use **Notes → Handoff** for flagged records. In **Notes → Ask Florence** or the Home command bar, try “Show me documents for one of my care recipients”, “Open my calendar”, “Add a note, Packed a blue bag” or “What helped during the fire drill?” Choose a profile when prompted. You can search PDF titles and numbers, open a cited source and ask a follow-up. Search options apply to notes only. To end the session, use **My profile → Sign out**.
- Familiar commands resolve locally. With OpenAI configured for an eligible account, unfamiliar requests can send the request, available tool descriptions and previous tool name to Sol before note lookup. Routing and evidence ranking can incur separate charges. A provider failure leaves local note search available. The planner cannot save, send or approve.
- Choose **What needs my attention?** in either view to check for priorities across the selected profile’s available notes. Opening Handoff alone does not call AI. For eligible accounts with OpenAI configured, a briefing sends bounded excerpts, event times and entry times to Astra Healthcare, including unpinned routine notes. Ranking can incur charges for up to eight requests. Review [test results and limits](../documentation/priorities.md) before trying it with fictional notes.
- Tap the microphone on Home, allow microphone access and say “Open my calendar.” Pause for the reply, then say “Go into email” or “Show my notes.” Say “Stop listening” to finish. When configured and authorized, ElevenLabs processes voice automatically, OpenAI handles unclear commands and ranks candidate excerpts, and LiveKit delivers playback. Usage can incur charges. Without cloud voice the prepared local app uses Whisper. **My profile → Voice settings** controls spoken prompts. **Voice and playback** adjusts voice, pace, delivery and routine quote playback.
- **Calendar** holds appointments and reminders. **Email** opens messages and **Write email**. Under **My profile → More tools**, find personal details, documents, activity and the caregiver Circle.
- Calendar, mail, Circle, ride requests and practice documents remain in memory. Confirmed care notes and approved admin PDF revisions persist in the local database. Simulated contacts cannot grant access.

### Try a live PDF edit

1. This walkthrough requires a separately provisioned local owner account. A fresh checkout has no owner credentials. Log in as `admin` on that installation. Under **All Documents**, **Hospital** lists 50 [hospital-issued blanks](../resources/hospital_forms/catalog.json) and **Samples** lists the [fictional records](../test%20data/README.md). “Open hospital form 1” selects North York General’s paediatric referral. “Open form 1” selects the office visit sample.
2. Choose **Care recipients → Odel Fennick → PDF forms**. Open the **Paediatric Clinic Services Referral Form** and say or type “Change the appointment date to October 16.” Odel’s local copy starts with a fictional October 15 appointment. To try the school plan, choose the sample and say “Change the bus date to October 16.”
3. Spoken and typed commands open **Ink on paper** directly. For manual edits, select an outlined field or use the field menu, then tap **Review changes**. Check the person, changed value and **Full wording**. **Cancel** returns to editing. **Approve** saves the reviewed copy. The optional chime and stamp follow confirmation of the write.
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

1. As Lead caregiver, open **Notes → Ask Florence**. Ask “What helped Kit settle during the fire drill?” Open **Source** and inspect the highlighted passage.
2. Check the first profile has the folded blue map. Verify the second Kit’s wooden train separately with the synthetic record tests.
3. On Orchard 01 ask “Is there a sesame allergy on file?” Inspect both sources. Ask “Was Kit coughing on the evening of March 6?” The morning entry cannot answer it.
4. Set **Search options → As recorded through** to March 2, 2026 at 18:00 UTC, converted to local time. Compare the library visit with and without this cutoff.
5. Choose **My profile → Sign out** to return to the demo entrance. Check that the Visitor sees only authorized routine records.

### Ask a question

Ask “What do you have access to?” to see which notes Florence can search for the selected profile. Ask “What happened yesterday?” and edit the date in place. A missing answer leaves the question open. Note review keeps specific cautions, one question at a time and the exact draft. **Listen** plays a neutral voice sample. Both synthesis and the separate transcription check may cost credits.

## Optional services

Store development settings only in the ignored root `.env` or the process environment. Never paste credentials into logs, source files or a browser prompt. Rotate any exposed credentials before wider use.

| Service | Configuration and behavior |
| --- | --- |
| Supabase | Runtime reads `NEXT_PUBLIC_SUPABASE_URL` and `FLORENCE_DB_PASSWORD`. The optional `FLORENCE_DB_HOST` defaults to the Canada Central session pooler in [db.py](db.py). Confirm the host for a new project. Hosted sign-in also uses `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. |
| OpenAI | `OPENAI_API_KEY` enables automatic routing and ranking for permitted accounts. Search sends the question and bounded candidate excerpts for ranking. Sol handles shorter lists, Astra longer ones and the healthcare configuration health records. Embeddings can suggest related routine sources after an abstention. Exact recall works with all providers disabled. |
| ElevenLabs | `ELEVEN_API_KEY` and `ELEVENLABS_VOICE_ID` enable **Voice settings**. The configured default here is Sarah. Alice and Bella require matching stock voices on the account. Change pace and delivery, then choose **Listen**. Choose Dictate and Finish to fill the question or note. Typing interrupts capture. Review the result before submitting. |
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
node --test tests/intent.mjs
& .local/runtime/Scripts/python.exe tests/local_browser.py assistant
& .local/runtime/Scripts/python.exe tests/local_browser.py forms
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

On the installed fictional Supabase project, run the [database policy checks](../tests/supabase_synthetic.py) explicitly. These use the restricted runtime login. They select synthetic identifiers and counts, verify that the database filters rows even without application filters, and roll back every test insert.

```powershell
& .local/runtime/Scripts/python.exe -m pytest tests/supabase_synthetic.py -q --tb=short -p no:cacheprovider
```

## Limits and integration points

- A current snapshot is scanned on each search. Large deployments will need measured paging and indexing. Related suggestions use up to 28 distinct eligible routine notes chosen by word overlap and recency. They cannot establish completeness.
- Event and conflict detection use English rules and can miss a qualifier. Handoff priority comes from explicit pins and review flags. Source text may itself be incorrect. Florence cannot certify clinical safety or guarantee perfect recall.
- Hosted workspaces use preconfigured children and grants. There is no hosted self-service enrollment, complete retention workflow or clinical deployment approval.
- The workspace shares [voice_intake.extract](../voice_intake/extract.py) for review prompts. [createVoice](web/voice.js) accepts request, onText and onStatus callbacks. The [server adapter](voice.py) accepts bounded turns through `/api/voice`. The [action registry](web/actions.js) routes final commands into [the shared coordinator](web/coordinator.js). Retrieved text cannot issue commands. Saving and sending require manual confirmation.
