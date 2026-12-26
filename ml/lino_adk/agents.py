"""Specialist agents and LinoAdkRunner implementing Perceive -> Plan -> Act -> Observe."""

from __future__ import annotations

import hashlib
import json
import time
from datetime import datetime, timezone
from typing import Any

from lino_ml.baselines import Level1RuleRouterBaseline
from lino_ml.schema import (
    DSL_LIMITS,
    DSL_VERSION,
    build_pack_system_prompt,
    build_scene_digest,
    estimate_tokens,
    format_digest_for_prompt,
)

from .config import TRACE_LIMITS, TRACE_SCHEMA_VERSION
from .guardrails import (
    run_input_guardrails,
    run_output_guardrails,
    sanitize_trace_text,
)
from .router import AdkModelRouter
from .skills import SkillRegistry


def _extract_json(raw: str) -> dict[str, Any]:
    text = raw.strip()
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start < 0 or end <= start:
            raise
        parsed = json.loads(text[start : end + 1])
    if not isinstance(parsed, dict):
        raise ValueError("Model response must be a JSON object.")
    return parsed


class TriageAgent:
    """Routes sanitized prompts to specialist CAD agents."""

    def route(self, prompt: str) -> dict[str, Any]:
        return run_input_guardrails(prompt)


class DraftingSpecialist:
    """Handles active `drafting` pack commands (9 tools)."""

    name = "drafting-specialist"
    pack = "drafting"


class RedlineReviewer:
    """Handles active `redline` pack commands (5 tools)."""

    name = "redline-reviewer"
    pack = "redline"


class LinoAdkRunner:
    """Orchestrates guardrails, triage, planning, max-1 self-repair, rollback, and tracing."""

    def __init__(
        self,
        *,
        router: AdkModelRouter | None = None,
        skills: SkillRegistry | None = None,
        confidence_threshold: float = 0.65,
        max_retries: int = 1,
    ) -> None:
        self.router = router
        self.skills = skills or SkillRegistry()
        self.triage = TriageAgent()
        self.drafting = DraftingSpecialist()
        self.redline = RedlineReviewer()
        self.l1 = Level1RuleRouterBaseline()
        self.confidence_threshold = confidence_threshold
        self.max_retries = min(1, max(0, max_retries))
        self._trace_seq = 0
        self.traces: list[dict[str, Any]] = []

    def _record_trace(self, trace: dict[str, Any]) -> dict[str, Any]:
        self.traces.append(trace)
        cap = TRACE_LIMITS["maxBufferEntries"]
        if len(self.traces) > cap:
            del self.traces[:-cap]
        return trace

    def _make_trace(
        self,
        *,
        specialist: str,
        provider: str,
        pack: str,
        prompt_redacted: str,
        summary: str,
        prompt_tokens: int,
        latency_ms: float,
        attempts: int,
        guardrail_blocked: bool,
        requires_confirmation: bool,
        rolled_back: bool,
        ok: bool,
        steps: list[dict[str, Any]],
    ) -> dict[str, Any]:
        self._trace_seq += 1
        return self._record_trace(
            {
                "trace_version": TRACE_SCHEMA_VERSION,
                "id": f"py-trc-{self._trace_seq}",
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "specialist": specialist,
                "provider": provider,
                "pack": pack,
                "prompt_redacted": sanitize_trace_text(prompt_redacted, TRACE_LIMITS["maxPromptChars"]),
                "summary": sanitize_trace_text(summary, TRACE_LIMITS["maxSummaryChars"]),
                "prompt_tokens": int(prompt_tokens),
                "latency_ms": max(0, int(round(latency_ms))),
                "attempts": int(attempts),
                "guardrail_blocked": bool(guardrail_blocked),
                "requires_confirmation": bool(requires_confirmation),
                "rolled_back": bool(rolled_back),
                "ok": bool(ok),
                "steps": steps,
                "retention_ttl_days": TRACE_LIMITS["retentionTtlDays"],
            }
        )

    def run(
        self,
        prompt: str,
        scene: dict[str, Any],
        pins: list[dict[str, Any]] | None = None,
        *,
        use_deterministic_only: bool = False,
    ) -> dict[str, Any]:
        pins = list(pins or [])
        t0 = time.perf_counter()
        steps: list[dict[str, Any]] = [
            {"phase": "perceive", "status": "ok", "detail": f"{len(scene.get('layers', []))} layers", "durationMs": 0}
        ]

        g_in = self.triage.route(prompt)
        if not g_in["allowed"]:
            reason = str(g_in["blocked_reason"])
            steps.append({"phase": "guardrail", "status": "blocked", "detail": reason[:80], "durationMs": 0})
            trace = self._make_trace(
                specialist="abstain-guard",
                provider="level0-deterministic",
                pack=str(g_in["pack_hint"]),
                prompt_redacted=str(g_in["redacted_prompt"]),
                summary=reason,
                prompt_tokens=0,
                latency_ms=(time.perf_counter() - t0) * 1000.0,
                attempts=0,
                guardrail_blocked=True,
                requires_confirmation=False,
                rolled_back=False,
                ok=False,
                steps=steps,
            )
            abstain = {
                "schema_version": DSL_VERSION,
                "pack": "abstain",
                "intent_summary": "Blocked by input guardrails",
                "confidence": 0.0,
                "abstain_reason": reason[:200],
                "commands": [],
            }
            return {"ok": False, "batch": abstain, "scene": scene, "pins": pins, "trace": trace, "summary": reason}

        steps.append({"phase": "guardrail", "status": "warn" if g_in["had_secrets_or_pii"] else "ok", "detail": "Input clean", "durationMs": 0})
        pack_hint = str(g_in["pack_hint"])
        specialist = self.redline.name if pack_hint == "redline" else self.drafting.name
        steps.append({"phase": "triage", "status": "ok", "detail": specialist, "durationMs": 0})

        clean_prompt = str(g_in["redacted_prompt"])
        provider_used = "level0-deterministic"
        prompt_tokens = 0
        attempts = 0
        batch: dict[str, Any] | None = None
        last_issues: list[dict[str, Any]] = []
        last_fp: str | None = None

        if self.router is None or use_deterministic_only:
            raw, meta = self.l1.predict(clean_prompt, scene, pins)
            batch = _extract_json(raw)
            prompt_tokens = int(meta.get("prompt_tokens", 0))
            steps.append({"phase": "plan", "status": "ok", "detail": "level1 deterministic", "durationMs": 0})
        else:
            sys_prompt = build_pack_system_prompt(pack_hint)
            digest = format_digest_for_prompt(build_scene_digest(scene, pins))
            user_prompt = f"{digest}\nUSER_REQUEST: {clean_prompt}"
            prompt_tokens = estimate_tokens(sys_prompt) + estimate_tokens(user_prompt)
            if prompt_tokens >= DSL_LIMITS["maxPromptTokensBudget"]:
                reason = f"PROMPT_BUDGET_EXCEEDED ({prompt_tokens} >= {DSL_LIMITS['maxPromptTokensBudget']})"
                steps.append({"phase": "plan", "status": "blocked", "detail": reason, "durationMs": 0})
                trace = self._make_trace(
                    specialist=specialist,
                    provider=provider_used,
                    pack="abstain",
                    prompt_redacted=clean_prompt,
                    summary=reason,
                    prompt_tokens=prompt_tokens,
                    latency_ms=(time.perf_counter() - t0) * 1000.0,
                    attempts=0,
                    guardrail_blocked=True,
                    requires_confirmation=False,
                    rolled_back=False,
                    ok=False,
                    steps=steps,
                )
                return {
                    "ok": False,
                    "batch": {
                        "schema_version": DSL_VERSION,
                        "pack": "abstain",
                        "intent_summary": "Prompt budget exceeded",
                        "confidence": 0.0,
                        "abstain_reason": reason,
                        "commands": [],
                    },
                    "scene": scene,
                    "pins": pins,
                    "trace": trace,
                    "summary": reason,
                }

            messages = [{"role": "system", "content": sys_prompt}, {"role": "user", "content": user_prompt}]
            for attempt in range(1, self.max_retries + 2):
                attempts = attempt
                try:
                    raw, provider_used = self.router.complete(messages)
                except Exception as exc:
                    last_issues = [{"code": "MODEL_ERROR", "message": sanitize_trace_text(str(exc), 120)}]
                    break

                try:
                    candidate = _extract_json(raw)
                except (json.JSONDecodeError, ValueError) as exc:
                    last_issues = [{"code": "PARSE_ERROR", "message": sanitize_trace_text(str(exc), 120)}]
                    fp = hashlib.sha256(json.dumps(last_issues, sort_keys=True).encode("utf-8")).hexdigest()[:12]
                    if fp == last_fp:
                        break
                    last_fp = fp
                    messages.append({"role": "assistant", "content": raw})
                    messages.append({"role": "user", "content": f"INVALID_JSON: {json.dumps(last_issues[:1])}. Fix and return ONLY JSON."})
                    continue

                g_out = run_output_guardrails(
                    candidate,
                    scene,
                    pins,
                    allowed_packs=[pack_hint, "abstain"],
                    confidence_threshold=self.confidence_threshold,
                )
                if g_out["valid"]:
                    batch = candidate
                    break
                last_issues = g_out["issues"]
                fp = hashlib.sha256(json.dumps(last_issues, sort_keys=True).encode("utf-8")).hexdigest()[:12]
                if fp == last_fp:
                    break
                last_fp = fp
                messages.append({"role": "assistant", "content": raw})
                messages.append({"role": "user", "content": f"VALIDATION_FAILED: {json.dumps(last_issues[:3])}. Fix and return ONLY JSON."})
            steps.append({"phase": "plan", "status": "ok" if batch else "warn", "detail": f"{provider_used} att={attempts}", "durationMs": 0})

        if batch is None:
            reason = f"Failed after {attempts} attempt(s): {last_issues[0]['code'] if last_issues else 'INVALID'}"
            trace = self._make_trace(
                specialist=specialist,
                provider=provider_used,
                pack="abstain",
                prompt_redacted=clean_prompt,
                summary=reason,
                prompt_tokens=prompt_tokens,
                latency_ms=(time.perf_counter() - t0) * 1000.0,
                attempts=attempts,
                guardrail_blocked=False,
                requires_confirmation=False,
                rolled_back=True,
                ok=False,
                steps=steps,
            )
            return {
                "ok": False,
                "batch": {
                    "schema_version": DSL_VERSION,
                    "pack": "abstain",
                    "intent_summary": "Safe fallback abstention",
                    "confidence": 0.0,
                    "abstain_reason": reason[:200],
                    "commands": [],
                },
                "scene": scene,
                "pins": pins,
                "trace": trace,
                "summary": reason,
            }

        g_out = run_output_guardrails(
            batch,
            scene,
            pins,
            allowed_packs=[pack_hint, "abstain"],
            confidence_threshold=self.confidence_threshold,
        )
        if not g_out["valid"]:
            reason = str(g_out["reason"])
            steps.append({"phase": "validate", "status": "blocked", "detail": reason, "durationMs": 0})
            trace = self._make_trace(
                specialist=specialist,
                provider=provider_used,
                pack=str(batch.get("pack", "abstain")),
                prompt_redacted=clean_prompt,
                summary=reason,
                prompt_tokens=prompt_tokens,
                latency_ms=(time.perf_counter() - t0) * 1000.0,
                attempts=attempts,
                guardrail_blocked=True,
                requires_confirmation=False,
                rolled_back=True,
                ok=False,
                steps=steps,
            )
            return {"ok": False, "batch": batch, "scene": scene, "pins": pins, "trace": trace, "summary": reason}

        steps.append({"phase": "validate", "status": "warn" if g_out["requires_confirmation"] else "ok", "detail": "OK", "durationMs": 0})
        if batch.get("pack") == "abstain":
            summary = str(batch.get("abstain_reason") or "Abstained safely.")
            steps.append({"phase": "act", "status": "skipped", "detail": "No mutation", "durationMs": 0})
            steps.append({"phase": "observe", "status": "ok", "detail": "Unchanged", "durationMs": 0})
            trace = self._make_trace(
                specialist=specialist,
                provider=provider_used,
                pack="abstain",
                prompt_redacted=clean_prompt,
                summary=summary,
                prompt_tokens=prompt_tokens,
                latency_ms=(time.perf_counter() - t0) * 1000.0,
                attempts=attempts,
                guardrail_blocked=False,
                requires_confirmation=bool(g_out["requires_confirmation"]),
                rolled_back=False,
                ok=False,
                steps=steps,
            )
            return {"ok": False, "batch": batch, "scene": scene, "pins": pins, "trace": trace, "summary": summary}

        skill = self.skills.get(str(batch["pack"]))
        exec_res = skill.execute(scene, pins, batch) if skill else {"ok": False, "summary": "Unknown skill", "scene": scene, "pins": pins}
        ok = bool(exec_res.get("ok"))
        steps.append({"phase": "act", "status": "ok" if ok else "blocked", "detail": "Executed" if ok else "Rolled back", "durationMs": 0})
        steps.append({"phase": "observe", "status": "ok" if ok else "warn", "detail": "Verified", "durationMs": 0})
        trace = self._make_trace(
            specialist=specialist,
            provider=provider_used,
            pack=str(batch["pack"]),
            prompt_redacted=clean_prompt,
            summary=str(exec_res.get("summary", "")),
            prompt_tokens=prompt_tokens,
            latency_ms=(time.perf_counter() - t0) * 1000.0,
            attempts=attempts,
            guardrail_blocked=False,
            requires_confirmation=bool(g_out["requires_confirmation"]),
            rolled_back=not ok,
            ok=ok,
            steps=steps,
        )
        return {
            "ok": ok,
            "batch": batch,
            "scene": exec_res["scene"] if ok else scene,
            "pins": exec_res["pins"] if ok else pins,
            "trace": trace,
            "summary": str(exec_res.get("summary", "")),
        }
