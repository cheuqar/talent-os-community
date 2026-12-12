"""Install the optional local ASR worker and checksum-verified model files."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import urllib.request
import venv

HOME = Path(os.environ.get("TALENT_ASR_HOME", Path.home() / ".local/share/talent-os-community/asr"))
RELEASE = "https://github.com/k2-fsa/sherpa-onnx/releases/download/"
QWEN = ("https://huggingface.co/csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25/"
        "resolve/68818b2313fe77bd06f6a7c5068ff3ef59d02b8a/")
FILES = {
    "conv_frontend.onnx": "d22dc4423e0940e49884e903d2ea2f7e5567c14fc1aed97e4e26d6b8f208ef9e",
    "encoder.int8.onnx": "60748d3e6744a57c9c91e1b17424a6c2990567e8adceb0783940c03ed98fa9d9",
    "decoder.int8.onnx": "4f6885be5959ae26af3089d38ee7972c5fafbeeb1cf8d5e76eab6d8b61ca5771",
    "tokenizer/merges.txt": "8831e4f1a044471340f7c0a83d7bd71306a5b867e95fd870f74d0c5308a904d5",
    "tokenizer/vocab.json": "ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910",
    "tokenizer/tokenizer_config.json": "4942d005604266809309cabc9f4e9cb89ce855d59b14681fdc0e1cc62ea26c4c",
}


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def fetch(url, path, checksum):
    if path.exists() and digest(path) == checksum:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(path.suffix + ".part")
    print("Downloading", path.name, flush=True)
    with urllib.request.urlopen(url, timeout=120) as response, part.open("wb") as out:
        shutil.copyfileobj(response, out)
    if digest(part) != checksum:
        raise RuntimeError(f"Checksum mismatch for {path.name}")
    part.replace(path)


if __name__ == "__main__":
    if sys.version_info < (3, 11):
        sys.exit("Use Python 3.11 or 3.12.")
    os.umask(0o077)
    HOME.mkdir(parents=True, exist_ok=True)
    python = HOME / "venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    if not python.exists():
        venv.create(HOME / "venv", with_pip=True, symlinks=os.name != "nt")
    elif subprocess.run([str(python), "-m", "pip", "--version"], capture_output=True).returncode:
        subprocess.run([str(python), "-m", "ensurepip"], check=True)
    subprocess.run([str(python), "-m", "pip", "install", "av==16.1.0", "numpy>=1.26,<3",
                    "sherpa-onnx==2.0.4", "opencc-python-reimplemented==0.1.7"], check=True)
    for name, expected in FILES.items():
        fetch(QWEN + name, HOME / "qwen3-asr-0.6b" / name, expected)
    fetch(RELEASE + "speaker-recongition-models/3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx",
          HOME / "speaker.onnx", "f1ee61be04000b50392a63442e5dd9feaea7e81dddd494d3647cf1c3d88a1498")
    archive = HOME / "segmentation.tar.bz2"
    fetch(RELEASE + "speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2",
          archive, "24615ee884c897d9d2ba09bb4d30da6bb1b15e685065962db5b02e76e4996488")
    with tarfile.open(archive) as bundle:
        model = bundle.extractfile("sherpa-onnx-pyannote-segmentation-3-0/model.onnx")
        (HOME / "segmentation.onnx").write_bytes(model.read())
    print("Local Qwen3-ASR and speaker models are installed in", HOME)
