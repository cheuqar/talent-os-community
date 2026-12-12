"""On-device transcription. Input is an audio stream, output is a JSON document."""
from bisect import bisect_left
from dataclasses import dataclass, replace
import io
import json
from pathlib import Path
import sys

import av
import numpy as np
import sherpa_onnx as sherpa
from opencc import OpenCC

RATE = 16000
FORMATS = {
    "audio/wav": "wav",
    "audio/ogg": "ogg",
    "audio/flac": "flac",
    "audio/webm": "matroska",
    "audio/mp4": "mov",
    "audio/mpeg": "mp3",
}


def decode(mime):
    # Restrict demuxing to the detected container, with no file or network URLs.
    resampler = av.AudioResampler(format="flt", layout="mono", rate=RATE)
    chunks, total = [], 0
    with av.open(io.BytesIO(sys.stdin.buffer.read()), mode="r", format=FORMATS[mime],
                 options={"protocol_whitelist": "pipe"}) as container:
        for frame in container.decode(audio=0):
            frame.pts = None
            for part in resampler.resample(frame):
                total += part.samples
                if total > 4 * 3600 * RATE:
                    raise ValueError("Recording exceeds four hours")
                chunks.append(part.to_ndarray().ravel())
        for part in resampler.resample(None):
            chunks.append(part.to_ndarray().ravel())
    return np.concatenate(chunks)


@dataclass
class Turn:
    start: int
    end: int
    voice: int
    uncertain: bool = False
    overlap: bool = False


def pause_cuts(samples):
    """Find word gaps long enough to check both sides for a voice change."""
    frame = RATE // 100
    minimum = int(1.05 * RATE)
    if len(samples) < 2 * minimum:
        return
    blocks = samples[:len(samples) // frame * frame].reshape(-1, frame)
    levels = 10 * np.log10(np.mean(blocks ** 2, axis=1) + 1e-10)
    floor, peak = np.percentile(levels, [5, 90])
    quiet = levels < min(peak - 18, max(floor + 8, -64))
    edges = np.diff(np.pad(quiet.astype(np.int8), 1))
    previous = 0
    for left, right in zip(np.flatnonzero(edges == 1), np.flatnonzero(edges == -1)):
        cut = int((left + right) * frame // 2)
        if right - left >= 6 and cut - previous >= minimum and len(samples) - cut >= minimum:
            yield cut
            previous = cut


def voice_groups(parts, audio, home, count):
    # Use a separate embedding per speech fragment. The diarizer's longer
    # windows can average several fast questions and answers into one voice.
    extractor = sherpa.SpeakerEmbeddingExtractor(
        sherpa.SpeakerEmbeddingExtractorConfig(model=str(home / "speaker.onnx")))
    vectors = []
    for turn in parts:
        stream = extractor.create_stream()
        # Bound feature extraction even when speech continues for minutes.
        stream.accept_waveform(RATE, audio[turn.start:min(turn.end, turn.start + 12 * RATE)])
        stream.input_finished()
        if not extractor.is_ready(stream):
            return False
        vectors.append(extractor.compute(stream))
    features = np.asarray(vectors, dtype=np.float32)
    features /= np.maximum(np.linalg.norm(features, axis=1, keepdims=True), 1e-8)
    if not np.isfinite(features).all():
        return False
    config = sherpa.FastClusteringConfig(
        num_clusters=count if 1 < count <= len(parts) else -1, threshold=0.5)
    group = np.asarray(sherpa.FastClustering(config)(features))
    unique = np.unique(group)
    if len(unique) < 2:
        return False
    centers = np.stack([features[group == key].mean(axis=0) for key in unique])
    centers /= np.maximum(np.linalg.norm(centers, axis=1, keepdims=True), 1e-8)
    # Do not claim a second voice from a change of emphasis alone. A user
    # hint can expose a close pair, but those turns still need a human check.
    close = (centers @ centers.T - np.eye(len(unique))).max(axis=1) > 0.72
    if not count and close.any():
        return False
    for turn, key, scores in zip(parts, group, features @ centers.T):
        idx = int(np.searchsorted(unique, key))
        assigned = scores[idx]
        scores[idx] = -np.inf
        turn.uncertain = bool(close[idx] or assigned - scores.max() < 0.14)
        turn.voice = int(key)
    return True


def overlap_ranges(turns):
    """Retain the times of simultaneous voices before relabeling."""
    pending = []
    for turn in sorted(turns, key=lambda t: t.start):
        pending = [t for t in pending if t.end > turn.start]
        for other in pending:
            until = min(other.end, turn.end)
            if other.voice != turn.voice and until - turn.start >= RATE * 0.08:
                yield turn.start, until
        pending.append(turn)


def merge_ranges(ranges):
    result = []
    for start, end in sorted(ranges):
        if result and result[-1][1] >= start:
            result[-1] = (result[-1][0], max(result[-1][1], end))
        else:
            result.append((start, end))
    return result


def intersects(ranges, start, end):
    i = bisect_left(ranges, (end,)) - 1
    return i >= 0 and ranges[i][1] > start


def turns(audio, home, count=0):
    config = sherpa.OfflineSpeakerDiarizationConfig(
        segmentation=sherpa.OfflineSpeakerSegmentationModelConfig(
            pyannote=sherpa.OfflineSpeakerSegmentationPyannoteModelConfig(
                model=str(home / "segmentation.onnx")
            )
        ),
        embedding=sherpa.SpeakerEmbeddingExtractorConfig(model=str(home / "speaker.onnx")),
        clustering=sherpa.FastClusteringConfig(num_clusters=-1, threshold=0.5),
        min_duration_off=0.45,
    )
    diarizer = sherpa.OfflineSpeakerDiarization(config)
    original = []
    for span in diarizer.process(audio).sort_by_start_time():
        start = max(0, int(span.start * RATE))
        end = min(len(audio), int(span.end * RATE))
        if end <= start:
            continue
        original.append(Turn(start, end, span.speaker))
    yield from refine_turns(audio, home, count, original)


def refine_turns(audio, home, count, original):
    overlap = list(overlap_ranges(original))
    parts = []
    if count != 1:
        for turn in original:
            at = turn.start
            for offset in pause_cuts(audio[turn.start:turn.end]):
                parts.append(Turn(at, turn.start + offset, turn.voice))
                at = turn.start + offset
            parts.append(Turn(at, turn.end, turn.voice))
    if count == 1:
        for turn in original:
            turn.voice = 0
    native_count = len({t.voice for t in original})
    needs_check = len(parts) > len(original) or count and count != native_count
    if len(parts) > 1 and needs_check and voice_groups(parts, audio, home, count):
        raw = parts
    elif native_count == 1 and len(parts) > 1:
        # Keep nearby phrases separately editable when voices are inseparable.
        raw = parts
        for part in raw:
            part.uncertain = True
    else:
        raw = original

    overlap = merge_ranges(overlap + list(overlap_ranges(raw)))
    merged = []
    for turn in sorted(raw, key=lambda t: (t.start, t.end)):
        turn.overlap = intersects(overlap, turn.start, turn.end)
        previous = merged[-1] if merged else None
        if (previous and turn.voice == previous.voice
                and not (turn.uncertain or previous.uncertain)
                and not (turn.start < previous.end and (turn.overlap or previous.overlap))
                and turn.start - previous.end <= RATE * 0.20):
            previous.end = max(previous.end, turn.end)
            previous.overlap = previous.overlap or turn.overlap
        else:
            merged.append(turn)
    for turn in merged:
        start, end = turn.start, turn.end
        while end - start > 25 * RATE:
            scan = start + 18 * RATE
            power = np.square(audio[scan:start + 24 * RATE].reshape(-1, 800)).mean(axis=1)
            cut = scan + int(np.argmin(power)) * 800
            yield replace(turn, start=start, end=cut, overlap=intersects(overlap, start, cut))
            start = cut
        yield replace(turn, start=start, overlap=intersects(overlap, start, end))


def transcribe(audio, home, count=0):
    # Splitting a long turn may place a short overlapping response out of order.
    spans = sorted(turns(audio, home, count), key=lambda span: (span.start, span.end))
    if not spans:
        return []
    model = home / "qwen3-asr-0.6b"
    recognizer = sherpa.OfflineRecognizer.from_qwen3_asr(
        conv_frontend=str(model / "conv_frontend.onnx"),
        encoder=str(model / "encoder.int8.onnx"),
        decoder=str(model / "decoder.int8.onnx"),
        tokenizer=str(model / "tokenizer"),
        num_threads=4, max_total_len=1024, max_new_tokens=320,
    )
    traditional = OpenCC("s2hk")
    results = []
    labels = {}
    for i, span in enumerate(spans):
        start, end = span.start, span.end
        stream = recognizer.create_stream()
        # Give the acoustic model a short margin around consonants at turn edges.
        left = max(0, start - 1280, min(start, spans[i - 1].end) if i else 0)
        right = min(len(audio), end + 1280, max(end, spans[i + 1].start) if i + 1 < len(spans) else len(audio))
        stream.accept_waveform(RATE, audio[left:right])
        recognizer.decode_stream(stream)
        text = stream.result.text.strip()
        if text:
            display = traditional.convert(text)
            voice = labels.setdefault(span.voice, len(labels)+1)
            cue = dict(start=round(start / RATE, 3), end=round(end / RATE, 3),
                       speaker=f"發言者 {voice}", voiceId=voice, text=display)
            if span.overlap:
                cue["overlap"] = True
            if span.uncertain:
                cue["uncertain"] = True
            if display != text:
                cue["rawText"] = text
            results.append(cue)
    return results


if __name__ == "__main__":
    try:
        samples = decode(sys.argv[2])
    except (IndexError, KeyError, ValueError, av.error.FFmpegError):
        sys.exit(2)
    segments = transcribe(samples, Path(sys.argv[1]), int(sys.argv[3]) if len(sys.argv) > 3 else 0)
    if not segments:
        sys.exit(3)
    print(json.dumps({"segments": segments}))
