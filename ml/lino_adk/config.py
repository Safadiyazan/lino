"""Configuration, model registry, canonical trace schema, and SSRF-safe endpoint validation."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

REPO_ROOT = Path(__file__).resolve().parents[2]
TRACE_SCHEMA_PATH = REPO_ROOT / "schema" / "lino-trace.v1.json"

TRACE_SCHEMA: dict[str, Any] = json.loads(TRACE_SCHEMA_PATH.read_text(encoding="utf-8"))
TRACE_SCHEMA_VERSION: str = TRACE_SCHEMA["trace_version"]
TRACE_LIMITS: dict[str, int] = TRACE_SCHEMA["limits"]
TRACE_PHASES: tuple[str, ...] = tuple(TRACE_SCHEMA["phases"])
ADK_PROVIDERS: tuple[str, ...] = tuple(TRACE_SCHEMA["providers"])
ADK_SPECIALISTS: tuple[str, ...] = tuple(TRACE_SCHEMA["specialists"])
TRACE_REQUIRED_FIELDS: tuple[str, ...] = tuple(TRACE_SCHEMA["requiredFields"])

MODEL_REGISTRY: dict[str, dict[str, Any]] = {
    "kimi-k2.5": {
        "repo": "MoonshotAI/Kimi-K2.5",
        "role": "teacher_or_gateway",
        "endpoint": "https://api.moonshot.ai/v1",
        "model_id": "kimi-k2.5",
        "license": "Modified-MIT",
        "browser_local": False,
    },
    "qwen3-1.7b": {
        "repo": "Qwen/Qwen3-1.7B",
        "role": "primary_browser_student",
        "webllm_id": "Qwen3-1.7B-q4f16_1-MLC",
        "config_path": "ml/training/configs/qwen3_1_7b_qlora.yaml",
        "license": "Apache-2.0",
        "browser_local": True,
        "approx_vram_gb": 1.45,
    },
    "qwen3-4b": {
        "repo": "Qwen/Qwen3-4B",
        "role": "high_accuracy_browser_student",
        "webllm_id": "Qwen3-4B-q4f16_1-MLC",
        "config_path": "ml/training/configs/qwen3_4b_qlora.yaml",
        "license": "Apache-2.0",
        "browser_local": True,
        "approx_vram_gb": 2.95,
    },
    "qwen3-8b-local": {
        "repo": "Qwen/Qwen3-8B",
        "role": "workstation_ollama",
        "endpoint": "http://localhost:11434/v1",
        "model_id": "lino-qwen3-8b",
        "license": "Apache-2.0",
        "browser_local": False,
    },
}

PINNED_EXTERNAL_HOSTS = {"api.moonshot.ai", "api.openai.com"}
PINNED_LOCAL_PORTS = {11434, None}


def validate_endpoint(url: str, allow_cloudflare_workers: bool = False) -> str:
    """Validate an inference endpoint against pinned hosts and local Ollama port."""
    parsed = urlparse(url.strip())
    host = (parsed.hostname or "").lower()
    if not host:
        raise ValueError(f"Invalid endpoint URL: {url!r}")

    if host in ("localhost", "127.0.0.1"):
        if parsed.scheme not in ("http", "https"):
            raise ValueError(f"Disallowed local scheme: {parsed.scheme!r}")
        if parsed.port not in PINNED_LOCAL_PORTS:
            raise ValueError(f"Local endpoint port {parsed.port!r} is not pinned (expected 11434).")
        return url.strip().rstrip("/")

    if parsed.scheme != "https":
        raise ValueError(f"External endpoint must use HTTPS (got {parsed.scheme!r}).")

    allowed = host in PINNED_EXTERNAL_HOSTS or (allow_cloudflare_workers and host.endswith(".workers.dev"))
    if not allowed:
        raise ValueError(f"Host {host!r} is not in the pinned ADK allowlist.")
    return url.strip().rstrip("/")


def load_api_key(env_name: str = "KIMI_API_KEY") -> str | None:
    """Read an API key from environment without logging or printing its value."""
    value = os.environ.get(env_name, "").strip()
    if not value and env_name == "KIMI_API_KEY":
        value = os.environ.get("TEACHER_API_KEY", "").strip()
    return value or None
