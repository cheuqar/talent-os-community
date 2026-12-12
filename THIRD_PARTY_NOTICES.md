# Third-party notices

The [MIT license](LICENSE) covers Talent OS Community’s own work. This source release excludes installed packages, model weights and container images. Operators obtain text models and hosted services separately under their providers’ terms.

## North Pier examples

The [CV](fixtures/north-pier/morgan-lau-cv.pdf) and [role brief](fixtures/north-pier/store-manager-brief.pdf) reference [standard PDF fonts](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/pdfreference1.3.pdf#page=312) by name. Neither embeds a font program. Earlier PDFs contained Helvetica subsets subject to the [macOS font terms, section 2E](https://www.apple.com/legal/sla/docs/macOS27.pdf#page=3).

The [interview notes](fixtures/north-pier/README.md#source-and-reuse) document the original script, synthetic voices and MP3. The eSpeak NG and LAME tools are separate from their output.

## Optional speech models

The [installer](scripts/setup-interviews-asr.py) checks SHA-256 hashes for eight downloads. It stores them outside the checkout by default. Keep the applicable notices with any copies.

**Transcription.** [Qwen3-ASR-0.6B](https://huggingface.co/Qwen/Qwen3-ASR-0.6B) and [Wasser1462’s ONNX conversion](https://www.modelscope.cn/api/v1/models/zengshuishui/Qwen3-ASR-onnx/repo?Revision=9c182309f7bb075f241424441add9e16c5086dfb&FilePath=README.md) use [Apache-2.0](licenses/Apache-2.0.txt). The [pinned mirror](https://huggingface.co/csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25/tree/68818b2313fe77bd06f6a7c5068ff3ef59d02b8a) identifies the conversion source. The three ONNX files and three tokenizer files match the [converter’s checksums](https://www.modelscope.cn/api/v1/models/zengshuishui/Qwen3-ASR-onnx/repo/files?Revision=9c182309f7bb075f241424441add9e16c5086dfb&Recursive=true) under `model_0.6B/` and `tokenizer/`.

**Speech boundaries.** The worker uses `model.onnx` from the [sherpa-onnx conversion](https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-segmentation-models) of [pyannote segmentation 3.0](https://huggingface.co/pyannote/segmentation-3.0). Both use MIT. The [archive notice](licenses/sherpa-pyannote-MIT.txt) credits CNRS in 2022 and the [original model notice](licenses/pyannote-segmentation-3.0-MIT.txt) credits CNRS in 2023. Direct access to the original model on Hugging Face has a separate access form.

**Speaker grouping.** The [ERes2Net-Base v1.0.1 checkpoint](https://www.modelscope.cn/api/v1/models/iic/speech_eres2net_base_sv_zh-cn_3dspeaker_16k/repo?Revision=ee1963756e0b5332494aae640b11f20114e32954&FilePath=README.md) from [3D-Speaker by ModelScope](https://github.com/modelscope/3D-Speaker) uses Apache-2.0. The ONNX metadata identifies this model. The [sherpa-onnx release](https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-recongition-models) and [mirrored export](https://huggingface.co/csukuangfj/speaker-embedding-models/blob/3b5eb92b942ace929e479b6987108d291438547f/3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx) from the [export workflow](https://github.com/csukuangfj/sherpa-onnx/actions/runs/44482468862) match the installer’s checksum. The [project clarification](https://github.com/modelscope/3D-Speaker/issues/268#issuecomment-6264833842) covers checkpoint and conversion rights. It does not certify this binary.

## Packages and binary distributions

[package-lock.json](package-lock.json) lists npm versions, integrity hashes and declared licenses. Next.js, React, React DOM, better-sqlite3 and the pi.dev inference SDK use MIT. The Bedrock SDK and Playwright test runner use Apache-2.0. For `opencc-js`, keep `LICENSE` (MIT code) and `THIRD_PARTY_LICENSES.md` (Apache-2.0 dictionary data). Other dependencies include BSD and ISC code and [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) data from [Can I use](https://caniuse.com/) via `caniuse-lite`.

The optional Python worker uses sherpa-onnx and opencc-python-reimplemented (Apache-2.0), NumPy and PyAV (BSD-3-Clause). Check wheel-specific notices for OpenCC dictionaries, ONNX Runtime, FFmpeg, codecs and other native libraries.

Before sharing a build or container, inventory its packages and base image, preserve license texts and notices, identify changes and supply required corresponding source.

[sharp](https://github.com/lovell/sharp) uses Apache-2.0, copyright 2013 Lovell Fuller and others. Its [prebuilt libvips packages](https://github.com/lovell/sharp-libvips) include LGPL-3.0-or-later libraries and other components. Check the target platform’s `@img` package READMEs, including Windows and WebAssembly variants. For covered combined works, follow [LGPLv3 section 4](https://opensource.org/license/lgpl-3-0), including GPL and LGPL texts and a way to replace or relink the library.
