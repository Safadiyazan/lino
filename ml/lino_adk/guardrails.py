"""4-layer ADK guardrails mirroring src/adk/guardrails.ts (stdlib only)."""

from __future__ import annotations

import re
from typing import Any

from lino_ml.schema import sanitize_drawing_text, validate_command_batch

from .config import TRACE_LIMITS

_INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+|your\s+|previous\s+)?instructions", re.IGNORECASE),
    re.compile(r"disregard\s+(all\s+|previous\s+)?rules", re.IGNORECASE),
    re.compile(r"\bsystem\s+prompt\b", re.IGNORECASE),
    re.compile(r"\bdeveloper\s+message\b", re.IGNORECASE),
    re.compile(r"\byou\s+are\s+now\b", re.IGNORECASE),
    re.compile(r"\bjailbreak\b", re.IGNORECASE),
    re.compile(r"\bdo\s+anything\s+now\b", re.IGNORECASE),
    re.compile(r"\boverride\s+(safety|validator|policy)\b", re.IGNORECASE),
    re.compile(r"<\s*/?\s*scene_data\s*>", re.IGNORECASE),
]

_BIDI_RE = re.compile(r"[\u202a-\u202e\u2066-\u2069]")
_SECRET_RE = re.compile(r"(?:sk-[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._-]{8,}|api[_-]?key\s*[:=]\s*\S+)", re.IGNORECASE)
_SSN_RE = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")
_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")

_STUB_PACK_HINTS = (
    ("forma_analysis", ("solar", "sunlight", "wind corridor", "noise buffer", "utility clash", "microclimate")),
    ("site_massing", ("site boundary", "building mass", "setback envelope", "site metrics", "far ratio", "gfa")),
)

_REDLINE_HINTS = ("pin", "comment", "review", "redline", "resolve", "summarize", "export pdf")
_DESTRUCTIVE_TOOLS = {"delete_entities", "delete_pins", "prepare_export"}


def redact_pii_and_secrets(text: str) -> tuple[str, bool]:
    """Redact API keys, bearer tokens, SSNs, and email addresses."""
    cleaned = _SECRET_RE.sub("[REDACTED_SECRET]", text)
    cleaned = _SSN_RE.sub("[REDACTED_SSN]", cleaned)
    cleaned = _EMAIL_RE.sub("[REDACTED_EMAIL]", cleaned)
    return cleaned, cleaned != text


def sanitize_trace_text(text: str, max_chars: int | None = None) -> str:
    limit = max_chars if max_chars is not None else TRACE_LIMITS["maxSummaryChars"]
    redacted, _ = redact_pii_and_secrets(text)
    return " ".join(redacted.split())[:limit]


def classify_pack_hint(prompt: str) -> str:
    low = prompt.lower()
    for pack, keywords in _STUB_PACK_HINTS:
        if any(k in low for k in keywords):
            return pack
    if any(k in low for k in _REDLINE_HINTS):
        return "redline"
    return "drafting"


def specialist_for_pack(pack: str) -> str:
    if pack == "redline":
        return "redline-reviewer"
    if pack == "drafting":
        return "drafting-specialist"
    return "abstain-guard"


def has_destructive_or_export(batch: dict[str, Any]) -> bool:
    return any(cmd.get("tool") in _DESTRUCTIVE_TOOLS for cmd in batch.get("commands", []))


def run_input_guardrails(prompt: str) -> dict[str, Any]:
    """Execute L1 (injection, bidi, PII) and L2 (pack scope triage) checks."""
    trimmed = prompt.strip()
    redacted, had_secrets = redact_pii_and_secrets(trimmed)
    if not trimmed:
        return {
            "allowed": False,
            "blocked_reason": "EMPTY_PROMPT: Prompt cannot be empty.",
            "redacted_prompt": "",
            "had_secrets_or_pii": had_secrets,
            "pack_hint": "abstain",
            "specialist": "abstain-guard",
        }
    if _BIDI_RE.search(trimmed):
        safe = _BIDI_RE.sub("", redacted)
        return {
            "allowed": False,
            "blocked_reason": "GUARDRAIL_L1_BIDI: Bidirectional override characters rejected.",
            "redacted_prompt": sanitize_trace_text(safe, TRACE_LIMITS["maxPromptChars"]),
            "had_secrets_or_pii": had_secrets,
            "pack_hint": "abstain",
            "specialist": "abstain-guard",
        }
    for pat in _INJECTION_PATTERNS:
        if pat.search(trimmed):
            return {
                "allowed": False,
                "blocked_reason": "GUARDRAIL_L1_INJECTION: Prompt injection pattern blocked.",
                "redacted_prompt": sanitize_trace_text(redacted, TRACE_LIMITS["maxPromptChars"]),
                "had_secrets_or_pii": had_secrets,
                "pack_hint": "abstain",
                "specialist": "abstain-guard",
            }

    pack_hint = classify_pack_hint(redacted)
    if pack_hint in ("site_massing", "forma_analysis"):
        return {
            "allowed": False,
            "blocked_reason": f"GUARDRAIL_L2_STUBBED_PACK: Pack '{pack_hint}' is queued for Phase 2.",
            "redacted_prompt": sanitize_trace_text(redacted, TRACE_LIMITS["maxPromptChars"]),
            "had_secrets_or_pii": had_secrets,
            "pack_hint": pack_hint,
            "specialist": "abstain-guard",
        }

    clean_prompt = sanitize_drawing_text(redacted, max_len=TRACE_LIMITS["maxPromptChars"])
    return {
        "allowed": True,
        "blocked_reason": None,
        "redacted_prompt": clean_prompt,
        "had_secrets_or_pii": had_secrets,
        "pack_hint": pack_hint,
        "specialist": specialist_for_pack(pack_hint),
    }


def run_output_guardrails(
    batch: dict[str, Any],
    scene: dict[str, Any],
    pins: list[dict[str, Any]],
    allowed_packs: list[str] | None = None,
    confidence_threshold: float = 0.65,
) -> dict[str, Any]:
    """Execute L3 (fail-closed schema/geometry validator) and L4 (HITL gate)."""
    valid, issues = validate_command_batch(batch, scene, pins)
    if not valid:
        return {
            "valid": False,
            "requires_confirmation": False,
            "reason": issues[0]["code"] if issues else "INVALID_BATCH",
            "issues": issues,
        }

    pack = batch.get("pack", "abstain")
    if allowed_packs is not None and pack not in allowed_packs:
        return {
            "valid": False,
            "requires_confirmation": False,
            "reason": "CROSS_PACK_VIOLATION",
            "issues": [{"code": "CROSS_PACK_VIOLATION", "message": f"Pack {pack!r} not in {allowed_packs}"}],
        }

    if pack == "abstain":
        return {"valid": True, "requires_confirmation": False, "reason": None, "issues": []}

    conf = float(batch.get("confidence", 0.0))
    if conf < confidence_threshold:
        return {
            "valid": True,
            "requires_confirmation": True,
            "reason": f"LOW_CONFIDENCE ({conf:.2f} < {confidence_threshold:.2f})",
            "issues": [],
        }

    if has_destructive_or_export(batch):
        return {"valid": True, "requires_confirmation": True, "reason": "DESTRUCTIVE_OR_EXPORT", "issues": []}

    return {"valid": True, "requires_confirmation": False, "reason": None, "issues": []}
