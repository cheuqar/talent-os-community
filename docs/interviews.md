# Review an interview

English is the default. Use **Language / 語言** to switch to Traditional Chinese. Names and transcript text stay in the original language. A topic may show an English title supplied by the workspace operator. All times are displayed in Hong Kong time.

Open **Interviews** from the main menu, an opening or an applicant's profile. The opening's read permission covers the recording and transcript history. A manager can add a recording, run transcription and review a draft. An applicant must already be associated with the selected opening.

1. Choose **New interview** if the recorder is closed. Choose the opening and candidate. For applicants with the same name, check the short identifier beside the name. For an existing recording, select **Upload audio** and enter the original Hong Kong date and time if known. Leaving the time blank displays the upload time with a separate label.
2. Confirm that all participants agreed to recording, local transcription and speaker grouping. Changing the opening, person or file clears that confirmation. To record live, choose **Start recording**, allow microphone access and choose **Stop recording** when finished. The browser records the start time. Use a loopback or HTTPS address.
3. Play the preview and choose **Save recording only** or **Save and transcribe**. The workspace saves the original recording first. Repeating the same upload for the same application reopens the existing record unless it was withdrawn. WAV, MP3, M4A, WebM, OGG and FLAC files up to 128 MiB are accepted. Browser playback depends on codec support.
4. Select a timestamp to replay a passage. Choose **Edit and review** to correct words, speaker names and times. **Rename a speaker throughout** changes all occurrences of a label. Verify every turn, especially where voices overlap or a speaker switches languages. Automated labels only group similar voices within this recording. The worker does not maintain a voiceprint directory. When Chinese text is normalized to Hong Kong Traditional Chinese, **Show original recognition** shows the original recognition in that machine draft.
5. Check the role beside each speaker. Choose **Candidate**, **Interviewer** or **Unidentified**. A matching name or a role label suggests an initial choice. Use **Unidentified** whenever the voice is unclear.
6. **Save draft** saves an unreviewed revision. **Mark as reviewed** records the speaker roles in that version. Renaming an applicant later leaves those roles unchanged. Older reviews without saved roles recognize only explicit role labels. A new draft or transcription keeps earlier versions and requires a new review. Only a current, reviewed excerpt can be selected in the [recruiter assistant](assistant.md), where external sharing needs a separate confirmation.

## Withdraw or correct a recording

If someone withdraws consent or a recording was filed against the wrong application, open its latest version and select **Withdraw recording**. Enter a short reason without copying sensitive interview details, confirm the scope and submit. Access to playback, transcript history, transcription and assistant evidence ends for that record. The workspace retains the original and an audit entry. Withdrawal cannot recall material already downloaded or shared.

Opening managers can use **Withdrawn recordings** to identify the record by its date, previous association and withdrawal reason. This queue has no playback or transcript preview. Keep the record withdrawn until you have fresh consent. Select the intended opening and applicant and confirm the new consent.

- Restoring to the same application creates an unreviewed draft. Check it again before marking it as reviewed.
- Correcting to another application requires management rights on both openings. The corrected record receives a new link and only the original audio and recording time. Transcribe or enter a fresh draft and review it. The previous title and transcript stay sealed. Correcting back to the first application also requires fresh consent and creates a new record. Both earlier links remain closed.

## Optional local speech models

Recording, playback and **Manual transcript** work without speech models. To enable recognition, run the following from the project root as the account that runs Talent OS. Use Python 3.11 or 3.12 with venv and pip support.

```sh
python3.12 scripts/setup-interviews-asr.py
```

The installer fetches Python wheels and approximately 1 GB of models, verifies model checksums and stores them under `~/.local/share/talent-os-community/asr`. Set `TALENT_ASR_HOME` to the same absolute directory for setup and serving if another location is preferred. Refresh the page after installation. Keep the model directory outside the repository.

The worker runs [Qwen3-ASR-0.6B](https://huggingface.co/Qwen/Qwen3-ASR-0.6B) through [sherpa-onnx](https://k2-fsa.github.io/sherpa/onnx/c-api/html/offline_asr.html) with [speaker segmentation and clustering](https://k2-fsa.github.io/sherpa/onnx/speaker-diarization/index.html). Inference reads audio over a local pipe. No LM Studio server, provider credential or network connection is required during transcription. Audio and transcript versions stay in the organization's SQLite database. Protect [workspace backups](workspaces.md) accordingly.

If a model is missing, speech is unclear or processing fails, the saved audio remains available. Use **Transcribe** or **Transcribe again** after resolving the issue. The worker processes one recording at a time per app process, limits decoded audio to four hours and stops after 30 minutes of computation. Split long files before upload if necessary.

## Verify with fictional speech

The default browser test uses a generated PCM tone and manual notes. To also exercise the installed model with a fictional speech clip, run the following from the project root.

```sh
TALENT_TEST_INTERVIEW_WAV=/path/to/fictional-speech.wav node --test tests/interviews.test.mjs
```
