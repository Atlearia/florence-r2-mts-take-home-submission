# When to check a voice turn

A pause can mean the speaker is still thinking. [Silero VAD](https://github.com/snakers4/silero-vad/releases/tag/v6.3) detects speech and trailing quiet. [Pipecat Smart Turn](https://docs.pipecat.ai/api-reference/server/utilities/turn-detection/smart-turn-overview) then estimates whether the speaker sounds finished. A high score only suggests when to inspect the words. An incomplete or ambiguous transcript still needs time or a clarification.

## Run the synthetic checks

From the repository root in PowerShell, the default unit tests use the standard library. The additional ONNX tests use local models and optional dependencies.

```powershell
python -B -m unittest -v voice_intake.tests.test_acoustic

$cache = ".local/voice-intake-acoustic"
uv venv --python 3.12 "$cache/env"
$py = "$cache/env/Scripts/python.exe"
uv pip install --python $py numpy==2.4.4 onnxruntime==1.27.0
& $py -B -m voice_intake.acoustic --download "$cache/models"
$env:FLORENCE_ACOUSTIC_MODEL_DIR = "$cache/models"
& $py -B -m unittest -v voice_intake.tests.test_acoustic
```

The download command fetches about 11 MB of public model weights. Use a separate cache outside the repository or the ignored `.local` tree. [The loader](acoustic.py) pins both upstream revisions, lengths and SHA-256 digests. It verifies existing files before opening ONNX sessions and refuses mismatches. Inference uses the CPU and needs no credentials, audio upload or network access.

The [tests](tests/test_acoustic.py) include silence, broken input, an invalid stream, resumed speech and isolation between turns. On Windows the optional test renders fixed English phrases with the [stock voice helper](../resources/windows.ps1). It requires one of the allowed installed voices and Windows PowerShell. Speech stays in memory, with no microphone or playback.

## Use from a voice session

Pass raw 16 kHz, mono, signed 16-bit little-endian PCM. The caller checks the sample rate and channel count before decoding. The detector rejects malformed buffers and turns over 30 seconds. Offer a way to continue in parts when a turn reaches the limit.

```python
from voice_intake.acoustic import AcousticTurn

detector = AcousticTurn(".local/voice-intake-acoustic/models")

def candidate_score(pcm, current, min_pause_ms):
    if current() is not True:
        return None
    pause = detector.inspect(pcm)
    if not pause.ready(min_pause_ms) or current() is not True:
        return None
    score = detector.predict(pcm)
    return score if current() is True else None
```

- Bind `current` to the authorized server session, caregiver, organization, child, purpose and permission. Include the exact audio revision so resumed speech invalidates a pending result. Check again before releasing a draft.
- For streaming, call `monitor = detector.stream()` once per turn. Feed consecutive, non-overlapping chunks in order using `pause = monitor.feed(chunk)`. Only complete 32 ms frames contribute to `pause.silence_ms`. When `pause.ready(min_pause_ms)` first becomes true, call `detector.predict(full_pcm)` once for that pause. Keep listening and cancel stale scoring if speech resumes. On interruption, switch, revocation, error or exit, call `monitor.close()`, clear the caller's audio and discard in-flight results. Do not share a monitor between turns.
- With no detected speech the score is zero. A low score, unavailable model or invalid audio should leave a typed or explicit Finish path available. Keep the whole utterance for authorized transcription, including pauses and corrections. Never use a score to accept a statement, trigger a tool, save a note or speak a reply.

## What was observed

On Dec. 13, 2026, both CPU models ran locally with synthetic Windows speech plus one second of appended silence. These are rounded single-run outputs. The voice and speaking rhythm matter.

| Synthetic input | Completion score |
| --- | ---: |
| Two seconds of silence | 0.000 |
| This morning we packed the blue bag. | 0.983 |
| This morning we packed the | 0.578 |
| I need | 0.949 |

The final example is a false endpoint for an unfinished thought. A score threshold alone cannot reliably decide whether the words make sense. These tests do not establish accuracy with atypical speech, background voices, stuttering, long hesitations or a real microphone. Evaluate premature cutoffs and time to an accurate draft separately, with voluntary Finish as a control.

## Implementation references

- [Silero VAD 6.3, MIT](https://github.com/snakers4/silero-vad/tree/63d4a2a7bfce8cd9bb39ed8fa0afcb5236d73e01). The [streaming reference](https://github.com/snakers4/silero-vad/blob/63d4a2a7bfce8cd9bb39ed8fa0afcb5236d73e01/src/silero_vad/utils_vad.py) supplies 512 new samples with 64 samples of context. This implementation provisionally requires three successive frames at or above 0.5 and counts quiet below 0.35. Even a weaker possible continuation resets the pause.
- [Pipecat Smart Turn 3.2 CPU, BSD-2-Clause](https://huggingface.co/pipecat-ai/smart-turn-v3/tree/f766f81d3cfdf7737ac64aad813d91bbfd56bf93). The [reference inference path](https://github.com/pipecat-ai/smart-turn/blob/4e12f2bbef04e47c348836f57100885f6973a5ae/inference.py) uses Whisper features over the last eight seconds with left padding. For scoring alone, Florence keeps up to 200 ms of trailing quiet so a long pause does not displace the last words. This is a local assumption to evaluate.
- [Pipecat's NumPy feature specification](https://github.com/pipecat-ai/pipecat/blob/86d7841f87c5c36d7a3605af8118a55b9117bea5/src/pipecat/audio/turn/smart_turn/_whisper_features.py). The local 80 × 800 log-mel computation was compared against Transformers 4.57.1 `WhisperFeatureExtractor` on three seeded noise arrays of 16,000, 80,000 and 145,000 samples. Maximum absolute feature difference was below 0.000002 on this machine.
