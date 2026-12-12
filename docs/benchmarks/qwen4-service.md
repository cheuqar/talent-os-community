# Qwen4 with simultaneous recruiting requests

Two simultaneous short requests finished in a median of **1.22 seconds per client**. With four clients and about 11,600 input tokens each, the median was **3.16 seconds**. The server allowed two active requests. Scheduler samples showed another two waiting during four-client bursts.

These direct service measurements use fictional scheduling logs. The [recruiter application benchmark](qwen4-35b-a3b.md) exercises preview, consent, the Pi client and application validation separately.

## One, two and four simultaneous clients

On 12 December 2026, 180 synchronized batches produced 420 requests across three observation periods, evenly divided between English and Hong Kong Traditional Chinese. All 420 streams finished without a timeout. Of these, 419 had exactly four nonempty text fields and 413 also matched the ticket and full quotation. Human review is still needed for summaries and follow-up questions.

| Input tokens | Clients | Strict passes | First text, s | Finish, s | P95 finish, s | Mean queue, ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 594 | 1 | 20/20 | 0.57 | 1.18 | 1.45 | 1.3 |
| 592 | 2 | 39/40 | 0.57 | 1.22 | 1.62 | 2.6 |
| 593 | 4 | 78/80 | 1.06 | 1.76 | 2.31 | 405.1 |
| 3,839 | 1 | 20/20 | 0.63 | 1.21 | 1.48 | 1.3 |
| 3,839 | 2 | 40/40 | 0.71 | 1.40 | 1.83 | 0.7 |
| 3,839 | 4 | 79/80 | 1.37 | 2.17 | 2.63 | 457.3 |
| 11,612 | 1 | 20/20 | 0.86 | 1.48 | 2.08 | 1.3 |
| 11,610 | 2 | 38/40 | 1.22 | 1.86 | 2.63 | 41.3 |
| 11,611 | 4 | 79/80 | 2.20 | 3.16 | 4.38 | 767.0 |

The table uses 180 batches where the [engine counters](https://docs.vllm.ai/en/latest/usage/metrics/) agreed with client request and token totals. Inputs, first text and finish are medians. Timings cover all complete replies, including strict misses. Each client opened a new HTTP connection through a private tunnel. First text means the first nonempty streamed content. P95 uses nearest rank. Clients within a batch share conditions.

## Sustained use and follow-up questions

Two persistent connections each ran 60 tasks with 250 ms between replies and new requests. Together they completed 120/120 in 85.235 seconds, or 1.41 replies/s. Median completion was 1.16 seconds and p95 was 1.42 seconds. Strict passes were 60/60 and 57/60. Three replies included the ticket code in the quotation. Keep verbatim checks even when the JSON looks valid.

A second question asked about a different ticket in the same log. Its control changed only an early marker. Prefill measures time spent processing input. Each size used eight triplets of primer, follow-up and control. [Prefix caching](https://docs.vllm.ai/en/latest/features/automatic_prefix_caching/) reduced input processing time. The observed client saving depends on the route and whether a reusable prefix exists.

| Input tokens | Mean prefill, control | Mean prefill, shared | Median first-text saving | Strict control | Strict follow-up |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 3,868 | 132 ms | 83 ms | 51 ms | 8/8 | 7/8 |
| 11,634 | 375 ms | 83 ms | 287 ms | 7/8 | 8/8 |
| 21,924 | 698 ms | 82 ms | 609 ms | 7/8 | 8/8 |

Across these 72 calls, including the primers, all completed and 68 passed the strict check. Three lacked the required set of four nonempty fields and one added a ticket prefix. The small sample supports a timing comparison. It cannot establish a quality difference.

## Setup and reproduction

One g7e.2xlarge with an NVIDIA RTX PRO 6000 Blackwell Server Edition ran the [official FP8 checkpoint](https://huggingface.co/Qwen/Qwen4-35B-A3B-FP8/tree/96ea0a8503cae69ab63ba4710bce595e50d2998e) under the alias `Qwen/Qwen4-35B-A3B`. The host checked all 33 weight shards. [vLLM](https://recipes.vllm.ai/Qwen/Qwen4-35B-A3B) version `0.1.dev26393+gf247de72b` used text only, one GPU, a 32,768-token context, two active sequences, automatic prefix caching, NVFP4 KV cache and FP8 indexer. The client requested streamed JSON, temperature zero, reasoning off and up to 220 output tokens. The model stayed loaded.

The [standalone runner](../../scripts/benchmark-qwen-service.py) uses Python 3.12 and the standard library. Start with the offline check. It verifies the generated inputs for all 612 measured requests without opening a connection.

```sh
python3 scripts/benchmark-qwen-service.py check
```

Live modes consume GPU time. Use an already running [private Qwen deployment](../assistant.md#self-hosted-qwen). Supply `QWEN_BASE_URL` as a loopback HTTP tunnel with an explicit port and `/v1` path and `QWEN_API_KEY` securely through the environment. The service must expose the same model alias and vLLM metrics. The runner stops if the service is already busy. It writes aggregate JSON only.

```sh
python3 scripts/benchmark-qwen-service.py smoke      # One request
python3 scripts/benchmark-qwen-service.py matrix     # 420 requests
python3 scripts/benchmark-qwen-service.py desks      # 120 requests
python3 scripts/benchmark-qwen-service.py followups  # 72 requests
```

To distribute the matrix over time, run the `early`, `mid` and `late` modes separately in place of `matrix`. The measurements used 63, 147 and 210 requests respectively. Review `exact` for strict passes and `matchedBatches` for interval isolation. A completed run can contain strict misses.
