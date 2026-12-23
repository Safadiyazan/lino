#!/usr/bin/env python3
"""Optional teacher paraphraser (MoonshotAI/Kimi-K2.5 or allowlisted OpenAI-compatible API).

Security & Quality Guarantees:
- HTTPS + explicit host allowlist (`api.moonshot.ai`, `api.openai.com`, `localhost`, `127.0.0.1`).
- `max_tokens=200`, per-run `--max-requests` spend cap, and 30s request timeout.
- Real binary `0/1` paraphrase verifier ensuring ALL numeric literals, layer IDs, entity IDs,
  and pin numbers are preserved verbatim after sanitization.
- Synthetic data retention TTL: 90 days (gitignored under `ml/data/generated/`).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.request
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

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

ALLOWED_TEACHER_HOSTS = {"api.moonshot.ai", "api.openai.com", "localhost", "127.0.0.1"}
_NUM_RE = re.compile(r"-?\d+(?:\.\d+)?")


def validate_teacher_endpoint(endpoint: str) -> str:
    parsed = urlparse(endpoint)
    if parsed.hostname not in ALLOWED_TEACHER_HOSTS:
        raise ValueError(f"Disallowed teacher host {parsed.hostname!r}. Allowed: {sorted(ALLOWED_TEACHER_HOSTS)}")
    is_local = parsed.hostname in ("localhost", "127.0.0.1")
    if parsed.scheme != "https" and not (parsed.scheme == "http" and is_local):
        raise ValueError(f"Teacher endpoint must use HTTPS (got {parsed.scheme!r}).")
    return endpoint.rstrip("/")


def verify_paraphrase(original: str, candidate: str, scene: dict[str, Any], expected_batch: dict[str, Any]) -> tuple[bool, str]:
    """Binary 0/1 verifier checking sanitization, length, and preservation of all numbers/IDs/layers."""
    clean = sanitize_drawing_text(candidate, max_len=DSL_LIMITS["maxTextLength"])
    if not clean:
        return False, "empty_after_sanitize"
    if len(clean) > DSL_LIMITS["maxTextLength"]:
        return False, "exceeds_max_length"

    orig_nums = sorted(_NUM_RE.findall(original))
    cand_nums = sorted(_NUM_RE.findall(clean))
    if orig_nums != cand_nums:
        return False, f"numeric_drift:{orig_nums}!={cand_nums}"

    low_cand = clean.lower()
    for cmd in expected_batch.get("commands", []):
        args = cmd.get("args", {})
        if isinstance(args.get("layer"), str) and args["layer"].lower() not in low_cand:
            return False, f"missing_layer:{args['layer']}"
        if isinstance(args.get("targetLayer"), str) and args["targetLayer"].lower() not in low_cand:
            return False, f"missing_target_layer:{args['targetLayer']}"
        for eid in args.get("entityIds", []):
            if str(eid).lower() not in low_cand:
                return False, f"missing_entity:{eid}"
        for pn in args.get("pinNumbers", []):
            if str(pn) not in clean:
                return False, f"missing_pin:{pn}"

    # Ensure layer IDs referenced in original prompt remain present if originally mentioned
    for l in scene.get("layers", []):
        if l["id"].lower() in original.lower() and l["id"].lower() not in low_cand:
            return False, f"dropped_layer_ref:{l['id']}"

    return True, "ok"


def call_teacher(endpoint: str, api_key: str, model: str, prompt: str, pack: str) -> str:
    safe_base = validate_teacher_endpoint(endpoint)
    body = json.dumps(
        {
            "model": model,
            "temperature": 0.7,
            "max_tokens": 200,
            "messages": [
                {
                    "role": "system",
                    "content": (
                        "Paraphrase the AEC user request into concise natural engineer or project-manager phrasing. "
                        "Keep ALL numbers, coordinates, layer names, entity IDs, and pin numbers IDENTICAL. "
                        "Return ONLY the paraphrased single-line request."
                    ),
                },
                {"role": "user", "content": f"PACK={pack}\nREQUEST={prompt}"},
            ],
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        f"{safe_base}/chat/completions",
        data=body,
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {api_key}"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return data["choices"][0]["message"]["content"].strip()


def main() -> None:
    parser = argparse.ArgumentParser(description="Paraphrase Lino prompts with Kimi-K2.5 (optional offline teacher).")
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--limit", type=int, default=200)
    parser.add_argument("--max-requests", type=int, default=200)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    endpoint = validate_teacher_endpoint(os.environ.get("TEACHER_API_BASE", "https://api.moonshot.ai/v1"))
    api_key = os.environ.get("TEACHER_API_KEY", "")
    model = os.environ.get("TEACHER_MODEL", "kimi-k2.5")

    cap = min(args.limit, args.max_requests)
    rows = [json.loads(line) for line in args.input.read_text(encoding="utf-8").splitlines() if line.strip()][:cap]
    if args.dry_run:
        print(f"[DRY-RUN OK] Teacher={model} endpoint={endpoint} rows_to_process={len(rows)} api_key_set={bool(api_key)}")
        print(f"[DRY-RUN OK] Rejection sampling enabled: verify_paraphrase() + schema + <= {DSL_LIMITS['maxPromptTokensBudget']} tok.")
        return

    if not api_key:
        raise SystemExit("TEACHER_API_KEY is required when not running with --dry-run.")

    kept = 0
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8") as out:
        for row in rows:
            paraphrased = call_teacher(endpoint, api_key, model, row["prompt"], row["pack"])
            ok_para, reason = verify_paraphrase(row["prompt"], paraphrased, row["scene"], row["expected_batch"])
            if not ok_para:
                continue
            clean_para = sanitize_drawing_text(paraphrased, max_len=DSL_LIMITS["maxTextLength"])
            valid, _ = validate_command_batch(row["expected_batch"], row["scene"], row["pins"])
            exec_ok = execute_command_batch(row["scene"], row["pins"], row["expected_batch"])["ok"]
            pack_name = "redline" if row["slice"] == "redline_workflow" else "drafting"
            sys_p = build_pack_system_prompt(pack_name)
            digest = format_digest_for_prompt(build_scene_digest(row["scene"], row["pins"]))
            user_c = f"{digest}\nUSER_REQUEST: {clean_para}"
            ptoks = estimate_tokens(sys_p) + estimate_tokens(user_c)

            if valid and exec_ok and ptoks <= DSL_LIMITS["maxPromptTokensBudget"]:
                new_row = dict(row)
                new_row["id"] = f"{row['id']}_t"
                new_row["prompt"] = clean_para
                new_row["retention_ttl_days"] = 90
                new_row["token_estimate"] = {"prompt": ptoks, "completion": row["token_estimate"]["completion"]}
                new_row["messages"] = [
                    {"role": "system", "content": sys_p},
                    {"role": "user", "content": user_c},
                    row["messages"][2],
                ]
                out.write(json.dumps(new_row, ensure_ascii=False) + "\n")
                kept += 1

    print(f"[DONE] Kept {kept}/{len(rows)} verified teacher-paraphrased examples -> {args.output}")


if __name__ == "__main__":
    main()
