# Florence voice and text intake

This is an importable Python module for turning a final English message or a stream of speech into **an editable draft**. It can wait for more words, ask a question, return a draft for review, or discard an expired turn. It has no microphone, playback, database, note-saving or external inference code. The Florence web app and Ledger preview are separate.

## Try it here

From the repository root in PowerShell, the local environment and pinned model files are already prepared on the development machine. All examples are fictional. The second command synthesizes a short Windows stock voice test in memory. It plays no sound.

```powershell
$py = ".local/voice-intake/env/Scripts/python.exe"
& $py -B -m voice_intake --demo
& $py -B -m voice_intake --speech-demo
"this morning he didnt eat brekfast then he slept for a couple minutes" | & $py -B -m voice_intake --stdin
```

Run `python -B -m voice_intake --demo` with Python 3.11+ for text only. It needs no model files. For synthetic audio files use `--wav path/to/test.wav` with uncompressed mono PCM16 at 16 kHz. Include trailing quiet to test pause detection. Add `--finish` to simulate an explicit Finish. A WAV test runs one check at file end. The streaming API below evaluates pauses as they happen.

### Example draft

For the text example, Florence returns `clarify` and two event candidates.

| Exact wording | What the reviewer sees |
| --- | --- |
| this morning he didnt eat brekfast | A nutrition mention with the negative “didnt”, a suggested spelling of “breakfast”, and “this morning” with no timestamp. |
| he slept for a couple minutes | A sleep mention with “a couple minutes” and no numeric duration. |

The original message remains unchanged. The reviewer can keep the approximate wording. A mention of food never by itself establishes that food was eaten. No date, location, child, diagnosis, dose or action is inferred from the speaker's identity or a default clock.

## Where to connect it

The host supplies a fresh, immutable `Scope` from its authenticated server state and a synchronous thread-safe `current(scope) -> bool` check. Compare all six fields against live authorization and the active operation. Make the generation unique per context and turn. Never accept these fields from speech or a browser payload. Return strictly `True` only when the requested operation is still allowed. Calls may run on worker threads. The CLI uses a fictional binding for demonstration only.

```python
from voice_intake import Scope, Policy, VoiceTurn, intake_text, intake_transcript

def typed_message(scope: Scope, current, text: str):
    return intake_text(scope, current, text, final=True)

async def finished_transcription(scope: Scope, current, reply):
    return await intake_transcript(scope, current, reply, final=True)
```

- **Existing transcription route.** Pass the final `{"text": "..."}` returned by [Florence's voice action](../florence/voice.py) to `finished_transcription` on the server. This preserves the existing route contract. Only the text is read. The server decides when a result is final. An upstream cloud transcription still has its own privacy and billing implications. This module never calls that endpoint. No access to an API key is required.
- **Typed or interim messages.** Pass `final=False` to `intake_text` for interim text. It returns `wait` before extraction. A revised draft needs fresh review against its exact original text and version.
- **Local audio path.** Use the [Silero and Smart Turn detector](ACOUSTIC.md) and [faster-whisper recognizer](ASR.md). Load the models once. Create a new [VoiceTurn](turn.py) per operation. Keep a separate PCM stream per caller. Do not feed browser WebM or MP4 bytes directly.

```python
from voice_intake.acoustic import AcousticTurn
from voice_intake.transcribe import LocalASR

detector = AcousticTurn(".local/voice-intake-acoustic/models")
recognizer = LocalASR(".local/voice-intake-asr/small.en")

def new_turn(scope, current):
    return VoiceTurn(scope, current, detector, recognizer,
                     policy=Policy(pause_ms=1200, ask_after_ms=4000, threshold=0.85))
```

Feed ordered 1,024-byte frames with `turn.feed(frame)` while continuing capture. Each frame contains 512 signed 16-bit little-endian mono samples at 16 kHz. On `wait/check_pause`, schedule one `turn.check()` on a worker. Keep feeding frames during inference so resumed speech invalidates the earlier result. A partial frame can delay automatic release. Avoid adding a second simultaneous check. If Finish arrives while a check is running, consume that result first and call `turn.check(finish=True)` if it still returns `wait`. Stop and release microphone tracks on a terminal result. On switch, revocation, logout, cancellation or interruption, immediately call `turn.cancel()`, clear visible drafts and ignore late callbacks. Native CPU jobs may finish internally.

The defaults allow 1.2 seconds of quiet before a candidate check. If the acoustic score is low or the wording is unfinished, the controller waits for resumed speech or at least four seconds of observed quiet before asking. These are starting assumptions for testing. The clock is the audio stream, so continue to feed silence. For long pauses or a user-controlled switch use `Policy(manual=True)`. Explicit Finish skips the acoustic completion threshold while preserving the other checks. Audio is capped at 30 seconds. An overrun rejects the whole candidate. Offer typing or a shorter retry. Text over 4,000 code points is not parsed. No draft should be committed from silence, spoken assent or a model classification.

### Handle the response

The [JSON Schema](response.schema.json) describes both envelopes. All text is untrusted. Render with text-only UI APIs. Keep it out of telemetry, logs and URLs. CLI JSON is intended solely for synthetic testing.

| Decision | Host behavior |
| --- | --- |
| `wait` | Continue listening or wait for the active check. No provisional words are released. |
| `discard` | Remove the turn, queued work and any previous caption. Nothing may be replayed. |
| `clarify` | If a draft is present, show the original and a focused question. Retain all issues for review. If there is only a reason, offer a retry or typing. |
| `review` | Show the exact source, provisional event boundaries, mentions and suggestions. This means the draft is ready for review only. |

Every span is a half-open Unicode code point interval into `source`. In Python verify `source[start:end] == text` for each span. In JavaScript use `Array.from(source).slice(start, end).join("")` before highlighting. Keep the original string because connectors and whitespace can sit between event spans. A voice source is the final ASR hypothesis. It cannot prove what was audible. Recheck the active generation before disclosure. No model output or draft grants permission to read a record, choose a child, play a sensitive answer or perform a write. A future save requires authenticated review of the exact subject, operation and draft version, followed by authorization and durable, idempotent storage.

## How the components were chosen

- **Pause versus completion.** [OpenAI describes semantic VAD](https://developers.openai.com/api/docs/guides/realtime-vad). [Apple reports premature cutoff problems](https://machinelearning.apple.com/research/speech-recognition) among people who stutter. This local implementation combines [Silero](https://github.com/snakers4/silero-vad) and [Pipecat Smart Turn](https://huggingface.co/pipecat-ai/smart-turn-v3) with a separate text check. It does not reproduce a proprietary model. In the synthetic run, “I need” received a high acoustic completion score but still returned `wait`.
- **Traceable extraction.** [LangExtract](https://github.com/google/langextract) illustrates source alignment. Florence uses [deterministic source slicing](extract.py) instead of asking an LLM for rewritten events. [RapidFuzz](https://github.com/rapidfuzz/RapidFuzz) checks single edits against a small vocabulary. Suggestions are separate from source words. [Time parsing](TIME.md) keeps ambiguous, relative and approximate values unresolved.
- **Limits.** Recognition can insert or omit words, including negation. English cue lists can miss unusual syntax, identity changes, health terms and event boundaries. An incoherent sentence containing familiar words can reach review. An unfamiliar activity may prompt clarification. A spelling candidate can be a different valid word. Tags and quantities are mentions for review. Never treat them as verified facts or access-control classifications. Unresolved health issues need qualified review. The demonstrations do not establish accuracy for a particular speaker or microphone.

## Rebuild on another Windows x64 machine

For the standalone audio tests, run these commands from the repository root with [uv](https://docs.astral.sh/uv/). The opt-in setup fetches packages, speech detectors and English transcription files. Existing model caches are verified on reuse. Inference does not download anything. The ignored `.local` directory is machine-specific. The repository contains the setup code, hashes and tests.

```powershell
uv venv --python 3.12 .local/voice-intake/env
$py = ".local/voice-intake/env/Scripts/python.exe"
uv pip install --python $py -r voice_intake/requirements-windows.txt
& $py -B -m voice_intake.acoustic --download .local/voice-intake-acoustic/models
& $py -B -m voice_intake.transcribe --fetch
```

## Verification

```powershell
python -B -m unittest discover -s voice_intake/tests
python resources/verify.py

$py = ".local/voice-intake/env/Scripts/python.exe"
$env:FLORENCE_INTAKE_SMOKE = "1"
$env:FLORENCE_ACOUSTIC_MODEL_DIR = ".local/voice-intake-acoustic/models"
& $py -B -m unittest discover -s voice_intake/tests -v
& $py -B -m voice_intake.tests.test_transcribe --windows-smoke
```

The first test run works without models. The full run exercises voice activity detection, endpointing, transcription, extraction, the response schema and synthetic Windows voices. The speech checks use a trusted installed Microsoft David Desktop or Zira Desktop voice. They do not access the microphone, an external service, the Florence database or an authenticated browser. Test those integrations separately with [the voice scenarios](../.agents/skills/florence-voice/references/acceptance.md) when the host connects them.
