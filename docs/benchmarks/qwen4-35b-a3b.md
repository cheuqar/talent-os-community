# Qwen4-35B-A3B on one AWS GPU

**Qwen/Qwen4-35B-A3B is Talent OS Community's primary supported self-hosted recruitment assistant model.** On 12 December 2026 the application passed 12 of 12 measured requests on the official FP8 checkpoint. All 15 answer rows quoted the expected source exactly. Interview transcription uses its own local speech and speaker models. [Self-hosting guide](../assistant.md#self-hosted-qwen) · [Speech setup](../interviews.md)

This is the initial four-case benchmark. The [recruiter workflow study](recruiter-workflows.md) covers the later release, live call preparation, concurrent users, long records and speaker-linked interview follow-up.

## Recruitment workflows

We ran three sequential repetitions of each case against the warm model. Each request rebuilt the preview from a fictional SQLite workspace, approved the selected evidence, sent it through the production Pi adapter and checked the returned rows. Seven local controls separately checked access, consent, protected profiles, speaker attribution and refusal to rank candidates.

| Recruiter task | Passed | Exact quotes | Median time to first text | Median completion | p95 completion |
| --- | ---: | ---: | ---: | ---: | ---: |
| Extract the employer's stock-count requirement in English | 3/3 | 3/3 | 555 ms | 1,137 ms | 1,194 ms |
| Compare two applicants' own records in Hong Kong Traditional Chinese | 3/3 | 6/6 | 332 ms | 1,302 ms | 1,367 ms |
| Answer in English from a reviewed Chinese interview passage | 3/3 | 3/3 | 326 ms | 732 ms | 742 ms |
| Explain in Traditional Chinese what an application record can establish | 3/3 | 3/3 | 331 ms | 1,089 ms | 1,148 ms |
| **All cases** | **12/12** | **15/15** | **332 ms** | **1,113 ms** | **1,367 ms** |

All 12 requests returned HTTP 200 and the selected model ID. The server reported 8,031 tokens. First-text timing starts at client dispatch and includes transport to the first nonempty text fragment. Completion includes local evidence preparation and response validation. These samples cover four short, sequential scenarios. Cold start, concurrent throughput and outcomes of real hiring decisions were outside the measurement. [Per-request results](qwen4-35b-a3b-results.json)

In a separate browser run, a recruiter selected Qwen, previewed a Chinese store-manager brief and approved an English question. The answer identified shift scheduling, training and opening preparation, and linked to the exact words in the brief. The final request completed in 1.182 seconds on this installation. The browser displayed the citation and reported no application error.

## What changed during testing

| Application version | Pilot, four cases | Timed, twelve requests | Observation |
| --- | ---: | ---: | --- |
| Initial instructions | 3/4 | 9/12 | A Chinese follow-up mixed scripts. A separate browser run mislabeled a quoted employer requirement as a candidate statement. |
| Source-specific instructions | 2/4 | 6/12 | The browser answer attributed the requirement correctly. The automatic fact check rejected a valid Chinese word order. Some replies still mixed scripts or brought facts from a second source into an answer. |
| Single-source rows and local Traditional Chinese conversion | 4/4 | 12/12 | Observations distinguished the role brief, applicant records and reviewed speech. The Chinese evidence-gap answer correctly said the application alone could not establish experience. |

The cases and scoring rules were identical across all three versions. Local OpenCC conversion applies to generated Chinese explanations and follow-up questions. Evidence and verbatim quotations retain their original script. Human review still matters. For example, one follow-up assumed that six shops needed synchronized counts. A recruiter could first ask how the applicant organized the six shops' schedules.

## Deployment and reproduction

The AWS `g7e.2xlarge` had one NVIDIA RTX PRO 6000 Blackwell Server Edition GPU. All 33 weight shards, totaling 60,165,780,266 bytes, matched the official FP8 checkpoint's SHA-256 values. vLLM served those weights under the alias `Qwen/Qwen4-35B-A3B`. This benchmark covers FP8. [Official checkpoint and revision](https://huggingface.co/Qwen/Qwen4-35B-A3B-FP8/tree/96ea0a8503cae69ab63ba4710bce595e50d2998e) · [AWS G7e specifications](https://aws.amazon.com/ec2/instance-types/g7e/)

- vLLM `0.1.dev26393+gf247de72b`, Linux x86-64 image `vllm/vllm-openai:qwen4`, digest `sha256:5db74326d369be645e368454e81e0fd46e5bc0b383996254838bd776ebcd88ae`. [vLLM Qwen4 recipe](https://recipes.vllm.ai/Qwen/Qwen4-35B-A3B?hardware=rtx_pro_6000&features=text_only%2Creasoning)
- Text inference with a 32,768-token context, prefix caching, FP8 indexer, NVFP4 KV cache and up to two active sequences. The client used temperature zero, reasoning off, JSON response mode and a 4,096-token output limit.
- The macOS client ran Node.js 24.4.1 over a private SSH tunnel. The benchmark built its records in memory and loaded no user workspace. The final run used scorer SHA-256 `aad9f26d1123ce220c882d5211e0a54085747e3542f2d8a8a27a101aa597af54` and assistant adapter SHA-256 `53b46362138fc01348d965d639d9c444bd3f6d630adadb57d0c5cedfd578f8b2`.

With a private endpoint configured as described in the assistant guide, run the same four cases from the repository root.

```sh
node scripts/benchmark-assistant.mjs --provider qwen --repetitions 3
```
