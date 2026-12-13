# Voice starter review

These repositories illustrate integration patterns. Recheck the exact SDK version, provider terms, model availability, data destinations and retention before use. For synthetic local tests, substitute local fakes for providers. Keep recordings, transcripts, raw provider errors and tool payloads out of diagnostics by default.

## Inspectable speech pipeline

| Source | Reusable part | Change before connecting data |
| --- | --- | --- |
| [LiveKit React starter](https://github.com/livekit-examples/agent-starter-react/tree/a22e1bace8fa11052a3595776f0d9866c0e3b69a) | Inspect `components/app/app.tsx` and `view-controller.tsx` for the session and controls. | [The page](https://github.com/livekit-examples/agent-starter-react/blob/a22e1bace8fa11052a3595776f0d9866c0e3b69a/app/page.tsx) can fall back to a public demo agent. Remove the fallback and development token server. Require an authenticated, short-lived grant to an isolated room. Disable camera and screen sharing for audio-only work. |
| [LiveKit Node starter](https://github.com/livekit-examples/agent-starter-node/blob/8582ac4c5b1f6f01306688807dca43626a8c5d2a/src/main.ts) | Inspect the separate speech recognition, turn detection and synthesis stages. Compare `src/agent.test.ts` with the acceptance cases. | Review each processor, automatic keyword extraction and expressive markup. Disable speculative replies and automatic model speech for record answers. Use one controlled output path. |

For a LiveKit session with TTS, [`say`](https://docs.livekit.io/agents/multimodality/audio/) takes supplied text and can also add it to conversation history. Check history settings, automatic responses and every other path that can emit speech. Test [preemptive generation and false interruption recovery](https://docs.livekit.io/agents/logic/turns/tuning/) explicitly. Disable automatic resumption where a correction or access change can invalidate a turn.

## Direct realtime comparison

The [OpenAI Agents JS server-controlled example](https://github.com/openai/openai-agents-js/blob/57aa3a0e07d01d1e24905d566e55f39543ca6e27/examples/realtime-server-controlled/README.md) illustrates audio-only WebRTC, server-side session ownership and an allowlist of browser events. Inspect `src/server/sdpPolicy.ts`, `publicEventProjection.ts`, `sessionManager.ts` and their tests. Replace demonstration authentication. Keep credentials and private tool authorization [on the server](https://developers.openai.com/api/docs/guides/voice-server-controls).

Direct model audio can reach the speaker before a transcript check. Limit that path to interactions without protected facts, such as explaining navigation. Isolate it from record context. For verified answers, route only approved words to a separate speech renderer or stay in text. A prompt requesting verbatim repetition cannot establish what the user actually heard.
