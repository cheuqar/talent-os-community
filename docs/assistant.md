# Recruiter assistant

Open **Recruiter assistant** to check a role brief, prepare interview questions or compare two people’s experience. **Local review only** is the default. A signed-in recruiter can compare evidence and open sources without a provider account.

The workspace starts in English. Choose **繁體中文** in the language menu for Hong Kong Traditional Chinese. Suggested questions, instructions and model answers follow your selection. Source text and quotations stay in their original language.

## Review a role or two people

1. Choose an opening. If you want to check the brief alone, leave candidate A blank. To compare experience, select A and B. The list includes the opening's applicants and profiles you curate. If two people have the same name, check the short identifier beside each name before selecting them.
2. Optionally select one reviewed interview passage per applicant. The default excludes transcripts. Each passage contains up to 12 segments and 4,000 characters. A timestamp opens the cited transcript revision and seeks to the passage in the interview workspace. A new draft removes the preceding approval from this feature until someone reviews the latest version. Lines attributed to interviewers or unidentified speakers are marked **Local only**. They never enter model requests, citations or follow-ups. Confirm the candidate’s speaker label during transcript review.
3. Enter a job-related question or leave it blank for a suggested question. For example, ask which examples show how each person managed a stock discrepancy and what details need checking.
4. Select **Preview evidence**. Check the question, job brief (J1), and each person's evidence (A1, B1 and any numbered transcript segments). The links open the original records. A profile includes the headline and background visible to its curator. An application alone establishes only that a person applied. A note flags any opening or profile text shortened to 8,000 characters.
5. For optional AI assistance, select a configured provider and model in **Review mode**. An opening manager must review the excerpts and explicitly confirm permission to send. A transcript requires separate permission to share with that provider. Select **Ask the assistant** to send one request. The server binds approval to the current session, preview, provider and model. Changing the provider or model clears the confirmation and invalidates the previous approval for the new selection. Changing the question or sources requires a new preview.

Check each observation against the original evidence. A returned quote must occur in a supplied excerpt for the corresponding person or role. Matching text cannot establish the truth of a claim, identify an uncertain speaker or guarantee the model's interpretation. Treat missing evidence as an open question. Human recruiters own hiring decisions. The assistant cannot advance applications, issue offers, contact people or change records.

## Follow up on a citation

Select **Follow up on A1** beside a cited answer to start a new local preview. The assistant copies the suggested question and the exact quote into editable fields. A follow-up on a candidate includes that excerpt and the role brief. A follow-up on the brief uses only the quoted passage. Other candidates’ evidence and earlier messages stay out of the request.

You can rewrite the question and shorten the quotation to a continuous passage from the source. After editing, select **Preview evidence** again. Choose another provider or model at any time and confirm the new request. Each use of a transcript needs fresh consent. If a source changes, remove the excerpt and review the current record before sending.

Expand a turn under **Conversation** to review its provider, model, question, evidence and suggested follow-up. Use **Clear conversation** to discard the turns and the current draft. They live only in the current page’s memory. Changing the opening, candidate selection, interview passage, organisation or language clears them. Refreshing the page or leaving the assistant also clears them.

## Configure optional providers

The public `npm run demo` launcher sets `TALENT_DEMO_LOCAL_ONLY=1` by default. This disables provider requests even when API keys are present in an environment file. To test optional AI with fictional data, an operator can explicitly set `TALENT_DEMO_CLOUD=1` before starting that launcher. Keep local-only mode enabled for public demonstrations. The private workspace uses its server configuration.

The server uses the [pi.dev inference SDK](https://github.com/earendil-works/pi/tree/main/packages/ai) with two built-in providers. Set only the credentials approved for this installation in the server process environment, then restart the server. Keep the keys out of browser code, version control and screenshots.

| Provider                                                | Server variable    | Selectable model IDs                              |
| ------------------------------------------------------- | ------------------ | ------------------------------------------------- |
| [OpenAI](https://developers.openai.com/api/docs/models) | `OPENAI_API_KEY`   | `gpt-5.4-mini`, `gpt-6-luna`, `gpt-6.3-astra`     |
| [OpenCode Go](https://opencode.ai/docs/console/go/)     | `OPENCODE_API_KEY` | `glm-5.3-flash`, `kimi-k3`, `deepseek-v4.1-flash` |

The menu shows whether a key is present. The subscription, region, model access and spending limits depend on the provider account. Check the provider's terms, retention policy and your organization's permission before sending any material. All organization profiles in a single server process use the same provider configuration. Run separate installations for separate credentials or budgets.

## Data and troubleshooting

The server rebuilds evidence under the active organization's session and opening permissions before contacting a provider and before releasing the response. A read-only grant permits local preview. A management grant permits confirmed provider requests. Restricted openings still require direct access. A candidate's private background remains visible only to its curator.

The request contains the question, candidate aliases, source IDs, excerpt types, generic speaker roles where relevant and the displayed excerpts. It excludes local record links, raw audio, PDF attachments, offer terms and names from the candidate picker. The preview masks selected names and some common contact details in free text. Other identifiers can remain. Read the entire preview before confirming. If it contains material you cannot share, stay in local mode or remove that source.

The server stores no conversation history. Each confirmed request contains only the shareable material in its current preview. OpenAI Responses uses [disabled response storage](https://developers.openai.com/api/docs/guides/migrate-to-responses). Provider retention policies still apply. Requests have a 90-second timeout, a 4,096-token output budget, and no automatic retry or provider switching. Cancellation or an unusable response can still incur charges. If access or records change, refresh and preview again. A missing key, provider failure, unsupported citation or malformed reply leaves local evidence available.

## Verify using fictional records

Run `node --test tests/assistant*.test.mjs` for permission, consent, revision, model and citation checks. Both SDK adapters run against in-process HTTP fixtures. Run `npm run build` and `npm run test:browser` for the isolated browser workflows. They cover a Traditional Chinese local comparison and an English two-turn conversation with real local previews and server approvals, plus simulated provider replies. These checks make no paid inference requests and do not verify a live provider account.
