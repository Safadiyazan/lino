# Lino — Category Competitive Teardown & Real-`.DWG` Fidelity Gap

Comparisons evaluate **product categories** strictly on verifiable architectural properties (no third-party brand names).

---

## 1. Category Teardown Acknowledges `$0` Desktop Viewers Win on Full `.DWG` Fidelity Today

| Category | Zero Install | Local Privacy (`0` Upload) | Full `.DWG` / XREF Fidelity | Collaborative Markup / Light Edit | Coordinate-Accurate Agent IR | Marginal AI Cost | Lino's Honest Wedge |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **Free Local Desktop `.DWG` Viewers** | No (multi-GB, OS-locked) | **Yes** | **Yes** (reference fidelity) | View/measure only (minimal markup) | No | `$0` | Beats them on **browser link sharing, markup, & light edits** — loses on massive XREF fidelity today |
| **Heavyweight Desktop CAD Suites** | No (multi-GB) | Yes | **Yes** | **Yes** | Legacy macro scripts | High seat (`~$2k+/yr` *(est.)*) | Beats them on **instant zero-seat access** for `~70–80%` non-CAD reviewers *(planning assumption pending UXR)* |
| **Cloud Browser CAD / BIM Viewers** | **Yes** | **No** (cloud upload) | High | **Yes** | Cloud-hosted | High seat | Beats them on **strict zero-upload privacy** for regulated projects |
| **Desktop PDF Markup Suites** | No | Yes | No (flattened PDF) | **Yes** (mature) | No | Medium seat | Beats them on **live layers, vector OSNAP & world coords** (once `.DXF`/BCF round-trip ships) |
| **Open-Source Desktop 2D CAD** | No | Yes | Partial (`.DXF` native) | **Yes** | No | `$0` | Beats them on **zero-install browser UX & NL-assisted redlines** |
| **General Cloud AI Assistants** | Yes | **No** (cloud upload) | Poor / indirect | No | Unbounded code/SVG | Per-token / seat | Beats them on **deterministic geometry kernel, Undo & halting guarantees** |
| **Lino (Browser-Local CAD + ADK)** | **Yes** (`343 kB` shell) | **Yes** (`0` bytes) | **Partial** (`*MODEL_SPACE`, `<= 15k`*) | **Yes** (redline + light edit) | **Yes** (`Lino-IR v1.0.0`) | **`$0.00/call`** | Wins on **zero-install + zero-upload + deterministic review** on `<= 5k`-entity sheets |

*\*Parser caps at `15,000` entities today (`src/engine/dwgParser.ts:19`), targeted to align at `5,000` with explicit truncation banners.*

---

## 2. Real-`.DWG` Fidelity Gap Requires Explicit Disclosure Before Enterprise Pilots

| `.DWG` Feature | Live Status in Lino Today | Risk If Unaddressed | Mitigation & Phase |
| :--- | :---: | :--- | :--- |
| **`*MODEL_SPACE` filtering, blocks, bulge polylines, auto-scale** | **Supported** | Unit mismatches on exotic headers | Add real-`.dwg` regression fixture suite (P0) |
| **External XREFs (referenced sibling files)** | **Unsupported** | Reviewer misses overlaid utilities/gridlines | Explicit missing-XREF banner (P0); multi-file drag-drop loader (P1) |
| **Custom SHX / enterprise CAD fonts** | **Unsupported** | Text width/wrap shifts on annotation blocks | Fallback metrics + substituted-font warning (P0) |
| **Paper-space layouts & viewports** | **Partial fallback** | Title-block/sheet clipping mismatch | Explicit sheet-space indicator (P1) |
| **Coordinate round-trip export (`.DXF` / BCF)** | **Not shipped** | Flat `.PDF` recreates incumbent handoff pain | ASCII `.DXF` / BCF markup export (P1) |
| **Heavy sheets (`> 5,000` / `> 30,000` entities)** | **SVG lag / `15k` silent drop** | Incomplete review or `< 15 fps` freeze | P0 truncation banner @ `5k`; `Canvas2D + rbush` (P1) → `WebGL2` (P2) |

---

## 3. Structural Moat Rests on Verification & Zero-Egress Cost, Not Prompt Wrappers

1. **Deterministic Contract + Dual-Runtime Kernel:** `Lino-IR v1.0.0` (`schema/lino-dsl.v1.json`) separates intent from math, making `1.7B–4B` local models auditable, reversible, and safe to roll back.
2. **Zero-Leakage Execution-Verified Eval Flywheel:** Real execution equivalence on `golden_eval.jsonl` (expanding to real `.dwg` corpora in P0) prevents silent regressions across model/quantization upgrades.
3. **`$0.00/call` Marginal Economics:** Local WebGPU/Ollama inference improves unit economics monotonically with usage — no per-token API margin squeeze.
