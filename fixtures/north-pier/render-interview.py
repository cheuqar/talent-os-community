"""Rebuild the fictional interview locally. The demo uses the finished MP3."""

import json
from pathlib import Path
import subprocess
import tempfile
import wave


HERE = Path(__file__).resolve().parent
RATE = 22050
# Built-in eSpeak NG formant variant, speed, pitch.
VOICES = {1: ("en+f2", 141, 47), 2: ("en-us+m3", 137, 50)}


def render():
    script = json.loads((HERE / "opening-shift.json").read_text(encoding="utf-8"))
    with tempfile.TemporaryDirectory() as tmp:
        turn = Path(tmp) / "turn.wav"
        full = Path(tmp) / "interview.wav"
        with wave.open(str(full), "wb") as output:
            output.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
            for line in script["segments"]:
                voice, speed, pitch = VOICES[line["voiceId"]]
                subprocess.run([
                    "espeak-ng", "-D", "-z", "-v", voice, "-p", str(pitch),
                    "-s", str(speed), "-w", str(turn), line["text"],
                ], check=True)
                with wave.open(str(turn), "rb") as audio:
                    if audio.getparams()[:3] != (1, 2, RATE):
                        raise ValueError("Expected 22,050 Hz mono 16-bit PCM")
                    # Leave 100 ms before speech for playback from the citation.
                    start = RATE * line["start"] + RATE // 10
                    end = RATE * line["end"]
                    if start < output.tell() or start + audio.getnframes() > end:
                        raise ValueError(f"Check the timing of {line['text']}")
                    output.writeframes(b"\0\0" * (start - output.tell()))
                    output.writeframes(audio.readframes(audio.getnframes()))
                    output.writeframes(b"\0\0" * (end - output.tell()))
        subprocess.run([
            "lame", "--silent", "-m", "m", "-b", "64", str(full),
            str(HERE / "opening-shift.mp3"),
        ], check=True)


if __name__ == "__main__":
    render()
