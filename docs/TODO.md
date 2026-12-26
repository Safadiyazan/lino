# Lino — Implementation TODOs & Roadmap

This repository hosts the **static UI concept mock** (`https://safadiyazan.github.io/lino/`), the **canonical DSL v1 contract** (`schema/lino-dsl.v1.json`), the **deterministic 2D CAD engine & validator** (`src/engine/`), and the **browser-local small-LLM workbench** (`ml/`).

## Completed in `feat/lino-cad-llm-workbench`
- [x] Canonical JSON schema contract ([`schema/lino-dsl.v1.json`](../schema/lino-dsl.v1.json)) across 2 active packs (`drafting`, `redline`) and `abstain`.
- [x] Deterministic TS/Python 2D CAD engines, fail-closed validators, miter-clamped offsets, sanitized `SceneDigest`, and zero-token Level-0 router.
- [x] Browser-first `LinoAgentRuntime` seam (`src/services/aiClient.ts`) supporting Level-0, optional WebLLM (`Qwen3-1.7B`/`4B`), and local OpenAI-compatible endpoints with max-1 self-correction.
- [x] Execution-verified synthetic dataset generator, 150-case committed `ml/data/golden_eval.jsonl`, baseline eval report, QLoRA configs/scripts, WebLLM/GGUF exporter, optional `Kimi-K2.5` teacher paraphraser, and 1-click Colab notebook.
- [x] Architecture & modeling design doc ([`docs/LLM_ARCHITECTURE.md`](LLM_ARCHITECTURE.md)) and CI workflow ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)).

## Phase 1 Remaining: Core Client-Side CAD Engine & GPU Training
- [ ] **GPU QLoRA Training & Calibration** ([`ml/notebooks/train_lino_qwen3.ipynb`](../ml/notebooks/train_lino_qwen3.ipynb))
  - Train `Qwen3-1.7B` and `Qwen3-4B` on Colab/Kaggle GPU; run optional `Kimi-K2.5` teacher paraphrasing.
  - Fit confidence calibration threshold `τ` on `val.jsonl` and evaluate against `level1_rule_router` (`34.7%` zero-leakage baseline) toward `>= 80.0%` exec match.
- [ ] **Live WebLLM Toggle in UI** ([`src/App.tsx`](../src/App.tsx))
  - Connect the Agent panel to `LinoAgentRuntime` behind a lazy WebGPU model loader with progress indicator & Level-0 fallback.
- [ ] **LibreDWG WASM Worker** ([`src/worker/dwgParser.worker.ts`](../src/worker/dwgParser.worker.ts))
  - Install `@mlightcad/libredwg-web` and serve `libredwg.wasm` from `/public/wasm/`.
  - Keep execution isolated inside the Web Worker for GPL-3.0 hygiene; always call `dwg_free()`.
- [ ] **WebGL2 2D Viewport & Spatial Index**
  - Replace SVG mock canvas with Three.js (`OrthographicCamera` + batched `LineSegments2`) for 60fps at 50k segments.
  - Add `rbush` 2D R-Tree and `clipper2-js` for self-intersecting offset loops.
- [ ] **ASCII DXF Export** ([`src/engine/exporter.ts`](../src/engine/exporter.ts))
  - Implement AC1015 / R2000 serializer preserving layers and coordinates (`.SVG` and commented `.PDF` report are already live).

## Phase 2: Site & Environmental Analysis Packs & Optional Cloud Services
- [ ] **Stubbed Phase-2 Pack — `site_massing`** (`status: "todo"` in `schema/lino-dsl.v1.json`)
  - Implement `set_site_boundary`, `add_building_mass`, `set_setback`, `compute_site_metrics`.
- [ ] **Stubbed Phase-2 Pack — `forma_analysis`** (`status: "todo"` in `schema/lino-dsl.v1.json`)
  - Implement `run_solar_proxy`, `run_noise_buffer`, `run_wind_corridor`, `run_utility_clash`.
- [ ] **Cloudflare Worker Proxy (Optional Managed Tier)** ([`cloudflare/worker.ts`](../cloudflare/worker.ts))
  - Stub implemented & tested in CI; deploy with secrets + R2 weights per [`docs/ADK_COLAB_AND_CLOUDFLARE.md`](ADK_COLAB_AND_CLOUDFLARE.md) when opting into hosted credits beyond local WebGPU.
- [ ] **Auth & Billing**
  - Optional OAuth / SSO authentication and subscription billing integration.

## Completed in `feat/lino-adk-kimi-qwen`
- [x] Canonical trace contract ([`schema/lino-trace.v1.json`](../schema/lino-trace.v1.json)), architecture plan ([`docs/ADK_PLAN.md`](ADK_PLAN.md)), and setup guide ([`docs/ADK_COLAB_AND_CLOUDFLARE.md`](ADK_COLAB_AND_CLOUDFLARE.md)).
- [x] Web App ADK (`src/adk/{types,skills,guardrails,router,harness,index}.ts`) wired via `LinoAgentRuntime`'s `CompletionFn` seam without modifying `src/engine/*` or `src/services/aiClient.ts`.
- [x] Extracted [`src/components/AgentRail.tsx`](../src/components/AgentRail.tsx) with zero-config `Auto (Local)` default, collapsed `ADK / Dev` drawer, inline HITL Approve/Cancel confirmation card, step trace toggle, and 1-click Undo.
- [x] Python stdlib ADK (`ml/lino_adk/{config,skills,guardrails,router,agents,distill,eval_trajectories,colab_utils}.py`), turnkey studio notebook (`ml/notebooks/lino_adk_kimi_qwen_studio.ipynb`), deferred `cloudflare/` gateway stub, tests, and CI gates.
