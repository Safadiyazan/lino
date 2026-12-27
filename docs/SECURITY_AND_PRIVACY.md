# Lino — Security & Privacy Charter

## 1. Trust Boundaries

```mermaid
flowchart LR
    Z1["Zone 1: Untrusted Inputs\n(.dwg/.dxf text, filenames, prompts)"] --> Z2["Zone 2: Sanitize & Guard\n(<SCENE_DATA> fence, L1/L2, PII scrub)"]
    Z2 --> Z3["Zone 3: Untrusted Model Output\n(Lino-IR v1.0.0 JSON)"]
    Z3 --> Z4["Zone 4: Trusted Fail-Closed Core\n(Validator + HITL + Atomic Kernel)"]
```

Raw `.dwg`/`.dxf` binaries never leave browser memory. Only the sanitized `<SCENE_DATA>` digest (`P99 = 345 < 600` tokens, zero vertex arrays) crosses optional external endpoints when the user explicitly opts in.

---

## 2. STRIDE Threat Matrix

| Threat | Attack Vector | Mitigation (Live Today) | Planned (`v1.0.1`) |
| :--- | :--- | :--- | :--- |
| **Tampering / Injection** | Malicious instructions in DWG `TEXT`, filenames, bidi/RTL chars | `sanitizeDrawingText()` strips control/bidi chars (`\u202a–\u202e`, `\u2066–\u2069`), `<`/`>`, override phrases; `<SCENE_DATA>` treated as untrusted data. | Strict JSON Schema 2020-12 (`additionalProperties: false`) for key-smuggling rejection. |
| **Info Disclosure / SSRF** | Raw CAD upload, arbitrary local port probing, leaked secrets/emails | `validateAdkEndpoint()` pins Ollama to `localhost:11434` and requires explicit consent for HTTPS; `redactSecrets()` scrubs keys/emails from errors and traces. | CSP `connect-src` allowlist; allowlist-based field redaction scrubbing `author` PII in trace exports. |
| **Denial of Service** | Chained `offset_entities` (`2^20`), `scale=1000` overflow, hung HTTP calls | `DSL_LIMITS` caps (`20` cmds, `256` pts, `100` IDs); `MAX_CREATED_ENTITIES_PER_BATCH = 250`; post-exec `|coord| <= 1e6` rollback; `20 s / 12 s / 25 s` timeouts; breaker (`2` faults / `60 s`). | `.dwg` WASM file-size & Worker timeout watchdog (`dwg_free()`). |
| **Destructive Action** | Unapproved deletes, layer unlocks, or pin-leaking exports | Inline HITL **Approve / Cancel** card in `AgentRail` for destructive ops, exports, and low confidence. | Batch-SHA-256-bound approval capability; `Layer.locked` check on additive ops; HITL gate on `locked: false`. |
| **Output XSS / Escaping** | Malicious strings inside rendered SVG/PDF reports | Escaped text rendering in exporter templates. | Automated negative XSS test suite across viewport + `.SVG`/`.PDF` exports. |
| **Gateway Abuse** | Unauthorized calls or runaway spend on optional proxy | `cloudflare/worker.ts`: CORS allowlist (`403`), constant-time Bearer auth (`401`/`503`), `<= 8 KB` cap (`413`), raw CAD blocker (`400`), quota hook (`429`/`503`), `max_tokens <= 512`. | Bind KV / Durable Object sliding-window rate limiter before public launch. |

---

## 3. Retention, Erasure & License Hygiene

- **Trace buffer:** Capped at **`200` entries** in browser memory (`schema/lino-trace.v1.json`), with `clearTraces()` and `purgeWorkspaceData()`.
- **Synthetic corpora:** Gitignored under `ml/data/generated/`, stamped with `retention_ttl_days: 90`.
- **No secrets in code or client bundles:** Optional `TEACHER_API_KEY` (offline ML) and `UPSTREAM_API_KEY` / `LINO_GATEWAY_TOKEN` (deferred Worker) live strictly in environment secrets.
- **License isolation:** `Qwen3` (`Apache-2.0`) and app code (`MIT`) stay separated from GPL-3.0 `@mlightcad/libredwg-web` WASM. Full Worker isolation (`src/worker/dwgParser.worker.ts`) is tracked in [`docs/TODO.md`](TODO.md).
