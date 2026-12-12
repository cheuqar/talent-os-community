# Prepare an interview or debrief a recording

The [Recruiter assistant](assistant.md) can help a recruiter decide what to ask. It keeps a role requirement, a profile statement and a candidate’s own words separate. The recruiter checks the evidence and makes any hiring decision.

## Try the North Pier recording

In the [North Pier demo](../README.md#try-north-pier-retail), sign in as `lead`, open **Interviews** and choose **Opening shift handover**. Play Morgan Lau’s turn at **0:14**. Listen for who checked each cashier’s work and who signed the checklist.

Select **Interview debrief and follow-up**, then **Preview evidence**. Under **A5**, follow the timestamp back to version 1 of the recording. The excerpt is available locally before a model is selected. Your own recordings can follow the same path once an opening manager reviews their transcripts.

![Morgan Lau’s reviewed interview, with the two speakers identified and the answer about the supervisor’s sign-off selected at 0:14](media/interview-handover.png)

## Prepare for a meeting

1. Open a candidate in **Talent directory**. Beside the relevant application, choose **Prepare for an interview**. You can also choose this task in the assistant and select one opening and one candidate.
2. Add a reviewed interview passage only if it helps. You can type a focus such as “Which checks did the person perform personally?” A blank question uses the task’s own prompt.
3. Choose **Preview evidence**. Check the role brief and the candidate’s record separately. An application by itself establishes no work experience, so you may see a role-only plan. If a brief or profile spans several sections, choose the relevant passage before sharing.
4. After a model request, use the role scenario to explore how the person would approach the work. Use the separate experience question to ask about an example. The **Listen for** cue helps you identify what still needs checking.

## Debrief a recording

Open [Interviews](interviews.md), review the transcript and confirm who spoke each turn. A candidate’s name alone cannot replace the reviewed speaker role. On the latest reviewed version, choose **Interview debrief and follow-up**. The assistant starts at the first passage containing confirmed candidate speech. You can choose another passage before previewing.

The debrief uses only the selected candidate’s confirmed statements in that recording. It leaves out the profile, role brief, interviewer’s questions and unidentified speakers. A new draft makes earlier reviewed passages unavailable to new requests. Open the latest version, correct any errors and review it again.

Each passage contains at most 12 excerpts and 4,000 characters of the original transcript. A very long turn may span several passages. Its links return to the start of the turn, so play forward to hear the selected words. Automatic masking checks the full turn for recognised names and contact patterns before splitting it. Review each excerpt yourself, since this cannot catch every identifying detail. The selector shows the recording, revision and passage number. The precise time range and candidate excerpt count help distinguish similar passages.

## Choose what can leave the workspace

Previewing the evidence makes no model request. In either interview task, clear **Include A3 in this request** or the corresponding checkbox to exclude a turn. An excluded turn stays visible under **Local only**, retains its source ID and cannot be cited by the model. Changing the selection resets approval. Clearing the last turn keeps the entire request local, including any role or profile material. For preparation without interview evidence, choose **Exclude transcripts** in the passage menu.

A passage consisting entirely of recognised short replies such as “Yes” or “I don’t know” gives you a local clarification question instead of a model request. A fuller passage may be more useful.

Only an opening manager with permission to share the material may send it. Read the actual excerpts and question for identifying or confidential details. Select the provider and model, confirm this request and separately confirm consent to share the selected transcript with that provider. A self-hosted Qwen request also leaves the workspace for the configured server. Selecting a model alone sends nothing.

## Use a citation on the call

A result might show **A3 · v2 · 0:07.125** beside “I matched refunds to receipts, but finance approved the report.” Open the citation to hear that point in version 2. The example distinguishes checking from approval. A useful question would be “What checks did you use to verify the work?”

The model selects an excerpt, a literal topic inside it and a type of question. The app supplies the question wording and listening cue in English or Traditional Chinese. Quotes remain in the source language. A short candidate statement appears in full to preserve qualifications.

One answer can describe several people’s responsibilities. When the model picks separate topics about work and sign-off in the same statement, the app checks each against its own quotation and can combine them into one question with one timestamp. A second person’s role stays visible in the original statement.

If a debrief reply cannot be verified, the error remains visible. **Local prompt** offers a preset clarification question. It adds nothing to your conversation or copied notes. The app will only make another request after you confirm again.

The app checks the excerpt and topic against the same source, including the boundaries of words and numbers. For example, “18 orders” cannot be taken from “218 orders”. If the model substitutes a straight apostrophe for a curly one, the app can recover a unique matching span from that source. It uses the original characters. An ambiguous substitution or a changed figure fails validation.

A lone pronoun cannot anchor a question. For an explicit denial such as “I did not authorize taxi payments”, the assistant can ask which parts were outside the person’s role. This safeguard recognises common English and Chinese phrasing. Check the original statement for indirect wording, sarcasm or a correction in a later turn.

**Follow up on A3** prepares a new local preview for the cited passage alone. You may shorten the quote to exact consecutive words. Keep enough context to preserve corrections, limits and uncertainty. Check the fresh preview and approvals before sending again. Only the current request goes to the model.

**Copy notes** rechecks the original selection and current permissions, then copies that turn’s questions, listening cues, quotations and workspace links. It never copies excluded turns or grants access to another user. Keep copied material private. Withdrawing a recording prevents new access and later copy attempts. It cannot recall copies already made or data previously shared with a provider.

A valid citation establishes what the reviewed record contains. It does not independently verify a candidate’s claim or guarantee that the question is useful. Return to the recording if the speaker, correction or qualification is unclear.

A [measured recording-to-debrief walkthrough](benchmarks/interview-debrief.md) follows one fictional conversation from local audio through reviewed quotes and timestamped playback.
