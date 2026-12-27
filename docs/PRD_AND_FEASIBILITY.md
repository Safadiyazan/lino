# Lino — Product Requirements (`PRD`), Feasibility & Trade-Offs

## 1. Goals & Explicit Non-Goals (v1)

- **Goals:** (1) Zero-install `.DWG`/`.DXF` import and review in any modern browser; (2) deterministic, fail-closed `Lino-IR v1.0.0` command execution with HITL approval and 1-click Undo; (3) local `Qwen3-1.7B/4B` execution matching `>= 80.0%` aggregate (`>= 65.0%`/slice) on `golden_eval.jsonl`.
- **Non-Goals:** No Turing-complete macros, no 3D BIM/IFC, no `> 5,000`-entity WebGL2 in v1, no mandatory cloud upload/API keys, no native binary `.dwg` write-back in v1.

---

## 2. Prioritized Requirements & Acceptance Criteria

| Priority | Requirement | Acceptance Criterion | Status |
| :---: | :--- | :--- | :---: |
| **P0** | Local `.DWG` & `.DXF` import | Opens binary `.DWG` (WASM) & ASCII `.DXF` into sheet tabs with auto-scaling, 0 bytes uploaded | **Shipped** |
| **P0** | Direct review & drafting UI | Layer manager, OSNAP (`END`/`MID`/`CEN`), grips, marquee multi-select, Redline pins, `.PDF`/`.SVG` export | **Shipped** |
| **P0** | Safe Agentic Rail (`AgentRail`) | `Auto (Local)` default, collapsed `ADK / Dev` drawer, HITL Approve/Cancel card, 1-click Undo, `aria-live="polite"` | **Shipped** |
| **P0** | Fail-closed kernel invariants | `DSL_LIMITS`, `MAX_CREATED_ENTITIES_PER_BATCH = 250`, post-exec `validateSceneGraph()`, `±1e6` coord rollback | **Shipped** |
| **P0** | Local `Qwen3` accuracy gate | `>= 80.0%` aggregate, `>= 65.0%` per slice, `>= 95.0%` schema validity & abstention recall on `golden_eval.jsonl` | **Run 1: `76.0%`** (Run 2 next) |
| **P1** | ASCII `.DXF` export | AC1015 / R2000 serializer preserving layers and coordinates | Planned |
| **P1** | `v1.0.1` engine hardening | Monotonic IDs, locked-layer write checks, batch-SHA-256 HITL capability, strict JSON Schema 2020-12 | Planned |
| **P1** | 3-tier receipt disclosure | Plain-English Tier 1 diff, expandable `Lino-S` receipt, raw JSON in `ADK / Dev` | Planned |
| **P2** | `Canvas2D + rbush` → `WebGL2` | Triggered only when sheets exceed `5,000` / `30,000` entities or drop `< 30 fps` | Deferred |
| **P2** | `site_massing` & `forma_analysis` packs | Phase-2 stubs remain fail-closed until implemented and evaluated | Deferred |

---

## 3. Technical Feasibility & Judgement Scorecard

| Dimension | Feasibility | Evidence / Constraint | Judgement |
| :--- | :---: | :--- | :--- |
| **Browser `.dwg` decoding** | **Proven** | `libredwg-web.wasm` (`7.88 MB`, lazy-loaded) decodes binary `.dwg` client-side | Ship; isolate in dedicated Web Worker for GPL-3.0 hygiene |
| **Small-model CAD compilation** | **Proven (near gate)** | Run 1 `Qwen3-1.7B` (1 epoch): **`76.0%`** exec match, **`100%`** schema validity, **`100%`** abstention recall, **`1.77 s`** T4 P95 | Run 2 (3 epochs + upsampled `drafting_multi`) or `4B` |
| **Laptop WebGPU VRAM fit** | **Conditional** | `~1.45 GB` (`1.7B`) / `~2.95 GB` (`4B`); non-WebGPU corporate laptops exist | Keep `Auto (Local L0)` default + zero-GPU direct editing |
| **SVG viewport performance** | **Bounded** | Crisp up to `<= 5,000` entities (`~10 MB` DOM, `0` GPU VRAM contention) | Stage `Canvas2D + rbush` before `WebGL2` |
| **`mlc_llm` WebLLM export** | **Blocked on Py 3.13** | Nightly wheel lacks CLI on Colab Python `3.13.18` | Export GGUF via Unsloth; convert `merged_hf/` on Python `3.11`/`3.12` |

*Deep dives:* [`SYSTEM_DESIGN.md`](SYSTEM_DESIGN.md) | [`LINO_DSL_SPEC.md`](LINO_DSL_SPEC.md) | [`SECURITY_AND_PRIVACY.md`](SECURITY_AND_PRIVACY.md) | [`EVALUATION_AND_SCIENCE.md`](EVALUATION_AND_SCIENCE.md) | [`OPERATIONS_AND_RISKS.md`](OPERATIONS_AND_RISKS.md).
