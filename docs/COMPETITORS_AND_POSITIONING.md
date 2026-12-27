# Lino — Competitive Landscape & Positioning

Comparisons are framed strictly by **product category** to highlight structural trade-offs without referencing third-party brand names.

---

## 1. Category Landscape Matrix

| Category | Zero Install | Local Privacy (0 Upload) | Native `.DWG` Input | Cost / Seat | Agentic Command IR | Weak Spot Lino Exploits |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Heavyweight Desktop CAD Suites** | No (multi-GB) | Yes | Yes | High (`~$2k+/yr`) | Legacy macro scripts | Overkill for reviewers; expensive seats & slow startup |
| **Enterprise Cloud BIM / Review Suites** | Yes | **No** (cloud upload) | Yes | High | Cloud-hosted | Fails strict municipal/defense zero-upload privacy rules |
| **Desktop PDF Markup Tools** | No | Yes | No (flattened PDF) | Medium | No | Loses layers, world coordinates, and semantic entities |
| **Browser Vector Design Tools** | Yes | Partial (cloud sync) | No | Low–Medium | General UI | Not built for `.dwg` layers, OSNAP, or CAD scales |
| **General Cloud AI Assistants** | Yes | **No** (cloud upload) | Poor / indirect | Per-token / seat | Unbounded code/SVG | Hallucinates geometry; no deterministic kernel or Undo |
| **Lino (Browser-Local CAD + ADK)** | **Yes** (`341 kB` shell) | **Yes** (`0` bytes uploaded) | **Yes** (lazy WASM) | **`$0.00/call`** local | **Yes** (`Lino-IR v1.0.0`) | v1 scoped to `<= 5k` SVG entities & `.PDF`/`.SVG` export |

---

## 2. Strategic Positioning Wedge

- **Not competing with:** Full production 3D BIM or `50k+`-entity desktop drafting (S4 segment).
- **Winning wedge:** The **`~70–80%` non-CAD-seat review & light-edit workflow** where **zero-install + zero-upload privacy + deterministic precision** matter more than 500 advanced drafting commands.
- **Moat (Defensibility Over Time):**
  1. **Strict contract + kernel parity:** `Lino-IR v1.0.0` (`schema/lino-dsl.v1.json`) keeps execution deterministic and auditable across TS and Python.
  2. **Zero-leakage evaluation flywheel:** `golden_eval.jsonl` (`n=150`) + execution-verified grading lets small Apache-2.0 models improve rapidly without regressing safety.
  3. **Zero-egress cost structure:** Local WebGPU/Ollama inference gives `$0.00/call` marginal cost as usage scales.
