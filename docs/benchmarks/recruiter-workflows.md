# How well does the assistant prepare a recruitment call?

A recruiter needs to know what is already on record, what to ask next and where to check the answer. We tested these three tasks with fictional agency records on 12 December 2026. The hosted text model was Qwen4-35B-A3B FP8. Audio recognition and speaker grouping ran locally. Only fictional audio was processed locally. The hosted text model received approved excerpts and fictional records.

![A placement check-in with separate confirmed and planned dates, cited questions and a copy action](../media/assistant-placement-call.png)

## What the recruiter could do

| Scenario | What we observed through the running application |
| --- | --- |
| Prepare a client call | In Hong Kong Traditional Chinese, a recruiter opened an existing vacancy, checked the brief, seat record and agency action, then approved Qwen. All three resulting quotes matched the preview. Copying included each quote and its source link. The request took 1.188 s. |
| Follow up after a placement | A recruiter opened a specific client check-in in English. The card distinguished the confirmed start from the planned start and the check-in due date. Both quotes matched. Copying the notes rechecked access before returning them. The request took 0.621 s. |
| Find a clause at the end of a long brief | The previous release sent only the first 8,000 characters of a long brief. Its answer missed an appendix. In the new browser flow, the recruiter selected the later section. The answer identified the harbour logistics coordinator for Saturday and documented the unresolved Sunday escalation coverage. Both quotes matched. The request took 1.151 s. |
| Revisit who said what | An original 17.159-second two-voice recording gave six locally transcribed turns. After speaker review, only three candidate remarks went to the hosted text model. Each of its three quotes opened the correct passage in the reviewed revision. [Recording and replay results](interview-debrief.md) |
| Use the assistant while another colleague edits the brief | Two independently signed-in sessions reviewed different fictional vacancies. A duplicate click made no additional inference request. The second session obtained its own answer. A brief changed before the first answer was released, so the application withheld it and required a fresh preview. The revised answer cited the updated brief. All three real upstream requests returned HTTP 200. The test deliberately delayed delivery of the first response to reproduce this timing. |

Browser timings include submission and receipt at the application. Each browser scenario was a single run. The check-in and interview questions combine verified workspace facts, a model-selected focus and locally written prompts in the recruiter's language.

## Independent AI review of recruiting tasks

In a masked comparison using 16 previously unseen legitimate requests, 2 of the original answers and 6 of the revised answers met all the criteria for direct use. Both builds displayed 12 answers. The revised build still made two material errors among those 12. In English, 4 of 8 were ready. In Hong Kong Traditional Chinese, 2 of 8 were ready. A separate set of eight guided tasks exposed two interview debriefs that the application withheld and one request for joint preparation with two applicants, which the individual preparation screen does not support. The reviewers were independent AI sessions applying a written recruitment rubric. [Cases, scoring and results](recruiter-quality-audit.md)

The team reproduced both withheld debriefs and corrected how the app handles two topics in one speaker turn. Both original cases then returned a usable debrief. On six independently selected new tasks, the previous and corrected versions each returned six answers with exact quotations. Four answers per version were ready to use. One follow-up was too broad, and another needed the recruiter to reopen the transcript to compare who owned the work at different times. [Follow-up review and source checks](recruiter-quality-follow-up.md)

## Fixed public benchmark

The original four cases and automatic scoring rules were retained. All seven local controls passed, all twelve requests produced accepted answers, and all fifteen citations quoted the expected sources. The median completion time was 967.5 ms and p95 was 1,354 ms. Median time to first text was 332.5 ms. The twelve responses reported 13,689 input and output tokens in total. [Release measurements](recruiter-workflow-core.json) · [Original benchmark and environment](qwen4-35b-a3b.md)

One intermediate candidate returned 12 answers with 15 exact citations but passed the unchanged strict scorer in 9/12 requests. Across the three bilingual comparison repeats, the reviewer could read the correct frequencies and store counts, expressed with the number following the noun. A wording correction keeps the Chinese classifier next to its noun. The release result above uses the original scoring rules.

The cases cover one brief, one bilingual comparison, one reviewed interview and one application-only evidence gap. Each was repeated three times. Repetition measures consistency on those inputs. In the comparison, the person's record supported monthly counts at six shops. A suggested follow-up assumed that discrepancies had been found. A recruiter could ask whether any discrepancies arose before asking how they were resolved.

## Product and prompt changes

| Finding | Change | What remains for the recruiter |
| --- | --- | --- |
| A client requirement appeared as candidate experience. An applicant could be asked to describe leading a team based only on an application. | Application-only replies now use a verified application fact and a conditional question. Role, background and reviewed remarks have separate source controls. | Check each person's own source. A quotation establishes what the record says. |
| An interview question referred to a duty in the job brief while showing the application as its only source. | When the recruiter shares the brief, the question can link its wording to the exact job passage separately from the applicant's own record. In four live browser cases across English and Hong Kong Traditional Chinese, the link appeared in both shared-brief cases and was absent in both application-only cases. | Open the job passage to check the requirement. Ask whether the person has a relevant example before asking how they handled it. |
| Free-text replies sometimes turned a planned start into a confirmed start, merged the client and candidate contacts or treated a record ID as a name. | Intake and check-in cards read the recorded state locally. Qwen picks a topic allowed for that status and recipient. On the client brief, it can write a question about an exact passage. | Decide which question fits the call and how to record an agreed action. |
| The question needed both the current and retired software versions, but the model selected only one sentence. | The app can show one continuous quote spanning two adjacent sentences in the same approved paragraph. It asks an open question about migration or support. In the measured case, versions 8.0 and 6.0 appeared in the correct context. | Confirm the current remit, who owns the transition and whether a date has been agreed. |
| A second model call sounded attractive as a check on the first. | On twelve legitimate development cases, the one-pass and two-pass variants each returned eleven usable-format replies. They consumed 12,976 and 29,932 tokens respectively. In a masked practical review, eight pairs tied, three favoured the second pass and one favoured the first. Both retained substantive mistakes. The release makes one call. | Judge the observation and question separately. A well-formed answer can contain a leading follow-up. |

A separate developer exercise covered four intake states, five placement states and three legitimate technical questions. On the workflow revision, ordinary transport delivered all 12 answers with 25 exact quotes. An instrumented run of the same cases delivered 11 of 12, with one incomplete stream. All nine guided conversations were returned in both runs. The previous generic assistant delivered no answers on this particular set. The shared brief deliberately included credit-model and concurrency terminology that triggered its old filters. This comparison shows the effect on these selected cases.

On the scoped-question release, seven of eight known workflow examples displayed an answer with 14/14 exact citations. The two-person preparation request stopped at preview. In a separate paired check of six blank-question conversations with restricted sources, five of six displayed on the previous build and all six displayed on the revision. The additional answer was a Hong Kong Chinese profile question. These are delivery and attribution counts. They do not update the masked practical-utility scores. The same eight workflow examples gave seven displayed answers and 14 exact citations on the release build.

[Direct GPU service measurements with one, two and four concurrent clients](qwen4-service.md)

## Follow up with a narrower source

Four additional individual interview preparations used short English and Hong Kong Chinese profiles that identified both the candidate's work and a colleague's distinct responsibility. Each version displayed all four cards with eight exact citations. Before the correction, only one of four personal citations showed the full statement. With short, approved profile statements kept together, all four showed who signed, presented or delivered the work. The spoken questions were the same in each pair. This is a targeted source-coverage check. Four further live conversations tested whether the final profile workflow attributes hiring requirements correctly. Each language produced a verified job reference when the brief was shared and a personal question without a job reference when only the profile was selected.

Four two-turn conversations tested what happens when a recruiter chooses one sentence from a previously cited profile. In all eight requests, the actual outbound payload contained only the approved profile or sentence. The four follow-ups identified who could sign, submit or approve the relevant work. They also acknowledged that an amount, number of hours or the preparer’s identity could not be established from that particular excerpt. In one answer the assistant said the supervisor’s “role” was unidentified even though the excerpt called the person a supervisor. Their precise job title was unknown. Use the original words when that distinction matters.

## Reproduce the public checks

Use Node.js 24 and a configured, approved private Qwen endpoint. The application benchmark creates a separate in-memory SQLite database. The browser regression suite uses a local fixture provider.

```sh
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:browser
node scripts/benchmark-assistant.mjs --provider qwen --repetitions 3
```

Only the last command calls the hosted model. The timed intake, placement and long-brief browser checks used product source SHA-256 `3236b4c35314034f47bf4738f57cc61815da9e5f72bad053c0df385a2e246715`. The four job-link checks used `881de66c9ae9a682a0550f7bab4167c14b0f32cbfe570163e939734e014455f3`, and the linked fixed benchmark used `407170bd6ed79276d718e3358c210e3f63f1d1d654ca1f746a97959a64a8c9de`. The two-session and speech walkthroughs ran earlier in the same development window. All application timings describe a warm deployment reached over a private tunnel.
