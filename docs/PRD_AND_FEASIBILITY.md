# Lino — Reconciled Requirements (`PRD`), Feasibility & Edge Resilience

*Single live task checklist: [`docs/TODO.md`](TODO.md). Canonical metrics: [`docs/PROPOSAL.md`](PROPOSAL.md).*

## 1. Reconciled P0 / P1 / P2 Cutline Eliminates Security & Segment Inversions

Earlier drafts put P0 safety/legal blockers inside P1 while gating S1 launch on S3 `drafting_multi`. Reconciled cutline:

| Priority | Scope / Requirement | Binary Acceptance Criterion | Live Status |
| :---: | :--- | :--- | :---: |
| **P0 (S1 Launch)** | **Licensing & Air-Gap Bundle** | `DwgDecoderAdapter` interface, GPLv3 compliance notice or commercial SDK path, self-hosted fonts (remove `index.html:7-12` external stylesheet), strict CSP `connect-src` | **Open** |
| **P0 (S1 Launch)** | **Kernel & Gateway Safety** | In-loop `createdIds <= 250` in TS & Python (`engine.py`), `Layer.locked` on all writes, `requireConfirmation` default `true` + batch-SHA-256 capability, `worker.ts` fail-closed `checkQuota` + stream `8 KB` cap + upstream timeout + auth `/weights/`, `ci.yml` `head_ref` via `env:` | **Open** *(partial post-loop cap in TS)* |
| **P0 (S1 Launch)** | **Export & Spatial Honesty** | Hex-validate/escape `colorLight` & drop `document.write`/inline JS in `exporter.ts`, honor `exportJob.hideLayers`, default `includePins: false` in UI export, direct binary PDF (no pop-up `window.print()`), `.dwg` truncation/XREF banner @ `5,000` entities | **Open** |
| **P0 (S1 Launch)** | **ADK Seam & WCAG AA** | Normalize `/v1` in `router.ts:227` + `AgentRail.tsx:197`, enforce WebLLM `AbortSignal` timeout, preserve `validBatch` on low-conf HITL (`aiClient.ts:343`), unify dual Agent composers, fix `index.css` contrast `>= 4.5:1`, `>= 12px` text, `:focus-visible`, `Esc`/focus on dialogs, wire `purgeWorkspaceData()` UI, preserve unsaved prompt text | **Open** |
| **P0 (S1 Launch)** | **QA & Release Gates** | Add `npm test`, gate `deploy.yml` on tests, add parser/exporter/cap/TS↔Py parity/router→worker `/v1`/Playwright+axe tests, add `--min-slice-exec` to `eval_trajectories.py`, run `n=10` real-`.dwg` UXR pilot | **Open** |
| **P0 (S1 Launch)** | **S1 Redline + Core Canvas** | `.DWG`/`.DXF` import, layers, OSNAP, grips, marquee select, Redline pins, `redline_workflow` (`94.3%` in Run 1, visual diff on geometry edits) | **Core Live** *(hardening above required)* |
| **P1 (S3 Expand)** | **Multi-Step Drafting & Calibration** | `drafting_multi >= 65%`, `drafting_single >= 65%`, aggregate `>= 80%`, `val.jsonl` ECE/Platt `τ` calibration, real-`.dwg` eval corpus | Run 1: `76.0%` (`39.1%` multi) |
| **P1 (S3 Expand)** | **Round-Trip & Progressive UI** | ASCII `.DXF` / BCF coordinate round-trip export, Tier-2 `"Inspect plan"` (`Lino-S` receipt), click-grounded `"here"` refs, `Canvas2D + rbush` (`5k–30k`), `App.tsx` modular split | Planned |
| **P2 (Deferred)** | **Scale & New Packs** | `WebGL2` (`> 30k` ents), `site_massing` & `forma_analysis` packs, `Lino-S` wire ablation (only if Gate 0 passes on `n >= 400–600`) | Deferred |

---

## 2. Edge-Context Resilience Matrix Protects Cold & Non-Desktop Users

| Edge Context | Live Failure Risk Today | Required Resilience Behavior |
| :--- | :--- | :--- |
| **Cold S2 permitting reviewer** | Zero CAD vocabulary (`OSNAP END/MID/CEN`, `ADK / Dev`) causes confusion | Plain-English tooltips + zero compiler jargon on default UI |
| **Missing XREFs / SHX / `> 5k` entities** | `dwgParser.ts:19` silently drops past `15,000` (3× SVG budget); `dxfParser.ts` uncapped | Persistent top banner listing truncated entity count, missing XREFs, and substituted fonts |
| **Pop-up-blocked corporate browser** | `exporter.ts:236` calls `window.open()` + `window.print()` | Replace with direct client-side binary PDF Blob download (P0) |
| **Corporate proxy / IndexedDB eviction** | `1.1–2.4 GB` cached WebGPU weights silently wiped or firewall-blocked | Detect eviction cleanly, show retry progress via `initProgressCallback`, allow BYO mirror or instant L0 fallback |
| **Trackpad / tablet / touch field use** | Right-click-only `Rotate`/`Mirror`/`Offset Duplicate` (`App.tsx:2063-2095`) unreachable | Promote core ops into visible Properties Inspector & toolbar buttons (P0/P1) |

---

## 3. Technical Feasibility & Judgement Scorecard

| Dimension | Feasibility | Verified Evidence / Open Constraint | Engineering Judgement |
| :--- | :---: | :--- | :--- |
| **Browser `.dwg` decode** | **Proven (legal risk)** | `libredwg-web.wasm` (`7.88 MB` lazy, duplicated in `dist/`) runs on main thread; GPL-3.0 | Dedup WASM emit; wrap behind `DwgDecoderAdapter` ([`BRAND_AND_GTM.md`](BRAND_AND_GTM.md)) |
| **Small-model CAD IR** | **Proven (near gate)** | Run 1 3-epoch `Qwen3-1.7B`: **`76.0%`** agg, **`94.3%`** redline, **`39.1%`** multi, **`12%`** silent wrong geom | Keep `Lino-IR v1.0.0` frozen; audit `36` misses + real `.dwg` eval before Run 2 / `4B` |
| **Laptop WebGPU runtime** | **Unverified** | Only T4 CUDA measured (`1,767 ms` P95); `mlc_llm` CLI broken on Py `3.13.18` | Critical-path spike: Py `3.11`/`3.12` MLC export → real laptop Chrome/Edge WebGPU benchmark |
| **Viewport scaling** | **Bounded** | SVG clean `<= 5,000` entities (`~10 MB` DOM, `0` VRAM contention) | Enforce `5k` cap + banner now; `Canvas2D + rbush` before `WebGL2` |
