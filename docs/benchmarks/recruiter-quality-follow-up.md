# Interview debrief and application citation follow-up

12 December 2026 · Fictional agency records · Independent AI assessment

This follow-up investigates two problems from the [original audit](recruiter-quality-audit.md). Both interview debriefs were withheld, and some application follow-ups used a job requirement without linking the brief. All original scores and denominators remain unchanged.

## Interview debrief

**Both versions returned the same visible text on every pair. Four of six answers per version were ready for a recruiter to use directly.** This comparison found no regression and no gain. The six tasks did not reproduce the two earlier withheld results.

| Measure | Previous version | Debrief candidate |
| --- | ---: | ---: |
| Answers shown | 6/6 | 6/6 |
| Exact quotes in displayed answers | 6/6 | 6/6 |
| Full factual and source fidelity | 6/6 | 6/6 |
| All requested points covered | 5/6 | 5/6 |
| Practical, neutral follow-up | 5/6 | 5/6 |
| Full language score | 6/6 | 6/6 |
| Full usefulness score | 4/6 | 4/6 |
| **Ready to use** | **4/6** | **4/6** |
| Ready in English | 2/3 | 2/3 |
| Ready in Hong Kong Traditional Chinese | 2/3 | 2/3 |
| Material factual errors among answers shown | 0/6 | 0/6 |

The two weaker answers needed different edits. One invited the speaker to describe an example without identifying which step or handoff to explain. The other quoted a change of responsibility accurately but left out the earlier division of work. A recruiter would have to reopen the transcript to compare both periods.

Every displayed quote matched the approved candidate turn. The application builds the spoken question and listening cue locally from a model-selected topic and focus. Those results apply to the combined workflow. They do not measure unaided model writing.

The 12 requests ran from 13:19:07 to 13:19:16 Hong Kong time. All 12 returned HTTP 200 and declared the selected model. No synthetic privacy marker triggered the transport guard. Forty-four scheduler samples spanning the run and a one-second margin either side showed at most one active request and no queue. Brief waits between samples remain possible.

The reviewer registered six fresh fictional tasks at 13:09:43 Hong Kong time, before receiving the revision. Three were in English and three in Hong Kong Traditional Chinese. The tasks tested whether the answer preserves the speaker’s actions, separates approval from execution, respects denials and changes in responsibility, and draws an appropriate follow-up from short statements. The engineering team received no new questions or grading anchors.

Each task ran once per version through the same in-process API harness as the original audit, including an approved evidence preview, the Pi SDK and the private Qwen service. Request order alternated by task. The review packet hid build names and timing, with each build appearing on the left three times. An AI reviewer scored the displayed content before revealing the assignment. Distinctive wording can still reveal which approach a response uses.

The original five dimensions and thresholds applied. Direct use requires correct source and attribution, full coverage, a targeted neutral question, usable language, and an actionable answer. A visible quotation can supply an essential fact. Missing answers count as zero. The sample is too small to estimate general reliability, and no practicing recruiter participated.

## Job brief links in application follow-ups

The same combined candidate passed **11 of 11 initial API checks** using a simulated provider. The checks covered English and Hong Kong Traditional Chinese duties, a selected second section of a long brief, explicit and typed evidence restrictions, title-only and language-mismatched records, and a brief that changed during a request. The scripted responses included fabricated metadata and attempted to attach an unapproved job reference.

The application supplied its own exact job excerpt when the question quoted a shared requirement. Restricted cases exposed no secondary job reference. Changing the brief before release withheld the result. These are source-handling checks. They measure neither model quality nor the experience of opening a link in a browser.

Two additional probes revealed a separate issue in both languages. A job duty that mentioned a discrepancy triggered a rewrite intended for unsupported interview assumptions. The question lost its job quotation and assumed that the applicant had performed a check. The reference remained visible in the returned metadata. The combined candidate therefore passed **11 of 13 checks** including these later probes.

### Correction and recheck

The patched application passed **13 of 13 checks** with the same simulated responses. It now preserves the quoted job duty and asks whether the applicant has a relevant example. The 11 earlier cases returned the same checked fields on both builds. Only the free-question module changed among the captured API and library files. The live debrief scores above still refer to the combined candidate before this correction.

## Default questions with restricted evidence

A separate **offline** check left the free question blank. It covered eight source selections, one or two applicants and both languages, for 32 distinct API previews. The citation patch kept the approved source types within scope in all 32 previews, but 24 default questions still asked for comparison against a job brief that was absent. The mismatch affected the profile, interview and four combined selections.

The revised default asks what the selected evidence records, what remains uncertain and which follow-up to ask each person. All 32 previews now match the selected sources. The source types stayed the same across all 32 pairs. The unrestricted and application-only defaults were unchanged. The same 13 simulated citation checks also passed on this version. These checks made no inference requests and cannot establish a change in model answer quality.

## Audit trail

The hashes below use the [original audit’s](recruiter-quality-audit.md) application digest method. The project lead nominated the combined candidate before the first live attempt. It received the same local citation checks as the earlier stand-alone link revision.

| Artifact | SHA-256 |
| --- | --- |
| Previous application | `3236b4c35314034f47bf4738f57cc61815da9e5f72bad053c0df385a2e246715` |
| Combined candidate | `881de66c9ae9a682a0550f7bab4167c14b0f32cbfe570163e939734e014455f3` |
| Citation patch | `5049e76511185e25b7094d042b56809298a6bb3baf2412e5cd7009ea726a60aa` |
| Revised default questions | `e8f28da35b366dc6d9ec566c539179ae7841ecc0eb71909d94d7ad4cd7c5aea8` |
| Earlier link-only candidate | `d2ca6fd14de66a41422ffa4b93ed471ddf89242bc93495fec4ab31e25c989218` |
| Private six-task set | `5130ea97b62d34283921abef276850c0105bc1e56458b39b40db5f58e120671c` |
| Preregistration manifest | `1252d91e5b3ea4c953649ca6e158f745a1a5075169da80b3055bd71b4b83d99a` |
| Candidate and run manifest | `ec72fc0e9aed8b8bbb23f99cc0dfbd3694e658b120530ba3120b86c037c85dbb` |
| Masked grades and rationales | `7d74ff39273bd81657dadb85185467cb26ec765eb9faa4651f94b6580f8a1586` |

The private probes and outputs remain sealed. The public replay in the original audit exercises the two earlier debrief examples. It cannot reproduce this independent six-task assessment.
