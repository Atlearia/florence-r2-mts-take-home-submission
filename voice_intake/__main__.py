"""Local synthetic CLI. Reads one message or WAV. Prints the private draft to stdout."""

import argparse
import json
from pathlib import Path
import sys
import wave

from . import Policy, Scope, VoiceTurn, intake_text
from .acoustic import AcousticTurn
from .transcribe import LocalASR

ROOT = Path(__file__).resolve().parents[1] / ".local"
DEMO = "this morning he didnt eat brekfast then he slept for a couple minutes"


def wav_bytes(path):
    with wave.open(str(path), "rb") as wav:
        count = wav.getnframes()
        if ((wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) != (1, 2, 16000)
                or not 0 < count <= 480000 or wav.getcomptype() != "NONE"):
            raise ValueError("Expected mono PCM16 WAV at 16 kHz up to 30 s.")
        raw = wav.readframes(count)
        if len(raw) != count * 2:
            raise ValueError("Incomplete audio.")
        return raw


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    inputs = parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument("--demo", action="store_true", help="Use the fictional text example")
    inputs.add_argument("--stdin", action="store_true", help="Read one fictional UTF-8 message")
    inputs.add_argument("--wav", type=Path, help="Synthetic WAV from a test harness")
    inputs.add_argument("--speech-demo", action="store_true", help="Use local Windows stock TTS in memory")
    parser.add_argument("--finish", action="store_true", help="Explicit Finish for audio, bypass endpoint score")
    args = parser.parse_args(argv)
    # Fixed fictional binding for the demo. Never expose the CLI as an authenticated endpoint.
    scope = Scope("demo", "orchard", "01", "synthetic", "draft", "test-session")

    def current(candidate):
        return candidate == scope

    try:
        if args.wav or args.speech_demo:
            if args.speech_demo:
                from .tests.test_acoustic import _synthetic
                pcm = _synthetic("This morning he slept for a couple of minutes and then ate an apple.")
                pcm += bytes(48000)
            else:
                pcm = wav_bytes(args.wav)
            detector = AcousticTurn(ROOT / "voice-intake-acoustic/models")
            asr = LocalASR(ROOT / "voice-intake-asr/small.en")
            turn = VoiceTurn(scope, current, detector, asr, policy=Policy(manual=args.finish))
            try:
                output = turn.feed(pcm)
                if output["decision"] == "wait":
                    output = turn.check(finish=args.finish)
            finally:
                turn.cancel()
        else:
            text = DEMO if args.demo else sys.stdin.buffer.read(16001).decode("utf-8-sig")
            if len(text) > 4000:
                parser.error("Message too long. Split it without dropping any words.")
            output = intake_text(scope, current, text)
        print(json.dumps(output, indent=2, ensure_ascii=True, allow_nan=False))
    except Exception:
        print("Intake unavailable. Check the local runtime, model digests and input format. "
              "Use --demo for the lightweight text example.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
