"""Multi-provider ADK model router with circuit breakers (stdlib only)."""

from __future__ import annotations

import json
import time
import urllib.request
from dataclasses import dataclass
from typing import Any, Callable

from .config import validate_endpoint

TransportFn = Callable[["ProviderSpec", list[dict[str, str]], float], str]


@dataclass
class ProviderSpec:
    id: str
    model_id: str
    endpoint_url: str | None = None
    api_key: str | None = None
    timeout_sec: float = 20.0
    max_tokens: int = 256
    allow_cloudflare_workers: bool = False


class ProviderCircuitBreaker:
    """Per-provider circuit breaker isolating transport outages from healthy abstentions."""

    def __init__(self, provider_id: str, threshold: int = 2, cooldown_sec: float = 60.0) -> None:
        self.provider_id = provider_id
        self.threshold = max(1, threshold)
        self.cooldown_sec = max(0.1, cooldown_sec)
        self.failures = 0
        self.last_failure = 0.0

    def can_attempt(self, now: float | None = None) -> bool:
        if self.failures < self.threshold:
            return True
        ts = time.monotonic() if now is None else now
        return (ts - self.last_failure) >= self.cooldown_sec

    def record_success(self) -> None:
        self.failures = 0
        self.last_failure = 0.0

    def record_failure(self, now: float | None = None) -> None:
        self.failures += 1
        self.last_failure = time.monotonic() if now is None else now

    def state(self, now: float | None = None) -> str:
        if self.failures < self.threshold:
            return "closed"
        ts = time.monotonic() if now is None else now
        return "half-open" if (ts - self.last_failure) >= self.cooldown_sec else "open"


def _default_http_transport(spec: ProviderSpec, messages: list[dict[str, str]], timeout_sec: float) -> str:
    if not spec.endpoint_url:
        raise ValueError(f"Provider {spec.id!r} missing endpoint_url.")
    safe_base = validate_endpoint(spec.endpoint_url, allow_cloudflare_workers=spec.allow_cloudflare_workers)
    payload = json.dumps(
        {
            "model": spec.model_id,
            "temperature": 0,
            "max_tokens": min(512, max(32, spec.max_tokens)),
            "messages": messages,
        }
    ).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if spec.api_key:
        headers["Authorization"] = f"Bearer {spec.api_key}"
    req = urllib.request.Request(f"{safe_base}/chat/completions", data=payload, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
        data: dict[str, Any] = json.loads(resp.read().decode("utf-8"))
    return str(data["choices"][0]["message"]["content"])


class AdkModelRouter:
    """Ordered fallback router across local/optional endpoints with breaker protection."""

    def __init__(
        self,
        providers: list[ProviderSpec],
        *,
        threshold: int = 2,
        cooldown_sec: float = 60.0,
        total_deadline_sec: float = 25.0,
        transport_fn: TransportFn | None = None,
        now_fn: Callable[[], float] | None = None,
    ) -> None:
        self.providers = list(providers)
        self.total_deadline_sec = max(0.5, total_deadline_sec)
        self._transport = transport_fn or _default_http_transport
        self._now = now_fn or time.monotonic
        self._breakers = {p.id: ProviderCircuitBreaker(p.id, threshold, cooldown_sec) for p in self.providers}
        self.last_used_provider: str = "level0-deterministic"

    def circuit_states(self) -> dict[str, str]:
        now = self._now()
        return {p.id: self._breakers[p.id].state(now) for p in self.providers}

    def complete(self, messages: list[dict[str, str]]) -> tuple[str, str]:
        started = self._now()
        errors: list[str] = []

        for spec in self.providers:
            breaker = self._breakers[spec.id]
            now = self._now()
            if not breaker.can_attempt(now):
                errors.append(f"{spec.id}:circuit-open")
                continue

            remaining = self.total_deadline_sec - (now - started)
            if remaining <= 0:
                errors.append("total-deadline-exceeded")
                break

            hop_timeout = min(spec.timeout_sec, remaining)
            try:
                content = self._transport(spec, messages, hop_timeout)
                breaker.record_success()
                self.last_used_provider = spec.id
                return content, spec.id
            except Exception as exc:
                breaker.record_failure(self._now())
                errors.append(f"{spec.id}:{exc}")

        raise RuntimeError(f"All ADK providers failed ({'; '.join(errors) or 'none configured'}).")
