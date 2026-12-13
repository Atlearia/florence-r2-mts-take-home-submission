---
name: florence-voice
description: Plan or review Florence's browser voice sessions, custom voice profiles, interruption handling, dictation and evidence checks before playback. Use for voice-specific decisions and synthetic acceptance tests.
---

# Florence voice

Trace a turn from microphone permission to the **sound the caregiver hears** and any change to the record. Match the requested scope. For planning, provide the flow, failure behavior and test cases. Keep provider calls and real recordings out of offline reviews.

## Control what can be spoken

For record questions, prefer a [chained voice pipeline](https://developers.openai.com/api/docs/guides/voice-agents) so the application can inspect the text before speech synthesis. The same evidence decision should drive text and audio.

1. Require a configured, authenticated session. Fail closed if credentials or configuration are missing. Show the selected child and listening state. Request audio only after a deliberate action, offer mute, stop and typed input, and release tracks on exit. Handle [denied or unanswered mic prompts](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) and [late stream cleanup](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrack/stop). Default to private text and obtain a fresh playback choice for each child.
2. Bind each turn to the authenticated caregiver, organization, selected child and a session generation on the server. Recheck access at retrieval, before releasing any answer and at save. A spoken name never changes access. If the name, negation, time or number is ambiguous, ask for clarification using only authorized context.
3. Keep partial transcripts provisional. Use the final request to fetch authorized evidence. Require each factual clause to match a current source version and precise span, including subject, date and qualifiers. For sensitive fields prefer an approved template populated from verified fields. Reject unsupported details, stale results and instructions inside notes. On missing evidence, conflict or outage, distinguish those states and offer source review or human help. Never infer that something is safe from its absence.
4. Before synthesizing a factual answer, finish validation and show the supporting source links. A neutral wait cue can play while checking. Disable automatic model replies. Keep unvalidated tokens and raw notes out of the audio path. Speech can still change meaning. Prefer display-only for details where a misread value could cause harm.
5. On interruption, immediately stop active sound, flush queued playback, cancel pending turns and invalidate pending approval. On a child change, revocation or sign-out, also close the previous session without a farewell, clear captions and drafts from view, invalidate its generation and discard late results. Never resume stale output after a reconnect.

## Confirm a dictated change

Show the exact server-held draft and selected child in an authenticated review screen. Mark the text as a draft. Any optional readback must use the same checked wording. An SDK playback receipt, a transcript or a model's interpretation of agreement cannot authorize a write. Require a deliberate, accessible confirmation action in the UI bound to the caregiver, organization, child, exact draft version and operation ID. If the draft changes, require review again. Recheck the binding and authorization at commit. Report success only after an idempotent, durable save. Reconcile an uncertain result by operation ID.

## Personalize delivery

Store a versioned profile per caregiver with an approved voice ID, locale, speaking rate, tone, pause length, interruption preference and verbosity. Expose supported controls only. Preview on a neutral phrase, allow reset and disclose synthesized speech. Keep voice preferences separate from child records, access policy and tool instructions. Preserve uncertainty, dates, negation and source meaning even in brief mode.

For example, [OpenAI's custom voice options](https://developers.openai.com/api/docs/guides/custom-voices) distinguish prompt-designed voices from recording-based voices. Check the exact model and account eligibility. For a recorded likeness, use only an authorized adult speaker, the required consent recording and matching sample. Plan revocation and deletion. A stock voice with adjustable delivery is a useful baseline. Never repurpose session audio for enrollment.

Compare [profile presets, voice creation options and a neutral audition script](references/personalization.md) before promising support for a particular voice in the checked text pipeline.

## Reuse and verify

- Inspect [starter choices and defaults](references/starters.md) when choosing a stack or adapting upstream examples.
- Run the relevant [synthetic voice scenarios](references/acceptance.md) when reviewing a workflow. Separate tabletop findings from observed playback and persisted results. Document untested paths.
