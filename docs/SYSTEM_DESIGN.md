# Lino — System Design & Architecture Trade-Offs

## 1. Pure Functional Core Decouples Agent Intent From Geometric Truth

Every mutation in Lino is modeled as a pure, bounded transition: `(SceneGraph, ReviewPin[], LinoCommandBatch) -> (SceneGraph', ReviewPin[])`. Models never emit DOM nodes, shaders, or executable scripts; they emit bounded `Lino-IR v1.0.0` JSON (`<= 20` ops, `<= 256` pts/polyline, `|coord| <= 1e6`).

```mermaid
flowchart LR
    UI["AgentRail + Canvas\n(Auto Local / ADK Drawer)"] --> G12["L1/L2 Guardrails\n(Injection, PII, Pack Scope)"]
    G12 --> Rtr["AdkModelRouter\n(Breaker: 2 faults / 60s, 25s cap)"]
    Rtr --> L0["Level-0/L1 Rules\n(0 tok, L0 P99=0.04 / L1 P99=2.19 ms)"]
    Rtr --> Q1["Qwen3-1.7B / 4B\n(Local WebGPU or Ollama)"]
    Rtr --> GW["Optional Edge Proxy\n(Deferred, Consent + Bearer)"]
    L0 --> Val["Fail-Closed Validator\n(schema/lino-dsl.v1.json)"]
    Q1 --> Val
    GW --> Val
    Val --> Eng["Pure 2D CAD Engine\n(Cap 250 post-loop + Rollback)"]
    Eng --> VP["Swappable Viewport\nSVG <=5k | Canvas2D | WebGL2"]
```

---

## 2. Live Code Seams vs. Target State (No Unshipped Claims)

Auditing live files against design targets surfaces specific open seams tracked in [`TODO.md`](TODO.md):

| Component | Target Architecture | Live Code Reality (Verified) | Severity / Track |
| :--- | :--- | :--- | :--- |
| **Gateway URL path** | Client calls `/v1/chat/completions` cleanly | `src/adk/router.ts:227` appends `/chat/completions` while `cloudflare/worker.ts:125` serves `/v1/chat/completions` (user must include `/v1` in URL until normalized). | **P0** (pre-gateway) |
| **Batch entity cap** | Mid-loop cap + Python parity (`<= 250`) | `src/engine/cadEngine.ts:614-679` checks `MAX_CREATED_ENTITIES_PER_BATCH = 250` **post-loop** (memory spike before rollback); absent in `ml/lino_ml/engine.py:427-437`. | **P0** |
| **`.DWG` worker & cap** | Dedicated Worker, `5,000`-entity v1 gate | `src/worker/dwgParser.worker.ts` (23 LOC) is a `PARSE_MOCK` stub; `src/engine/dwgParser.ts:19` runs on the main thread capped at **`15,000`** entities; `dxfParser.ts` is uncapped. | **P0** (legal + perf) |
| **Duplicate WASM emit** | Single lazy WASM asset (`7.88 MB`) | `vite build` emits `dist/assets/libredwg-web-CqGPbjot.wasm` (`7.88 MB`) **and** `dist/wasm/libredwg-web.wasm` (`7.88 MB` = `15.76 MB` total dist artifact). | **P1** (bundle hygiene) |
| **WebLLM `AbortSignal`** | True cancel/timeout on WebGPU decode | `src/adk/router.ts:204` wires `AbortSignal` to HTTP fetches, not in-flight WebLLM generation. | **P0** |
| **Low-confidence HITL** | Pause valid batch for Approve/Cancel | `src/services/aiClient.ts:343` downgrades low-confidence `validBatch` to empty `abstain` before HITL UI sees it. | **P1** |
| **ID monotonicity** | Persisted `nextEntitySeq` / `nextPinNumber` | `src/App.tsx:232` and `src/adk/harness.ts:406,475` pass `scene.entities.length + 1` (ID collision after deletion). | **P0** |
| **TS ↔ Python parity** | Bit-identical rounding & `hideLayers` sort | `src/engine/cadEngine.ts:78,602` vs. `ml/lino_ml/engine.py:424` diverge on `round2` tie-breaking and `hideLayers` sorting. | **P1** |
| **UI monolith** | Modular hooks + view components | `src/App.tsx` is **2,100 LOC** mixing canvas state, modals, export triggers, and keyboard dispatch. | **P1** (maintainability) |

---

## 3. One-Way Doors Freeze Contracts; Two-Way Doors Keep Internals Swappable

| Door | Component | Evolution Rule |
| :--- | :--- | :--- |
| **One-Way** | `schema/lino-dsl.v1.json` (`1.0.0`) & `schema/lino-trace.v1.json` (`1.0.0`) | Expand-contract semver only (additive → `1.1.0`, breaking → `2.0.0`). |
| **One-Way** | Deferred `cloudflare/worker.ts` wire contract (`POST /v1/chat/completions`, `GET /weights/:file`) | Backward-compatible headers (`X-Content-SHA256`) and HTTP status codes. |
| **Two-Way** | Viewport renderer (`SVG` → `Canvas2D + rbush` → `WebGL2`) | Isolated behind `(SceneGraph, ReviewPin[])`; zero IR impact. |
| **Two-Way** | Active model (`Qwen3-1.7B` vs. `4B`) & backend (WebGPU vs. Ollama vs. edge proxy) | Swappable behind `AdkModelRouter` (`CompletionFn` seam). |
| **Two-Way** | Offset kernel (`miter-clamped` → `clipper2-js`) | Pure helper swap inside `src/engine/cadEngine.ts`. |

---

## 4. Measured Bundle Footprint & 1x / Mid / 10x Resource Physics

### Measured `dist/` Footprint (`gzip.compress`)

| Bundle Tier | Raw Size | Gzip Size | Load Behavior |
| :--- | ---: | ---: | :--- |
| `dist/index.html` | `0.74 kB` | `0.42 kB` | Immediate |
| `dist/assets/index-C-WToYnc.js` | `328.09 kB` | `98.57 kB` | Immediate |
| `dist/assets/index-DqDd1N-Q.css` | `14.44 kB` | `3.08 kB` | Immediate |
| **Total Instant Core UI Shell** | **`343.27 kB`** | **`102.07 kB`** | **Zero AI download** |
| `libredwg-web.wasm` (+ `217.30 kB` glue JS) | `7,880.69 kB` | `2,029.36 kB` | Lazy on `.dwg` open *(currently duplicated in `dist/wasm/`)* |
| `Qwen3-1.7B` GGUF (`Q4_K_M`, Run 1) | `1,056.11 MiB` (`1,107,415,264 B`) | N/A | Opt-in local / Ollama *(MLC WebGPU build pending)* |

### Scale Physics (`golden_eval.jsonl` Prompt `P50=327`, `P90=334`, `P99=344`, `max=345 < 600` tok)

| Scenario | Active Devices (New Cold/Mo) | Client VRAM / RAM | Latency P95 | Weight Egress (Cold) | Inference COGS / Mo |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **Level-0 / L1 (`1x`–`10x`)** | Any | `0 MB` | **L0 P99 `0.04 ms` / L1 P99 `2.19 ms`** *(CPU)* | `0 MB` | `$0.00` |
| **1x Local `Qwen3-1.7B`** | `1,000` cold (`10k` calls) | `~1.45 GB` VRAM | `1,767 ms` *(T4 CUDA)* / `~4.96 s` *(est. laptop WebGPU)* | `1.1 TB/mo` (`$0` R2/HF; `~$99` metered) | `$0.00` |
| **Mid `Qwen3-1.7B` / `4B`** | `3,000` cold (`30k` calls) | `1.45–2.95 GB` VRAM | `~4.96–6.5 s` *(est. laptop WebGPU)* | `3.3–7.2 TB/mo` (`$0` R2/HF; `~$297–648` metered) | `$0.00` |
| **10x `Qwen3-1.7B`** | `10,000` cold (`100k` calls) | `~1.45 GB` VRAM | `~4.96 s` *(est. laptop WebGPU)* | `11.0 TB/mo` (`$0` R2/HF; `~$990` metered) | `$0.00` |

> **Hardware caveat:** Run 1 `1,767 ms` P95 ran on a **Tesla T4 CUDA GPU**, not a laptop iGPU/WebGPU runtime. Estimate `~4.96 s` P95 for mid-tier laptop WebGPU (`~180 tok/s` prefill, `~22–28 tok/s` decode, plus validation) until directly benchmarked.

- **Viewport scaling path:** SVG (`<= 5,000` entities, `~10 MB` DOM, `0 MB` GPU contention) → Canvas2D + `rbush` (`5k–30k`, `~20–60 MB` RAM) → WebGL2 instanced (`> 30k` or `< 30 fps`, `webglcontextlost` fallback to Canvas2D/SVG).

---

## 5. Architecture Alternatives & Crossover Thresholds

| Option | Decision | Strengths | Failure Mode | Crossover Threshold |
| :--- | :--- | :--- | :--- | :--- |
| **A. `Lino-IR` JSON + deterministic kernel** | **Chosen** | Fits JSON pretraining & XGrammar; `$0/call`; guaranteed halting. | No loops/parametrics. | Default for v1 (`1–20` op edits, strict privacy). |
| **B. Raw S-expression wire (`Lino-S`)** | Deferred RFC | `-31.9%` chars on `eval_0036`; compact receipts. | Fights JSON priors; needs custom CFG. | Flips only if Qwen3 BPE saves `>= 20%` P90 tokens **and** powered `2×2` ablation (`n >= 400`) cuts decode P95 `>= 20%`. |
| **C. Turing-complete JS/WASM macro VM** | Rejected | Expressive parametric scripts. | Unbounded runtime, injection surface, weak small-model accuracy. | Flips only if `> 30%` of audited AEC tasks require loops/solvers. |
| **D. Direct LLM SVG/WebGL output** | Rejected | Zero intermediate schema. | Breaks OSNAP/layers/DXF; `10–100×` token bloat. | Disqualified for CAD editing. |

---

## 6. Failure Containment Uses Breakers, Timeouts, and Atomic Rollback

- **Router isolation:** `AdkCircuitBreaker` trips after `2` consecutive transport errors (`60 s` cooldown, `25 s` total cascade deadline). Healthy `abstain` outputs never trip breakers.
- **Configured timeouts:** WebGPU `20 s`, Ollama / optional gateway `12 s` *(note: WebLLM `AbortSignal` gap listed in Section 2)*.
- **Single-active WebLLM:** Calls `dispose()` before loading a second model to prevent VRAM OOM.
- **Atomic copy-on-write batch:** `executeCommandBatch()` validates pre-flight, runs post-exec `validateSceneGraph()` + finite `|coord| <= 1e6` + `createdIds <= 250`, and reverts to the prior snapshot on failure *(note: `src/adk/harness.ts:438` currently drops `exec.issues` on rollback — tracked P1)*.
