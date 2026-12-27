#!/usr/bin/env python3
"""Optional model-agnostic Teacher -> Qwen3 Student paraphraser with zero-leakage gate."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Callable

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from lino_ml.engine import execute_command_batch
from lino_ml.schema import (
    DSL_LIMITS,
    build_pack_system_prompt,
    build_scene_digest,
    estimate_tokens,
    format_digest_for_prompt,
    sanitize_drawing_text,
    validate_command_batch,
)

from .config import MODEL_REGISTRY, TRACE_LIMITS, load_api_key, validate_endpoint
from .router import AdkModelRouter, ProviderSpec

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import enrich_with_teacher as _teacher  # type: ignore


def assert_disjoint_from_eval(train_rows: list[dict[str, Any]], eval_rows: list[dict[str, Any]]) -> None:
    """Fail closed if any candidate distillation row overlaps eval scene_id or normalized prompt."""
    eval_scenes = {str(r.get("scene_id", "")) for r in eval_rows if r.get("scene_id")}
    eval_prompts = {str(r.get("prompt", "")).strip().lower() for r in eval_rows if r.get("prompt")}

    for row in train_rows:
        sid = str(row.get("scene_id", ""))
        if sid and sid in eval_scenes:
            raise ValueError(f"LEAKAGE_DETECTED: scene_id {sid!r} appears in golden eval set.")
        prompt = str(row.get("prompt", "")).strip().lower()
        if prompt and prompt in eval_prompts:
            raise ValueError(f"LEAKAGE_DETECTED: prompt {prompt!r} appears verbatim in golden eval set.")


def distill_rows(
    train_rows: list[dict[str, Any]],
    eval_rows: list[dict[str, Any]],
    *,
    teacher_fn: Callable[[str, str], str],
    limit: int = 200,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Paraphrase prompts via teacher and keep only verified, <600-token trajectories."""
    assert_disjoint_from_eval(train_rows, eval_rows)
    eval_prompts = {str(r.get("prompt", "")).strip().lower() for r in eval_rows if r.get("prompt")}

    kept: list[dict[str, Any]] = []
    stats = {"attempted": 0, "kept": 0, "rejected_paraphrase": 0, "rejected_budget": 0, "rejected_exec": 0, "rejected_leak": 0}

    for row in train_rows[:limit]:
        stats["attempted"] += 1
        pack_name = "redline" if row.get("slice") == "redline_workflow" else "drafting"
        candidate = teacher_fn(row["prompt"], pack_name)
        ok_para, _ = _teacher.verify_paraphrase(row["prompt"], candidate, row["scene"], row["expected_batch"])
        if not ok_para:
            stats["rejected_paraphrase"] += 1
            continue

        clean_para = sanitize_drawing_text(candidate, max_len=DSL_LIMITS["maxTextLength"])
        if clean_para.strip().lower() in eval_prompts:
            stats["rejected_leak"] += 1
            continue

        valid, _ = validate_command_batch(row["expected_batch"], row["scene"], row["pins"])
        exec_ok = bool(execute_command_batch(row["scene"], row["pins"], row["expected_batch"]).get("ok"))
        if not (valid and exec_ok):
            stats["rejected_exec"] += 1
            continue

        sys_p = build_pack_system_prompt(pack_name)
        digest = format_digest_for_prompt(build_scene_digest(row["scene"], row["pins"]))
        user_c = f"{digest}\nUSER_REQUEST: {clean_para}"
        ptoks = estimate_tokens(sys_p) + estimate_tokens(user_c)
        if ptoks >= DSL_LIMITS["maxPromptTokensBudget"]:
            stats["rejected_budget"] += 1
            continue

        out_row = dict(row)
        out_row["id"] = f"{row['id']}_distill"
        out_row["prompt"] = clean_para
        out_row["distilled_from"] = MODEL_REGISTRY["teacher-openai-compat"]["model_id"]
        out_row["retention_ttl_days"] = TRACE_LIMITS["retentionTtlDays"]
        out_row["token_estimate"] = {"prompt": ptoks, "completion": row["token_estimate"]["completion"]}
        out_row["messages"] = [
            {"role": "system", "content": sys_p},
            {"role": "user", "content": user_c},
            row["messages"][2],
        ]
        kept.append(out_row)
        stats["kept"] += 1

    return kept, stats


def main() -> None:
    parser = argparse.ArgumentParser(description="Paraphrase verified prompts via an optional OpenAI-compatible teacher for Qwen3 JSONL.")
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--eval-file", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--limit", type=int, default=200)
    parser.add_argument("--endpoint", type=str, default=MODEL_REGISTRY["teacher-openai-compat"]["endpoint"])
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    safe_endpoint = validate_endpoint(args.endpoint, allow_cloudflare_workers=True)
    api_key = load_api_key("TEACHER_API_KEY")
    train_rows = [json.loads(l) for l in args.input.read_text(encoding="utf-8").splitlines() if l.strip()]
    eval_rows = [json.loads(l) for l in args.eval_file.read_text(encoding="utf-8").splitlines() if l.strip()]
    assert_disjoint_from_eval(train_rows, eval_rows)

    if args.dry_run:
        print(
            f"[DRY-RUN OK] Distiller teacher=teacher-openai-compat endpoint={safe_endpoint} "
            f"train={len(train_rows)} eval={len(eval_rows)} disjoint=0_overlap key_set={bool(api_key)}"
        )
        return

    if not api_key:
        raise SystemExit("TEACHER_API_KEY is required when not running with --dry-run.")

    router = AdkModelRouter(
        [
            ProviderSpec(
                id="edge-gateway-openai",
                model_id=MODEL_REGISTRY["teacher-openai-compat"]["model_id"],
                endpoint_url=safe_endpoint,
                api_key=api_key,
                max_tokens=200,
                allow_cloudflare_workers=True,
            )
        ]
    )

    def _call_teacher(prompt: str, pack: str) -> str:
        text, _ = router.complete(
            [
                {
                    "role": "system",
                    "content": (
                        "Paraphrase the AEC user request into concise natural phrasing. "
                        "Preserve ALL numbers, coordinates, layer names, entity IDs, and pin numbers VERBATIM. "
                        "Return ONLY the paraphrased single-line request."
                    ),
                },
                {"role": "user", "content": f"PACK={pack}\nREQUEST={prompt}"},
            ]
        )
        return text.strip()

    kept, stats = distill_rows(train_rows, eval_rows, teacher_fn=_call_teacher, limit=args.limit)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8") as fh:
        for row in kept:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"[DONE] Distillation stats={json.dumps(stats)} -> {args.output}")


if __name__ == "__main__":
    main()
