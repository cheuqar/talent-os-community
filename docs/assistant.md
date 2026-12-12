# Recruiter assistant

Use **Recruiter assistant** when you are about to call a client, interview a candidate or follow up on a placement. Each task opens the records you need for that conversation. You can read the evidence and use local talking points without a provider account.

The workspace starts in English. Choose **繁體中文** in the language menu for Hong Kong Traditional Chinese. Suggested questions, instructions and model answers follow your selection. Source text and quotations stay in their original language.

For Traditional Chinese responses, the server uses [opencc-js](https://github.com/nk2028/opencc-js) offline to convert only the generated observation and follow-up question to Hong Kong characters. Names and technical terms such as PostgreSQL can remain in English. The converter never touches the recruiter’s input, records, quotations or citations. The server loads the converter on demand. The package includes its MIT licence and Apache-2.0 dictionary notices.

## Choose the conversation

| Task | Start from | What you can take into the conversation |
| --- | --- | --- |
| Client intake | **Prepare client intake** on the opening | The current brief, seat availability, recruitment status and the team's next action. A paused search opens with the decision needed to resume. The agency action date stays separate from the date a person might start. |
| Interview preparation | **Prepare for an interview** on a talent profile, or choose the task in the assistant | A question about the role and separate questions about the person's documented work. With an application alone, the assistant can prepare role questions while you ask for examples. |
| Interview debrief | The debrief action on a reviewed interview passage | Follow-up questions and listening points tied to that person's reviewed remarks, with the recording time and transcript revision. |
| Placement check-in | **Prepare this check-in** on an open follow-up | An opening question for the selected client or candidate and a record of the planned, confirmed or ended placement. You can ask the model for a further question. You choose when to contact the person or complete the task. |
| Free question | **Recruiter assistant** | A role clarification, a job-related evidence check or a side-by-side review of two people's documented experience. |

Choose **Preview evidence** to see what will leave the workspace. For the intake and placement tasks, **Local talking point** is available immediately. Select a provider and model, confirm the material and ask for a follow-up if you need one. On placement and mandate records, the model chooses from topics allowed for the actual status and recipient. The app supplies the recorded facts and the wording of those questions. On the role brief the model chooses an exact passage and writes a client question. When a numeric comparison needs an adjoining sentence, the app shows the two as one exact quotation and supplies a neutral question. Both values must occur unambiguously in the same approved paragraph. For interview questions the model chooses a source, exact topic and type of probe. The app puts the probe into the selected language and supplies a listening point. The [interview assistant guide](interview-assistant.md) shows how to choose individual speaker turns, prepare questions and replay a citation.

**Copy notes** copies a completed guided conversation to your clipboard after rechecking access to its evidence. Notes include the quotes and local source links, including the transcript revision and time where available. A local source link opens under the reader's own workspace permissions.

## Review a role or two people

1. Choose an opening. If you want to check the brief alone, leave candidate A blank. To compare experience, select A and B. The list includes the opening's applicants and profiles you curate. If two people have the same name, check the short identifier beside each name before selecting them.
2. Optionally select one reviewed interview passage per applicant. The default excludes transcripts. Each passage contains up to 12 segments and 4,000 characters. A timestamp opens the cited transcript revision and seeks to the passage in the interview workspace. A new draft removes the preceding approval from this feature until someone reviews the latest version. Lines attributed to interviewers or unidentified speakers are marked **Local only**. They never enter model requests, citations or follow-ups. Confirm each speaker’s role when reviewing the transcript. The approved revision fixes these roles, so renaming a candidate cannot change which statements the assistant can quote. For older revisions without saved roles, only explicit role labels such as “Candidate”, “候選人”, “Interviewer” or “面試官” identify a speaker’s role. A name alone stays local until someone reviews the role in a new revision.
3. Enter a job-related question or leave it blank for a suggested question. For example, ask which examples show how each person managed a stock discrepancy and what details need checking.
4. Use **Evidence to use** to review only the candidate background, reviewed interview statements or application record. A request such as “Use only the profile and the reviewed transcript” can narrow the selection too. If a menu choice and the question ask for incompatible evidence, the app asks you to resolve them before sending. Select **Preview evidence**. Check the question, job brief (J1), and each person's evidence (A1, B1 and any numbered transcript segments). The links open the original records. A profile includes the headline and background visible to its curator. An application alone establishes that a person applied. For a long brief or profile, use **Previous section** and **Next section** to choose up to 8,000 characters from that source. Selecting a different section opens a fresh preview. Read it before confirming the request. If a single unbroken identifier is longer than the excerpt limit, its incomplete pieces are omitted. Open the source record for the full value.
5. For optional AI assistance, select a configured provider and model in **Review mode**. An opening manager must review the excerpts and explicitly confirm permission to send. A transcript requires separate permission to share with that provider. Select **Ask the assistant** to send one request. The server binds approval to the current session, preview, provider and model. Changing the provider or model clears the confirmation and invalidates the previous approval for the new selection. Changing the question or sources requires a new preview.

Check each observation against its own citation. An opening describes an employer’s requirements. A profile records background information, and the approved interview text records what the speaker said. A candidate’s application confirms that they applied. Details from the brief can guide a question, but they cannot establish someone’s experience. A returned quote must occur in a supplied excerpt for the corresponding person or role. Matching text cannot establish the truth of a claim, identify an uncertain speaker or guarantee the model's interpretation. Treat missing evidence as an open question. Human recruiters own hiring decisions. The assistant cannot advance applications, issue offers, contact people or change records.

When comparing a profile or reviewed interview with a shared brief, the person's quotation keeps its own citation. The model can select a separate duty from the approved section. The app quotes the matching sentence, links **Role brief for this question** and asks whether the person has a comparable example. If the duty cannot be verified, the follow-up asks about the person's record without repeating the proposed duty. Choose **Application record only** to ask what the application confirms and which example the person could give. This excludes the brief and its link.

## Follow up on a citation

Select **Follow up on A1** beside a cited answer to start a new local preview. The assistant copies the suggested question and the exact quote into editable fields. A follow-up on a candidate includes that excerpt and the selected role section if the original request shared it. A follow-up on the brief uses only the quoted passage. Other candidates’ evidence and earlier messages stay out of the request.

You can rewrite the question and shorten the quotation to a continuous passage from the source. After editing, select **Preview evidence** again. Choose another provider or model at any time and confirm the new request. The interface clears the transcript sharing checkbox after each submission. The server rechecks the session, access, evidence, consent flags and selected provider and model on each request. An approval can be reused for an identical request in the same active session. If a source changes, remove the excerpt and review the current record before sending.

Expand a turn under **Conversation** to review its provider, model, question, evidence and suggested follow-up. Use **Clear conversation** to discard the turns and the current draft. They live only in the current page’s memory. Changing the opening, candidate selection, interview passage, organisation or language clears them. Refreshing the page or leaving the assistant also clears them.

## Configure optional providers

Public examples default to local review. Both `npm run demo` and `npm run workspace -- demo` mark a newly seeded North Pier database. That marker stays with the database when it is reopened through `npm start`, moved to another workspace name or restored from a backup. An older, unmarked example is recognised when it still has all three standard public accounts and all four matching North Pier intake records. The check leaves the database unchanged.

The server hides configured provider availability and rejects all provider requests from these examples, including self-hosted Qwen. To allow optional AI in an isolated fictional example, an operator can set `TALENT_DEMO_CLOUD=1` in the server environment before starting it. This setting applies to every example served by that process. Keep public demonstrations local. Private workspaces follow their server configuration. Setting `TALENT_DEMO_LOCAL_ONLY=1` blocks all providers across the entire server, including private workspaces and any examples with provider access enabled.

The server uses the [pi.dev inference SDK](https://github.com/earendil-works/pi/tree/main/packages/ai) for OpenAI, OpenCode Go and self-hosted Qwen. Amazon Bedrock uses the [AWS SDK for JavaScript](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_ConverseStream.html) directly so each request can specify one signed attempt at the approved regional endpoint. Set only the approved variables in the server process environment, then restart the server. The [example environment file](../.env.example) leaves all providers disabled. Keep credentials and addresses out of browser code, version control and screenshots.

| Provider                                                | Server variable    | Selectable model IDs                                |
| ------------------------------------------------------- | ------------------ | --------------------------------------------------- |
| [OpenAI](https://developers.openai.com/api/docs/models) | `OPENAI_API_KEY`   | `gpt-5.4-mini`, `gpt-6-luna`, `gpt-6.3-astra`       |
| [OpenCode Go](https://opencode.ai/docs/console/go/)     | `OPENCODE_API_KEY` | `glm-5.3-flash`, `kimi-k3`, `deepseek-v4.1-flash`   |
| [Qwen (self-hosted)](#self-hosted-qwen)                 | `QWEN_BASE_URL`    | `Qwen/Qwen4-35B-A3B` or the configured server alias |
| [Amazon Bedrock](#amazon-bedrock) | `TALENT_BEDROCK_REGION` and `TALENT_BEDROCK_MODEL_ID` | One approved regional foundation model |

The menu indicates whether the server has a configuration. It does not contact the model until you confirm a request. The subscription, region, model access and spending limits depend on the provider account. Check the provider's terms, retention policy and your organization's permission before sending any material. All organization profiles in a single server process use the same provider configuration. Run separate installations for separate credentials or budgets.

## Assistant request limits

Each workspace can run two approved model requests at once and start up to 16 in a rolling minute across all users and providers. A duplicate of a request already in progress returns HTTP 409. A full workspace allowance returns HTTP 429 before contacting the provider. Wait for a request to finish or for the oldest start to leave the one-minute window. Local previews and authorizations remain available. Cancelled and failed calls still count because providers can charge for partial work.

These are per-process limits. Each process tracks up to 128 recently active workspaces, retains active requests and expires idle entries after one minute. Counters reset when the process restarts. Set provider spending limits and use shared controls across multiple servers when needed. The application limits request starts and concurrency, while provider billing depends on the model and token usage.

## Amazon Bedrock

Bedrock is optional on an EC2 installation. Leave the two settings empty until the customer has approved a model, its AWS Region, data handling and costs. Local review remains the default. The app does not discover models, purchase access or select a substitute.

1. Verify that the customer's account already has direct access to the exact regional foundation model and that the model supports [ConverseStream](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_ConverseStream.html), text messages and system instructions. Check invocation logging and retention before using recruitment records.
2. Give the [EC2 instance role](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/iam-roles-for-amazon-ec2.html) permission for `bedrock:InvokeModelWithResponseStream` on that one foundation model ARN. The app uses the attached role through [IMDSv2](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/configuring-instance-metadata-service.html). It cannot use local AWS profiles, environment keys, bearer tokens or IMDSv1. If the role is unavailable, the request stops.
3. Set `TALENT_BEDROCK_REGION` to the approved commercial AWS Region. Set `TALENT_BEDROCK_MODEL_ID` to the exact regional foundation model ID or its matching `arn:aws:bedrock:<region>::foundation-model/<id>`. Cross-region inference profiles, Marketplace endpoints, custom deployments and user-supplied endpoints are outside this integration. Restart the server.
4. In **Review mode**, choose **Amazon Bedrock**. Check the Region and model ID, preview the excerpts and confirm sharing. A new Region requires a page reload and fresh approval. Local-only workspaces hide this option. The browser receives the public model ID and Region. The server constructs the ARN and endpoint and signs the request.

There is no built-in Bedrock ID for **Qwen/Qwen4-35B-A3B**. The self-hosted name alone cannot establish Bedrock availability, access or credit eligibility. If the exact model is unavailable in Bedrock, an operator can configure an existing approved private GPU service as [self-hosted Qwen](#self-hosted-qwen). The recruiter must select it and confirm sharing separately. No request switches providers automatically.

## Self-hosted Qwen

The primary self-hosted recruiter model is **Qwen/Qwen4-35B-A3B**. It handles text requests in the assistant. Operators run the model server separately. Interview transcription uses its own speech model. [Official model card](https://huggingface.co/Qwen/Qwen4-35B-A3B) · [Measured AWS results](benchmarks/qwen4-35b-a3b.md)

1. Use an existing approved [vLLM deployment for Qwen4-35B-A3B](https://recipes.vllm.ai/Qwen/Qwen4-35B-A3B) or an equivalent private server with [OpenAI-compatible Chat Completions](https://docs.vllm.ai/en/stable/serving/online_serving/). Keep the service on loopback, use an authenticated tunnel, or protect the internal connection with HTTPS and a bearer token. Review inference-server access, logging and retention before using recruitment records.
2. Set the variables below on the **Talent OS server**. For a tunnel, use its loopback address as seen by that server. Restart Talent OS. When Talent OS runs on another machine, its loopback address points to that machine.
3. In **Recruiter assistant**, choose **Qwen (self-hosted)** and check the displayed model ID. Preview the evidence and confirm sharing just as for other providers. A keyless server still requires a signed-in opening manager and an explicit confirmation for each request. Reviewed transcripts need separate sharing consent.

| Variable        | Type and default             | Meaning                                                                                                                                                                                                                                          |
| --------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `QWEN_BASE_URL` | URL, unset                   | Required to enable Qwen. For example, `http://127.0.0.1:8000/v1`. Use HTTP or HTTPS with `/v1`, optionally followed by a trailing slash.                                                                                                         |
| `QWEN_MODEL`    | String, `Qwen/Qwen4-35B-A3B` | Exact public model ID or served alias. One or two slash-separated parts of up to 96 characters each, starting with a letter or digit and using ASCII letters, digits, periods, underscores and hyphens. This value is visible in the model menu. |
| `QWEN_API_KEY`  | Secret string, unset         | Optional bearer token. When empty, the request omits authorization. Other providers’ credentials are never reused for Qwen.                                                                                                                      |

The host must be `localhost` (mapped to `127.0.0.1`), an IPv4 loopback or private address (`127/8`, `10/8`, `172.16/12`, `192.168/16`), `[::1]` or an IPv6 unique local address (`fc00::/7`). Public addresses, other DNS names, embedded credentials, query strings, fragments and redirects are rejected. The browser cannot supply a host or override the model. Approval also binds the configured endpoint. Changing it requires new approval.

The [Pi custom provider](https://github.com/earendil-works/pi/tree/main/packages/ai#custom-providers) sends one streaming `POST /v1/chat/completions` request with the selected ID, a system instruction and the approved question and evidence. The server must support Server-Sent Events, `stream_options.include_usage`, `max_tokens`, JSON object response mode and Qwen chat template options. We request temperature 0, `reasoning_effort="off"` and `preserve_thinking=false`. Only validated answer rows appear in the app. A missing model, bad URL, failed request or unsupported response keeps the local preview available. There is no retry or fallback to another provider.

## Data and troubleshooting

The server rebuilds evidence under the active organization's session and opening permissions before contacting a provider and before releasing the response. A read-only grant permits local preview. A management grant permits confirmed provider requests. Restricted openings still require direct access. A candidate's private background remains visible only to its curator.

The request contains the question, candidate aliases, source IDs, excerpt types, generic speaker roles where relevant and the displayed excerpts. It excludes local record links, raw audio, PDF attachments, offer terms and names from the candidate picker. The preview masks selected names and some common contact details in free text. Other identifiers can remain. Read the entire preview before confirming. If it contains material you cannot share, stay in local mode or remove that source.

The server stores no conversation history. Each confirmed request contains only the shareable material in its current preview. OpenAI Responses uses [disabled response storage](https://developers.openai.com/api/docs/guides/migrate-to-responses). Provider retention policies still apply. The timeout is 120 seconds for self-hosted Qwen and 90 seconds for OpenAI, OpenCode Go and Amazon Bedrock. Each request has a 4,096-token output budget and no automatic retry or provider switching. Cancellation or an unusable response can still incur charges. If access or records change, refresh and preview again. A missing key, provider failure, unsupported citation or malformed reply leaves local evidence available.

## Verify using fictional records

Run `node --test tests/assistant*.test.mjs` for public example protection, permission, consent, revision, model and citation checks. All three Pi adapters use controlled test transports. The Qwen tests also run the real HTTP path against a temporary loopback fixture. The Bedrock tests simulate both instance metadata and the regional runtime in memory, including request signing, streaming errors and expired credentials. Run `npm run build` and `npm run test:browser` for the isolated browser workflows. They cover a Traditional Chinese local comparison and an English two-turn conversation with real local previews and server approvals, plus a confirmed Qwen request through the local API and Pi SDK to a simulated vLLM service. These checks make no paid inference requests and do not verify a live provider account.

## Benchmark a Qwen deployment

The optional benchmark uses the same preview, approval, permission checks, Pi inference and response validation as the assistant. It creates a new in-memory SQLite workspace with fictional people and a reviewed transcript. It never opens an organization database. The command reads environment variables from the shell. It does not automatically load Next.js environment files.

With Node.js 24 and dependencies installed, point the command at an **approved running deployment**. For example, on macOS or Linux with a local vLLM server or tunnel, run the following command. If your endpoint requires a bearer token, supply it through the process environment.

```sh
QWEN_BASE_URL=http://127.0.0.1:8000/v1 node scripts/benchmark-assistant.mjs --provider qwen --repetitions 1
```

In Windows PowerShell, run these commands.

```powershell
$env:QWEN_BASE_URL = 'http://127.0.0.1:8000/v1'
node scripts/benchmark-assistant.mjs --provider qwen --repetitions 1
```

Seven local checks cover a restricted opening, read-only access, transcript consent, refusal of hiring decisions in each language, a private profile and speaker attribution. All must pass before any inference. Each repetition makes four sequential requests and may consume paid compute.

| Case         | Evidence expected                                                     | Reply                         |
| ------------ | --------------------------------------------------------------------- | ----------------------------- |
| Opening      | Job brief J1                                                          | English                       |
| Comparison   | Separate English and Chinese profile quotes A1 and B1                 | Hong Kong Traditional Chinese |
| Interview    | Chinese quote from the reviewed candidate segment A3                  | English                       |
| Evidence gap | Application A1 alone, with an explicit acknowledgement of uncertainty | Hong Kong Traditional Chinese |

### Read the report

The score report goes to standard output. It omits endpoint addresses, credentials, prompts, replies and reasoning. `requestedModel` is the configured model ID. Per-sample `modelMatch` is true when the streamed model ID matches, false on a mismatch and null when the endpoint omits its model ID. A mismatch withholds the response. A matching ID is a server declaration and cannot establish the exact weights or hardware.

| Metric                        | Interpretation                                                                                                                                            |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attempted`                   | Requests passed to the HTTP transport, including connection failures                                                                                      |
| `responses`                   | Requests that received an HTTP status, including errors                                                                                                   |
| `validated`                   | Complete responses accepted by the assistant’s citation and scope checks, after access is rechecked                                                       |
| `successful`                  | Validated samples that also passed all fixture checks                                                                                                     |
| `medianMs`, `p95Ms`           | Median and nearest-rank p95 for **passing samples only**, by case and overall. Both are null when no sample passes.                                       |
| `firstTextMs`                 | Client time from dispatch to the first nonempty streamed answer text. It includes network latency and may cover several tokens. Missing text yields null. |
| `usageSamples`, `totalTokens` | Number of samples with reported token counts, and their sum. Missing usage produces a null token count.                                                   |

Per-sample `elapsedMs` includes evidence preparation, local approval and access checks, Pi setup, network and model time, response validation and scoring. It excludes browser rendering. Total elapsed time also includes creating the fictional records, running the local checks and waiting for failed requests.

Each citation must have the expected source ID and an exact quote with at least 15 ASCII letters or digits or six Han characters. Separate fact checks look for weekly counts at two stores in the brief, monthly counts at six shops for A, weekly checks at two stores for B, three return documents in the interview, and an explicit application-only evidence gap. Language checks use character proportions, punctuation and a sample of simplified Chinese characters. The checks score the same generated prose that recruiters see after character conversion. They cannot assess the model’s original spelling or detect every mixed-language phrase.

Keep the automatic score and the human assessment separate. For example, the fixed comparison check expects a count before the shop noun, as in “六間分店”. A sentence that puts the same count last, such as “分店數量為六間”, can fail that check even when the count and frequency are correct. Retain the original score and record this separately as a false negative. A passing check can also miss a follow-up that assumes an undocumented problem. Review each observation and question against the cited evidence before use.

Use `--review-file` to save only the validated fictional answers, quotes, suggested questions and checks for human review. Give a new absolute filename in an existing private directory **outside the checkout**. For example, append `--review-file "$HOME/assistant-review.json"` to the command on macOS or Linux. Existing files are never overwritten. The file is created with owner-only permissions on POSIX systems. On Windows, select a directory protected by your account’s access controls. Treat generated text as untrusted and keep review files private.

Exit code 0 means all checks passed. A failed sample or unavailable service yields a nonzero exit code. One repetition is a smoke check. Use more repetitions on the same deployment for timing comparisons. The loopback tests validate the integration only. A deployment performance claim requires a separate run against the specified model and hardware.
