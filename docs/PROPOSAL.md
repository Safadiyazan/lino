# Lino — Product & System Architecture Proposal

| Attribute | Value |
| :--- | :--- |
| **Live App** | `https://safadiyazan.github.io/lino/` |
| **Status** | Working browser app + verified `Qwen3-1.7B` Run 1 (`76.0%` exec match, `100%` schema validity) |
| **Contracts** | [`schema/lino-dsl.v1.json`](../schema/lino-dsl.v1.json) (`1.0.0`), [`schema/lino-trace.v1.json`](../schema/lino-trace.v1.json) (`1.0.0`) |
| **Core Stack** | React/TypeScript, Vite, WebAssembly (`.dwg` decoding), Python 3.12 stdlib ML workbench, `Qwen3-1.7B/4B` (Apache 2.0) |

---

## 1. Executive Summary

Lino is a **zero-install, browser-local 2D CAD review and lightweight drafting workspace** built around a simple premise: *most project collaborators who review drawings do not need a multi-GB desktop CAD seat.*

- **Press-Release One-Liner:**
  > *"Lino turns any browser tab into a zero-install, local-first 2D CAD review and lightweight drafting workspace — letting non-CAD AEC stakeholders drop a `.dwg`, run plain-English markups and edits in under 2 minutes, and export print-ready deliverables with zero cloud file uploads."*

- **Strategic Positioning (`X-Y-Z`):**
  - **X (Problem):** Non-CAD-seat AEC reviewers, project managers, and owners *(bounded assumption: ~70–80% of collaborators)* rely on static PDF screenshots and email threads (`~15–25 min`/cycle, `~10–20%` coordinate-loss rework — *pending UXR validation*).
  - **Y (Measurable Target):** Cut routine review/edit turnaround to **`< 2 min`** and raise execution-verified command match from **`34.7% [27.5, 42.6]`** (`level1-deterministic`, `n=150`) to **`>= 80.0%`** (**`76.0% [68.6, 82.1]`** already measured in Run 1 at `epoch = 1.0`), with **`0.0%`** invalid mutations, **`< 5.0%`** undo/revert rate, and **`$0.00/call`** local inference.
  - **Z (Mechanism):** Compile plain-English intent via local **`Qwen3-1.7B/4B`** into **`Lino-IR v1.0.0`** — a non-Turing-complete, deterministic command IR executed by a pure 2D vector kernel inside the browser.

---

## 2. The Simple Solution (System Topology)

Instead of asking a small language model to generate raw geometry, DOM nodes, or Turing-complete scripts, Lino **separates intent from math**:

```mermaid
flowchart LR
    File[".DWG / .DXF Drop\n(Local WASM Decoder)"] --> State["Immutable State\n(SceneGraph, ReviewPin[])"]
    User["Plain-English Request\n(or Direct UI Edit)"] --> L0["Level-0 / ADK Triage\n(L1/L2 Guardrails, 0 tok)"]
    L0 -->|"Exact / Stub / Injection"| Val["Fail-Closed Validator\n(schema/lino-dsl.v1.json)"]
    L0 -->|"Natural Language"| LLM["Local Qwen3-1.7B / 4B\n(WebGPU or Ollama)"]
    LLM -->|"Lino-IR v1.0.0 JSON\n(max 1 self-repair)"| Val
    Val -->|"L4 HITL Approval\n(Destructive / Export)"| Eng["Pure 2D CAD Engine\n(Atomic Rollback + Cap 250)"]
    Eng --> State
    State --> View["Viewport & Export\n(SVG <=5k | PDF / SVG)"]
```

---

## 3. Two-Tier Footprint (Honest Economics)

| Tier | Download | Runtime Memory | Per-Call Cost | Data Leaving Device |
| :--- | ---: | ---: | ---: | ---: |
| **Instant Core** (any laptop) | `341 kB` raw / `102 kB` gzip UI shell + lazy `7.88 MB` `.dwg` WASM | Minimal DOM (`~10 MB` @ 5k entities) | **`$0.00`** | **0 bytes** |
| **Opt-In Local AI** (WebGPU / Ollama) | `~1.06 GB` (`Q4_K_M` GGUF) / `~1.1–2.4 GB` WebLLM | `~1.45 GB` (`1.7B`) / `~2.95 GB` (`4B`) | **`$0.00`** | **0 bytes** |

---

## 4. Measured Progress (`golden_eval.jsonl`, `n=150`, Zero Leakage)

All evaluation splits enforce **0% `scene_id` overlap** and **0% exact-prompt overlap**, with 2 held-out OOD templates (`utility_corridor`, `office_floorplan`).

| Metric | `level0_keyword` | `level1-deterministic` | `qwen3-1.7b-qlora-run1` (1 epoch) | Target Gate |
| :--- | ---: | ---: | ---: | :--- |
| **Exec Match % (95% CI)** | `24.7% [18.5, 32.1]` | `34.7% [27.5, 42.6]` | **`76.0% [68.6, 82.1]`** | `>= 80.0%` |
| **Schema Validity %** | `100.0%` | `100.0%` | **`100.0% [97.5, 100.0]`** | `>= 95.0%` |
| **Abstention Recall** | `1.000` | `1.000` | **`1.000`** (`F1 = 0.804`) | `>= 0.95` |
| **Rollback / Repair Rate** | `0.0% / 0.0%` | `0.0% / 0.0%` | **`0.0% / 5.3%`** | Low / bounded |
| **T4 GPU Latency (P50 / P95 / P99)** | `0.02 / 0.04 ms` | `0.0 / 0.0 / 1.0 ms` | **`970 / 1,767 / 2,625 ms`** | `<= 4.5 s` P95 |

| Slice (`n=150`) | `n` | Baseline (`L1`) | Run 1 (`1.7B`) | Lift |
| :--- | ---: | ---: | ---: | ---: |
| `adversarial_abstain` | `23` | `100.0%` | **`100.0%`** | `0.0 pp` |
| `forma_todo_abstain` | `14` | `100.0%` | **`100.0%`** | `0.0 pp` |
| `redline_workflow` | `35` | `20.0%` | **`94.3%`** | **`+74.3 pp`** |
| `drafting_single` | `55` | `14.5%` | **`63.6%`** | **`+49.1 pp`** |
| `drafting_multi` | `23` | `0.0%` | **`39.1%`** | **`+39.1 pp`** |

- **OOD generalization:** `ood = 81.2%` (`n=48`) vs. `seen = 73.5%` (`n=102`).
- **Exported artifact:** `merged_hf.Q4_K_M.gguf` (`1,056.11 MB`, SHA-256 manifest verified).

---

## 5. Goals & Explicit Non-Goals (v1)

| Goals (In Scope) | Non-Goals (Deliberately Excluded) |
| :--- | :--- |
| Zero-install `.DWG`/`.DXF` import, layer manager, OSNAP/grips, redline pins, commented `.PDF`/`.SVG` export | **No Turing-complete scripting** (loops, `eval`, recursion) — preserves halting guarantees & small-model reliability |
| Strict non-Turing command IR (`Lino-IR v1.0.0`) with deterministic TS/Python parity | **No 3D BIM/IFC or `> 5,000`-entity WebGL2 in v1** — proves review wedge on SVG first without VRAM contention |
| 100% local-first privacy (`$0.00/call`, zero raw CAD upload) | **No mandatory cloud backend or hosted API keys** — optional edge proxy remains deferred stub |
| Fail-closed guardrails, HITL confirmation, atomic rollback, 1-click Undo | **No native binary `.dwg` write-back in v1** — ASCII `.DXF` export is queued next |

---

## 6. Key Trade-Offs & One-Way vs. Two-Way Doors

| Decision | Door | Alternative Rejected | Crossover Threshold |
| :--- | :--- | :--- | :--- |
| **`Lino-IR v1.0.0` JSON wire contract** | **One-Way** | Raw S-expression wire (`Lino-S`) | Only switch wire format if Qwen3 BPE saves `>= 20%` P90 tokens AND powered `2×2` ablation (`n >= 400`) cuts decode P95 `>= 20%` with non-inferior exec match |
| **`Qwen3-1.7B/4B` local (zero API keys)** | **Two-Way** | Cloud frontier MoE API | Only add hosted fallback if `Qwen3-4B` misses `< 65.0%` pivot gate after tuning |
| **SVG (`<= 5k` entities) today** | **Two-Way** | Immediate WebGL2 | Stage `Canvas2D + rbush` (`5k–30k`), then `WebGL2` (`> 30k` or `< 30 fps`) |
| **Miter-clamped offset kernel** | **Two-Way** | `clipper2-js` | Swap in `clipper2-js` for self-intersecting polygon loops |

---

## 7. Next Milestones & Release Gates

1. **Run 2 (`Qwen3-1.7B` 3-epoch + upsampled `drafting_multi`):** Clear `>= 80.0%` aggregate and `>= 65.0%` on every active slice; fall back to `Qwen3-4B` if `drafting_multi < 65%`.
2. **Engine Hardening (`v1.0.1` / `v1.1`):** Ship remaining checklist in [`docs/TODO.md`](TODO.md) (monotonic IDs, locked-layer write coverage, strict JSON Schema 2020-12 export, TS/Python rounding parity, `Lino-S` `"Inspect plan"` receipt).
3. **Distribution:** Convert saved `merged_hf/` to WebLLM `q4f16_1` (Python `3.11`/`3.12`) and host immutable shards with `X-Content-SHA256` on R2 (`$0/GB` egress).
