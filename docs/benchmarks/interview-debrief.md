# Fictional interview through the production app

Verified 12 December 2026 at 12:45 HKT in a disposable workspace using headless Chromium.

## On-device speech

An original six-turn dialogue was synthesized with two macOS voices and combined into one 17.159 s, 16 kHz mono WAV. Save and transcribe used Qwen3-ASR-0.6B with automatic speaker grouping. Draft v1 matched the script word for word on 6/6 turns. Each of the six script midpoints was matched to the expected anonymous voice. The largest endpoint difference was 116 ms. Upload to draft took 5.784 s.

The test compared every draft line with the script, assigned interviewer and candidate roles to their respective voice groups and explicitly marked v2 reviewed. Transcript text required no correction. Reopening v1 and retrieving the original audio verified that both were unchanged.

## Hosted text inference

The automated browser run separately confirmed material and transcript sharing for the fictional fixture. A request observer checked Pi’s actual outbound user content against the approved preview. It contained only the task, alias and three candidate excerpts (A3, A5, A7). It contained no audio, interviewer questions, recording identifier or workspace links. The existing AWS endpoint returned HTTP 200 and confirmed Qwen/Qwen4-35B-A3B. This one call took 1301 ms as measured through the model stream.

The model returned 3/3 exact quotes and 3/3 exact topics. The app rendered the questions and listening cues locally. Each citation opened the highlighted turn in v2. Muted Chromium playback advanced from every linked time.

| ID | Player time (s) | Exact reviewed statement | Guided question |
|---|---:|---|---|
| A3 | 3.625 | I checked refund totals for three shops against receipts. | You mentioned “refund totals for three shops”. Could you walk me through one example, step by step? |
| A5 | 9.127 | My manager approved the final report. | You mentioned “My manager approved the final report”. What could you confirm first-hand and what was outside your role? |
| A7 | 13.801 | I compared receipt numbers with online order records. | You mentioned “receipt numbers with online order records”. What checks, if any, did you use to verify the work? |

These results cover one controlled dialogue. Real interviews vary with noise, overlapping voices, language and speaker similarity. The recruiter checks the transcript, speaker roles and permission to share. See the [speaker benchmark](interview-speakers.md) for harder cases and the [interview assistant guide](../interview-assistant.md) to try the workflow.

Original WAV SHA-256 9b35823fee3024885db63573a595b7bdb292c77949d5790440573c9814804c99
