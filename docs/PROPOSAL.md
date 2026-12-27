# Lino — Executive & System Architecture Proposal

| Attribute | Value |
| :--- | :--- |
| **Live Prototype** | `https://safadiyazan.github.io/lino/` |
| **Repository License** | `Apache-2.0` (`LICENSE:1-2`; see DWG adapter note in [`BRAND_AND_GTM.md`](BRAND_AND_GTM.md)) |
| **Status** | Working browser app + Run 1 `Qwen3-1.7B` (3 epochs / `297` steps: **`76.0%`** synthetic exec match) — **Hold GA pending P0 hardening & UXR** |
| **Canonical Contracts** | [`schema/lino-dsl.v1.json`](../schema/lino-dsl.v1.json) (`1.0.0`), [`schema/lino-trace.v1.json`](../schema/lino-trace.v1.json) (`1.0.0`) |
| **Decision Ask** | Approve **1 focused P0 sprint** (S1 Redline security/license/a11y blockers + `n=10` real-`.dwg` UXR pilot) before investing in Phase-2 drafting or cloud infrastructure. |

---

## 1. Local-First `.DWG` Review Eliminates Seat Friction for Non-CAD Collaborators

Most AEC project collaborators review drawings rather than author them *(bounded planning assumption: `~70–80%` non-CAD-seat share — pending UXR)*. Without desktop CAD seats, they hack around `.dwg` submittals with static PDF screenshots and email threads (`~15–25 min`/cycle, `~10–20%` coordinate-loss rework — *pending UXR*).

- **Press-Release One-Liner:**
  > *"Lino turns any browser tab into a zero-install, local-first 2D CAD review and lightweight drafting workspace — letting non-CAD AEC stakeholders drop a `.dwg`, run plain-English markups and edits in under 2 minutes, and export print-ready deliverables with zero cloud file uploads."*

- **Strategic Positioning (`X-Y-Z`):**
  - **X (Pain):** Replace static-PDF screenshot markups and lost world-coordinate precision for **S1 Design Reviewers & PMs** (primary wedge) and **S2 Owners/Permitting Reviewers** (secondary).
  - **Y (Target & Guardrails):** Cut routine review cycles to **`< 2 min`** *(unvalidated target)* and raise execution-verified command match from **`34.7% [27.5, 42.6]`** (`level1-deterministic`, `n=150`) to **`>= 80.0%`** (**`>= 65.0%`** per active slice; **`94.3%`** already measured on `redline_workflow` in Run 1), with **`0.0%`** invalid mutations, **`<= 2.0%`** unapproved wrong-geometry rate in production *(Run 2 offline eval gate: `<= 5.0%` aggregate before HITL)*, and **`$0.00/call`** local inference.
  - **Z (Mechanism):** Compile plain-English intent via local **`Qwen3-1.7B/4B`** (Apache-2.0) into **`Lino-IR v1.0.0`** — a non-Turing-complete deterministic command IR executed by a pure 2D vector kernel inside the browser.

---

## 2. Separating Intent From Geometry Keeps Small Models Deterministic and Safe

Instead of asking a `1.7B–4B` model to emit raw geometry, DOM nodes, or Turing-complete scripts, Lino isolates reasoning from coordinate math:

```mermaid
flowchart LR
    File[".DWG / .DXF Drop\n(Client-Side Parser)"] --> State["Immutable State\n(SceneGraph, ReviewPin[])"]
    User["Plain-English Request\n(or Direct UI Action)"] --> L0["Level-0 / ADK Triage\n(L1/L2 Guardrails, 0 tok)"]
    L0 -->|"Exact / Stub / Injection"| Val["Fail-Closed Validator\n(schema/lino-dsl.v1.json)"]
    L0 -->|"Natural Language"| LLM["Local Qwen3-1.7B / 4B\n(WebGPU or Ollama)"]
    LLM -->|"Lino-IR v1.0.0 JSON\n(max 1 self-repair)"| Val
    Val -->|"L4 HITL Approval\n(Destructive / Export / Diff)"| Eng["Pure 2D CAD Engine\n(Atomic Rollback + Cap 250*)"]
    Eng --> State
    State --> View["Viewport & Export\n(SVG <=5k* | PDF pop-up* / SVG)"]
```

*\*P0 hardening items tracked in [`docs/TODO.md`](TODO.md): move `MAX_CREATED_ENTITIES_PER_BATCH = 250` inside execution loop + mirror to Python, align `dwgParser`/`dxfParser` to `5,000`-entity cap, replace `window.print()` pop-up with direct binary PDF export.*

---

## 3. Single-Source Facts: Two-Tier Footprint & Synthetic Run 1 Benchmark

*(Other docs link here rather than duplicating metrics.)*

| Metric / Component | Measured Value Today | Caveat / Gap |
| :--- | :--- | :--- |
| **Instant Core Shell (`dist/`)** | **`343.27 kB` raw / `102.07 kB` gzip** (`html` `0.74` + `js` `328.09` + `css` `14.44 kB`) | Zero AI download required; runs on non-WebGPU laptops |
| **Lazy `.DWG` WASM Decoder** | **`7.88 MB` raw / `2.03 MB` gzip** (`+217.30 kB` glue JS) | `dist/` currently duplicates WASM (`15.76 MB` total); cleanup in P1 |
| **Opt-In Local AI Weights** | **`1,056.11 MiB` GGUF (`Q4_K_M`)** / `~1.1–2.4 GB` WebLLM (`q4f16_1`) | One-time cached download; WebLLM `q4f16_1` export pending Py `3.11`/`3.12` |
| **Prompt Tokens (`golden_eval.jsonl`)** | `P50 = 327`, `P90 = 334`, **`P99 = 344`**, `max = 345` | Strictly under `< 600` ceiling |
| **Baseline (`level0` / `level1`, `n=150`)** | **`24.7%`** / **`34.7% [27.5, 42.6]`** exec match | `0.0%` on `drafting_multi`, `14.5%` on `drafting_single`, `20.0%` on `redline_workflow` |
| **Run 1 (`qwen3-1.7b`, 3 ep. / 297 steps)** | **`76.0% [68.6, 82.1]`** (`+41.3 pp`), **`100.0%`** schema valid, **`1.000`** abstain recall | **Synthetic `5–8`-entity scenes** w/ explicit coords; real `.dwg` unmeasured |
| **Run 1 Slices & Generalization** | `redline`: **`94.3%`** · `drafting_single`: **`63.6%`** · `drafting_multi`: **`39.1%`** · `ood`: **`81.2%`** | `18/150` (**`12.0%`**) silent wrong-geometry errors (`arg_or_exec_mismatch`) |
| **Run 1 Latency (Datacenter T4 CUDA)** | `P50 = 970 ms` · **`P95 = 1,767 ms`** · `P99 = 2,625 ms` | **Not laptop WebGPU** (estimated `~4.96 s` single-pass / `~9.92 s` w/ retry) |

Full Run 1 evidence & SHA-256 manifest: [`ml/reports/qwen3_1_7b_colab_run1.md`](../ml/reports/qwen3_1_7b_colab_run1.md).

---

## 4. Explicit v1 Non-Goals & Real Kill / Pivot Gates Protect Focus

**v1 Non-Goals (Deliberately Excluded):** (1) No Turing-complete user/agent scripting (loops, recursion, `eval`); (2) No 3D BIM/IFC or `> 5,000`-entity WebGL2 drafting in v1; (3) No mandatory cloud storage or hosted inference; (4) No native binary `.dwg` write-back in v1 (ASCII `.DXF` / BCF coordinate round-trip targeted in P1).

| Gate | Falsifiable Stop / Pivot Threshold | Action If Tripped |
| :--- | :--- | :--- |
| **UXR Core Wedge Gate** | `< 60%` unassisted `< 2 min` completion on participants' own `.dwg` files **OR** Week-2 repeat use `< 25%` | Halt feature expansion; pivot wedge before investing in AI drafting |
| **ML Safety & Accuracy Gate** | `redline_workflow` precision `< 95%` **OR** false-abstention `> 5%` **OR** `drafting_multi < 65%` after `Qwen3-4B` escalation | Ship v1 strictly with deterministic direct editing + `redline`-scoped AI |
| **Licensing / IT Gate** | Commercial `.dwg` SDK terms unviable **OR** corporate network blocks external weight mirrors | Ship permissive `.DXF`-native core + BYO enterprise weight mirror |

---

## 5. Steelmanned XFN Dissent & Decider Resolutions

| Strongest Dissent | Evidence & Risk | Decider Resolution Accepted |
| :--- | :--- | :--- |
| **GPL-3.0 copyleft blocks commercial/M&A use (`/partner` + Legal)** | `@mlightcad/libredwg-web` is GPL-3.0; Web Worker separation does **not** break copyleft in a bundled client app, and `dwgParser.ts:131` still runs on the main thread. | Adopt **DWG Decoder Adapter ADR** ([`BRAND_AND_GTM.md`](BRAND_AND_GTM.md)): Apache-2.0 `.DXF`-native core + pluggable commercial OEM `.dwg` SDK (enterprise SKU) or fully GPLv3-compliant converter sidecar/release. |
| **Zero-egress moat vs. Phase-3 cloud monetization (`/pmm` + `/pm`)** | Selling a cloud edge proxy contradicts regulated buyers who chose Lino for `0` bytes uploaded. | Make **Air-Gapped / Self-Hosted Enterprise SKU** (self-hosted bundle, BYO weight mirror, commercial DWG SDK, SSO/audit) the primary revenue path; edge proxy stays opt-in. |
| **`12%` silent wrong-geometry errors break AEC trust (`/uxr` + `/sci`)** | `18/150` valid-schema Run 1 outputs mutate wrong args/coords; uncalibrated verbal `τ = 0.65` misses them. | **Block unpreviewed AI geometry commits:** require visual before/after canvas diff + approval on *all* geometry/coord edits until calibrated precision `>= 98%`. |
| **Synthetic `5–8`-entity eval hides real-`.dwg` failure (`/sci` + `/pmm`)** | Real `.dwg` sheets carry `10k–100k` entities, XREFs, SHX fonts, and implicit phrasing (not `(-15, 60)`). | Add a real-`.dwg` fidelity & evaluation corpus (P0) before making external accuracy claims; scope S1 P0 honestly to verified sheet limits. |
| **Unmeasured laptop WebGPU P95 & missing telemetry (`/sre` + `/tl`)** | Datacenter T4 (`1.77 s`) hides `~5 s` laptop decode; zero-upload apps are blind without telemetry. | Run Py `3.11`/`3.12` `mlc_llm` → laptop WebGPU benchmark first on critical path, paired with opt-in anonymous operational counters (zero CAD data). |

---

## 6. Decision Ask & Immediate Execution Sequence

**Approve 1 P0 Sprint + UXR Pilot** (single-DRI DAG & launch gates in [`OPERATIONS_AND_RISKS.md`](OPERATIONS_AND_RISKS.md)):
1. Close all P0 security, XSS/escaping, GPL-3.0 adapter, `/v1` routing, and WCAG AA blockers tracked in [`docs/TODO.md`](TODO.md).
2. Execute the **non-leading `n=10` real-`.dwg` UXR pilot** ([`MARKET_AND_SEGMENTS.md`](MARKET_AND_SEGMENTS.md)).
3. Complete the **Py `3.11`/`3.12` `mlc_llm` → real laptop WebGPU benchmark** + Run 1 `36`-miss audit & `val.jsonl` ECE calibration before running Run 2 (`drafting_multi` upsampling / `Qwen3-4B`).
