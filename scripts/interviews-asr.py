"""On-device transcription. Input is an audio stream, output is a JSON document."""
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


def turns(audio, home):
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
    labels = {}
    for span in diarizer.process(audio).sort_by_start_time():
        label = labels.setdefault(span.speaker, f"發言者 {len(labels) + 1}")
        start = max(0, int(span.start * RATE))
        end = min(len(audio), int(span.end * RATE))
        # Split sustained speech at a local low-energy boundary to stay within
        # the decoder's context while preserving the original recording clock.
        while end - start > 25 * RATE:
            scan = start + 18 * RATE
            power = np.square(audio[scan:start + 24 * RATE].reshape(-1, 800)).mean(axis=1)
            cut = scan + int(np.argmin(power)) * 800
            yield start, cut, label
            start = cut
        if end > start:
            yield start, end, label


def transcribe(audio, home):
    # Splitting a long turn may place a short overlapping response out of order.
    spans = sorted(turns(audio, home), key=lambda span: (span[0], span[1]))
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
    for start, end, speaker in spans:
        stream = recognizer.create_stream()
        # Give the acoustic model a short margin around consonants at turn edges.
        stream.accept_waveform(RATE, audio[max(0, start - 1280):end + 1280])
        recognizer.decode_stream(stream)
        text = stream.result.text.strip()
        if text:
            display = traditional.convert(text)
            cue = dict(start=round(start / RATE, 3), end=round(end / RATE, 3),
                       speaker=speaker, text=display)
            if display != text:
                cue["rawText"] = text
            results.append(cue)
    return results


if __name__ == "__main__":
    try:
        samples = decode(sys.argv[2])
    except (IndexError, KeyError, ValueError, av.error.FFmpegError):
        sys.exit(2)
    segments = transcribe(samples, Path(sys.argv[1]))
    if not segments:
        sys.exit(3)
    print(json.dumps({"segments": segments}))
