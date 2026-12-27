# Lino Small-LLM AEC Architecture & Modeling Design Doc

| Attribute | Value |
| :--- | :--- |
| **Author** | Lino Core Pod (`/pm`, `/tl`, `/sci`, `/swe`, `/sec`, `/qa`) |
| **Status** | Shipped Workbench — Run 1 Complete (`76.0%` [68.6, 82.1], `3` epochs / `297` steps); see [`EVALUATION_AND_SCIENCE.md`](EVALUATION_AND_SCIENCE.md) |
| **Target Runtime** | 100% Browser WebGPU (`Qwen3-1.7B` primary, `Qwen3-4B` high-accuracy, `Apache-2.0`) |
| **Canonical Contract** | [`schema/lino-dsl.v1.json`](../schema/lino-dsl.v1.json) (`schema_version: "1.0.0"`) |
| **Optional Offline Paraphraser** | Model-agnostic OpenAI-compatible seam (`TEACHER_API_KEY`; optional, never called at runtime) |

---

## 1. Executive Summary & Target User Pain

Lino replaces cloud-hosted CAD AI APIs with a **100% browser-local, Apache-2.0 small-model compiler** (`Qwen3-1.7B-q4f16_1` ~1.1 GB primary; `Qwen3-4B-q4f16_1` ~2.4 GB optional) gated behind a **zero-token Level-0 deterministic router** and a **fail-closed 2D geometry validator**.

- **Primary Persona & Status-Quo Pain *(Bounded Planning Assumptions — pending real-`.dwg` UXR validation)*:**
  - **Who:** Senior Civil / Traffic Project Managers & Design Reviewers reviewing junior `.dwg` submittals without dedicated desktop CAD seats.
  - **Current Workaround:** Launching heavyweight desktop CAD suites (`~$2,000+/yr` seat license, multi-minute startup) or taking screenshots to mark up in PDF tools and email revision notes — losing coordinate precision and risking accidental file corruption or cloud NDA breaches.
  - **Baseline Friction (Planning Bounds):** `~15–25 min` per routine layer cleanup + redline cycle, `~10–20%` rework from ambiguous screenshot comments without pinned world coordinates, and `0%` tolerance for uploading proprietary municipal/defense `.dwg` files to external AI backends.

Instead of uploading raw `.dwg` binaries, the model receives a sanitized, `< 350`-token `SceneDigest` (**P50=`327` / P90=`334` / P99=`344` / max=`345` tokens**) and emits strict `schema_version: "1.0.0"` tool calls scoped to **2 active v1 packs** (`drafting`, `redline`), while failing closed on stubbed Phase-2 site and environmental analysis packs (`site_massing`, `forma_analysis`). On our synthetic zero-leakage `golden_eval.jsonl` (`n=150`, `5–8`-entity scenes, **0% scene overlap, 0% verbatim prompt overlap**, 2 held-out OOD templates), `level1_rule_router` scores **34.7% `[27.5, 42.6]`** execution-verified match and Run 1 **`Qwen3-1.7B` QLoRA (`3` epochs / `297` steps)** scores **`76.0% [68.6, 82.1]`** (`drafting_multi = 39.1%`, silent wrong-geometry = `12.0%`).

---

## 2. The 10x Technical Insight, Goals & Non-Goals

- **10x Technical Insight:** *Hierarchical Skill-Pack Routing + Deterministic Geometry Kernel.* Large frontier MoE models cannot run inside a browser tab and introduce privacy/COGS drag. Constraining generation to **compiled command JSON over scoped 5–9-tool packs** and offloading all coordinate math (miter-clamped offsets, area/length calculations, pin indexing) to a deterministic TypeScript/Python kernel lets a **1.7B 4-bit WebGPU model** run at **`$0.00`/call** with **0 bytes uploaded**.

### Goals (v1)
1. **Strict Single-Source DSL:** Exact parity between `schema/lino-dsl.v1.json`, `src/engine/dslSchema.ts`, and `ml/lino_ml/schema.py` (DoS caps `maxPointsPerPolyline=256`, `maxIdsPerCommand=100`, `maxDigestLayers=32`, `maxDigestPins=50`, `maxScale=1000`, `maxLayerNameLength=64`).
2. **Privacy-First Local Inference:** Zero raw `.dwg` geometry leaves browser memory; WebLLM loads lazily via dynamic import; `src/engine/` remains decoupled from UI chrome.
3. **Token & Cost Discipline:** Hard pre-call check ensures every prompt `< 600` tokens (measured P99=`344`, max=`345`). Exact commands run at `0` tokens via Level-0.
4. **Leakage-Free CPU Workbench + Turnkey GPU Pipeline:** Disjoint scene + phrasing splits, automated 0% overlap gate, execution-verified eval harness with CIs/latency, and Unsloth/TRL QLoRA + WebLLM/GGUF export pipeline (`assistant_only_loss: true`).

### Explicit Non-Goals (v1)
- Running giant frontier MoE models in-browser or shipping mandatory hosted API keys.
- Enabling Phase-2 site & environmental analysis packs (`site_massing`, `forma_analysis` remain `status: "todo"` and fail closed).
- 3D solid modeling, 3D IFC/BIM parsing, or raw WebGL vertex generation from LLM tokens.

---

## 3. Architecture: One-Way vs. Two-Way Doors (`/tl`)

```mermaid
flowchart LR
    User["AEC User Prompt"] --> L0["Level-0 Deterministic Router\n(0 tokens, pack classifier)"]
    L0 -->|"Exact / Forma TODO / OOS"| Val["Fail-Closed Pre-Flight Validator\n(src/engine/validator.ts)"]
    L0 -->|"Natural language / multi-step"| Dig["Sanitized SceneDigest\n(<SCENE_DATA> untrusted, P99=344 tok)"]
    Dig --> LLM["WebGPU Qwen3-1.7B / 4B\n(or local Ollama / mocked test fn)"]
    LLM --> Val
    Val -->|"Invalid (max 1 retry)"| LLM
    Val -->|"Still invalid / conf < τ"| Abs["Safe pack='abstain'\n(Zero scene mutation)"]
    Val -->|"Valid"| Eng["Deterministic 2D CAD Engine\n(src/engine/cadEngine.ts)"]
```

| Door Type | Decision | Rationale |
| :--- | :--- | :--- |
| **One-Way Door (Irreversible Contract)** | `schema/lino-dsl.v1.json` envelope (`schema_version`, `pack`, `commands`, `abstain_reason`), DoS limits, and active/stubbed pack boundary | Shared by TS runtime, Python engine, datasets, eval harness, and fine-tuned weights. |
| **Two-Way Door (Swappable Internals)** | Model weights (`Qwen3-1.7B` vs `Qwen3-4B`), backend (`webllm` vs `openai-compat`), `computePolylineOffset` (`miter-clamped` vs `clipper2-js`), `SceneDigest` formatter | Hidden behind `LinoAgentRuntime` and pure engine functions. |

### Steelmanned Alternatives & Quantified Crossover Thresholds

| Option | Privacy | Unit Cost / 1k Calls | P95 Latency (Bounded) | Cold Download | Crossover Threshold |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **A. Chosen: Level-0 + Qwen3-1.7B/4B WebGPU** | **100% local (0 bytes)** | **`$0.00`** | ~0.06–2.2ms (L0/L1) / ~2.0–4.3s (WebGPU) | ~1.1 GB (1.7B) / ~2.4 GB (4B) | Default for municipal/defense privacy, static hosting, `< 600`-token scoped packs. |
| **B. Local Workstation Ollama (Qwen3-8B/27B)** | 100% local | `$0.00` (user GPU) | ~0.8–2.0s | 5–16 GB install | Wins if users lack WebGPU or multi-pack chains (`> 4` calls) drop 1.7B below `80%` exec match. |
| **C. Optional Cloud Gateway (OpenAI-compat)** | Metadata leaves device | `~$0.20–$0.60` | ~1.0–3.0s | 0 MB | Wins for mobile/thin-clients OR if Phase-2 Forma (`> 25` tools) beats 4B by `> 10 pp`. |

---

## 4. Resource, Latency & CDN Egress Physics (`/tl`)

- **Measured Token Budgets (`golden_eval.jsonl`, `n=150`):**
  - Prompt tokens: **P50=`327` / P90=`334` / P99=`344`** (ceiling `600`, **43% headroom** for max-1 repair hint).
  - Completion tokens (`level1_rule_router`): **P50=`52` / P90=`54`**.
- **Client VRAM (`q4f16_1`, `max_seq_len=1024`):**
  - `Qwen3-1.7B`: ~1.1 GB weights + ~0.35 GB KV/runtime ≈ **~1.45 GB VRAM**.
  - `Qwen3-4B`: ~2.4 GB weights + ~0.55 GB KV/runtime ≈ **~2.95 GB VRAM**.
- **Stage-by-Stage P95 Latency Decomposition (Desktop Laptop WebGPU Estimates):**

| Stage | Level-0 / Level-1 Path | WebGPU `Qwen3-1.7B` Path |
| :--- | ---: | ---: |
| Level-0 classify + regex | **~0.1–2.2 ms** *(measured P99=`2.19ms`)* | ~2 ms |
| Sanitized `SceneDigest` build | 0 ms (skipped) | ~5 ms |
| Prompt prefill (~344 tok @ ~180 tok/s) | 0 ms | ~1,900 ms |
| Decode (~58 tok @ ~28 tok/s) | 0 ms | ~2,070 ms |
| Validator + pure engine exec | ~2 ms | ~5 ms |
| **Total P95 (single pass)** | **~4 ms** | **~3,982 ms** *(target `<= 4,500 ms`)* |

- **Unit Economics & CDN Egress (1x = 1k new devices / 10k workflows/mo; 10x = 10k new devices / 100k workflows/mo):**
  - **Inference COGS:** **`$0.00/mo`** at 1x and 10x (vs. `~$2–$6/mo` at 1x, `~$20–$60/mo` at 10x cloud API).
  - **Weight-Download CDN Egress** *(cached once per device via CacheStorage; assuming Cloudflare R2 / HF Hub `$0.00/GB` egress or standard `$0.09/GB` CDN fallback)*:
    - `1x` (1,000 cold fetches × 1.1 GB) = **1.1 TB/mo** (`$0/mo` on R2/HF Hub; `~$99/mo` on metered CDN).
    - `10x` (10,000 cold fetches × 1.1 GB) = **11.0 TB/mo** (`$0/mo` on R2/HF Hub; `~$990/mo` on metered CDN) — justifying zero-egress hosting (Hugging Face / Cloudflare R2).

---

## 5. Scientific Method, Baselines & Evaluation Rubric (`/sci`)

### Pre-Committed Falsifiable Hypothesis
> **If** we fine-tune `Qwen3-1.7B` (QLoRA `r=16`, `alpha=32`, 3 epochs, `assistant_only_loss=true`) on the 1,800 execution-verified examples from `lino_ml.dataset_gen` (optionally enriched via `TEACHER_API_KEY` paraphrasing with verified numeric/ID preservation), **then** execution-verified match on the zero-leakage `golden_eval.jsonl` (`n=150`) will rise from **`34.7% [27.5, 42.6]`** (`level1_rule_router`) to **`>= 80.0%`** while keeping schema validity **`>= 95.0%`**, abstention recall **`>= 95.0%`**, and prompt budget **`< 600` tokens** (P99).
>
> **Kill / Escalate Criterion:** If `Qwen3-1.7B` scores `< 65.0%` exec match after teacher paraphrasing + 1 hyperparameter pass, escalate primary recommendation to `Qwen3-4B` (or restrict v1 automated execution to `redline` + `level1_rule_router`).

### Anti-Goodhart North Star & Symmetric Guardrails (Online Rollout)
- **Primary North Star:** *Retained Valid Command Rate per Eligible Prompt Opportunity* — denominator logged identically at submission across Control (Level-0/1 only) and Treatment (Level-0/1 + WebGPU): `(accepted_and_not_undone_within_60s) / total_eligible_prompts`.
- **Tension Guardrails:** (1) Undo/revert rate `<= +2.0 pp` vs. Control; (2) Unsafe/invalid mutation rate **`0.0%`**; (3) P95 time-to-proposal `<= 4.5s` on WebGPU laptops + Week-1 vs. Week-2 retention check for novelty decay.

### Baseline Ladder (Measured Real Numbers — Zero Fabricated Model Scores)

| Level / Model | Schema Valid % (95% CI) | Pack Acc % | **Exec Match % (95% CI)** | Abstain P / R / F1 | ECE (Uncal.) | Latency P50/P99 ms | Status |
| :--- | :---: | ---: | :---: | :---: | ---: | :---: | :--- |
| **L0: `level0_keyword`** | 100.0% [97.5,100.0] | 26.7% | **24.7% [18.5,32.1]** | 0.252 / 1.0 / 0.402 | 0.6923 | 0.02 / 0.04 | **Measured** (CPU) |
| **L1: `level1_rule_router`** | 100.0% [97.5,100.0] | 34.7% | **34.7% [27.5,42.6]** | 0.274 / 1.0 / 0.43 | 0.6033 | 0.06 / 2.19 | **Measured** (CPU) |
| **L2a: `Qwen3-1.7B` Run 1 (3 ep.)** | **100.0%** | — | **76.0% [68.6, 82.1]** | 0.673 / 1.0 / 0.804 | *Pending `val` fit* | 970 / 2,625 ms *(P95: 1,767 T4)* | **Measured** (Run 1) |
| **L2b: `Qwen3-4B` QLoRA** | *Target ≥ 97%* | *Target ≥ 93%* | ***Target ≥ 86%*** | *Target F1 ≥ 0.93* | *Target ≤ 0.06* | *Est. P95 ~6.5s laptop* | **Contingency** |
| **Oracle Ceiling** | 100.0% | 100.0% | **100.0%** | 1.0 / 1.0 / 1.0 | 0.0 | — | Theoretical |

*Wired Ablation Plan (GPU phase):* `--ablate full` vs `--ablate no_digest_pins` in `eval_harness.py`, flat 14-tool prompt vs 2-pack prompt, and synthetic-only vs verified teacher-paraphrased train set.

### Zero-Leakage Splits, Seen vs. OOD & Root-Cause Failure Taxonomy
- **Verified Zero Leakage:** `assert_zero_leakage()` (`dataset_gen.py:440-453`) checks exact prompt overlap only; independent split verification confirms **0%** `scene_id` and **0%** exact-prompt overlap across `train` (`1,800` rows, `600` scenes), `val` (`250` rows, `100` scenes), and `golden_eval` (`150` rows, `75` scenes + **2 held-out OOD templates** `utility_corridor`, `office_floorplan`). Note: `18/19` train layer names appear in `val`/`golden_eval` (layer names are **not** unseen).
- **Online Experiment Design (Phase 2):** Org/workspace-level cluster-randomized A/B powered at 80% for `+8 pp` MDE over 2 full weekly cycles, SRM check (`p > 0.001`), and **Week-1 vs. Week-2 novelty-decay split**.
- **Measured Seen vs. OOD Split (`level1_rule_router`):** `seen` (`n=102`): **33.3%** (`34/102`); `ood` (`n=48`): **37.5%** (`18/48`).
- **Measured Slice Breakdown (`golden_eval.jsonl`):**
  - `adversarial_abstain` (`n=23`): L0 `100.0%` / L1 `100.0%`
  - `forma_todo_abstain` (`n=14`): L0 `100.0%` / L1 `100.0%`
  - `redline_workflow` (`n=35`): L0 `0.0%` / L1 `20.0%`
  - `drafting_single` (`n=55`): L0 `0.0%` / L1 `14.5%`
  - `drafting_multi` (`n=23`): L0 `0.0%` / L1 `0.0%`
- **Root-Cause Failure Taxonomy:**
  - `level0_keyword`: `{"arg_or_geometry_mismatch": 3, "fa_missing_rule_tool": 28, "fa_multi_step": 23, "fa_phrasing_variant": 59}`
  - `level1_rule_router`: `{"fa_missing_rule_tool": 28, "fa_multi_step": 23, "fa_phrasing_variant": 47}`

### Calibrated Uncertainty & Low-Confidence Gate
- Training targets vary `confidence` by slice (`0.78–0.95`) rather than constant `1.0`, and `LinoAgentRuntime` enforces a **hard `confidenceThreshold` (`τ = 0.65` default)** downgrading low-confidence predictions to `pack: "abstain"` with `requiresConfirmation: true`.
- Post-training calibration (GPU phase): compute ECE via `eval_harness.compute_ece()` on `val.jsonl` and fit temperature scaling to pick final `τ` prior to WebGPU rollout.

---

## 6. Security, Privacy & Threat Model (`/sec` — STRIDE)

| Threat | Attack Vector | Mitigation Implemented & Open P0 Caveats (see [`SECURITY_AND_PRIVACY.md`](SECURITY_AND_PRIVACY.md)) |
| :--- | :--- | :--- |
| **Tampering / Prompt Injection** | Instructions inside DWG `TEXT`, filenames, bidi/RTL overrides, or cross-pack tool escalation. | `sanitizeDrawingText()` strips control/bidi chars (`\u202a–\u202e`, `\u2066–\u2069`), `<`/`>`, secrets/PII (`sk_*`, `Bearer`, emails), and injection phrases; `allowedPacks` passed from `aiClient.ts` blocks cross-pack calls; `Layer.locked` blocks `delete_*`/`transform_*` *(open P0: unchecked on `add_*`, `offset_entities.targetLayer`, and `locked: false` unlock)*. |
| **Information Disclosure / SSRF** | Raw `.dwg` upload, `file://` or hostile HTTP endpoints, leaking API keys/emails in errors, or implicit PDF pin leaks. | HTTPS + localhost allowlist (`validateEndpointUrl` / `validate_teacher_endpoint`); `redactSecrets()` on error messages; `prepare_export.includePins` schema defaults to `false` *(open P0: `App.tsx:1629,1846` always passes `pins` in UI export)*; zero raw vertices in `SceneDigest`. |
| **Denial of Service (DoS)** | Unbounded arrays, `NaN`/`1e30` coords, hung HTTP/WebLLM calls, duplicate concurrent downloads, or runaway retry/spend loops. | `DSL_LIMITS` enforces `maxCommandsPerBatch=20`, `maxPointsPerPolyline=256`, `maxIdsPerCommand=100`, `maxDigestLayers=32`, `maxDigestPins=50`, `maxCoordAbs=1e6`, `maxScale=1000`; `AbortSignal.timeout` on HTTP fetches *(open P0: `router.ts:204` ignores `AbortSignal` on WebLLM decode; `cadEngine.ts:614` caps `250` post-loop only, absent in `engine.py`)*, single-flight WebLLM init mutex, `maxRetries ∈ [0,1]`, `maxOutputTokens<=512`, `maxCallsPerSession=60`, and pre-call `<600` token check. |
| **Destructive Actions** | Accidental deletion or external export without review. | `requireConfirmation` / `confirmed` gate in `executeCommandBatch()` *(open P0: `cadEngine.ts:256` fails open if omitted — invert to default `true`)*. |
| **Data Retention & Erasure** | Stale synthetic teacher outputs or cached WebLLM weights left on device. | `ml/data/generated/` is gitignored with **`retention_ttl_days: 90`** stamped in teacher outputs; `purgeWorkspaceData()` exists at `src/adk/harness.ts:487` *(open P0: not yet wired to UI button)*. |
| **License Isolation** | GPL-3.0 `LibreDWG` WASM mixing with `Apache-2.0` app code & `Qwen3` weights. | **Open P0:** `src/worker/dwgParser.worker.ts` is currently a 23-line mock stub; `dwgParser.ts` runs on main thread. Worker isolation alone does not clear GPL-3.0 bundling — see DWG Decoder Adapter ADR in [`BRAND_AND_GTM.md`](BRAND_AND_GTM.md). |

---

## 7. Quality Gate, Failure Containment & Rollout Plan (`/qa` + `/swe`)

- **CI Verification Gate (`.github/workflows/ci.yml`):** Every PR/push executes `typecheck`, `vite build`, `node --test tests/cadEngine.test.ts` (parity, `<600` tokens, all 14 tools, locked layer, selector types, `allowedPacks`, `NaN`/RTL/secrets, confirmation gate, concurrent `plan()`, endpoint SSRF rejection, `purgeWorkspaceData`), `python3 -m unittest discover -s ml/tests -p 'test_*.py' -v` (incl. 0% leakage & `verify_paraphrase` checks), `eval_harness --min-abstention-recall 0.95`, UI accessibility smoke check, and train/export/teacher `--dry-run` checks.
- **Qualitative Field Rubric (`0/1` Manual Audit Criteria for `intent_summary` & `abstain_reason`):** `1` iff non-empty, `<= 200` chars, strictly factual (no speculative hype), and cites exact layer/entity/pin/stub reason when abstaining; `0` otherwise.
- **Model Release Gate (Before Shipping Weights to Browser):**
  1. Aggregate `exec_match_pct >= 80.0%` (beating `34.7%` L1 baseline),
  2. **Per-slice floor:** every active slice (`drafting_single`, `drafting_multi`, `redline_workflow`) `>= 65.0%` (prevents averages from hiding `0%` slices),
  3. `schema_validity_pct >= 95.0%` and `abstention_recall >= 95.0%` across `forma_todo_abstain` + `adversarial_abstain`,
  4. **`P0 = 0, P1 = 0`** open defects in validator/sanitizer/teacher verifier.
- **Rollback:** Instant toggle back to `backend: 'deterministic-l0'` with zero state or schema migration required.

---

## 8. Milestones & Next Cutline

| Milestone | Deliverable | Status |
| :--- | :--- | :--- |
| **M1: Contract & Deterministic Kernel** | `schema/lino-dsl.v1.json`, hardened `src/engine/*`, `src/services/aiClient.ts`, `tests/cadEngine.test.ts` | **Done** (`feat/lino-cad-llm-workbench`) |
| **M2: Leakage-Free ML Workbench & Baselines** | `ml/lino_ml/*`, `golden_eval.jsonl` (`n=150`), `baseline_eval_report.md`, `train_qlora.py`, `export_webllm_and_gguf.py`, Colab notebook | **Done** (CPU verified) |
| **M3: GPU QLoRA Training, Ablations & Calibration** | Run 1 (`3` ep., `76.0%`) complete in [`../ml/reports/qwen3_1_7b_colab_run1.md`](../ml/reports/qwen3_1_7b_colab_run1.md); Run 2 diagnostics, `τ` calibration & `4B` escalation queued | **In Progress** |
| **M4: Browser `AgentRail` & Forma Packs** | `AgentRail` + `LinoAdkHarness` wired into `App.tsx`; Phase-2 `site_massing` & `forma_analysis` remain `status: "todo"` stubs | **UI Wired / Packs TODO** |
