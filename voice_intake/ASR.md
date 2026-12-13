# Local transcription of a finished turn

Use [LocalASR](transcribe.py) when a caregiver finishes speaking or the turn detector suggests a pause worth checking. The recognizer returns English text for private review. It cannot decide when the person is done, whether an event actually happened or which child an utterance concerns. Typing and explicit Finish should stay available during pauses and recognition failures.

## Prepare once

From the repository root on Windows, the optional setup below installs [faster-whisper 1.2.1](https://pypi.org/project/faster-whisper/1.2.1/) and downloads about 486 MB of public [SYSTRAN small.en files](https://huggingface.co/Systran/faster-whisper-small.en/tree/d1d751a5f8271d482d14ca55d9e2deeebbae577f). The MIT model is an English CTranslate2 conversion of Whisper. Cache the files under the ignored `.local` directory. No account or key is needed.

```powershell
uv venv --python 3.12 .local/voice-intake-asr/env
$py = ".local/voice-intake-asr/env/Scripts/python.exe"
uv pip install --python $py faster-whisper==1.2.1 av==19.1.0
& $py -B -m voice_intake.transcribe --fetch
```

Only the explicit setup command downloads model files. Setup and load check the size and SHA-256 of each asset. A mismatch stops setup. Inspect a damaged cache before replacing it. The constructor supplies the verified tokenizer and model bytes directly to the recognizer to avoid a missing-tokenizer network fallback. Load once per worker. The whole model is briefly present in memory during initialization.

## Integrate

```python
from voice_intake.transcribe import LocalASR

recognizer = LocalASR(".local/voice-intake-asr/small.en")

def draft_for_turn(pcm, still_authorized):
    return recognizer.transcribe(pcm, current=still_authorized)
```

The caller supplies raw mono 16 kHz signed little-endian 16-bit PCM bytes up to 30 seconds long. Verify the format at capture. Raw bytes cannot prove their sample rate or channel count. Reject an overlong turn as a whole and offer the speaker an opportunity to continue in parts. Never silently truncate a correction.

Bind `still_authorized` to the original server-verified caregiver, organization, child, permission, purpose, session generation and current turn revision. Invalidate the revision when the speaker resumes. The callback must return `True` to continue. The optional default assumes a caller that already owns those checks. On cancellation discard the buffered audio and any in-flight result. Native CPU work may finish before the next callback. Recheck at disclosure, never save or speak the output automatically, and require deliberate authenticated confirmation of an exact reviewed draft for any later write.

The bundled [Silero voice activity detector](https://raw.githubusercontent.com/SYSTRAN/faster-whisper/v1.2.1/faster_whisper/vad.py) checks for speech across the whole input. All samples including pauses go to the decoder. Decoding uses CPU int8, English transcription, a beam of five and no previous-turn context. The [transcriber](transcribe.py) collects the entire lazy segment stream before returning text. It checks segment scores directly so a poor final correction can invalidate the draft. A failed check, malformed input, missing speech, stale turn or decoder failure produces `None`. Offer a private retry or typed draft. Treat the result as unknown, never as assent or a negative observation.

The minimum detected speech length of 64 ms and the rejection criteria are provisional. The implementation uses a stricter combination of [the decoder's thresholds](https://raw.githubusercontent.com/SYSTRAN/faster-whisper/v1.2.1/faster_whisper/transcribe.py). Any segment with no-speech probability above 0.6, average log probability below −1 or compression ratio above 2.4 rejects the whole turn. These checks can reject valid speech. [Whisper's model card](https://github.com/openai/whisper/blob/main/model-card.md) explains that it can also generate words absent from the input. A confidently wrong transcript can pass. Preserve the original draft and review names, time, negation, quantities and corrections explicitly.

## Test without a microphone

```powershell
python -B -m unittest voice_intake.tests.test_transcribe -v
& $py -B -m voice_intake.tests.test_transcribe --windows-smoke
```

The first command uses fakes and the standard library. The second uses an installed David Desktop or Zira Desktop stock voice with the [Windows renderer](../resources/windows.ps1). It generates two fictional utterances in memory, runs real CPU recognition, checks key words in order and rejects silence. A Python audit hook rejects socket connection and DNS attempts during this run. The hook cannot inspect network activity inside operating system components.

The tested environment used Python 3.12, CTranslate2 4.9.3, PyAV 19.1.0 and ONNX Runtime 1.32.0. The smoke check uses PyAV's resampler directly because faster-whisper 1.2.1's file decoder passes an argument this PyAV version rejects. The recognizer itself receives a PCM array. Direct PCM inference succeeded on four synthetic clips, preserving the correction from fourteen to forty and the phrase “a couple of minutes.” The recognizer rendered some number words as digits. Each CPU pass took several seconds on the shared test laptop. No real speaker, microphone, noisy-room, clinical or atypical speech accuracy test was performed.
