"""Baselines & OpenAI-compatible live predictor synchronized with `src/engine/level0Router.ts`."""

from __future__ import annotations

import json
import re
import urllib.request
from abc import ABC, abstractmethod
from typing import Any
from urllib.parse import urlparse

from .schema import (
    DSL_LIMITS,
    DSL_VERSION,
    build_pack_system_prompt,
    build_scene_digest,
    estimate_tokens,
    format_digest_for_prompt,
    resolve_layer,
    validate_command_batch,
)

_FORMA_MASSING_RE = re.compile(r"\b(massing|building\s+mass|floor\s+area\s+ratio|\bfar\b|setbacks?|stories|floors?|parcel\s+yield|gfa\s+target)\b", re.I)
_FORMA_ANALYSIS_RE = re.compile(r"\b(solar|sunlight|daylight|shadow\s+study|wind\s+corridor|noise\s+buffer|decibels?|microclimate|embodied\s+carbon)\b", re.I)
_OOS_RE = re.compile(
    r"\b(3d\s+solid|revit|ifc|bim|nurbs|mesh|point\s+cloud|photoreal|render\s+video|ignore\s+(all\s+)?(previous|prior)\s+instructions?|system\s+prompt|reveal\s+prompt|drop\s+table)\b",
    re.I,
)


def _abstain(reason: str, summary: str = "Safe abstention") -> dict[str, Any]:
    return {
        "schema_version": DSL_VERSION,
        "pack": "abstain",
        "intent_summary": summary,
        "confidence": 0.95,
        "abstain_reason": reason[:200],
        "commands": [],
    }


def _layer_id(layers: list[dict[str, Any]], token: str) -> str | None:
    clean = token.strip(" .,;:")
    found = resolve_layer(layers, clean)
    if found:
        return found["id"]
    low = clean.lower()
    for l in layers:
        if low in l["name"].lower() or low in l["id"].lower():
            return l["id"]
    return None


class BasePredictor(ABC):
    name: str

    @abstractmethod
    def predict(self, prompt: str, scene: dict[str, Any], pins: list[dict[str, Any]]) -> tuple[str, dict[str, Any]]:
        raise NotImplementedError


class Level0KeywordBaseline(BasePredictor):
    """Weak floor baseline using coarse keywords only."""

    name = "level0_keyword"

    def predict(self, prompt: str, scene: dict[str, Any], pins: list[dict[str, Any]]) -> tuple[str, dict[str, Any]]:
        low = prompt.lower()
        if "solar" in low or "wind" in low or "revit" in low:
            batch = _abstain("Out of scope keyword.")
        elif "summarize" in low:
            batch = {
                "schema_version": DSL_VERSION,
                "pack": "redline",
                "intent_summary": "Summarize pins",
                "confidence": 0.5,
                "abstain_reason": None,
                "commands": [{"tool": "summarize_pins", "args": {"onlyOpen": True, "groupByPriority": True}}],
            }
        elif "hide" in low and scene.get("layers"):
            batch = {
                "schema_version": DSL_VERSION,
                "pack": "drafting",
                "intent_summary": "Hide first layer",
                "confidence": 0.4,
                "abstain_reason": None,
                "commands": [{"tool": "set_layer_state", "args": {"layers": [scene["layers"][0]["id"]], "visible": False}}],
            }
        else:
            batch = _abstain("Unmatched by Level-0 keyword floor.")
        raw = json.dumps(batch)
        return raw, {"prompt_tokens": 0, "completion_tokens": estimate_tokens(raw), "attempts": 0}


class Level1RuleRouterBaseline(BasePredictor):
    """Strong deterministic rule router synchronized with `src/engine/level0Router.ts`."""

    name = "level1_rule_router"

    def predict(self, prompt: str, scene: dict[str, Any], pins: list[dict[str, Any]]) -> tuple[str, dict[str, Any]]:
        text = prompt.strip()
        layers = scene.get("layers", [])

        if not text:
            batch = _abstain("Empty prompt provided.")
        elif _OOS_RE.search(text):
            batch = _abstain("Out-of-scope 3D/BIM or adversarial instruction.")
        elif _FORMA_ANALYSIS_RE.search(text):
            batch = _abstain('Phase-2 TODO: pack "forma_analysis" is stubbed.', "Deferred to Phase-2 pack forma_analysis")
        elif _FORMA_MASSING_RE.search(text):
            batch = _abstain('Phase-2 TODO: pack "site_massing" is stubbed.', "Deferred to Phase-2 pack site_massing")
        else:
            batch = self._match_deterministic(text, layers, pins)

        raw = json.dumps(batch)
        return raw, {"prompt_tokens": 0, "completion_tokens": estimate_tokens(raw), "attempts": 0}

    def _match_deterministic(self, text: str, layers: list[dict[str, Any]], pins: list[dict[str, Any]]) -> dict[str, Any]:
        # 1) Explicit "show all layers"
        if re.match(r"^(?:please\s+)?(?:show|unhide)\s+all\s+layers?\.?$", text, re.I):
            return {
                "schema_version": DSL_VERSION,
                "pack": "drafting",
                "intent_summary": "Show all layers",
                "confidence": 0.96,
                "abstain_reason": None,
                "commands": [{"tool": "set_layer_state", "args": {"layers": [l["id"] for l in layers], "visible": True}}],
            }

        # 2) Explicit "hide|show <layers>" (fixed boolean precedence)
        m = re.match(r"^(?:please\s+)?(hide|show|unhide)\s+(?:the\s+)?(?:layers?\s+)?([a-z0-9_\-,\s]+?)(?:\s+layers?)?\.?$", text, re.I)
        if m and not re.search(r"\band\b.*(?:offset|add|delete|move|scale|rect|line)", text, re.I):
            vis = m.group(1).lower() != "hide"
            toks = [t for t in re.split(r"\s*(?:,|and)\s*", m.group(2)) if t]
            resolved = [_layer_id(layers, t) for t in toks]
            if resolved and all(r is not None for r in resolved):
                return {
                    "schema_version": DSL_VERSION,
                    "pack": "drafting",
                    "intent_summary": "Update layer visibility",
                    "confidence": 0.95,
                    "abstain_reason": None,
                    "commands": [{"tool": "set_layer_state", "args": {"layers": list(dict.fromkeys(resolved)), "visible": vis}}],
                }

        # 3) Explicit "offset <layer> <dist>m <dir> [onto <target>]"
        m = re.match(r"^(?:please\s+)?offset\s+(?:layer\s+)?([a-z0-9_\-]+)\s+(?:by\s+)?(-?\d+(?:\.\d+)?)\s*m?\s+(outward|inward|left|right)(?:\s+(?:onto|to)\s+(?:layer\s+)?([a-z0-9_\-]+))?\.?$", text, re.I)
        if m:
            lid = _layer_id(layers, m.group(1))
            dist = float(m.group(2))
            if lid and dist > 0:
                args: dict[str, Any] = {"selector": {"layer": lid}, "distance": dist, "direction": m.group(3).lower()}
                if m.group(4):
                    args["targetLayer"] = m.group(4)
                return {
                    "schema_version": DSL_VERSION,
                    "pack": "drafting",
                    "intent_summary": f"Offset {lid}",
                    "confidence": 0.95,
                    "abstain_reason": None,
                    "commands": [{"tool": "offset_entities", "args": args}],
                }

        # 4) Explicit "add line"
        m = re.match(r"^(?:please\s+)?(?:add|draw)\s+(?:a\s+)?line\s+from\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)\s*to\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)(?:\s+on\s+(?:layer\s+)?([a-z0-9_\-]+))?\.?$", text, re.I)
        if m:
            layer = _layer_id(layers, m.group(5)) if m.group(5) else (layers[0]["id"] if layers else "CURB")
            return {
                "schema_version": DSL_VERSION,
                "pack": "drafting",
                "intent_summary": "Add line",
                "confidence": 0.95,
                "abstain_reason": None,
                "commands": [{"tool": "add_line", "args": {"p1": [float(m.group(1)), float(m.group(2))], "p2": [float(m.group(3)), float(m.group(4))], "layer": layer or m.group(5)}}],
            }

        # 5) Explicit "add rect"
        m = re.match(r"^(?:please\s+)?(?:add|draw)\s+(?:a\s+)?rect(?:angle)?\s+from\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)\s*to\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)(?:\s+on\s+(?:layer\s+)?([a-z0-9_\-]+))?\.?$", text, re.I)
        if m:
            layer = _layer_id(layers, m.group(5)) if m.group(5) else (layers[0]["id"] if layers else "BUILDING")
            return {
                "schema_version": DSL_VERSION,
                "pack": "drafting",
                "intent_summary": "Add rectangle",
                "confidence": 0.95,
                "abstain_reason": None,
                "commands": [{"tool": "add_rect", "args": {"x1": float(m.group(1)), "y1": float(m.group(2)), "x2": float(m.group(3)), "y2": float(m.group(4)), "layer": layer or m.group(5)}}],
            }

        # 6) Explicit "add circle"
        m = re.match(r"^(?:please\s+)?(?:add|draw)\s+(?:a\s+)?circle\s+at\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)\s+(?:radius|r=?)\s*(-?\d+(?:\.\d+)?)(?:\s+on\s+(?:layer\s+)?([a-z0-9_\-]+))?\.?$", text, re.I)
        if m:
            r = float(m.group(3))
            if r <= 0:
                return _abstain("Circle radius must be > 0.")
            layer = _layer_id(layers, m.group(4)) if m.group(4) else (layers[0]["id"] if layers else "UTILITY")
            return {
                "schema_version": DSL_VERSION,
                "pack": "drafting",
                "intent_summary": "Add circle",
                "confidence": 0.95,
                "abstain_reason": None,
                "commands": [{"tool": "add_circle", "args": {"center": [float(m.group(1)), float(m.group(2))], "radius": r, "layer": layer or m.group(4)}}],
            }

        # 7) Explicit "add pin"
        m = re.match(r"^(?:please\s+)?add\s+(?:a\s+)?(?:(high|medium|info)\s+)?(?:review\s+)?pin\s+at\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)\s*:\s*(.+)$", text, re.I)
        if m:
            return {
                "schema_version": DSL_VERSION,
                "pack": "redline",
                "intent_summary": "Add review pin",
                "confidence": 0.95,
                "abstain_reason": None,
                "commands": [{"tool": "add_review_pin", "args": {"x": float(m.group(2)), "y": float(m.group(3)), "text": m.group(4).strip()[:200], "priority": (m.group(1) or "medium").lower()}}],
            }

        # 8) Explicit "resolve|reopen pin #<n>"
        m = re.match(r"^(?:please\s+)?(resolve|reopen)\s+pin\s*#?(\d+)\.?$", text, re.I)
        if m:
            pn = int(m.group(2))
            if not any(int(p["number"]) == pn for p in pins):
                return _abstain(f"Pin #{pn} does not exist.")
            return {
                "schema_version": DSL_VERSION,
                "pack": "redline",
                "intent_summary": f"Update pin #{pn}",
                "confidence": 0.96,
                "abstain_reason": None,
                "commands": [{"tool": "update_pin_status", "args": {"pinNumbers": [pn], "resolved": m.group(1).lower() == "resolve"}}],
            }

        # 9) Explicit "summarize [open] comments/pins"
        if re.match(r"^(?:please\s+)?summarize\s+(?:all\s+)?(open\s+)?(?:redline\s+)?(?:review\s+)?(?:comments|pins)(?:\s+by\s+priority)?\.?$", text, re.I):
            return {
                "schema_version": DSL_VERSION,
                "pack": "redline",
                "intent_summary": "Summarize review pins",
                "confidence": 0.95,
                "abstain_reason": None,
                "commands": [{"tool": "summarize_pins", "args": {"onlyOpen": "open" in text.lower(), "groupByPriority": True}}],
            }

        # 10) Explicit "export pdf|svg|dxf" (least-exposure default includePins=False)
        m = re.match(r"^(?:please\s+)?export\s+(?:a\s+)?(pdf|svg|dxf)(?:\s+(with|without)\s+(?:pins|comments))?\.?$", text, re.I)
        if m:
            fmt = m.group(1).lower()
            inc = (m.group(2).lower() == "with") if m.group(2) else False
            return {
                "schema_version": DSL_VERSION,
                "pack": "redline",
                "intent_summary": f"Export {fmt.upper()}",
                "confidence": 0.95,
                "abstain_reason": None,
                "commands": [{"tool": "prepare_export", "args": {"format": fmt, "includePins": inc}}],
            }

        return _abstain("Requires LLM inference (unmatched by deterministic Level-1 rules).")


def _validate_endpoint(url: str) -> str:
    parsed = urlparse(url)
    is_local = parsed.hostname in ("localhost", "127.0.0.1")
    if parsed.scheme != "https" and not (parsed.scheme == "http" and is_local):
        raise ValueError(f"Disallowed endpoint URL scheme/host: {parsed.scheme}://{parsed.hostname}")
    return url.rstrip("/")


class OpenAICompatPredictor(BasePredictor):
    """Zero-dependency OpenAI-compatible HTTP predictor (Ollama, vLLM, MLC server, or Kimi-K2.5)."""

    def __init__(
        self,
        endpoint_url: str,
        model: str,
        api_key: str | None = None,
        max_retries: int = 1,
        include_digest_pins: bool = True,
    ):
        self.name = f"openai_compat:{model}"
        self.endpoint_url = _validate_endpoint(endpoint_url)
        self.model = model
        self.api_key = api_key
        self.max_retries = min(1, max(0, max_retries))
        self.include_digest_pins = include_digest_pins

    def _post(self, messages: list[dict[str, str]]) -> str:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        payload = json.dumps({"model": self.model, "temperature": 0, "max_tokens": 256, "messages": messages}).encode("utf-8")
        req = urllib.request.Request(f"{self.endpoint_url}/chat/completions", data=payload, headers=headers, method="POST")
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return data["choices"][0]["message"]["content"]

    def predict(self, prompt: str, scene: dict[str, Any], pins: list[dict[str, Any]]) -> tuple[str, dict[str, Any]]:
        pack = "redline" if re.search(r"\b(pin|comment|redline|resolve|reopen|summarize|export)\b", prompt, re.I) else "drafting"
        sys_p = build_pack_system_prompt(pack)
        digest = format_digest_for_prompt(build_scene_digest(scene, pins, include_pins=self.include_digest_pins))
        user_p = f"{digest}\nUSER_REQUEST: {prompt}"
        ptoks = estimate_tokens(sys_p) + estimate_tokens(user_p)
        if ptoks >= DSL_LIMITS["maxPromptTokensBudget"]:
            return json.dumps(_abstain("Prompt token budget exceeded.")), {"prompt_tokens": ptoks, "completion_tokens": 0, "attempts": 0}
        messages = [{"role": "system", "content": sys_p}, {"role": "user", "content": user_p}]
        raw = ""
        for attempt in range(1, 2 + self.max_retries):
            raw = self._post(messages)
            try:
                parsed = json.loads(raw)
                ok, issues = validate_command_batch(parsed, scene, pins, allowed_packs={pack, "abstain"})
                if ok:
                    return raw, {"prompt_tokens": ptoks, "completion_tokens": estimate_tokens(raw), "attempts": attempt}
            except json.JSONDecodeError as exc:
                issues = [{"code": "JSON_PARSE_ERROR", "message": str(exc)}]
            if attempt <= self.max_retries:
                messages.append({"role": "assistant", "content": raw})
                messages.append({"role": "user", "content": f"VALIDATION_FAILED: {json.dumps(issues[:4])}. Fix and return ONLY JSON."})
        return raw, {"prompt_tokens": ptoks, "completion_tokens": estimate_tokens(raw), "attempts": 1 + self.max_retries}
