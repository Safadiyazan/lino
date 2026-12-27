# Lino — Implementation TODOs & Roadmap

Canonical live backlog reconciled across [`PRD_AND_FEASIBILITY.md`](PRD_AND_FEASIBILITY.md), [`SECURITY_AND_PRIVACY.md`](SECURITY_AND_PRIVACY.md), [`UX_AND_ACCESSIBILITY.md`](UX_AND_ACCESSIBILITY.md), [`SYSTEM_DESIGN.md`](SYSTEM_DESIGN.md), and [`OPERATIONS_AND_RISKS.md`](OPERATIONS_AND_RISKS.md).

---

## Completed Milestones
- [x] Canonical JSON contracts: [`schema/lino-dsl.v1.json`](../schema/lino-dsl.v1.json) (`1.0.0`, active packs `drafting`, `redline`, `abstain`) and [`schema/lino-trace.v1.json`](../schema/lino-trace.v1.json) (`1.0.0`).
- [x] Deterministic TS/Python 2D CAD kernels (`src/engine/cadEngine.ts`, `ml/lino_ml/engine.py`), fail-closed validator, miter-clamped offsets, sanitized `SceneDigest` (`P99 = 344`, `max = 345 < 600` tok), and zero-token Level-0/L1 routers.
- [x] Browser + Python stdlib ADK (`src/adk/*`, `ml/lino_adk/*`), extracted [`src/components/AgentRail.tsx`](../src/components/AgentRail.tsx) (`Auto (Local)` default, collapsed `ADK / Dev` drawer, HITL Approve/Cancel card, Undo chip), and deferred `cloudflare/` stub.
- [x] Binary `.DWG` WASM import (`src/engine/dwgParser.ts`) + ASCII `.DXF` import (`src/engine/dxfParser.ts`), layer manager, OSNAP/grips, marquee multi-select, Redline pins, and `.PDF`/`.SVG` print/export.
- [x] Zero-leakage synthetic dataset generator, `ml/data/golden_eval.jsonl` (`n=150`), Run 1 Tesla T4 QLoRA training (**`3` epochs / `297` steps**), GGUF export (`1,056.11 MiB` / `1,107,415,264` bytes, verified 64-hex SHA-256), and **`76.0% [68.6, 82.1]`** benchmark report ([`../ml/reports/qwen3_1_7b_colab_run1.md`](../ml/reports/qwen3_1_7b_colab_run1.md)).
- [x] Post-loop `MAX_CREATED_ENTITIES_PER_BATCH = 250` + `validateSceneGraph()` + `±1e6` coordinate rollback in `src/engine/cadEngine.ts:614-679` (PR #10).
- [x] L7 `/xfn` documentation packet across `docs/` and subfolder `README.md` guides.

---

## P0 Launch Blockers (Security, Legal, Correctness, A11y, CI)
- [ ] **Exporter XSS & print safety** (`src/engine/exporter.ts:20,44,125,184`): validate `layer.colorLight` against strict hex allowlist, escape `'` in `escapeHtml()`, replace `window.open()` + `document.write()` + inline `onclick` with sandboxed Blob/iframe print flow; forward `exportJob.hideLayers` (`src/App.tsx:254,400`) and stop forcing pins on export (`src/App.tsx:1629,1846`).
- [ ] **Confirmation & locked-layer enforcement** (`src/engine/cadEngine.ts:256`): invert omitted `requireConfirmation` default to fail-closed (`!== false`), check `Layer.locked` on `add_*`/`offset_entities.targetLayer`, gate `locked: false` behind HITL, and bind approval to batch SHA-256 capability.
- [ ] **Mid-loop amplification cap & parser caps**: move `MAX_CREATED_ENTITIES_PER_BATCH = 250` **mid-loop** in `src/engine/cadEngine.ts`, mirror cap in `ml/lino_ml/engine.py:427-437`, cap `src/engine/dxfParser.ts`, and reconcile `15,000` (`dwgParser.ts:19`) vs. `5,000` SVG v1 limit.
- [ ] **Monotonic ID counters**: replace `scene.entities.length + 1` (`src/App.tsx:232`, `src/adk/harness.ts:406,475`) with persisted `nextEntitySeq` / `nextPinNumber`.
- [ ] **Gateway pre-launch hardening** (`cloudflare/worker.ts`): fix `timingSafeEqual` length leak (`:47-48`), add auth on `GET /weights/:file` (`:98-122`), cap body bytes before `request.text()` (`:135`), bind KV/Durable Object `checkQuota` fail-closed (`:156`), add upstream fetch timeout; normalize `/v1/chat/completions` in `src/adk/router.ts:227` and remove empty port `''` localhost allowance (`:10,43`).
- [ ] **WebLLM `AbortSignal` & CSP**: wire cancellation through WebLLM decode (`src/adk/router.ts:204`), self-host fonts removing external stylesheet (`index.html:7-10`), add strict CSP (`connect-src` allowlist), and wire `purgeWorkspaceData()` (`src/adk/harness.ts:487`) into `ADK / Dev`.
- [ ] **GPL-3.0 `.DWG` licensing resolution**: execute **DWG Decoder Adapter ADR** ([`BRAND_AND_GTM.md`](BRAND_AND_GTM.md)) + move `@mlightcad/libredwg-web` out of main thread into `src/worker/dwgParser.worker.ts` (currently 23-line mock stub) with guaranteed `dwg_free()`.
- [ ] **CI & deploy hygiene**: pass `${{ github.head_ref || github.ref_name }}` via `env:` in `.github/workflows/ci.yml:18`, add `"test"` script to `package.json`, and gate `.github/workflows/deploy.yml` on tests + negative XSS/security tests.
- [ ] **P0 UX & WCAG AA blockers** ([`UX_AND_ACCESSIBILITY.md`](UX_AND_ACCESSIBILITY.md)): fix contrast tokens (`src/index.css:13,17,18,35`), add global `:focus-visible`, raise micro-text to `>= 12px`, fix `alertdialog` (`aria-describedby`, `Esc`, safe Cancel focus, focus return at `AgentRail.tsx:270`), add `role="dialog"` / `aria-modal` to export modal, preserve composer draft on error/block (`AgentRail.tsx:351`, `App.tsx:384`), remove dual prompt box in `Agent` mode (`App.tsx:1792-1806`), and disable dead `.DXF` `TODO` button (`App.tsx:1846-1848`).

---

## P1 Expansion (Model Quality, Fidelity, Modularity)
- [ ] **Run 1 diagnostics → Run 2 / `Qwen3-4B`**: fix lexicographical `checkpoint-99` sort in `ml/notebooks/lino_adk_kimi_qwen_studio.ipynb` (sort numerically to read `checkpoint-297`), audit all `36` Run 1 misses (`18` silent wrong-geometry), measure zero-shot `Qwen3-1.7B` base, run `--ablate no_digest_pins`, fit Platt/temperature `τ` + ECE on `val.jsonl`, add `--min-slice-exec 0.65` to `eval_trajectories.py`, then train upsampled `drafting_multi` Run 2 (or escalate to `Qwen3-4B`).
- [ ] **WebLLM Python `3.11`/`3.12` export & progress UI**: export `Qwen3-1.7B-q4f16_1` from saved `merged_hf/`; wire `initProgressCallback` to `AgentRail`.
- [ ] **Real-`.dwg` eval suite & UXR pilot**: assemble anonymized `50–500`-entity `.dwg` fixtures with `scene_id` + MinHash dedup; run non-leading `n=5`/segment real-`.dwg` pilot (`MARKET_AND_SEGMENTS.md`).
- [ ] **Low-confidence HITL + rollback issue preservation**: pass low-confidence `validBatch` to HITL (`src/services/aiClient.ts:343`), preserve `exec.issues` on rollback (`src/adk/harness.ts:438`), enforce `retentionTtlDays` eviction, and scope `Undo` chip to latest mutable turn (`AgentRail.tsx:331`).
- [ ] **Ops & rollout controls** ([`OPERATIONS_AND_RISKS.md`](OPERATIONS_AND_RISKS.md)): implement Ed25519-signed runtime manifest (`60 s` poll), `< 60 s` `webgpu_enabled` kill switch, dual-token `24 h` rotation window in `cloudflare/worker.ts`, and opt-in zero-content OTLP operational counters.
- [ ] **Bundle, parity & code hygiene**: deduplicate `dist/wasm/libredwg-web.wasm` (`15.76 MB` → `7.88 MB`), align TS/Python `round2` & `hideLayers` sort, emit strict JSON Schema 2020-12 (`additionalProperties: false`), implement sequential state-threaded validation, ship ASCII `.DXF` (AC1015) export, replace `window.prompt()` (`App.tsx:870,1012,1908`), expose Rotate/Mirror/Offset buttons outside right-click menu, enforce 1 `.btn-primary` per view, and split `src/App.tsx` (2,100 LOC).

---

## P2 Deferred (Post-Gate Exploration)
- [ ] **3-stage viewport progression**: `Canvas2D + rbush` (`5k–30k` entities) → `WebGL2` instanced (`> 30k`, `webglcontextlost` fallback) + `clipper2-js` self-intersecting offsets.
- [ ] **`Lino-S` receipt printer & Gate 0 BPE spike**: implement `json_to_linos` for Tier-1 receipts; run Qwen3 BPE check (`>= 20%` P90 savings required before any `n >= 400–600` `2×2` ablation).
- [ ] **Phase-2 analysis packs**: `site_massing` and `forma_analysis` (currently `status: "todo"` fail-closed stubs).
- [ ] **Managed cloud gateway, OAuth/SSO & billing**: deploy hardened `cloudflare/` gateway only when opting into hosted credits or air-gapped enterprise SKU support.
