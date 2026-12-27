# Lino — System Design & Architecture Trade-Offs

## 1. Context & Core Invariant

Lino decouples **natural-language intent** from **geometric truth**:
- Every state change is a pure function: `(SceneGraph, ReviewPin[], LinoCommandBatch) -> (SceneGraph', ReviewPin[])`.
- Models never emit DOM nodes, shaders, or arbitrary code. They emit bounded `Lino-IR v1.0.0` JSON (`<= 20` ops, `<= 256` pts/polyline, `|coord| <= 1e6`).

```mermaid
flowchart LR
    UI["AgentRail + Canvas\n(Auto Local / ADK Drawer)"] --> G12["L1/L2 Guardrails\n(Injection, PII, Pack Scope)"]
    G12 --> Rtr["AdkModelRouter\n(Breaker: 2 faults / 60s, 25s cap)"]
    Rtr --> L0["Level-0 Rules\n(0 tok, ~0.1–2.2 ms)"]
    Rtr --> Q1["Qwen3-1.7B / 4B\n(Local WebGPU or Ollama)"]
    Rtr --> GW["Optional Edge Proxy\n(Deferred, Consent + Bearer)"]
    L0 --> Val["Fail-Closed Validator\n(schema/lino-dsl.v1.json)"]
    Q1 --> Val
    GW --> Val
    Val --> Eng["Pure 2D CAD Engine\n(Cap 250 + Atomic Rollback)"]
    Eng --> VP["Swappable Viewport\nSVG <=5k | Canvas2D | WebGL2"]
```

---

## 2. One-Way vs. Two-Way Doors

| Door | Component | Evolution Rule |
| :--- | :--- | :--- |
| **One-Way** | `schema/lino-dsl.v1.json` (`1.0.0`) & `schema/lino-trace.v1.json` (`1.0.0`) | Expand-contract semver only (additive → `1.1.0`, breaking → `2.0.0`). |
| **One-Way** | Deferred `cloudflare/worker.ts` wire contract (`POST /v1/chat/completions`, `GET /weights/:file`) | Backward-compatible headers (`X-Content-SHA256`) and status codes. |
| **Two-Way** | Viewport renderer (`SVG` → `Canvas2D + rbush` → `WebGL2`) | Isolated behind `(SceneGraph, ReviewPin[])`; zero IR impact. |
| **Two-Way** | Active model (`Qwen3-1.7B` vs. `4B`) & backend (WebGPU vs. Ollama vs. edge proxy) | Swappable behind `AdkModelRouter` (`CompletionFn` seam). |
| **Two-Way** | Offset kernel (`miter-clamped` → `clipper2-js`) | Pure helper swap inside `src/engine/cadEngine.ts`. |

---

## 3. Alternatives Considered & Crossover Thresholds

| Option | Decision | Strengths | Failure Mode | Crossover Threshold |
| :--- | :--- | :--- | :--- | :--- |
| **A. `Lino-IR` JSON + deterministic kernel** | **Chosen** | Native fit for JSON pretraining & XGrammar; `$0/call`; guaranteed halting. | No loops/parametrics. | Default for v1 (`1–20` op edits, strict privacy). |
| **B. Raw S-expression wire (`Lino-S`)** | Deferred RFC | `-31.9%` chars on `eval_0036`; human-scannable receipts. | Fights JSON priors; needs custom CFG. | Flips only if Qwen3 BPE saves `>= 20%` P90 tokens **and** powered `2×2` ablation (`n >= 400`) cuts decode P95 `>= 20%`. |
| **C. Turing-complete JS/WASM macro VM** | Rejected | Expressive parametric scripts. | Unbounded runtime, injection surface, weak small-model accuracy. | Flips only if `> 30%` of audited AEC tasks require loops/solvers. |
| **D. Direct LLM SVG/WebGL output** | Rejected | Zero intermediate schema. | Breaks OSNAP/layers/DXF; `10–100×` token bloat. | Disqualified for CAD editing. |

---

## 4. Resource, Latency & Cost Physics (1x vs. 10x)

| Tier | VRAM / RAM | Prompt Budget | Latency (P95) | Cost / 1k Calls | Cold Fetch |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `level0-deterministic` | `0 MB` | `0 tok` | `~0.04–2.2 ms` *(measured)* | `$0.00` | `0 MB` |
| `qwen3-1.7b` (Run 1, T4 GPU) | `~1.45 GB` | `< 600` (`P99=345`) | **`1,767 ms`** *(measured)* | `$0.00` | `~1.06 GB` GGUF |
| `qwen3-4b` (WebGPU / L4) | `~2.95 GB` | `< 600` | `~4.5–6.5 s` *(est. laptop)* | `$0.00` | `~2.4 GB` |
| `qwen3-local-ollama` | `5–16 GB` host | `< 600` | `~0.8–2.0 s` *(est.)* | `$0.00` | Local install |

- **Viewport scaling:** SVG (`<= 5,000` entities, `~10 MB` DOM, `0` GPU VRAM contention) → Canvas2D + `rbush` (`5k–30k`, `~20–60 MB` RAM) → WebGL2 instanced (`> 30k` or `< 30 fps`, `webglcontextlost` fallback to Canvas2D/SVG).
- **Weight egress (1,000 cold devices × `1.1 GB` = `1.1 TB`):** `$0/mo` on zero-egress R2/HF Hub vs. `~$99/mo` on `$0.09/GB` metered CDN.

---

## 5. Failure Containment & Reversibility

- **Atomic batch commit:** `executeCommandBatch()` validates pre-flight, caps `createdIds <= 250`, runs post-exec `validateSceneGraph()` + finite `|coord| <= 1e6`, and rolls back to the prior snapshot on any fault.
- **Router isolation:** `AdkCircuitBreaker` trips after `2` consecutive transport errors (`60 s` cooldown, `25 s` total cascade deadline). Healthy `abstain` outputs never trip breakers.
- **Timeouts:** WebGPU `20 s`, Ollama / optional gateway `12 s`.
- **Single-active WebLLM:** Calls `dispose()` before loading a second model to prevent VRAM OOM.
- **Open `v1.0.1` / `v1.1` seams:** Tracked in [`docs/TODO.md`](TODO.md) (monotonic counters, locked-layer write coverage, strict JSON Schema 2020-12 export, TS/Python rounding parity).
