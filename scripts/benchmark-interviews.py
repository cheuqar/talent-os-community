"""Exercise the real offline worker with temporary, synthetic mono conversations."""
import io
import itertools
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import wave

import numpy as np

RATE = 16_000
ASR_HOME = Path(os.environ.get("TALENT_ASR_HOME", Path.home() / ".local/share/talent-os-community/asr"))
WORKER = Path(__file__).with_name("interviews-asr.py").resolve()
ENGLISH = [
    (0, "When did you notice the missing orders?"),
    (1, "I saw them during the Monday review."),
    (0, "Was the whole report affected?"),
    (1, "No, only the online sales were missing."),
    (0, "Who checked the corrected figures?"),
    (1, "Two people from finance checked my totals."),
]
MIXED = [
    (0, "Can you explain the problem with the report?"),
    (1, "星期一朝早，我見到份報表有問題。"),
    (0, "How many records were missing?"),
    (1, "只係少咗十五個客嘅資料。"),
    (0, "Who signed off on the final version?"),
    (1, "我用 Python 再計多次，跟住畀同事覆核。"),
]
PANEL = [
    (0, "What time did the report arrive?"),
    (1, "At seven in the morning."),
    (2, "I checked the customer records at eight."),
    (0, "Were there any duplicates?"),
    (2, "Yes, the April file was repeated."),
    (1, "I removed it and ran the checks again."),
    (0, "Did you inform the team?"),
    (1, "Yes, I posted a message."),
    (2, "And I verified the final numbers."),
]


def phrase(voice, words, path):
    subprocess.run(["say", "-v", voice, "-r", "178", "-o", str(path), words], check=True)
    raw = subprocess.check_output(["ffmpeg", "-loglevel", "error", "-i", str(path),
                                   "-ar", str(RATE), "-ac", "1", "-f", "s16le", "-"])
    pcm = np.frombuffer(raw, dtype="<i2").astype(float)
    active = np.flatnonzero(np.abs(pcm) > 65)
    pcm = pcm[max(active[0] - 160, 0):active[-1] + 160]
    return pcm * (14000 / (np.percentile(np.abs(pcm), 99.9) + 1e-8))


def mix(voices, lines, seconds):
    audio, reference = np.zeros(4000), []
    with tempfile.TemporaryDirectory() as directory:
        for index, (speaker, words) in enumerate(lines):
            clip = phrase(voices[speaker], words, Path(directory) / f"{index}.aiff")
            gap = int(RATE * (seconds[index] if isinstance(seconds, list) else seconds))
            start = len(audio) + gap
            audio = np.pad(audio, (0, len(clip) + gap))
            audio[start:start + len(clip)] += clip
            reference.append((start / RATE, len(audio) / RATE, voices[speaker]))
    audio = np.pad(audio, (0, 3200))
    audio += np.random.default_rng(12).normal(0, 8, len(audio))
    target = io.BytesIO()
    with wave.open(target, "wb") as out:
        out.setparams((1, 2, RATE, 0, "NONE", "NONE"))
        out.writeframes(np.clip(audio, -32000, 32000).astype("<i2").tobytes())
    return target.getvalue(), reference


def score(segments, reference):
    # Speaker numbers are anonymous. Find the best one-to-one mapping on the
    # midpoint of each reference turn, allowing missing voices to score zero.
    names = list(dict.fromkeys(t[2] for t in reference))
    groups = list(dict.fromkeys(s["speaker"] for s in segments))
    hits = np.zeros((len(names), max(len(names), len(groups))), dtype=int)
    for start, end, name in reference:
        midpoint = (start + end) / 2
        for s in segments:
            if s["start"] <= midpoint < s["end"]:
                hits[names.index(name), groups.index(s["speaker"])] += 1
                break
    matches = max(sum(int(hits[i, j]) for i, j in enumerate(order))
                  for order in itertools.permutations(range(hits.shape[1]), len(names)))
    return dict(turns=len(segments), groups=len(groups), matches=matches,
                total=len(reference), overlap=sum(bool(s.get("overlap")) for s in segments),
                check_voice=sum(bool(s.get("uncertain")) for s in segments))


def run(case, voices, lines, gaps, hints):
    audio, reference = mix(voices, lines, gaps)
    for hint in hints:
        result = subprocess.run(
            [sys.executable, "-I", str(WORKER), str(ASR_HOME), "audio/wav", str(hint)],
            input=audio, stdout=subprocess.PIPE, check=True, timeout=180)
        segments = json.loads(result.stdout)["segments"]
        print(json.dumps(dict(case=case, expected=hint or "auto",
                              **score(segments, reference))), flush=True)


if __name__ == "__main__":
    if sys.platform != "darwin" or not shutil.which("ffmpeg"):
        sys.exit("The optional fixture generator requires macOS say and ffmpeg.")
    run("rapid", ["Samantha", "Karen"], ENGLISH, .075, [0])
    run("panel", ["Samantha", "Daniel", "Karen"], PANEL, .08, [3])
    run("code-switch", ["Daniel", "Sinji"], MIXED, .1, [0])
    run("overlap", ["Daniel", "Sinji"], MIXED, [0, -.61, .20, -.35, .15, -.72], [0])
    run("similar", ["Flo (English (US))", "Shelley (English (US))"], ENGLISH, .08, [0, 2])
    run("hard", ["Eddy (English (US))", "Reed (English (US))"], ENGLISH, .075, [2])
    run("one", ["Samantha", "Samantha"], ENGLISH, .08, [0])
