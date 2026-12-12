#!/usr/bin/env python3
"""Replay synthetic Qwen service workloads. The default check is fully offline."""

import argparse
import collections
import concurrent.futures
import hashlib
import http.client
import ipaddress
import json
import math
import os
import statistics
import threading
import time
import urllib.parse

MODEL = "Qwen/Qwen4-35B-A3B"
PERIODS = {"early": (200, 3, 0.65), "mid": (30000, 7, 0.18), "late": (42007, 10, 0.18)}
FIXTURE_SHA256 = "8e1242fac9d738103cf007c5db260d2df5d5afa13cecc6567e5d30a3c7cf9cd4"
NOTES = [
    (
        "The client moved the induction briefing to Thursday at 10:30 and needs an accessible meeting room.",
        "en",
    ),
    ("招聘團隊確認星期三下午三時進行網上簡介會，仍需向客戶索取會議連結。", "zh-HK"),
    (
        "The training lead booked room seven for Tuesday at 11:15 but has not confirmed a projector.",
        "en",
    ),
    ("分店要求下週二上午九時半安排職位簡介，會議室編號尚待確認。", "zh-HK"),
    (
        "The operations team needs six copies of the onboarding checklist before the Monday briefing.",
        "en",
    ),
    ("客戶已同意於星期五下午四時進行團隊會議，接待處仍未收到訪客名單。", "zh-HK"),
]
GROUPS = [
    "Payroll",
    "Induction",
    "Technology",
    "Support",
    "Stores",
    "Facilities",
    "Logistics",
    "Training",
    "Operations",
    "Scheduling",
    "Finance",
    "Records",
]
TASKS = [
    "confirmed the room layout",
    "sent the check-in instructions",
    "reviewed the induction slides",
    "recorded the building access process",
    "updated the contact sheet",
    "booked a training room",
    "checked the online meeting link",
    "verified projector availability",
    "checked accessibility arrangements",
    "confirmed the agenda",
    "updated the office map",
    "recorded the meeting date",
]


def prompt(label, lines, seed, index):
    marker = hashlib.sha256((label + "-" + str(seed) + "-" + str(index)).encode()).hexdigest()[:10]
    pick = (seed + index) % len(NOTES)
    opening = "N" + str(200 + pick)
    text, lang = NOTES[pick]
    sysmsg = (
        "Synthetic scheduling desk "
        + marker
        + ". Work only with the fictional operations records in this request. "
        "Return one JSON object with exactly four string fields: ticket, evidence, summary, question. "
        "Use the requested ticket number. Copy its exact full text into evidence. "
        "Write a concise one-sentence scheduling summary and one short clarification question in "
        + ("English" if lang == "en" else "Hong Kong Traditional Chinese")
        + ". Keep the original quotation intact. Do not rank or assess people. No Markdown, no personal details."
    )
    noise = []
    for n in range(lines):
        group = GROUPS[(n * 7 + seed) % len(GROUPS)]
        task = TASKS[(n * 5 + index * 3 + seed // 3) % len(TASKS)]
        noise.append(
            "R"
            + str(1000 + n)
            + " | "
            + group
            + " "
            + task
            + " for briefing "
            + str(10 + (n * 3 + index) % 87)
            + " at branch "
            + str(1 + (n * 13 + seed) % 23)
            + "."
        )
    pos = (len(noise) * (2 + (seed + index) % 5)) // 8
    noise.insert(pos, opening + " | " + text)
    user = (
        "Fictional desk log. Each line is a different ticket.\n"
        + "\n".join(noise)
        + "\nUse only ticket "
        + opening
        + ". Which detail is confirmed and what still needs attention?"
    )
    req = {
        "model": MODEL,
        "messages": [{"role": "system", "content": sysmsg}, {"role": "user", "content": user}],
        "max_tokens": 220,
        "temperature": 0,
        "stream": True,
        "stream_options": {"include_usage": True},
        "chat_template_kwargs": {"reasoning_effort": "off", "preserve_thinking": False},
        "response_format": {"type": "json_object"},
    }
    return json.dumps(req, ensure_ascii=False).encode(), opening, text, lang


def followups(lines, seed):
    body, first, quote, lang = prompt("followup", lines, seed, 0)
    request = json.loads(body)
    control = json.loads(prompt("different-prefix", lines, seed, 0)[0])
    second = (seed + 2) % len(NOTES)
    ticket, note = f"N{200 + second}", NOTES[second][0]
    records, question = request["messages"][1]["content"].rsplit("\n", 1)
    entries = records.splitlines()
    entries.insert(1 + 7 * lines // 8, ticket + " | " + note)
    journal = "\n".join(entries) + "\n"

    def with_question(data, target, evidence):
        data["messages"][1]["content"] = journal + question.replace(first, target)
        return json.dumps(data, ensure_ascii=False).encode(), target, evidence, lang

    return {
        "prime": with_question(request, first, quote),
        "follow": with_question(request, ticket, note),
        "control": with_question(control, ticket, note),
    }


def schedule(mode):
    """Each batch contains one list of consecutive requests per client."""
    if mode == "smoke":
        yield "smoke", [[prompt("calibration", 18, 100, 0)]], 0
    elif mode in PERIODS:
        start, cycles, gap = PERIODS[mode]
        sizes = [(size, width) for size in (18, 160, 500) for width in (1, 2, 4)]
        for i in range(cycles):
            offset = (start + i) % len(sizes)
            for j, (size, width) in enumerate(sizes[offset:] + sizes[:offset]):
                clients = [[prompt(mode, size, start + 100 * i + j, k)] for k in range(width)]
                yield f"{size}x{width}", clients, gap
    elif mode == "desks":
        mix = (18, 160, 18, 500, 18, 160)
        peers = []
        for k in range(2):
            peers.append(
                [
                    prompt("desks", mix[(i + 3 * k) % 6], 20000 + 1000 * k + 7 * (i // 6) + i % 6, k)
                    for i in range(60)
                ]
            )
        yield "desks", peers, 0
    elif mode == "followups":
        for base in (24000, 25101):
            for cycle in range(4):
                for j in range(3):
                    slot = (cycle + j) % 3
                    size = (160, 500, 950)[slot]
                    cases = followups(size, base + 3 * cycle + slot)
                    order = (
                        ("control", "prime", "follow")
                        if (cycle // 2 + slot) % 2
                        else ("prime", "follow", "control")
                    )
                    for role in order:
                        yield f"{size}-{role}", [[cases[role]]], 0.12


def check_fixtures():
    digest = hashlib.sha256()
    counts = collections.Counter()
    for mode in (*PERIODS, "desks", "followups"):
        for _, clients, _ in schedule(mode):
            for client in clients:
                for body, ticket, quote, _ in client:
                    contents = json.loads(body)["messages"][1]["content"]
                    if (
                        contents.count(ticket + " | " + quote) != 1
                        or f"Use only ticket {ticket}." not in contents
                    ):
                        raise ValueError("Synthetic ticket mismatch")
                    digest.update(hashlib.sha256(body).digest())
                    counts[mode] += 1
    return {
        "requests": counts,
        "sha256": digest.hexdigest(),
        "matches": digest.hexdigest() == FIXTURE_SHA256,
    }


GAUGES = ("num_requests_running", "num_requests_waiting")
COUNTERS = (
    "request_success_total",
    "prompt_tokens_total",
    "generation_tokens_total",
    "request_queue_time_seconds_count",
    "request_queue_time_seconds_sum",
    "request_decode_time_seconds_count",
    "request_prefill_time_seconds_sum",
    "prefix_cache_hits_total",
    "prefix_cache_queries_total",
)


class Endpoint:
    def __init__(self):
        try:
            url = urllib.parse.urlsplit(os.environ["QWEN_BASE_URL"])
            self.host, self.port = url.hostname, url.port
            local = ipaddress.ip_address(self.host).is_loopback
            self.key = os.environ["QWEN_API_KEY"]
        except (KeyError, ValueError, TypeError):
            raise SystemExit(
                "Set QWEN_BASE_URL to an authenticated loopback /v1 tunnel and supply QWEN_API_KEY."
            ) from None
        if (
            not local
            or not self.port
            or not self.key
            or url.scheme != "http"
            or url.path.rstrip("/") != "/v1"
            or url.username is not None
            or url.password is not None
            or url.query
            or url.fragment
        ):
            raise SystemExit(
                "Expected a private HTTP loopback tunnel with an explicit port and /v1 path."
            )
        if (os.getenv("QWEN_MODEL") or MODEL) != MODEL:
            raise SystemExit("This study requires the documented Qwen4 model alias.")
        self.headers = {"Authorization": "Bearer " + self.key}

    def connect(self):
        return http.client.HTTPConnection(self.host, self.port, timeout=45)

    def verify(self, conn):
        conn.request("GET", "/v1/models", headers=self.headers)
        result = conn.getresponse()
        models = json.loads(result.read())["data"]
        if (
            result.status != 200
            or len(models) != 1
            or models[0]["id"] != MODEL
            or models[0].get("max_model_len", 32768) < 32768
        ):
            raise ValueError("Unexpected model or context length")

    def counters(self):
        conn = self.connect()
        try:
            conn.request("GET", "/metrics", headers=self.headers)
            response = conn.getresponse()
            if response.status != 200:
                raise ValueError("Metrics unavailable")
            result = collections.Counter()
            for row in response.read().decode().splitlines():
                if not row.startswith("vllm:") or f'model_name="{MODEL}"' not in row:
                    continue
                key = row[5:].split("{", 1)[0]
                if key in COUNTERS + GAUGES:
                    result[key] += float(row.split()[-1])
            if not all(name in result for name in GAUGES):
                raise ValueError("Scheduler gauges unavailable")
            return result
        finally:
            conn.close()


def call(endpoint, conn, case):
    body, ticket, quote, _ = case
    record = {"complete": False, "exact": False, "shape": False}
    started = time.perf_counter()
    try:
        conn.request(
            "POST",
            "/v1/chat/completions",
            body,
            headers={
                **endpoint.headers,
                "Content-Type": "application/json",
                "Accept": "text/event-stream",
            },
        )
        response = conn.getresponse()
        if response.status != 200:
            record["error"] = f"http-{response.status}"
            return record
        models = set()
        chunks = []
        stopped = done = False
        for line in response:
            if time.perf_counter() - started > 45:
                raise TimeoutError()
            if not line.startswith(b"data:"):
                continue
            data = line[5:].strip()
            if data == b"[DONE]":
                response.read()
                done = True
                break
            event = json.loads(data)
            if event.get("model"):
                models.add(event["model"])
            if usage := event.get("usage"):
                record.update(inputs=usage["prompt_tokens"], outputs=usage["completion_tokens"])
            for choice in event.get("choices", []):
                if choice.get("finish_reason"):
                    stopped = choice["finish_reason"] == "stop"
                text = (choice.get("delta") or {}).get("content")
                if text:
                    if not chunks:
                        record["firstMs"] = round(1000 * (time.perf_counter() - started), 2)
                    chunks.append(text)
        if not (
            done
            and stopped
            and models == {MODEL}
            and chunks
            and record.get("inputs")
            and record.get("outputs")
        ):
            record["error"] = "incomplete-stream"
            return record
        record["complete"] = True
        try:
            result = json.loads("".join(chunks))
        except ValueError:
            return record
        record["shape"] = (
            isinstance(result, dict)
            and set(result) == {"ticket", "evidence", "summary", "question"}
            and all(isinstance(v, str) and v.strip() for v in result.values())
        )
        record["exact"] = record["shape"] and result["ticket"] == ticket and result["evidence"] == quote
    except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError, AttributeError) as exc:
        record["error"] = type(exc).__name__
    finally:
        record["elapsedMs"] = round(1000 * (time.perf_counter() - started), 2)
    return record


def batch(endpoint, clients):
    before = endpoint.counters()
    if any(before[k] for k in GAUGES):
        raise RuntimeError("Busy at the start of a batch")
    start = [0.0]

    def launch():
        start[0] = time.perf_counter()

    gate = threading.Barrier(len(clients) + 1, action=launch, timeout=50)
    halt = threading.Event()

    def run(slot, tasks):
        conn = endpoint.connect()
        records = []
        try:
            if len(tasks) > 1:
                endpoint.verify(conn)
            gate.wait()
            for i, task in enumerate(tasks):
                if halt.is_set() or time.perf_counter() - start[0] >= 180:
                    break
                prior = conn.sock
                row = call(endpoint, conn, task)
                row["slot"] = slot
                row["reused"] = prior is not None and prior is conn.sock
                records.append(row)
                if not row["complete"]:
                    halt.set()
                    break
                if i + 1 < len(tasks):
                    halt.wait(0.25)
        except Exception:
            gate.abort()
            raise
        finally:
            conn.close()
        return records

    with concurrent.futures.ThreadPoolExecutor(max_workers=len(clients)) as pool:
        work = [pool.submit(run, idx, tasks) for idx, tasks in enumerate(clients)]
        gate.wait()
        rows = [r for w in work for r in w.result()]
        elapsed = time.perf_counter() - start[0]
    after = endpoint.counters()
    delta = {k: after[k] - before[k] for k in COUNTERS}
    isolated = (
        not any(after[k] for k in GAUGES)
        and all(r["complete"] for r in rows)
        and all(k in after for k in COUNTERS)
        and len(rows)
        == delta["request_success_total"]
        == delta["request_queue_time_seconds_count"]
        == delta["request_decode_time_seconds_count"]
        and sum(r["inputs"] for r in rows) == delta["prompt_tokens_total"]
        and sum(r["outputs"] for r in rows) == delta["generation_tokens_total"]
    )
    return {"rows": rows, "seconds": elapsed, "engine": delta if isolated else None}


def scores(rows):
    ok = [r for r in rows if r["complete"]]
    out = {
        "attempts": len(rows),
        "complete": len(ok),
        "structured": sum(r["shape"] for r in rows),
        "exact": sum(r["exact"] for r in rows),
        "errors": dict(collections.Counter(r["error"] for r in rows if r.get("error"))),
    }
    if ok:
        timings = sorted(r["elapsedMs"] for r in ok)
        out.update(
            inputMedianTokens=statistics.median(r["inputs"] for r in ok),
            firstMedianMs=statistics.median(r["firstMs"] for r in ok),
            finishMedianMs=statistics.median(timings),
            finishP95Ms=timings[math.ceil(0.95 * len(ok)) - 1],
        )
    return out


def group(blocks):
    rows = [r for block in blocks for r in block["rows"]]
    result = scores(rows)
    clean = [b for b in blocks if b["engine"] is not None]
    result.update(batches=len(blocks), matchedBatches=len(clean))
    seconds = sum(b["seconds"] for b in blocks)
    if seconds:
        result.update(
            wallSeconds=round(seconds, 3),
            completedPerSecond=round(result["complete"] / seconds, 3),
            outputTokensPerSecond=round(sum(r["outputs"] for r in rows if r["complete"]) / seconds, 3),
        )
    if clean:
        accepted = [r for b in clean for r in b["rows"]]

        def total(name):
            return sum(b["engine"][name] for b in clean)

        result.update(
            matched=scores(accepted),
            meanQueueMs=round(1000 * total("request_queue_time_seconds_sum") / len(accepted), 2),
            meanPrefillMs=round(1000 * total("request_prefill_time_seconds_sum") / len(accepted), 2),
        )
        if total("prefix_cache_queries_total"):
            result["prefixHitPercent"] = round(
                100 * total("prefix_cache_hits_total") / total("prefix_cache_queries_total"), 2
            )
    return result


def measure(mode):
    endpoint = Endpoint()
    conn = endpoint.connect()
    try:
        endpoint.verify(conn)
    finally:
        conn.close()
    groups = collections.defaultdict(list)
    error = None
    try:
        for stage in PERIODS if mode == "matrix" else [mode]:
            for label, clients, gap in schedule(stage):
                block = batch(endpoint, clients)
                groups[label].append(block)
                if len(block["rows"]) != sum(map(len, clients)) or not all(
                    r["complete"] for r in block["rows"]
                ):
                    raise RuntimeError("Incomplete batch")
                time.sleep(gap)
    except threading.BrokenBarrierError:
        error = "Unable to start all clients"
    except RuntimeError as exc:
        error = str(exc)
    except (ValueError, OSError, http.client.HTTPException, KeyError, TypeError, AttributeError) as exc:
        error = type(exc).__name__
    blocks = [b for batches in groups.values() for b in batches]
    report = {
        "mode": mode,
        "model": MODEL,
        "error": error,
        "overall": group(blocks),
        "groups": {key: group(values) for key, values in sorted(groups.items())},
    }
    if mode == "desks" and blocks:
        rows = blocks[0]["rows"]
        report["desks"] = [scores([r for r in rows if r["slot"] == idx]) for idx in (0, 1)]
        report["reusedConnections"] = sum(r["reused"] for r in rows)
    if mode == "followups":
        savings = {}
        for size in (160, 500, 950):
            paired = zip(*(groups[f"{size}-{role}"] for role in ("prime", "follow", "control")))
            values = [
                c["rows"][0]["firstMs"] - b["rows"][0]["firstMs"]
                for a, b, c in paired
                if all(x["engine"] for x in (a, b, c))
            ]
            if values:
                savings[size] = {
                    "matchedTriplets": len(values),
                    "medianMs": round(statistics.median(values), 2),
                }
        report["firstTextSavings"] = savings
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "mode",
        nargs="?",
        default="check",
        choices=["check", "smoke", "matrix", *PERIODS, "desks", "followups"],
        help="check is offline. Live modes send 1, 420 (63/147/210), 120 or 72 requests respectively.",
    )
    mode = parser.parse_args().mode
    if mode == "check":
        result = check_fixtures()
        print(json.dumps(result, indent=2))
        return 0 if result["matches"] else 1
    try:
        report = measure(mode)
    except (OSError, ValueError, KeyError, TypeError, AttributeError, http.client.HTTPException):
        raise SystemExit(
            "Check the private tunnel, credentials, served alias and engine metrics."
        ) from None
    print(json.dumps(report, indent=2))
    return 1 if report["error"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
