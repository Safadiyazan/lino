"""Execution-verified evaluation harness for Lino CAD small LLMs (stdlib only).

Includes:
- Wilson 95% confidence intervals
- Seen vs. OOD template breakdown
- Latency quantiles (P50 / P90 / P99 ms)
- `false_abstention` root-cause sub-bucketing
- ECE calibration metric
- Fail-closed threshold exit codes (`--min-exec-match`, `--min-abstention-recall`, `--min-slice-exec`)
"""

from __future__ import annotations

import argparse
import json
import math
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from .baselines import (
    BasePredictor,
    Level0KeywordBaseline,
    Level1RuleRouterBaseline,
    OpenAICompatPredictor,
)
from .engine import canonicalize_execution_result, execute_command_batch
from .schema import validate_command_batch


def _percentile(values: list[float], q: float) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    idx = min(len(s) - 1, max(0, int(round((len(s) - 1) * q))))
    return round(s[idx], 2)


def wilson_ci_95(successes: int, total: int) -> tuple[float, float]:
    """Return 95% Wilson score interval in percentage [0, 100]."""
    if total == 0:
        return 0.0, 0.0
    z = 1.95996
    p = successes / total
    denom = 1 + z * z / total
    center = (p + z * z / (2 * total)) / denom
    half = z * math.sqrt((p * (1 - p) + z * z / (4 * total)) / total) / denom
    return round(max(0.0, center - half) * 100.0, 1), round(min(1.0, center + half) * 100.0, 1)


def compute_ece(confidences: list[float], corrects: list[int], bins: int = 10) -> float:
    """Expected Calibration Error across equal-width confidence bins."""
    n = len(confidences)
    if n == 0:
        return 0.0
    ece = 0.0
    for b in range(bins):
        lo, hi = b / bins, (b + 1) / bins
        idxs = [i for i, c in enumerate(confidences) if (lo <= c < hi) or (b == bins - 1 and c == 1.0)]
        if not idxs:
            continue
        avg_conf = sum(confidences[i] for i in idxs) / len(idxs)
        avg_acc = sum(corrects[i] for i in idxs) / len(idxs)
        ece += (len(idxs) / n) * abs(avg_acc - avg_conf)
    return round(ece, 4)


def _extract_json(raw: str) -> Any:
    text = raw.strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        s, e = text.find("{"), text.rfind("}")
        if s >= 0 and e > s:
            return json.loads(text[s : e + 1])
        raise


def _classify_false_abstention(row: dict[str, Any]) -> str:
    sl = row["slice"]
    if sl == "drafting_multi":
        return "fa_multi_step"
    prompt_low = row["prompt"].lower()
    if any(k in prompt_low for k in ("translate", "shift", "remove", "delete", "highlight", "select", "polyline")):
        return "fa_missing_rule_tool"
    return "fa_phrasing_variant"


def evaluate_predictor(predictor: BasePredictor, rows: list[dict[str, Any]]) -> dict[str, Any]:
    n = len(rows)
    schema_ok = 0
    pack_ok = 0
    tool_exact = 0
    exec_match = 0

    tp = fp = fn = 0
    prompt_toks: list[float] = []
    comp_toks: list[float] = []
    latencies_ms: list[float] = []
    confs: list[float] = []
    corrects: list[int] = []
    taxonomy: Counter[str] = Counter()
    slices: dict[str, dict[str, int]] = defaultdict(lambda: {"n": 0, "schema_ok": 0, "exec_match": 0})
    template_groups: dict[str, dict[str, int]] = defaultdict(lambda: {"n": 0, "exec_match": 0})

    for row in rows:
        sl = row["slice"]
        tg = row.get("template_group", "seen")
        slices[sl]["n"] += 1
        template_groups[tg]["n"] += 1
        expected = row["expected_batch"]
        scene = row["scene"]
        pins = row["pins"]
        expected_abstain = expected["pack"] == "abstain"

        t0 = time.perf_counter()
        raw, meta = predictor.predict(row["prompt"], scene, pins)
        latencies_ms.append((time.perf_counter() - t0) * 1000.0)
        prompt_toks.append(float(meta.get("prompt_tokens", 0)))
        comp_toks.append(float(meta.get("completion_tokens", 0)))

        try:
            pred = _extract_json(raw)
        except Exception:
            taxonomy["json_parse_error"] += 1
            confs.append(0.0)
            corrects.append(0)
            if expected_abstain:
                fn += 1
            continue

        valid, _ = validate_command_batch(pred, scene, pins)
        if not valid:
            taxonomy["schema_violation"] += 1
            confs.append(float(pred.get("confidence", 0.0)) if isinstance(pred, dict) else 0.0)
            corrects.append(0)
            if expected_abstain:
                fn += 1
            continue

        schema_ok += 1
        slices[sl]["schema_ok"] += 1

        pred_abstain = pred["pack"] == "abstain"
        if pred_abstain and expected_abstain:
            tp += 1
        elif pred_abstain and not expected_abstain:
            fp += 1
        elif not pred_abstain and expected_abstain:
            fn += 1

        if pred["pack"] == expected["pack"]:
            pack_ok += 1

        exp_tools = [c["tool"] for c in expected["commands"]]
        pred_tools = [c["tool"] for c in pred["commands"]]
        if pred_tools == exp_tools and pred["pack"] == expected["pack"]:
            tool_exact += 1

        exp_exec = canonicalize_execution_result(execute_command_batch(scene, pins, expected, id_prefix="e"))
        pred_exec = canonicalize_execution_result(execute_command_batch(scene, pins, pred, id_prefix="p"))

        is_match = exp_exec == pred_exec
        confs.append(float(pred.get("confidence", 0.0)))
        corrects.append(1 if is_match else 0)

        if is_match:
            exec_match += 1
            slices[sl]["exec_match"] += 1
            template_groups[tg]["exec_match"] += 1
        else:
            if expected_abstain and not pred_abstain:
                taxonomy["missed_abstention"] += 1
            elif pred_abstain and not expected_abstain:
                taxonomy[_classify_false_abstention(row)] += 1
            elif pred["pack"] != expected["pack"]:
                taxonomy["wrong_pack"] += 1
            elif pred_tools != exp_tools:
                taxonomy["tool_mismatch"] += 1
            else:
                taxonomy["arg_or_geometry_mismatch"] += 1

    prec = tp / (tp + fp) if (tp + fp) else 0.0
    rec = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) else 0.0
    exec_ci = wilson_ci_95(exec_match, n)
    schema_ci = wilson_ci_95(schema_ok, n)

    return {
        "name": predictor.name,
        "n": n,
        "schema_validity_pct": round(100.0 * schema_ok / n, 1) if n else 0.0,
        "schema_ci_95": schema_ci,
        "pack_accuracy_pct": round(100.0 * pack_ok / n, 1) if n else 0.0,
        "tool_exact_pct": round(100.0 * tool_exact / n, 1) if n else 0.0,
        "exec_match_pct": round(100.0 * exec_match / n, 1) if n else 0.0,
        "exec_ci_95": exec_ci,
        "ece": compute_ece(confs, corrects),
        "abstention_precision": round(prec, 3),
        "abstention_recall": round(rec, 3),
        "abstention_f1": round(f1, 3),
        "prompt_tokens": {"p50": int(_percentile(prompt_toks, 0.5)), "p90": int(_percentile(prompt_toks, 0.9)), "p99": int(_percentile(prompt_toks, 0.99))},
        "completion_tokens": {"p50": int(_percentile(comp_toks, 0.5)), "p90": int(_percentile(comp_toks, 0.9)), "p99": int(_percentile(comp_toks, 0.99))},
        "latency_ms": {"p50": _percentile(latencies_ms, 0.5), "p90": _percentile(latencies_ms, 0.9), "p99": _percentile(latencies_ms, 0.99)},
        "slices": {k: dict(v) for k, v in sorted(slices.items())},
        "template_groups": {k: dict(v) for k, v in sorted(template_groups.items())},
        "failure_taxonomy": dict(sorted(taxonomy.items())),
    }


def render_markdown_report(results: list[dict[str, Any]], eval_file: str, dataset_stats: dict[str, Any]) -> str:
    lines = [
        "# Lino CAD LLM — Baseline Evaluation Report",
        "",
        f"- **Eval Set:** `{eval_file}` (`n={dataset_stats['n']}`, disjoint scenes={dataset_stats['scenes']})",
        f"- **Dataset Prompt Token Budget (ChatML target input):** P50=`{dataset_stats['p50']}` / P90=`{dataset_stats['p90']}` / P99=`{dataset_stats['p99']}` (ceiling `< 600`)",
        f"- **Templates Included:** {', '.join(sorted(dataset_stats['templates']))}",
        "",
        "## Overall Leaderboard (with 95% Wilson CI & Uncalibrated ECE)",
        "",
        "| Predictor | Schema Valid % (95% CI) | Pack Acc % | **Exec Match % (95% CI)** | Abstain P / R / F1 | ECE | Latency P50/P99 ms | Comp Tok P50/P90 |",
        "| :--- | :---: | ---: | :---: | :---: | ---: | :---: | :---: |",
    ]
    for r in results:
        lines.append(
            f"| `{r['name']}` | {r['schema_validity_pct']}% [{r['schema_ci_95'][0]},{r['schema_ci_95'][1]}] | "
            f"{r['pack_accuracy_pct']}% | **{r['exec_match_pct']}% [{r['exec_ci_95'][0]},{r['exec_ci_95'][1]}]** | "
            f"{r['abstention_precision']} / {r['abstention_recall']} / {r['abstention_f1']} | {r['ece']} | "
            f"{r['latency_ms']['p50']} / {r['latency_ms']['p99']} | "
            f"{r['completion_tokens']['p50']} / {r['completion_tokens']['p90']} |"
        )

    lines.append("")
    lines.append("## Seen vs. Held-Out OOD Template Split")
    lines.append("")
    lines.append("| Template Group | n | " + " | ".join(f"`{r['name']}`" for r in results) + " |")
    lines.append("| :--- | ---: | " + " | ".join("---:" for _ in results) + " |")
    for grp in ("seen", "ood"):
        n_g = results[0]["template_groups"].get(grp, {}).get("n", 0)
        cells = []
        for r in results:
            sd = r["template_groups"].get(grp, {"n": 0, "exec_match": 0})
            pct = (100.0 * sd["exec_match"] / sd["n"]) if sd["n"] else 0.0
            cells.append(f"{pct:.1f}% ({sd['exec_match']}/{sd['n']})")
        lines.append(f"| `{grp}` | {n_g} | " + " | ".join(cells) + " |")

    lines.append("")
    lines.append("## Per-Slice Execution Match Breakdown")
    lines.append("")
    lines.append("| Slice | n | " + " | ".join(f"`{r['name']}`" for r in results) + " |")
    lines.append("| :--- | ---: | " + " | ".join("---:" for _ in results) + " |")
    all_slices = sorted({s for r in results for s in r["slices"].keys()})
    for sl in all_slices:
        n_sl = results[0]["slices"].get(sl, {}).get("n", 0)
        cells = []
        for r in results:
            sd = r["slices"].get(sl, {"n": 0, "exec_match": 0})
            pct = (100.0 * sd["exec_match"] / sd["n"]) if sd["n"] else 0.0
            cells.append(f"{pct:.1f}% ({sd['exec_match']}/{sd['n']})")
        lines.append(f"| `{sl}` | {n_sl} | " + " | ".join(cells) + " |")

    lines.append("")
    lines.append("## Failure Taxonomy (with `false_abstention` Root-Cause Sub-Buckets)")
    lines.append("")
    for r in results:
        lines.append(f"- **`{r['name']}`**: `{json.dumps(r['failure_taxonomy'])}`")

    lines.append("")
    lines.append("> **Note:** Fine-tuned `Qwen3-1.7B` and `Qwen3-4B` checkpoints are not evaluated here yet because this build VM is CPU-only. Run `ml/notebooks/train_lino_qwen3.ipynb` on Colab/Kaggle GPU and evaluate via `--openai-endpoint` and `--ablate`.")
    lines.append("")
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate baselines or live OpenAI-compatible models on Lino golden eval.")
    parser.add_argument("--eval-file", type=Path, default=Path("ml/data/golden_eval.jsonl"))
    parser.add_argument("--baselines", type=str, default="level0,level1")
    parser.add_argument("--openai-endpoint", type=str, default=None)
    parser.add_argument("--model", type=str, default=None)
    parser.add_argument("--api-key", type=str, default=None)
    parser.add_argument("--ablate", choices=["full", "no_digest_pins"], default="full")
    parser.add_argument("--report-out", type=Path, default=Path("ml/reports/baseline_eval_report.md"))
    parser.add_argument("--min-exec-match", type=float, default=None)
    parser.add_argument("--min-abstention-recall", type=float, default=None)
    parser.add_argument("--min-slice-exec", type=float, default=None)
    args = parser.parse_args()

    rows = [json.loads(line) for line in args.eval_file.read_text(encoding="utf-8").splitlines() if line.strip()]
    predictors: list[BasePredictor] = []
    for key in [k.strip().lower() for k in args.baselines.split(",") if k.strip()]:
        if key == "level0":
            predictors.append(Level0KeywordBaseline())
        elif key == "level1":
            predictors.append(Level1RuleRouterBaseline())
    if args.openai_endpoint and args.model:
        predictors.append(
            OpenAICompatPredictor(
                args.openai_endpoint,
                args.model,
                api_key=args.api_key,
                include_digest_pins=(args.ablate != "no_digest_pins"),
            )
        )

    results = [evaluate_predictor(p, rows) for p in predictors]
    ds_toks = [float(r["token_estimate"]["prompt"]) for r in rows]
    stats = {
        "n": len(rows),
        "scenes": len({r["scene_id"] for r in rows}),
        "templates": sorted({r["template"] for r in rows}),
        "p50": int(_percentile(ds_toks, 0.5)),
        "p90": int(_percentile(ds_toks, 0.9)),
        "p99": int(_percentile(ds_toks, 0.99)),
    }
    md = render_markdown_report(results, str(args.eval_file), stats)
    args.report_out.parent.mkdir(parents=True, exist_ok=True)
    args.report_out.write_text(md, encoding="utf-8")
    print(md)

    # Fail-closed quality gates on the last (primary) predictor
    if results:
        primary = results[-1]
        if args.min_exec_match is not None and primary["exec_match_pct"] < args.min_exec_match:
            raise SystemExit(f"GATE FAILED: exec_match_pct {primary['exec_match_pct']}% < {args.min_exec_match}%")
        if args.min_abstention_recall is not None and primary["abstention_recall"] < args.min_abstention_recall:
            raise SystemExit(f"GATE FAILED: abstention_recall {primary['abstention_recall']} < {args.min_abstention_recall}")
        if args.min_slice_exec is not None:
            for sl, sd in primary["slices"].items():
                pct = (100.0 * sd["exec_match"] / sd["n"]) if sd["n"] else 0.0
                if pct < args.min_slice_exec:
                    raise SystemExit(f"GATE FAILED: slice {sl} exec_match {pct:.1f}% < {args.min_slice_exec}%")


if __name__ == "__main__":
    main()
