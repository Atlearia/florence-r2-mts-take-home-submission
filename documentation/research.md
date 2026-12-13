# Research & Development

[Features and interface](README.md#features-and-interface) · [System architecture](architecture.md)

## Research notes

### How much should Florence say?

**User studies.** In a 72-person comparison, short replies felt more efficient, particularly for commands. Preferences varied by task. Participants preferred fuller confirmation for some timers [[54]](#ref-54). Interviews with 14 blind adults uncovered problems with both extraneous feedback and missing information [[55]](#ref-55). Neither study establishes the best default for tired caregivers.

**Accessibility.** WCAG 2.2 covers keyboard operation, redundant entry and accessible status messages [[10]](#ref-10). W3C’s supplemental cognitive guidance recommends simple words, fewer unnecessary steps and time to respond [[9]](#ref-9), especially §§ 3.6.3 and 4.7.4. Neither specifies a universal reply length. Short output should still allow slow input.

**Industry practice.** Google’s design guide recommends one question per turn and stopping after the question [[56]](#ref-56). Apple separates Siri’s speaking rate, response channel and pause time [[57]](#ref-57). Florence keeps reply length separate from pace and consent. A short status can help with a routine task, while a conflict still needs a warning and both sources.

**Open question.** Test the concise replies with disabled caregivers using fictional tasks. Measure completion, retries, missed warnings and perceived effort. Check whether participants can distinguish a draft, an unconfirmed save and a saved note without looking at the screen.

## References

<a name="ref-1"></a>[1] American Speech-Language-Hearing Association, “Augmentative and Alternative Communication (AAC),” *Practice Portal*, sec. “Selection Techniques.” Accessed: Dec. 13, 2026. [Online]. Available: [ASHA Practice Portal](https://www.asha.org/practice-portal/professional-issues/augmentative-and-alternative-communication/).

<a name="ref-2"></a>[2] H. H. Koester and R. C. Simpson, “[Effectiveness and usability of Scanning Wizard software: A tool for enhancing switch scanning](https://pmc.ncbi.nlm.nih.gov/articles/PMC5967995/),” *Disabil. Rehabil. Assist. Technol.*, vol. 14, no. 2, pp. 161–171, Feb. 2019, doi: [10.1080/17483107.2017.1406998](https://doi.org/10.1080/17483107.2017.1406998).

<a name="ref-3"></a>[3] University of New Mexico, “Template for Clinical SOAP Note Format,” School of Medicine. Accessed: Dec. 13, 2026. [Online]. Available: [Clinical note outline](https://hsc.unm.edu/medicine/departments/family-community/_media/docs/patemplateclinsoapnote.pdf).

<a name="ref-4"></a>[4] Alberta Health Services, “Connect Care Referral,” form 21396, rev. Sep. 2019. Accessed: Dec. 13, 2026. [Online]. Available: [Referral form](https://www.albertahealthservices.ca/frm-21396.pdf).

<a name="ref-5"></a>[5] Agency for Healthcare Research and Quality, “RED Discharge Preparation Workbook,” in *Re-Engineered Discharge (RED) Toolkit*, tool 3, Mar. 2013, reviewed Mar. 2025. Accessed: Dec. 13, 2026. [Online]. Available: [Discharge workbook](https://www.ahrq.gov/patient-safety/settings/hospital/red/toolkit/dischargeprep.html).

<a name="ref-6"></a>[6] U.S. Health Care Financing Administration, “Plan of Treatment for Outpatient Rehabilitation,” form HCFA-700, Nov. 1991. Accessed: Dec. 13, 2026. [Online]. Available: [Archived form, PDF p. 514](https://www.cms.gov/regulations-and-guidance/guidance/transmittals/downloads/r3pim.pdf#page=514).

<a name="ref-7"></a>[7] Centers for Medicare & Medicaid Services, “Complying with Outpatient Rehabilitation Therapy Documentation Requirements,” MLN905365, pp. 3–4, Sep. 2025. Accessed: Dec. 13, 2026. [Online]. Available: [Written plan of care](https://www.cms.gov/files/document/mln905365-complying-outpatient-rehabilitation-therapy-documentation-requirements.pdf#page=4).

<a name="ref-8"></a>[8] Toronto Catholic District School Board, “General Student Plan of Care for Other Medical Conditions,” in *Protocols for Prevalent Medical Conditions*, app. H, Sep. 2018. Accessed: Dec. 13, 2026. [Online]. Available: [School plan, PDF p. 76](https://assets.tcdsb.org/TCDSB/2234970/SM17-Related-Prevalent-Medical-Conditions.pdf#page=76).

<a name="ref-9"></a>[9] World Wide Web Consortium, “Making Content Usable for People with Cognitive and Learning Disabilities,” W3C Working Group Note, secs. 4.3.1, 4.3.2, 4.3.4, 4.4.1, 4.4.5, 4.6.2 and 4.8.7, Apr. 29, 2021. Accessed: Dec. 13, 2026. [Online]. Available: [Navigation, clear words, short critical paths and reminders](https://www.w3.org/TR/coga-usable/).

<a name="ref-10"></a>[10] World Wide Web Consortium, “Web Content Accessibility Guidelines (WCAG) 2.2,” W3C Recommendation, success criteria 1.4.10, 2.1.1, 2.2.2, 2.3.3, 2.5.5, 2.5.6, 3.3.6, 3.3.7 and 4.1.3, Dec. 12, 2024. Accessed: Dec. 13, 2026. [Online]. Available: [WCAG 2.2](https://www.w3.org/TR/WCAG22/).

<a name="ref-11"></a>[11] Apple, “Improved Speech Recognition for People Who Stutter,” *Apple Machine Learning Research*, May 18, 2023. Accessed: Dec. 13, 2026. [Online]. Available: [Survey and endpointing study](https://machinelearning.apple.com/research/speech-recognition).

<a name="ref-12"></a>[12] OpenAI, “Voice activity detection (VAD),” *Realtime API*, sec. “Semantic VAD.” Accessed: Dec. 13, 2026. [Online]. Available: [Turn detection](https://developers.openai.com/api/docs/guides/realtime-vad).

<a name="ref-13"></a>[13] Silero Team, “Silero VAD v6.3,” GitHub, Nov. 23, 2026. Accessed: Dec. 13, 2026. [Online]. Available: [Release v6.3](https://github.com/snakers4/silero-vad/releases/tag/v6.3).

<a name="ref-14"></a>[14] Pipecat, “Smart Turn v3,” Hugging Face, rev. f766f81. Accessed: Dec. 13, 2026. [Online]. Available: [Acoustic turn model](https://huggingface.co/pipecat-ai/smart-turn-v3/tree/f766f81d3cfdf7737ac64aad813d91bbfd56bf93).

<a name="ref-15"></a>[15] SYSTRAN, “faster-whisper-small.en,” Hugging Face, rev. d1d751a. Accessed: Dec. 13, 2026. [Online]. Available: [English Whisper conversion](https://huggingface.co/Systran/faster-whisper-small.en/tree/d1d751a5f8271d482d14ca55d9e2deeebbae577f).

<a name="ref-16"></a>[16] OpenAI, “Model Card: Whisper,” GitHub, sec. “Performance and Limitations.” Accessed: Dec. 13, 2026. [Online]. Available: [Whisper model card](https://github.com/openai/whisper/blob/main/model-card.md).

<!-- References 17 and 18 retired. Preserve the existing linked citation numbers. -->

<a name="ref-19"></a>[19] Google, “LangExtract,” GitHub. Accessed: Dec. 13, 2026. [Online]. Available: [Extraction with source grounding](https://github.com/google/langextract).

<a name="ref-20"></a>[20] RapidFuzz contributors, “Damerau Levenshtein,” *RapidFuzz Documentation*. Accessed: Dec. 13, 2026. [Online]. Available: [Edit distance](https://rapidfuzz.github.io/RapidFuzz/Usage/distance/DamerauLevenshtein.html).

<a name="ref-21"></a>[21] Chrono contributors, “Chrono,” GitHub, sec. “Parsed Results and Components.” Accessed: Dec. 13, 2026. [Online]. Available: [Explicit and implied fields](https://github.com/wanasit/chrono#parsed-results-and-components).

<a name="ref-22"></a>[22] Dateparser contributors, “Settings,” *Dateparser documentation*, sec. “Handling Incomplete Dates.” Accessed: Dec. 13, 2026. [Online]. Available: [Date defaults](https://dateparser.readthedocs.io/en/stable/settings.html#handling-incomplete-dates).

<a name="ref-23"></a>[23] Microsoft, “Make your Word documents accessible to people with disabilities,” Microsoft Support, sec. “Use built-in title, subtitle, and heading styles”. Accessed: Dec. 13, 2026. [Online]. Available: [Word document accessibility](https://support.microsoft.com/en-us/accessibility/word/make-your-word-documents-accessible-to-people-with-disabilities).

<a name="ref-24"></a>[24] Microsoft, “Open .eml, .msg, and .oft files in new Outlook and Outlook on the web,” Microsoft Support. Accessed: Dec. 13, 2026. [Online]. Available: [Opening email files](https://support.microsoft.com/en-us/outlook/mail/open-eml-msg-and-oft-files-in-new-outlook-and-outlook-on-the-web).

<a name="ref-25"></a>[25] Google, “Choose Gmail API scopes,” Google for Developers, Sep. 10, 2026. Accessed: Dec. 13, 2026. [Online]. Available: [Gmail send permission](https://developers.google.com/workspace/gmail/api/auth/scopes).

<a name="ref-26"></a>[26] Google, “Using OAuth 2.0 for Web Server Applications,” Google for Developers, Dec. 10, 2026. Accessed: Dec. 13, 2026. [Online]. Available: [Web server authorization](https://developers.google.com/identity/protocols/oauth2/web-server).

<a name="ref-27"></a>[27] Google, “OpenID Connect,” Google for Developers, Nov. 19, 2026. Accessed: Dec. 13, 2026. [Online]. Available: [Verifying account identity](https://developers.google.com/identity/openid-connect/openid-connect).

<a name="ref-28"></a>[28] Google, “Method: users.messages.send,” Google for Developers, Apr. 15, 2026. Accessed: Dec. 13, 2026. [Online]. Available: [Gmail message submission](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send).

<a name="ref-29"></a>[29] OWASP Foundation, “File Upload Cheat Sheet,” OWASP Cheat Sheet Series, secs. “File Content Validation” and “Upload and Download Limits”. Accessed: Dec. 13, 2026. [Online]. Available: [File upload controls](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html#file-content-validation).

<a name="ref-30"></a>[30] Vercel, “Deploy a FastAPI app on Vercel.” Accessed: Dec. 13, 2026. [Online]. Available: [FastAPI deployment](https://vercel.com/docs/frameworks/backend/fastapi).

<a name="ref-31"></a>[31] Supabase, “Row Level Security.” Updated Dec. 7, 2026. Accessed: Dec. 13, 2026. [Online]. Available: [Database policies](https://supabase.com/docs/guides/database/postgres/row-level-security).

<a name="ref-32"></a>[32] PostgreSQL Global Development Group, “Row Security Policies.” PostgreSQL 19, sec. 5.10. Accessed: Dec. 13, 2026. [Online]. Available: [PostgreSQL policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).

<a name="ref-33"></a>[33] Supabase, “Postgres SSL Enforcement.” Accessed: Dec. 13, 2026. [Online]. Available: [Certificate verification](https://supabase.com/docs/guides/platform/ssl-enforcement).

<a name="ref-34"></a>[34] Supabase, “Python: Sign in a user.” Accessed: Dec. 13, 2026. [Online]. Available: [Password sign-in](https://supabase.com/docs/reference/python/auth-signinwithpassword).

<a name="ref-35"></a>[35] HL7 International, “Provenance.” FHIR R4, v4.0.1. Accessed: Dec. 13, 2026. [Online]. Available: [Provenance and version history](https://hl7.org/fhir/R4/provenance.html).

<a name="ref-36"></a>[36] OWASP Foundation, “RAG Security Cheat Sheet.” Accessed: Dec. 13, 2026. [Online]. Available: [Retrieval security](https://cheatsheetseries.owasp.org/cheatsheets/RAG_Security_Cheat_Sheet.html).

<a name="ref-37"></a>[37] OpenAI, “Structured model outputs.” Accessed: Dec. 13, 2026. [Online]. Available: [Structured responses](https://developers.openai.com/api/docs/guides/structured-outputs).

<a name="ref-38"></a>[38] OpenAI, “Vector embeddings.” Accessed: Dec. 13, 2026. [Online]. Available: [Embeddings](https://developers.openai.com/api/docs/guides/embeddings).

<a name="ref-39"></a>[39] OpenAI, “Healthcare model configurations in the OpenAI API.” Accessed: Dec. 13, 2026. [Online]. Available: [Healthcare configurations](https://help.openai.com/en/articles/20001656-healthcare-model-configurations-in-the-openai-api).

<a name="ref-40"></a>[40] ElevenLabs, “Create transcript.” Accessed: Dec. 13, 2026. [Online]. Available: [Transcription](https://elevenlabs.io/docs/api-reference/speech-to-text/convert).

<a name="ref-41"></a>[41] ElevenLabs, “Create speech.” Accessed: Dec. 13, 2026. [Online]. Available: [Synthesis](https://elevenlabs.io/docs/api-reference/text-to-speech/convert).

<a name="ref-42"></a>[42] LiveKit, “Access tokens & grants.” Accessed: Dec. 13, 2026. [Online]. Available: [Room permissions](https://docs.livekit.io/frontends/reference/tokens-grants/).

<a name="ref-43"></a>[43] LiveKit, “Data packets.” Accessed: Dec. 13, 2026. [Online]. Available: [Packet transport](https://docs.livekit.io/transport/data/packets/).

<a name="ref-44"></a>[44] LiveKit, “Room service API.” Accessed: Dec. 13, 2026. [Online]. Available: [Room lifecycle](https://docs.livekit.io/reference/other/roomservice-api/).

<a name="ref-45"></a>[45] MDN contributors, “SpeechRecognition: processLocally property,” *MDN Web Docs*, Nov. 6, 2026. Accessed: Dec. 13, 2026. [Online]. Available: [On-device recognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/processLocally).

<a name="ref-46"></a>[46] MDN contributors, “SpeechRecognition: available() static method,” *MDN Web Docs*, Nov. 16, 2026. Accessed: Dec. 13, 2026. [Online]. Available: [Language pack availability and installation](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/available_static).

<a name="ref-47"></a>[47] MDN contributors, “SpeechSynthesisVoice: localService property,” *MDN Web Docs*, May 27, 2025. Accessed: Dec. 13, 2026. [Online]. Available: [Local voice services](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisVoice/localService).

<a name="ref-48"></a>[48] Epic Systems Corp., “How do I request or provide proxy access to another person’s MyChart account?” *MyChart*. Accessed: Dec. 13, 2026. [Online]. Available: [Invitation and account switching](https://www.mychart.org/l/en-us/help/proxy/).

<a name="ref-49"></a>[49] Johns Hopkins Medicine, “MyChart for Parents and Caregivers,” *Johns Hopkins MyChart*. Accessed: Dec. 13, 2026. [Online]. Available: [Proxy requests by age and authority](https://www.hopkinsmedicine.org/patient-care/mychart/proxy-access).

<a name="ref-50"></a>[50] U.S. Department of Health and Human Services, Office for Civil Rights, “Personal Representatives,” sec. “Parents and Unemancipated Minors,” reviewed Dec. 9, 2026. Accessed: Dec. 13, 2026. [Online]. Available: [Authority, applicable law and exceptions](https://www.hhs.gov/hipaa/for-professionals/privacy/guidance/personal-representatives/index.html).

<a name="ref-51"></a>[51] Henry Ford Health, “MyChart Frequently Asked Questions,” sec. “Proxy Access.” Accessed: Dec. 13, 2026. [Online]. Available: [Invitation acceptance and revocation](https://www.henryford.com/visitors/patient-portals/mychart/faq).

<a name="ref-52"></a>[52] Apple, “Use Live Speech on your iPhone, iPad, Mac, or Apple Watch,” *Apple Support*, Dec. 14, 2023. Accessed: Dec. 13, 2026. [Online]. Available: [Favorite phrases](https://support.apple.com/en-ph/105018).

<a name="ref-53"></a>[53] AsTeRICS, “Input Options,” *AsTeRICS Grid User Manual*, sec. “Sequential Input.” Accessed: Dec. 13, 2026. [Online]. Available: [Timed selection with a single input](https://www.asterics.eu/manuals/asterics-grid/09_input-options.html).

<a name="ref-54"></a>[54] G. Haas, M. Rietzler, M. Jones, and E. Rukzio, “[Keep it Short: A Comparison of Voice Assistants’ Response Behavior](https://www.uni-ulm.de/fileadmin/website_uni_ulm/iui.inst.100/1-hci/hci-paper/2022/CHI2022_Keep_it_short.pdf),” in *Proc. CHI Conf. Human Factors in Computing Systems*, 2022, doi: [10.1145/3491102.3517684](https://doi.org/10.1145/3491102.3517684).

<a name="ref-55"></a>[55] A. Abdolrahmani, R. Kuber, and S. M. Branham, “'Siri Talks at You': An Empirical Investigation of Voice-Activated Personal Assistant (VAPA) Usage by Individuals Who Are Blind,” in *Proc. 20th Int. ACM SIGACCESS Conf. Computers and Accessibility*, 2018, pp. 249–258, doi: [10.1145/3234695.3236344](https://doi.org/10.1145/3234695.3236344).

<a name="ref-56"></a>[56] Google, “Learn about conversation,” *Conversation Design*, sec. “Turn-taking,” Sep. 18, 2024. Accessed: Dec. 13, 2026. [Online]. Available: [One question per turn](https://developers.google.com/assistant/conversation-design/learn-about-conversation).

<a name="ref-57"></a>[57] Apple, “Change Siri accessibility settings on iPhone,” *iPhone User Guide*. Accessed: Dec. 13, 2026. [Online]. Available: [Speech, timing and response options](https://support.apple.com/en-gb/guide/iphone/iphaff1d606/ios).

<a name="ref-58"></a>[58] OWASP Foundation, “Authorization Cheat Sheet,” *OWASP Cheat Sheet Series*, secs. “Deny by Default” and “Validate the Permissions on Every Request.” Accessed: Dec. 13, 2026. [Online]. Available: [Authorization checks](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html#validate-the-permissions-on-every-request).

<a name="ref-59"></a>[59] OWASP Foundation, “Password Storage Cheat Sheet,” *OWASP Cheat Sheet Series*, sec. “scrypt.” Accessed: Dec. 13, 2026. [Online]. Available: [Password hashing parameters](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt).

<a name="ref-60"></a>[60] OWASP Foundation, “Session Management Cheat Sheet,” *OWASP Cheat Sheet Series*, sec. “Session Expiration.” Accessed: Dec. 13, 2026. [Online]. Available: [Session expiration and invalidation](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#session-expiration).

<a name="ref-61"></a>[61] ReportLab, “Chapter 2. Graphics and text with pdfgen,” *ReportLab Docs*, sec. “Basic Concepts.” Accessed: Dec. 13, 2026. [Online]. Available: [Drawing text and graphics on PDF pages](https://docs.reportlab.com/reportlab/userguide/ch2_graphics/).

<a name="ref-62"></a>[62] pypdfium2 contributors, “Python API,” *pypdfium2 documentation*, secs. “Incompatibility with Threading” and “Support Model.” Accessed: Dec. 13, 2026. [Online]. Available: [PDF text, rendering and concurrency](https://pypdfium2.readthedocs.io/en/stable/python_api.html).

<a name="ref-63"></a>[63] North York General Hospital, “Referral Forms,” *Maternal, Newborn and Paediatric Care*. Accessed: Dec. 13, 2026. [Online]. Available: [Paediatric and maternal care referrals](https://www.nygh.on.ca/areas-care/maternal-newborn-and-paediatric-care/maternal-newborn-and-paediatric-care-referral-forms/).

<a name="ref-64"></a>[64] Michael Garron Hospital, “Referral forms,” *Toronto East Health Network*. Accessed: Dec. 13, 2026. [Online]. Available: [Hospital referral directory](https://www.tehn.ca/referral-forms).

<a name="ref-65"></a>[65] Lakeridge Health, “Referral Forms.” Accessed: Dec. 13, 2026. [Online]. Available: [Downloadable referral PDFs](https://www.lh.ca/our-services/referral-forms/).

<a name="ref-66"></a>[66] Scarborough Health Network, “Diagnostic Imaging,” sec. “PDF Referral Forms.” Accessed: Dec. 13, 2026. [Online]. Available: [Diagnostic imaging referrals](https://www.shn.ca/areas-of-care/diagnostic-imaging/).

<a name="ref-67"></a>[67] Southlake Health, “Referral Forms.” Accessed: Dec. 13, 2026. [Online]. Available: [Requisitions and referrals](https://southlake.ca/preparing-for-care/requisitions-and-referral-forms/).

<a name="ref-68"></a>[68] St. Joseph’s Health Care London, “Referral forms.” Accessed: Dec. 13, 2026. [Online]. Available: [Referral form directory](https://www.sjhc.london.on.ca/referral-forms).

<a name="ref-69"></a>[69] pypdf contributors, “Interactions with PDF Forms,” *pypdf 7.3.1 documentation*, secs. “Filling out forms” and “Some notes about form fields and annotations.” Accessed: Dec. 13, 2026. [Online]. Available: [Fields and page widgets](https://pypdf.readthedocs.io/en/stable/user/forms.html).

<a name="ref-70"></a>[70] Git Project, “gitignore,” *Git Documentation*, secs. “Description” and “Pattern format.” Accessed: Dec. 13, 2026. [Online]. Available: [Ignoring untracked files](https://git-scm.com/docs/gitignore).

<a name="ref-71"></a>[71] Git Project, “git-check-ignore,” *Git Documentation*, sec. “Options.” Accessed: Dec. 13, 2026. [Online]. Available: [Testing exclusion rules](https://git-scm.com/docs/git-check-ignore).

<!-- Use IEEE style. Append new sources in order of first citation and reuse existing numbers. Give each [n] an anchor named ref-n. Cite it beside the claim as [[n]](research.md#ref-n). For web pages, follow [1] and include the publication date when available. -->
