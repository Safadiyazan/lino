# Lino ADK Foundation Plan — Qwen3-First Local Architecture

| Attribute | Value |
| :--- | :--- |
| **Status** | Shipped (`v1.0.0`) — Run 1 Complete (`76.0%` [68.6, 82.1], `3` epochs / `297` steps); Open P0 blockers in [`TODO.md`](TODO.md) |
| **Contracts** | [`schema/lino-dsl.v1.json`](../schema/lino-dsl.v1.json) (`1.0.0`), [`schema/lino-trace.v1.json`](../schema/lino-trace.v1.json) (`1.0.0`), [`docs/LINO_DSL_SPEC.md`](LINO_DSL_SPEC.md) |
| **Canonical Docs** | [`SYSTEM_DESIGN.md`](SYSTEM_DESIGN.md) · [`SECURITY_AND_PRIVACY.md`](SECURITY_AND_PRIVACY.md) · [`UX_AND_ACCESSIBILITY.md`](UX_AND_ACCESSIBILITY.md) · [`EVALUATION_AND_SCIENCE.md`](EVALUATION_AND_SCIENCE.md) |
| **Primary Models** | `Qwen/Qwen3-1.7B` (browser WebGPU primary), `Qwen/Qwen3-4B` (WebGPU high-accuracy), `Qwen/Qwen3-8B` (local Ollama), plus optional model-agnostic OpenAI-compatible gateway (`edge-gateway-openai`) |
| **Reference Patterns** | Agent harness patterns from `atlas-agents` (`Perceive -> Plan -> Act -> Observe`, skill registries, handoffs, circuit-breaker routing, 4-layer guardrails, rollback harness, trajectory evaluation) + sparse specialist activation & strict tool-call JSON discipline (inspired by sparse MoE frontier agent design, zero vendor coupling) |

> **ADR (`/tl`) — Removing Vendor-Specific Large-Model Coupling:**
> - **Decision:** Remove all vendor-specific frontier API keys, endpoints, and provider IDs (legacy external paraphraser keys/hosts/provider IDs). Standardize on **`Qwen3-1.7B` / `Qwen3-4B`** (`Apache-2.0`) + deterministic Level-0/1 routers as the sole required runtime.
> - **Patterns Adopted (Zero Vendor Tax):** (1) *Sparse specialist activation* — inject only the active scoped pack (`drafting`: 9 tools or `redline`: 5 tools) to keep prompt `P99 = 344` (`max = 345 < 600` tokens); (2) *Strict JSON tool-call discipline* — `temperature = 0`, constrained `Lino-IR v1.0.0` envelope, fail-closed validator, max-1 self-repair; (3) *Model-agnostic offline paraphrasing seam* — `ml/lino_adk/distill.py` reads optional `TEACHER_API_KEY` (skips cleanly if unset) with verbatim numeric/ID verification; (4) *Two-way door edge gateway* — `cloudflare/worker.ts` uses generic `UPSTREAM_API_KEY` / `UPSTREAM_API_BASE` / `UPSTREAM_MODEL`.
> - **Crossover Threshold:** Only add a hosted frontier paraphraser/fallback if local `Qwen3-4B` QLoRA fails the `< 65.0%` pivot gate on `fa_phrasing_variant` / OOD slices after tuning.

---

## 1. Executive Summary & 1-Page Decision Block (`/pm`)

Lino needs a clean, composable **Agent Development Kit (ADK)** across both the browser app (`src/adk/`) and the Python ML workbench (`ml/lino_adk/`) so `Qwen3` models (and any optional OpenAI-compatible gateway) plug into the exact same deterministic CAD engine without duplicating geometry logic, leaking raw `.dwg` binaries, or cluttering the drafter UI.

- **Target Persona & Baseline Pain:** Non-CAD-seat AEC reviewers, project managers, and owners *(bounded planning assumption: `~70–80%` of project collaborators lacking desktop CAD seats)* — plus drafters running routine multi-step layer, offset, dimension, and redline workflows locally with zero raw drawing upload.
  - **Measured Baseline (`ml/data/golden_eval.jsonl`, `n=150`, synthetic `5–8`-entity scenes, `0%` scene/prompt overlap):** `level1_rule_router` achieves **`34.7% [27.5, 42.6]`** execution-verified match (`0.0%` on `drafting_multi`, `14.5%` on `drafting_single`, `20.0%` on `redline_workflow`). Run 1 `Qwen3-1.7B` QLoRA (`3` epochs / `297` steps) reached **`76.0% [68.6, 82.1]`** (`drafting_multi = 39.1%`, silent wrong-geometry = `12.0%`; see [`../ml/reports/qwen3_1_7b_colab_run1.md`](../ml/reports/qwen3_1_7b_colab_run1.md)).
- **Wire Language Note (`Lino-IR` vs. `Lino-S`):** `Lino-IR v1.0.0` JSON (`schema/lino-dsl.v1.json`) is the **frozen wire contract** for `Qwen3` QLoRA training and constrained decoding (XGrammar/`response_format: json_object`). `Lino-S` (defined in [`docs/LINO_DSL_SPEC.md`](LINO_DSL_SPEC.md)) serves as a **lossless S-expression display receipt target** and a gated Phase-2 ablation candidate.
- **Falsifiable Target & Kill Gates:**
  - **Success:** Distilled `Qwen3-1.7B` QLoRA reaches **`>= 80.0%`** execution-verified match (`>= 65.0%` per active slice), **`<= 5.0%`** silent wrong-geometry, **`>= 95.0%`** schema validity, **`>= 95.0%`** abstention recall, **`< 5.0%`** destructive revert rate, and **`0.0%`** invalid mutations while staying **`< 600`** prompt tokens.
  - **ML Pivot Gate:** If `Qwen3-1.7B` remains **`< 65.0%`** on `drafting_multi` or overall `< 80.0%` after Run 1 diagnostics + targeted Run 2, promote `Qwen3-4B` as primary WebGPU target (or restrict v1 auto-execution to `redline` + `level1_rule_router`).
  - **Product Kill Gate:** If pilot users show **`< 50%`** task completion under `2 min` OR **`> 30%`** opt-in WebGPU weight-download drop-off, ship v1 as Level-0 deterministic + direct manipulation tools while keeping WebGPU AI opt-in for workstations.
- **Explicit Non-Goals (This Milestone):**
  - No live edge-gateway account provisioning or billing setup yet (stateless stub under `cloudflare/` has open P0 hardening items tracked in [`SECURITY_AND_PRIVACY.md`](SECURITY_AND_PRIVACY.md)).
  - No running giant frontier MoE models inside browser memory.
  - No exposing raw multi-backend controls, endpoint URLs, or `.jsonl` exports in the default reviewer/drafter rail view.

---

## 2. `/xfn` Cross-Functional Review Matrix & Decider Resolutions

Before writing implementation code, seven hats reviewed the proposal and drove concrete architectural upgrades:

| Hat | Key Design Finding | Decider Resolution Implemented |
| :--- | :--- | :--- |
| **`/pm`** | Plan risked over-indexing on plumbing without tying to baseline gap, kill gate, or non-goals. | Locked baseline (`34.7% -> >=80%`), `<65%` pivot gate, `<5%` revert guardrail, and explicit non-goals in Section 1. |
| **`/uxd`** | Exposing 5 runtimes, raw gateway URLs, step pills, and `.jsonl` export by default harms drafter simplicity; `requiresConfirmation` was unwired. | Default Agent rail to zero-config `Auto (Local)`; tuck runtime switcher, endpoint/token inputs, consent checkbox, trace toggle, and `.jsonl` export inside a collapsed `ADK / Dev` drawer. Wire inline Approve/Cancel HITL card and 1-click turn Undo. |
| **`/tl`** | Dual-language modules risk contract drift without a frozen trace schema and cost/latency physics. | Added canonical `schema/lino-trace.v1.json` asserted in both TS and Python tests; documented 1x/10x latency, VRAM, token, and CDN egress table in Section 4. |
| **`/swe`** | Wrapping `LinoAgentRuntime.plan()` externally hides transport errors behind `fallback-abstain`, breaking circuit breakers; dual WebLLM models risk VRAM OOM; unbounded traces risk leaks. | Inject `AdkModelRouter` via `LinoAgentRuntime`'s existing `CompletionFn` seam so `aiClient.ts` stays untouched and breakers see raw faults. Add single-active WebLLM `unload()`, `25s` total failover deadline, `redactSecrets()` ring buffer (200 entries), and extract `src/components/AgentRail.tsx`. |
| **`/sci`** | Distillation and eval must enforce disjoint splits, symmetric denominator, and trajectory metrics. | `ml/lino_adk/distill.py` runs `assert_disjoint_from_eval()` (0% scene & normalized prompt overlap); `eval_trajectories.py` reports symmetric `verified_exec_success / total_eligible_prompts`, Wilson 95% CIs, guardrail P/R/F1, repair/rollback rates, and latency quantiles. |
| **`/sec`** | CORS is not auth; arbitrary endpoints risk SSRF; traces/distillation need redaction & TTL; R2 weights need integrity checks. | `cloudflare/worker.ts` enforces fail-closed Bearer auth (`401`/`503`), `8 KB` cap (`413`), raw `.dwg`/`.dxf` blocking (`400`), quota/rate-limit hook (`429`/`503`), and `X-Content-SHA256` R2 metadata. Router pins `localhost:11434` and requires explicit user consent before external HTTPS egress. |
| **`/qa`** | Deferred Worker stub and cross-language trace schema must be exercised in hermetic CI with hostile boundaries. | Added `cloudflare/tsconfig.json` check, `tests/adk.test.ts` (including Worker handler + hostile boundary tests), `ml/tests/test_adk.py`, trajectory eval gate, and `--dry-run` checks in `.github/workflows/ci.yml`. |

---

## 3. Atlas-Agents Pattern Mapping (`src/adk/` <-> `ml/lino_adk/`)

| Pattern | Browser TypeScript (`src/adk/`) | Python Stdlib (`ml/lino_adk/`) | Core Reuse |
| :--- | :--- | :--- | :--- |
| **Trace Envelope** | `types.ts` | `config.py` | `schema/lino-trace.v1.json` |
| **Declarative Skill Registry** | `skills.ts` (`AdkSkillRegistry`) | `skills.py` (`SkillRegistry`) | `schema/lino-dsl.v1.json` (zero prompt bloat) |
| **4-Layer Guardrails** | `guardrails.ts` | `guardrails.py` | Regex L1 + scope L2 + validator L3 + HITL L4 |
| **Circuit-Breaker Model Router** | `router.ts` (`AdkModelRouter`) | `router.py` (`AdkModelRouter`) | Raw transport fault isolation + cooldowns |
| **Specialist Triage & Harness** | `harness.ts` (`LinoAdkHarness`) | `agents.py` (`LinoAdkRunner`) | `Perceive -> Plan -> Act -> Observe`, rollback |
| **Optional Paraphrasing** | JSONL trace export | `distill.py` | Optional `TEACHER_API_KEY` paraphraser -> `Qwen3` verifier |
| **Trajectory Evaluation** | `tests/adk.test.ts` | `eval_trajectories.py` | Wilson CIs, abstention F1, repair/rollback |
| **Turnkey GPU Studio** | — | `colab_utils.py` + notebook | Thin tested cells importing Python utilities |
| **Optional Edge Gateway** | `cloudflare/worker.ts` | `cloudflare-gateway` provider | Stateless auth proxy + R2 immutable weights |

---

## 4. Architecture ADR: One-Way vs. Two-Way Doors & Resource Physics

```mermaid
flowchart LR
    UI["AgentRail\n(Auto Local / ADK Drawer)"] --> Har["LinoAdkHarness\n(Perceive -> Observe)"]
    Har --> G12["L1/L2 Guardrails\n(Injection, PII, Pack Scope)"]
    G12 -->|"Blocked"| Tr["Redacted Trace Buffer\n(schema/lino-trace.v1.json, cap 200)"]
    G12 --> Tri["Specialist Triage\n(drafting / redline / abstain)"]
    Tri --> RT["LinoAgentRuntime\n(src/services/aiClient.ts unchanged)"]
    RT -->|"CompletionFn seam"| Rtr["AdkModelRouter\n(Circuit Breaker, 25s cap, single WebLLM)"]
    Rtr --> Q1["Qwen3-1.7B WebGPU"]
    Rtr --> Q2["Qwen3-4B WebGPU"]
    Rtr --> OL["Local Ollama"]
    Rtr --> CF["Optional Edge Proxy (Deferred)\n(consent + Bearer token)"]
    RT --> Val["L3 Validator + L4 HITL Gate"]
    Val -->|"requiresConfirmation"| HITL["Inline Approve / Cancel Card"]
    HITL --> Eng["cadEngine + Atomic Rollback"]
    Val -->|"Safe non-destructive"| Eng
    Eng --> Tr
```

- **One-Way Doors:** `schema/lino-dsl.v1.json`, `schema/lino-trace.v1.json`, and `cloudflare/worker.ts` wire contract (`POST /v1/chat/completions`, `GET /weights/:file`).
- **Two-Way Doors:** Primary student checkpoint (`Qwen3-1.7B` vs `Qwen3-4B`), optional offline paraphraser (`TEACHER_API_KEY` vs local Ollama), and proxy rate-limiter storage backend (KV / Durable Objects).

### Resource, Latency & Egress Physics

| Tier | VRAM / Memory | Prompt Budget | Typical Latency | Cost / 1k Calls | Cold Fetch |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `level0-deterministic` | 0 MB | 0 tok | ~0.1–2.2 ms | `$0.00` | 0 MB |
| `qwen3-1.7b-webgpu` | ~1.45 GB VRAM | `< 600` tok (P99=344, max=345) | `1.77 s` T4 CUDA / `~4.96 s` est. laptop WebGPU | `$0.00` | `1.06 GB` GGUF (MLC pending) |
| `qwen3-4b-webgpu` | ~2.95 GB VRAM | `< 600` tok | ~4.5–6.5 s | `$0.00` | ~2.4 GB (R2 cached) |
| `qwen3-local-ollama` | 5–16 GB host RAM/VRAM | `< 600` tok | ~0.8–2.0 s | `$0.00` | Local install |
| `edge-gateway-openai` (deferred) | 0 MB client | `< 600` tok (`<= 8 KB`) | ~1.0–3.0 s | Est. `$0.20–$0.60` | 0 MB |

---

## 5. Five-State UX Matrix & Agency Design (`/uxd`)

| State | Behavior in `AgentRail` | Accessibility / Safety |
| :--- | :--- | :--- |
| **1. Default `Auto (Local)`** | Calm header (`Lino Agent` + `Auto (Local)` badge), starter prompts, composer. `ADK / Dev` drawer collapsed by default. | `aria-label` on controls, `Enter` submit, `disabled` while busy. |
| **2. Model Loading / Busy** | Status line announces `"Planning…"` or WebGPU load progress via `aria-live="polite"`; composer disabled to enforce single-flight runs. | Keyboard focus stays predictable; never stacks duplicate requests. |
| **3. Offline / No-WebGPU / Open Breaker** | Router fails over cleanly to remaining healthy provider or safe `abstain`; never shows raw stack traces or secret tokens. | Exact failure code logged only inside redacted diagnostics. |
| **4. Pending Confirmation (L4 HITL)** | Destructive (`delete_entities`, `delete_pins`) and export (`prepare_export`) pause with an inline **Approve / Cancel** card *(open P1: `aiClient.ts:343` drops low-confidence valid batches before HITL; `cadEngine.ts:256` fails open if flag omitted)*. | Zero scene mutation until **Approve** when confirmation flag is set. |
| **5. Applied + 1-Click Undo** | Applied turns show concise summary, optional step trace pills (when enabled in `ADK / Dev`), and a 1-click **Undo** chip restoring prior snapshot. | Immediate agency without memorizing shortcuts. |

---

## 6. Scientific Method & Trajectory Evaluation (`/sci`)

- **Symmetric Primary Metric:** `verified_exec_success / total_eligible_prompts`, counting abstentions, timeouts, blocked injections, and rollbacks identically across variants.
- **Disjoint Splits:** `ml/lino_adk/distill.py` aborts if any training row shares a `scene_id` or normalized prompt with `ml/data/golden_eval.jsonl`.
- **Measured Metrics in `eval_trajectories.py`:** Schema validity % (Wilson 95% CI), execution match % (seen vs. OOD), guardrail block P/R/F1, repair attempt rate, rollback rate, latency P50/P95/P99 ms, and root-cause failure buckets.

---

## 7. Security & Privacy Threat Model (`/sec` — STRIDE)

- **Prompt Injection & Bidi Spoofing (Tampering):** Layer 1 regex + bidi/control character scanner blocks adversarial overrides before any model call; `SceneDigest` isolates drawing strings as untrusted data.
- **Secret / PII Exposure (Info Disclosure):** `redactSecrets()` runs on both error strings and trace exports; API keys never ship in client bundles or git.
- **SSRF & Unconsented Egress:** `validateAdkEndpoint()` allows `http://localhost:11434` / `http://127.0.0.1:11434` locally *(open P0: empty port `''` matches `80`/`443` at `router.ts:10,43`)* and requires explicit `externalConsent: true` for HTTPS gateways (`https://*.workers.dev/v1`, or any consented HTTPS OpenAI-compatible host).
- **Gateway Abuse (DoS / Spoofing):** `cloudflare/worker.ts` enforces CORS origin allowlist (`403`), Bearer auth (`401`/`503`; *open P0: `timingSafeEqual` length leak at `worker.ts:47-48` & unauth `/weights/`*), `<= 8 KB` payload cap (`413`), raw `.dwg`/`.dxf` rejection (`400`), and fail-closed quota/rate limits (`429`/`503`).
- **Retention & Erasure:** Trace ring buffer caps at `200` entries with `clearTraces()` + `purgeWorkspaceData()`, and distilled corpora stamp `retention_ttl_days: 90`.

---

## 8. Milestones & CI Verification Gates (`/qa`)

1. **M1 (This Milestone):** Canonical `schema/lino-trace.v1.json`, `docs/ADK_*.md`, `src/adk/*`, `src/components/AgentRail.tsx`, `ml/lino_adk/*`, `ml/notebooks/lino_adk_kimi_qwen_studio.ipynb` *(legacy filename)*, deferred `cloudflare/*`, tests, and CI green on `main`.
2. **M2 (Run 1 Done; Diagnostics & Run 2 Next):** Run 1 (`3` epochs / `297` steps) hit **`76.0% [68.6, 82.1]`** (`drafting_multi = 39.1%`, silent mismatch = `12.0%`) and exported `1,056.11 MiB` (`1,107,415,264` bytes) GGUF (`manifest.sha256.json`). Next: fix notebook `checkpoint-297` numeric sort, audit `36` misses, calibrate `τ`, then run Run 2 / `4B` and Py `3.11`/`3.12` MLC export.
3. **M3 (Deferred Edge Gateway Deployment):** Fix open P0 Worker blockers in [`SECURITY_AND_PRIVACY.md`](SECURITY_AND_PRIVACY.md), deploy `cloudflare/worker.ts`, upload verified WebLLM weights to R2, bind secrets (`UPSTREAM_API_KEY`, `LINO_GATEWAY_TOKEN`), and enter `https://<worker>.workers.dev/v1` in `ADK / Dev`.
