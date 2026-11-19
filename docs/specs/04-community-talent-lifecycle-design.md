# Talent OS Community Edition · product and UX proposal

19 November 2026 · Brain and Design chat · owner-selected first-release scope; detailed UX remains a proposal

This proposal covers the agency workflow and a future in-house HR workflow. The current application has candidate and opening records, interview forms and summaries, a copilot, and a recorder with backup and retry. The work queue, broader pipeline and employee operations below describe the proposed experience. Existing records, evidence links, rubric snapshots and interview URLs must survive the transition.

## How the agency organizes work

A client can issue a standalone opening or a hiring batch spanning several roles. Each opening can authorize several hires. Use client → optional hiring batch → opening for navigation, seats for headcount, and candidate–opening applications for the pipeline. Today and team views cross these boundaries within the viewer’s grants. The [portfolio design](07-agency-portfolio-and-batch-design.md) specifies intake, ownership, exceptions and the twelve-seat reconciliation example.

## A manager's day

At 09:00 a consultant sees a shortlist awaiting client feedback, an interview at 11:00 and an unconfirmed Monday start. Each row opens the relevant application or placement with one action. After a call, the consultant can record the outcome, assign the next action and return to the same filtered queue. A team lead can switch from Mine to Team to pick up work when a colleague is away.

## First-release navigation

| Destination | First view | What the consultant can finish here |
|---|---|---|
| Today | Overdue client responses, today’s interviews, start confirmations and placement check-ins | Prepare, review, assign, complete or defer a dated action. Show who owes whom a response. |
| Clients & openings | Client accounts with hiring batches and individual openings, authorized headcount, owners and overdue actions | Agree the brief, open its pipeline, review a client-specific shortlist, export the approved submission and record the client’s response. |
| Candidates | Searchable talent pool with availability, source and last verification date | Review evidence, check for conflicting submissions and track each application independently. |
| Placements | Accepted offers awaiting start, confirmed starts, due follow-ups and closed placements | Confirm or revise a start, record candidate and client feedback separately, assign an issue or close the follow-up. |
| Reports | Openings waiting on feedback, time from submission to response, confirmed starts and overdue check-ins | Open the underlying permitted records with the same client, consultant and date filters. |

Desktop uses a compact left navigation, a central work list, and an optional detail or assistant panel. On a phone the selected item opens as a full page, Back restores the list, and the primary action stays within thumb reach. Use type, spacing and short status labels to establish hierarchy. Color supplements text. All stage changes have a keyboard-accessible menu, including on boards. Preserve Hong Kong Traditional Chinese UI and English domain terms; allow long names and mixed-language notes to wrap.

Example Today composition, using fictional entries:

    Today                         My work ▾     Thursday 19 Nov ▾
    Needs attention
    Panel feedback due yesterday  Data Engineer · Round 2      Review feedback
    Start awaiting confirmation   Operations · Monday start    Confirm start
    On the calendar
    11:00  Screening interview    Data Engineer · 30 minutes  Open brief
    Upcoming
    Friday  Client check-in       Operations · Placement       Log follow-up

The first empty workspace offers “Create opening” or “Add hiring batch” and an optional fictional demo. A cleared queue shows the next scheduled item. A failed save keeps the draft visible. After a concurrent edit, show what changed before letting the manager apply their version.

## Lifecycle and proposed release sequence

| Stage | Work the community app should cover | Outcome and handoff |
|---|---|---|
| Workforce need and intake | Request role or replacement, record headcount, budget, owner and sign-off; derive JD and interview kit for review | Approved opening with named hiring manager and next action |
| Source and screen | Talent pool, referral or CV intake, deduplication, availability, outreach history, requirement-by-requirement evidence and missing information | Application for a specific opening, screening decision and reason |
| Interview and decide | Schedule/reschedule, interviewer kit, capture consent and notes, preserve audio, retry transcription, edit speaker labels and review the evidence behind a draft | Human-reviewed feedback, cross-round coverage, decision or follow-up |
| Offer or placement | Version terms, track approver, expiry, response, declined or withdrawn outcomes, and start date | Accepted offer creates one onboarding case; agency mode creates a placement follow-up |
| Join and establish | Preboarding, documents, equipment, orientation, owners, dependencies, start-date changes and probation check-in | HR sees outstanding items and records the probation outcome |
| Support and develop | Employee requests including leave, manager check-ins, review cycles, goals, skills, training, internal opportunities, role/manager changes | Employee or manager sees status, decision, next step and appropriate record history |
| Leave and reconnect | Resignation or departure, handover, equipment return, access closure, exit interview and opt-in alumni/rehire status | Closed employment period with outstanding work visible until resolved |

**Owner-selected first release — agency recruitment through placement and follow-up.** From a client mandate, a consultant sources and screens candidates, prepares a reviewed client submission, tracks interviews and feedback, records an offer and its response, verifies the actual start and follows up with both parties. Capture the submission version, recipient, date and response. Keep internal interview notes out of the client pack. An accepted offer opens a pending placement. Count it as a confirmed start only when the consultant records that outcome. A delayed start reschedules future check-ins; a failed start or early departure preserves the history and lets the consultant reopen the search. Offer withdrawal, candidate decline and client rejection close only the affected application.

In-house onboarding, probation and the employee operations described in the lifecycle map are later product scope. Check-in timing is configurable by placement. Commercial fee tracking, invoicing and replacement-guarantee calculations remain open design questions. A paid AI account is optional for operating the core workflows. Community deployment assumes a single organization, SQLite and private local file storage with backup/restore. Community releases use only reviewed source and fictional fixtures from this independent repository.

## Assistant and meeting experience

The assistant uses the Pi SDK and opens beside the current work. Its header identifies the record context and its composer has separate Provider and Model controls. Select OpenAI official API or OpenCode Go, then a compatible model available to that account. A selection applies to the next turn; an in-flight response finishes under its original model. Keep history readable and label replies with the provider/model that produced them. Before sending existing context to a newly selected provider, show which records and conversation context will travel and allow a fresh context. Credentials live in Settings. When a key, model or quota is unavailable, preserve the draft and offer Retry or Choose model.

A recruiter viewing an opening can ask “Which required areas still lack interview evidence?” The answer links to the permitted rubric and notes. “Prepare the next interview” drafts questions against those gaps. “Move this application to panel interview and prepare an invitation” previews the stage change and a separate communication draft. Applying the change and sending the invitation are separate actions. Employment decisions belong to the responsible manager. AI tools see only records and actions the signed-in user can access. Provider switches preserve those permissions. The chat has no general shell or filesystem tooling.

The recorder shows input source, audio level and save state. After stopping, show audio availability separately from transcript status. The manager can download saved audio, retry transcription, correct words and speaker labels, and attach reviewed excerpts to feedback with timestamps. Preserve Cantonese/English text. A transcription outage leaves notes and audio usable. For a live recording, the design target is recoverable incremental capture; current post-upload backup alone does not meet it.

Requested speech target is Qwen-Audio-3.1-ASR served locally through LM Studio. On 19 November, local LM Studio listed two embeddings and its resolver could not resolve qwen/qwen-audio-3.1-asr-flash. The QwenCloud catalogue lists the 3.1 Flash service; a search of the Qwen publisher's Hugging Face ASR models returned 1.7B and 0.6B variants. Installation of the exact model remains unresolved. Show local ASR as unavailable until an exact supported artifact loads and transcribes a synthetic clip locally. Keep hosted processing an explicit owner choice.

Provider references: [Pi SDK](https://docs.pi.dev/latest/sdk), [OpenAI model catalogue](https://developers.openai.com/api/docs/models/all), [OpenCode Go](https://opencode.ai/docs/console/go/), [Qwen speech catalogue](https://docs.qwencloud.com/models/model-list-speech-recognition).

## End-user review scenarios

1. A recruiter with two applications for one candidate reschedules one interview. Today, the opening and the candidate timeline agree; the other application keeps its stage.
2. An interviewer loses transcription mid-session. They recover the saved audio, complete manual notes and later retry without duplicate feedback or a duplicate recording.
3. A manager changes provider mid-chat. The next turn names its model, the manager sees what context will travel, and a failed request preserves their draft.
4. An accepted offer moves to pending start. A revised date updates future check-ins once. A confirmed start appears once in the placement report.
5. A consultant submitting to one client previews the recipient, version and evidence. Neither another client’s application history nor private interview notes appear in the exported pack.
6. A recruiter records a candidate check-in and an outstanding client concern. Today shows the concern’s owner and due date. An early departure can reopen the search while preserving the original placement outcome.
7. On a fresh install with no provider keys, a manager can create an opening, schedule an interview, record a human decision, and restore a backup using fictional records.
8. A lead reconciles a three-role, twelve-seat batch and a standalone opening. A consultant assigned one role sees only that role’s permitted workload, totals and candidates. Exercise the exceptions in the portfolio design.

The architect proposes architecture after product discussion, then reviews the engineer's implementation and verification results. The engineer implements the agreed slice and performs code review and regression checks. This chat performs the final end-user review with representative manager accounts and fictional records, including mobile and keyboard use. These are planned reviews; observations will be recorded after working software exists.
