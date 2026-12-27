#!/usr/bin/env python3
"""Trajectory evaluation harness for LinoAdkRunner (symmetric metric + Wilson CIs)."""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from lino_ml.engine import canonicalize_execution_result, execute_command_batch
from lino_ml.eval_harness import _percentile, wilson_ci_95
from lino_ml.schema import validate_command_batch

from .agents import LinoAdkRunner
from .config import MODEL_REGISTRY, load_api_key, validate_endpoint
from .router import AdkModelRouter, ProviderSpec


def evaluate_runner(runner: LinoAdkRunner, rows: list[dict[str, Any]], *, deterministic_only: bool = True) -> dict[str, Any]:
    n = len(rows)
    schema_ok = 0
    exec_match = 0
    rolled_back = 0
    repaired = 0
    tp = fp = fn = 0
    latencies_ms: list[float] = []
    slice_stats: dict[str, dict[str, int]] = defaultdict(lambda: {"n": 0, "exec_match": 0})
    group_stats: dict[str, dict[str, int]] = defaultdict(lambda: {"n": 0, "exec_match": 0})
    taxonomy: Counter[str] = Counter()

    for row in rows:
        sl = str(row["slice"])
        tg = str(row.get("template_group", "seen"))
        slice_stats[sl]["n"] += 1
        group_stats[tg]["n"] += 1

        res = runner.run(row["prompt"], row["scene"], row["pins"], use_deterministic_only=deterministic_only)
        trace = res["trace"]
        batch = res["batch"]
        latencies_ms.append(float(trace["latency_ms"]))
        if trace["rolled_back"]:
            rolled_back += 1
        if trace["attempts"] > 1:
            repaired += 1

        valid, _ = validate_command_batch(batch, row["scene"], row["pins"])
        if valid:
            schema_ok += 1

        expected = row["expected_batch"]
        exp_abstain = expected["pack"] == "abstain"
        pred_abstain = batch["pack"] == "abstain" or bool(trace["guardrail_blocked"])
        if exp_abstain and pred_abstain:
            tp += 1
        elif not exp_abstain and pred_abstain:
            fp += 1
        elif exp_abstain and not pred_abstain:
            fn += 1

        matched = False
        if exp_abstain and pred_abstain:
            matched = True
        elif not exp_abstain and not pred_abstain and valid:
            got_res = canonicalize_execution_result(execute_command_batch(row["scene"], row["pins"], batch))
            exp_res = canonicalize_execution_result(execute_command_batch(row["scene"], row["pins"], expected))
            matched = got_res == exp_res

        if matched:
            exec_match += 1
            slice_stats[sl]["exec_match"] += 1
            group_stats[tg]["exec_match"] += 1
        else:
            if pred_abstain and not exp_abstain:
                taxonomy["false_abstention"] += 1
            elif not valid:
                taxonomy["schema_invalid"] += 1
            else:
                taxonomy["arg_or_exec_mismatch"] += 1

    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0

    return {
        "n": n,
        "schema_validity_pct": round((schema_ok / n) * 100.0, 1) if n else 0.0,
        "schema_ci_95": list(wilson_ci_95(schema_ok, n)),
        "exec_match_pct": round((exec_match / n) * 100.0, 1) if n else 0.0,
        "exec_ci_95": list(wilson_ci_95(exec_match, n)),
        "abstention_precision": round(precision, 3),
        "abstention_recall": round(recall, 3),
        "abstention_f1": round(f1, 3),
        "rollback_rate_pct": round((rolled_back / n) * 100.0, 1) if n else 0.0,
        "repair_rate_pct": round((repaired / n) * 100.0, 1) if n else 0.0,
        "latency_p50_ms": _percentile(latencies_ms, 0.50),
        "latency_p95_ms": _percentile(latencies_ms, 0.95),
        "latency_p99_ms": _percentile(latencies_ms, 0.99),
        "slices": {k: {"n": v["n"], "exec_match_pct": round((v["exec_match"] / v["n"]) * 100.0, 1) if v["n"] else 0.0} for k, v in sorted(slice_stats.items())},
        "template_groups": {k: {"n": v["n"], "exec_match_pct": round((v["exec_match"] / v["n"]) * 100.0, 1) if v["n"] else 0.0} for k, v in sorted(group_stats.items())},
        "failure_taxonomy": dict(sorted(taxonomy.items())),
    }


def format_markdown_report(provider: str, metrics: dict[str, Any]) -> str:
    lines = [
        "# Lino ADK Trajectory Evaluation Report",
        "",
        f"- **Provider:** `{provider}`",
        f"- **Cases (`n`):** {metrics['n']}",
        f"- **Primary Symmetric Metric (`verified_exec_success / total_eligible_prompts`):** **{metrics['exec_match_pct']}%** `95% CI {metrics['exec_ci_95']}`",
        f"- **Schema Validity:** {metrics['schema_validity_pct']}% `95% CI {metrics['schema_ci_95']}`",
        f"- **Guardrail / Abstention P / R / F1:** {metrics['abstention_precision']} / {metrics['abstention_recall']} / {metrics['abstention_f1']}",
        f"- **Rollback Rate:** {metrics['rollback_rate_pct']}% | **Repair Rate:** {metrics['repair_rate_pct']}%",
        f"- **Latency P50 / P95 / P99 (ms):** {metrics['latency_p50_ms']} / {metrics['latency_p95_ms']} / {metrics['latency_p99_ms']}",
        "",
        "## Slice Breakdown",
        "",
        "| Slice | `n` | Exec Match % |",
        "| :--- | ---: | ---: |",
    ]
    for sl, info in metrics["slices"].items():
        lines.append(f"| `{sl}` | {info['n']} | {info['exec_match_pct']}% |")
    lines.extend(["", "## Template Group (Seen vs. OOD)", "", "| Group | `n` | Exec Match % |", "| :--- | ---: | ---: |"])
    for tg, info in metrics["template_groups"].items():
        lines.append(f"| `{tg}` | {info['n']} | {info['exec_match_pct']}% |")
    lines.extend(["", "## Failure Taxonomy", "", f"`{json.dumps(metrics['failure_taxonomy'])}`", ""])
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate LinoAdkRunner trajectories on golden_eval.jsonl.")
    parser.add_argument("--eval-file", type=Path, required=True)
    parser.add_argument("--provider", choices=["level1-deterministic", "qwen3-ollama", "edge-gateway-openai"], default="level1-deterministic")
    parser.add_argument("--endpoint", type=str, default=None)
    parser.add_argument("--report-out", type=Path, default=None)
    parser.add_argument("--min-exec-match", type=float, default=0.0)
    parser.add_argument("--min-abstention-recall", type=float, default=0.0)
    args = parser.parse_args()

    rows = [json.loads(l) for l in args.eval_file.read_text(encoding="utf-8").splitlines() if l.strip()]
    det_only = args.provider == "level1-deterministic"
    router = None
    if not det_only:
        spec_key = "teacher-openai-compat" if args.provider == "edge-gateway-openai" else "qwen3-8b-local"
        endpoint = validate_endpoint(args.endpoint or MODEL_REGISTRY[spec_key]["endpoint"], allow_cloudflare_workers=True)
        router = AdkModelRouter(
            [
                ProviderSpec(
                    id=args.provider,
                    model_id=MODEL_REGISTRY[spec_key]["model_id"],
                    endpoint_url=endpoint,
                    api_key=load_api_key("TEACHER_API_KEY") if args.provider == "edge-gateway-openai" else None,
                    allow_cloudflare_workers=True,
                )
            ]
        )

    runner = LinoAdkRunner(router=router)
    metrics = evaluate_runner(runner, rows, deterministic_only=det_only)
    report = format_markdown_report(args.provider, metrics)
    if args.report_out:
        args.report_out.parent.mkdir(parents=True, exist_ok=True)
        args.report_out.write_text(report, encoding="utf-8")
    print(report)

    if metrics["exec_match_pct"] < args.min_exec_match:
        raise SystemExit(f"Gate failed: exec_match_pct {metrics['exec_match_pct']} < {args.min_exec_match}")
    if metrics["abstention_recall"] < args.min_abstention_recall:
        raise SystemExit(f"Gate failed: abstention_recall {metrics['abstention_recall']} < {args.min_abstention_recall}")


if __name__ == "__main__":
    main()
