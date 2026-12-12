# Local interview speaker checks

On 12 December 2026 we reproduced a merged paragraph in a 12.91-second mono recording. The previous worker recognized six sentences but attributed the entire exchange to one voice. Setting the original clustering stage to two speakers still missed multiple changes. The revised worker returned six alternating turns on that recording with automatic grouping. [Recording and review guide](../interviews.md)

## Model selection

- [Qwen3-ASR](https://github.com/QwenLM/Qwen3-ASR) recognizes speech including Cantonese and English. Its [0.6B model](https://huggingface.co/Qwen/Qwen3-ASR-0.6B) and separate [ForcedAligner](https://huggingface.co/Qwen/Qwen3-ForcedAligner-0.6B) are Apache-2.0. Talent OS uses the recognizer. The displayed times refer to speech turns. Word-level forced alignment is outside this pipeline.
- [Alibaba Cloud's Qwen-Audio-ASR Filetrans API](https://www.alibabacloud.com/help/en/model-studio/qwen-audio-asr-filetrans-http-api) offers optional mono diarization and speaker IDs. Local recognition uses no cloud endpoint.
- [LanceLRQ's Qwen3-ASR service](https://github.com/LanceLRQ/qwen3-asr-service) uses CAM++ for speaker grouping and supports persistent speaker enrollment. It was a design reference. Its [third-party notices](https://github.com/LanceLRQ/qwen3-asr-service/blob/main/THIRD_PARTY_NOTICES.md) distinguish the MIT service from its models.
- The installed [sherpa-onnx recipe](https://github.com/k2-fsa/sherpa-onnx/blob/master/python-api-examples/offline-speaker-diarization.py) combines [pyannote segmentation 3.0](https://huggingface.co/pyannote/segmentation-3.0) with 3D-Speaker ERes2Net. The segmentation model is MIT. The [sherpa-onnx code](https://github.com/k2-fsa/sherpa-onnx/blob/master/LICENSE) and [3D-Speaker code](https://github.com/modelscope/3D-Speaker/blob/main/LICENSE) use Apache-2.0. A separate [pyannote Community-1 pipeline](https://huggingface.co/pyannote/speaker-diarization-community-1) uses CC BY 4.0. We kept the existing offline ONNX installation. The [installer](../../scripts/setup-interviews-asr.py) downloads checksum-pinned model files outside the repository.

## How turns are separated

The [worker](../../scripts/interviews-asr.py) decodes mono audio at 16 kHz, estimates speech regions and looks for short pauses inside long regions. When these boundaries or an expected speaker count warrant a second pass, it extracts an in-memory embedding per fragment and clusters them across this recording. Neighbouring confident fragments from the same group can rejoin. Close voices, weak separation and simultaneous speech trigger review cues. Speaker numbers follow the first recognized appearance. The worker stores no reusable voice embeddings.

Microphone capture, file upload, delayed transcription and reprocessing use the same authenticated action. The model operates after the recording is saved. Review records the role in the selected version. A later recognition run starts a new draft without carrying identities or approval across runs.

The worker records simultaneous speech intervals before clustering. A single-speaker hint or a later merge cannot erase these intervals. [Boundary tests](../../tests/interviews-asr.py) also check a 31-second utterance interrupted at 19–22 seconds. With the audio split at 18 seconds, the warning appears on the second fragment and interruption only. A browser regression verified that changing the group name kept an individually corrected interviewer and an unidentified speaker out of the candidate role.

## Synthetic dialogue checks

The following checks used macOS 27.2.1 on Apple M4 Pro, Python 3.12.11, sherpa-onnx 2.0.4, PyAV 16.1.0, NumPy 2.5.5 and local Qwen3-ASR-0.6B INT8. Each fixture mixed separately synthesized phrases into a single mono track. We compared the voice covering each reference turn's midpoint, choosing the best one-to-one mapping of anonymous groups to reference voices. The score tests turn attribution on these examples. It does not measure word accuracy.

| Controlled case | Earlier output and midpoint matches | Revised output and midpoint matches |
| --- | --- | --- |
| Rapid English with 75 ms gaps | 1 group, 1 paragraph, 3/6 | Auto, 2 groups, 6 turns, 6/6 |
| Three-person English panel | 2 groups, 7 turns, 6/9 | Count 3, 3 groups, 9 turns, 9/9 |
| English and Cantonese, 16.71 s | 2 groups, 6/6 | Auto, 2 groups, 6/6 |
| Same dialogue with three interruptions | 2 groups, 6/6, no warnings | Auto, 2 groups, 6/6, six turns marked for overlap |
| Similar English voices | 1 group, 3/6 | Auto, 1 group, 3/6. Count 2, 2 groups, 6/6 with warnings |
| Harder similar voices | 1 group, 3/6 | Count 2, 2 groups, 4/6 with warnings |
| Single voice reading both parts | 1 group | Auto, 1 group, 6 editable passages |

A separate three-voice Cantonese and English holdout used the same six turns in a clean and an overlapping recording. We scored eligible speech **time** in 50 ms frames after excluding simultaneous speech and a 0.25-second collar around boundaries. We again chose the best one-to-one speaker assignment. Both older outputs had two labels and four paragraphs. Both new Auto outputs had three labels and six turns.

| Holdout | Earlier matched time | Revised matched time |
| --- | ---: | ---: |
| Clean, 18.42 s | 65.4% | 14.30 / 14.30 s (100%) |
| Two overlapping entries, 16.96 s | 63.9% | 11.45 / 12.20 s (93.9%) |

Two output turns carried overlap warnings in the second holdout. The score excludes the actual overlap and cannot establish correct separation of simultaneous words. Similar voices still merged, short exchanges could be mislabeled and the English term “Python” was misheard inside a Cantonese sentence. These small synthetic cases do not establish accuracy on real interviews, other microphones or other operating systems.

A separate production Chromium run used a fictional WAV both as an uploaded file and as a simulated microphone producing WebM. Both paths yielded six alternating turns. The test named two groups, reviewed all six roles, reprocessed the file and verified byte-for-byte retention of the recording and the earlier review. A recording initially saved without transcription also produced the six expected overlap warnings when transcribed later. The simulated microphone excludes physical-device testing.

## Run the dialogue checks

After [speech setup](../interviews.md#optional-local-speech-models), the optional macOS fixture generator uses installed `say` voices and FFmpeg. It writes temporary synthesized phrases outside the project and reports counts without publishing the audio. Available local voices and their versions can influence the results.

```sh
"$HOME/.local/share/talent-os-community/asr/venv/bin/python" -I scripts/benchmark-interviews.py
```

The [fixture script](../../scripts/benchmark-interviews.py) covers the first table. The independent holdout used a separate generator. For another operating system, provide a fictional WAV to the optional [local recognition test](../interviews.md#verify-with-fictional-speech).
