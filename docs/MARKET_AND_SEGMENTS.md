# Lino — Market Thesis, Evidence Map & UXR Protocol

## 1. Bottom-Up Mid-Size AEC Cohort Math Reveals a 3:1 Non-CAD Reviewer Ratio *(Illustrative Bounds)*

No top-down fabricated TAM percentages are claimed. Illustrative bottom-up unit math for a single mid-size civil/architectural firm *(explicitly labeled as planning bounds pending `n >= 10` field audits)*:

| Cohort Input | Low Bound | Mid Estimate | High Bound | Basis |
| :--- | ---: | ---: | ---: | :--- |
| Staff per mid-size AEC firm | `25` | `50` | `100` | Illustrative firm archetype |
| Active desktop CAD seat holders | `8` (`32%`) | `12` (`24%`) | `20` (`20%`) | Producers vs. reviewers/PMs |
| **Non-CAD stakeholders (reviewers/PMs/clients)** | **`17`** | **`38`** | **`80`** | Target addressable collaborators (`~2–4×` CAD seats) |
| Submittal review cycles / firm / week | `5` | `12` | `25` | Internal + permitting + owner loops |
| Current static-markup overhead / cycle | `10 min` | `20 min` | `30 min` | Screenshot + email + re-interpretation *(pending UXR)* |
| **Monthly coordination hours at stake / firm** | **`~3.6 hr`** | **`~17.3 hr`** | **`~54.2 hr`** | `cycles × 4.33 wks × delta_min / 60` |

**Implication:** Even before saving any CAD seat license, compressing submittal review loops unlocks recurring weekly hours across `2–4×` more collaborators than CAD seats — **if and only if** real `.dwg` files render faithfully and export coordinate-accurate markups.

---

## 2. Evidence Map Separates Verified Facts From Untested Hypotheses

| Claim | Status Today | Source / Required Proof |
| :--- | :---: | :--- |
| Core UI shell is `343.27 kB` raw / `102.07 kB` gzip + `7.88 MB` lazy WASM | **Verified** | Measured `dist/` build ([`PROPOSAL.md`](PROPOSAL.md)) |
| Binary `.dwg` sample parses client-side without server upload | **Verified (narrow)** | Tested on sample files; **XREF/SHX/paper-space untested at scale** |
| `Qwen3-1.7B` hits `76.0%` (`94.3%` `redline`) in `1,767 ms` on T4 | **Verified (synthetic)** | `golden_eval.jsonl` (`n=150`, `5–8`-entity toy scenes, explicit coords) |
| `~70–80%` non-CAD share & `15–25 min` baseline cycle time | **Untested** | Requires `n >= 10` timed contextual-inquiry audits |
| `.dwg` (vs. PDF) is the dominant format reviewers actually receive | **Untested** | Check actual inbox artifacts during discovery |
| Non-CAD reviewers prefer plain-English prompts over direct click/pin | **Untested** | Compare unassisted click-pin vs. prompt preference on real tasks |
| Regulated IT permits `1.1 GB` cached WebGPU model downloads | **Untested** | Test live on corporate networks / proxies |

---

## 3. Non-Leading User Segmentation & Real-Artifact Priorities

| Segment | Priority | Primary Job-to-be-Done | Real Status-Quo Alternative | Key Risk / Friction |
| :--- | :---: | :--- | :--- | :--- |
| **S1. Design Reviewers & PMs** | **P0 (Wedge)** | Review junior `.dwg` submittals, toggle layers, place coordinate-accurate pins, send markup back | Free desktop `.dwg` viewers, desktop PDF markup suites, emailed screenshots | Broken round-trip unless `.DXF`/BCF coordinate export ships (P1) |
| **S2. Owners, Clients & Permitting** | **P1 (Secondary)** | Cold-open shared plan without installing software, inspect dimensions/areas | Wait for team to re-export PDFs | Zero CAD muscle memory; cold 15-sec comprehension; missing-XREF confusion |
| **S3. Architects / Civil (Light Edits)** | **P1 (Expansion)** | Quick layer cleanup, offsets, annotations without launching multi-GB CAD | Desktop CAD suite | `drafting_multi` currently `39.1%`; requires `>= 65%` + real-`.dwg` eval |
| **S4. Production Drafters (50k+, 3D)** | **Non-Goal** | Construction documentation, 3D BIM, native `.dwg` write-back | Full desktop CAD / BIM suites | Out of scope for v1 (`<= 5k` SVG) |

---

## 4. Non-Leading UXR Discovery & Usability Protocol (Before Phase-2 Spend)

- **Recruiting & Screening:** `n = 5` **S1** reviewers + `n = 5` **S2** infrequent/cold reviewers (`n = 10` total; minimum `5`/segment to expose `~85%` of major usability flaws). Exclude engineers familiar with Lino.
- **Real-Artifact Requirement:** Participants bring **1 of their own active project `.dwg` files** (redacted/offline on their own laptop — 0 bytes sent to researchers). Never test solely on the `H-101` toy house sample.
- **Unassisted Task Script (Zero Leading Questions):**
  1. *"Show us the last drawing review you completed from start to finish"* (baseline timing & actual file format received).
  2. Open their `.dwg` in Lino → hide one clutter layer → verify one dimension → leave 2 pinned comments → export markup (time unassisted; zero hints on `OSNAP`, `Lino-IR`, or `ADK`).
  3. Present natural-language bar vs. click-pin **without steering**; log first-choice interaction.
  4. On corporate Wi-Fi/laptop, observe whether WASM + opt-in model download triggers proxy blocks, browser warnings, or abandonment.
- **Rainbow Sheet Pass / Kill Bar:**
  - **Pass:** `>= 60%` complete Task 2 unassisted in `< 2 min` **with `0` critical comprehension/data-loss errors** (e.g., mistaking truncated entities for complete sheet).
  - **Kill / Pivot:** `< 60%` completion under `2 min` **OR** Week-2 repeat use `< 25%` → stop feature expansion and simplify core review flow.

---

## 5. Asymmetric AEC Error-Trust Matrix Demands Visual Diffs & Click Grounding

Unlike consumer chat apps, a wrong coordinate in an AEC drawing carries construction rework and liability risk:

| Failure Mode | Evidence Today | User Impact | Required UX Safeguard |
| :--- | :--- | :--- | :--- |
| **Silent wrong-geometry mutation** | `18/150` (**`12.0%`**) Run 1 outputs passed schema check with wrong args/coords | Misplaced wall/offset/pin passed into stamped submittal | **Mandatory visual before/after canvas diff + explicit Approve** on *all* geometry/coord edits until calibrated precision `>= 98%` |
| **Typed-coordinate burden** | `golden_eval.jsonl` uses explicit `(-15, 60)` prompts | Non-CAD reviewers do not know world coordinates | Replace with **click-grounded spatial referencing** (*"here"* / selected callout, P1) |
| **Silent `.dwg` truncation / missing XREF** | `dwgParser.ts:19` truncates silently at `15,000` entities (vs. `5k` SVG cap) | Reviewer signs off on an incomplete drawing thinking it is whole | **Blocking P0 warning banner** showing truncated count, missing XREFs, and substituted fonts |
| **False-abstention fatigue** | `18/150` (**`12.0%`**) Run 1 misses | Reviewer gives up on assistant and abandons flow | Track false-abstention guardrail `< 5%`; preserve prompt text & offer 1-click direct-tool recovery |
