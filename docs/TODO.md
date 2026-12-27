# Lino — Implementation TODOs & Roadmap

This repository hosts the **browser-local static web app** (`https://safadiyazan.github.io/lino/`), the **canonical DSL v1 contract** (`schema/lino-dsl.v1.json`, specified in [`docs/LINO_DSL_SPEC.md`](LINO_DSL_SPEC.md)), the **deterministic 2D CAD engine & validator** (`src/engine/`), the **browser + Python ADK** (`src/adk/`, `ml/lino_adk/`), and the **small-LLM workbench** (`ml/`).

## Completed Milestones
- [x] Canonical JSON schema contract ([`schema/lino-dsl.v1.json`](../schema/lino-dsl.v1.json)) across 2 active packs (`drafting`, `redline`) and `abstain`.
- [x] Deterministic TS/Python 2D CAD engines, fail-closed validators, miter-clamped offsets, sanitized `SceneDigest`, and zero-token Level-0 router.
- [x] Browser-first `LinoAgentRuntime` seam (`src/services/aiClient.ts`) supporting Level-0, optional WebLLM (`Qwen3-1.7B`/`4B`), and local OpenAI-compatible endpoints with max-1 self-correction.
- [x] Binary `.DWG` decoder via WebAssembly (`src/engine/dwgParser.ts`) + ASCII `.DXF` import (`src/engine/dxfParser.ts`), layer manager, OSNAP/grips, marquee multi-select, and commented `.PDF`/`.SVG` export.
- [x] Execution-verified synthetic dataset generator, 150-case committed `ml/data/golden_eval.jsonl`, baseline eval report, QLoRA configs/scripts, WebLLM/GGUF exporter, optional `Kimi-K2.5` teacher paraphraser, and hosted GPU notebooks.
- [x] Architecture & ADK docs ([`docs/LLM_ARCHITECTURE.md`](LLM_ARCHITECTURE.md), [`docs/ADK_PLAN.md`](ADK_PLAN.md), [`docs/ADK_COLAB_AND_CLOUDFLARE.md`](ADK_COLAB_AND_CLOUDFLARE.md), [`docs/LINO_DSL_SPEC.md`](LINO_DSL_SPEC.md)) and CI workflow ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)).
- [x] Canonical trace contract ([`schema/lino-trace.v1.json`](../schema/lino-trace.v1.json)), Web App ADK (`src/adk/*`), extracted [`src/components/AgentRail.tsx`](../src/components/AgentRail.tsx) (`Auto (Local)` default, collapsed `ADK / Dev` drawer, inline HITL confirmation card, 1-click Undo), Python stdlib ADK (`ml/lino_adk/*`), turnkey studio notebook (`ml/notebooks/lino_adk_kimi_qwen_studio.ipynb`), and deferred `cloudflare/` gateway stub.

## Phase 1 Remaining: Core Client-Side CAD Engine & GPU Training
- [ ] **GPU QLoRA Training & Calibration** ([`ml/notebooks/lino_adk_kimi_qwen_studio.ipynb`](../ml/notebooks/lino_adk_kimi_qwen_studio.ipynb), [`ml/notebooks/train_lino_qwen3.ipynb`](../ml/notebooks/train_lino_qwen3.ipynb))
  - Train `Qwen3-1.7B` and `Qwen3-4B` on hosted GPU; run optional `Kimi-K2.5` teacher paraphrasing.
  - Fit confidence calibration threshold `τ` (temperature/isotonic/Platt) on `val.jsonl` and evaluate against `level1_rule_router` (`34.7%` zero-leakage baseline) toward `>= 80.0%` exec match (pivot gate `< 65.0%` -> escalate to `4B`).
- [ ] **3-Stage Viewport Progression (Two-Way Doors)**
  - Keep **SVG** for v1 review/light drafting (`<= 5,000` entities, `0 MB` renderer VRAM contention with WebGPU).
  - Add intermediate **Canvas2D + `rbush` R-Tree** (`5,000–30,000` entities) before **WebGL2 Instanced (`LineSegments2`)** (`> 30,000` entities or `< 30 fps` in Canvas2D, with `webglcontextlost` fallback to Canvas2D/SVG).
  - Add `clipper2-js` for self-intersecting offset loops.
- [ ] **ASCII DXF Export** ([`src/engine/exporter.ts`](../src/engine/exporter.ts))
  - Implement AC1015 / R2000 serializer preserving layers and coordinates (`.SVG` and commented `.PDF` report are already live).
- [ ] **DWG Decoder Worker Isolation**
  - Move `libredwg-web` execution strictly into a dedicated Web Worker (`src/worker/dwgParser.worker.ts`) for GPL-3.0 hygiene and main-thread responsiveness; always call `dwg_free()`.

## `v1.0.1` / `v1.1` Language & Engine Hardening (per [`docs/LINO_DSL_SPEC.md`](LINO_DSL_SPEC.md))
- [ ] **`offset_entities` amplification cap & atomic post-exec invariants:** Enforce `maxCreatedEntitiesPerBatch <= 250` (and/or pre-batch snapshot selectors), `maxTotalSceneEntities <= 50,000`, and mandatory post-exec `validateSceneGraph()` + finite `|coord| <= 1e6` + `radius >= 0.01` check before copy-on-write commit.
- [ ] **Monotonic state-owned counters:** Replace `startCounter: scene.entities.length + 1` (`src/App.tsx:232`, `src/adk/harness.ts:406,475`) with persisted monotonic `nextEntitySeq` / `nextPinNumber`.
- [ ] **Locked-layer write coverage & fail-closed confirmation default:** Check `Layer.locked` on `add_*` and `offset_entities.targetLayer`; gate `set_layer_state({locked: false})` behind HITL confirmation; invert `executeCommandBatch()` (`src/engine/cadEngine.ts:256`) so `requireConfirmation` defaults `true` (`!== false`).
- [ ] **Strict JSON Schema 2020-12 companion artifact:** Generate strict JSON Schema 2020-12 with `"additionalProperties": false` for WebLLM/XGrammar/Outlines constrained decoding and unknown-key rejection.
- [ ] **TS <-> Python bit-identity contract:** Unify rounding (`roundHalfAwayFromZero` to `1e-2`) and lexicographically sorted deduplicated `prepare_export.hideLayers`, verified by shared golden equivalence vectors.
- [ ] **Sequential state-threaded validation (`v1.1`):** Track virtual created/deleted IDs, layers, and locks step-by-step across a batch, plus optional bounded non-Turing symbolic registers (`$selected`, `$created[i]`).
- [ ] **`Lino-S` bijective receipt printer & Gate 0 BPE spike:** Implement `json_to_linos` / bounded iterative `linos_to_json` for Tier-2 `"Inspect plan"` receipts and run the Qwen3 BPE token check across `golden_eval.jsonl` + a synthetic `5–20`-command stress slice (`>= 20%` P90 token savings required before any Phase-2 2×2 ablation).
- [ ] **`AgentRail` receipt & WCAG AA polish:** Upgrade HITL confirmation cards with plain-English Tier-1 impact diffs, canvas target highlight preview, provenance badges (`Destructive` / `External Export` / `Low Confidence`), `>= 12px` receipt text (`>= 4.5:1`), `Esc`-to-cancel, safe focus on Cancel, `aria-describedby`, high-scale overflow folding, and composer-text preservation on blocked/error submits.

## Phase 2: Site & Environmental Analysis Packs & Optional Cloud Services
- [ ] **Stubbed Phase-2 Pack — `site_massing`** (`status: "todo"` in `schema/lino-dsl.v1.json`)
  - Implement `set_site_boundary`, `add_building_mass`, `set_setback`, `compute_site_metrics`.
- [ ] **Stubbed Phase-2 Pack — `forma_analysis`** (`status: "todo"` in `schema/lino-dsl.v1.json`)
  - Implement `run_solar_proxy`, `run_noise_buffer`, `run_wind_corridor`, `run_utility_clash`.
- [ ] **Managed Edge Gateway Proxy (Deferred Optional Tier)** ([`cloudflare/worker.ts`](../cloudflare/worker.ts))
  - Stub implemented & tested in CI; deploy with secrets + R2 weights per [`docs/ADK_COLAB_AND_CLOUDFLARE.md`](ADK_COLAB_AND_CLOUDFLARE.md) when opting into hosted credits beyond local WebGPU.
- [ ] **Auth & Billing**
  - Optional OAuth / SSO authentication and subscription billing integration.
