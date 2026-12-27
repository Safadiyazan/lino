# Lino — Market Research & User Segmentation

> *Note:* Workflow timing, share, and willingness-to-pay ranges below are **bounded planning assumptions pending UXR validation** (`n >= 10` audited project review workflows). No top-down fabricated TAM figures are used.

---

## 1. Bottom-Up Market Thesis

AEC projects involve far more **reviewers, managers, and stakeholders** than daily CAD authors *(bounded planning assumption: `~70–80%` of project collaborators lack full desktop CAD seats)*. Because native `.dwg` files still dominate civil, municipal, and architectural handoffs, non-CAD stakeholders fall back to slow screenshot-and-email markup loops that lose world-coordinate precision.

**Structural shift enabling Lino now:**
1. **Browser-local WebAssembly** decodes binary `.dwg` files client-side with zero server upload.
2. **Small open-weight models (`Qwen3-1.7B/4B`, Apache 2.0)** fit inside laptop WebGPU VRAM (`~1.45–2.95 GB`) and hit **`76.0%`** execution-verified match on zero-leakage CAD commands (`94.3%` on `redline_workflow` after 1 epoch).

---

## 2. User Segmentation & Profiling

| Segment | Share *(est.)* | Primary Job-to-be-Done | Current Workaround & Pain | Lino Fit | Priority |
| :--- | :---: | :--- | :--- | :--- | :---: |
| **S1. Design Reviewers & Project Managers** | `~45%` | Review junior `.dwg` submittals, place pinned comments, hide clutter layers, export commented `.PDF` | Opens static PDF/screenshots, emails vague notes (`~15–25 min`/cycle, `~10–20%` rework) | **Strongest wedge** — `redline_workflow` already at **`94.3%`** in Run 1 | **P0 (Primary)** |
| **S2. Project Owners, Clients & Permitting Reviewers** | `~25%` | Open drawings without installing CAD, verify dimensions/areas, approve or request revisions | Waits for team to re-export PDFs; cannot toggle layers or inspect coordinates | High — zero-install Instant Core (`341 kB` shell + lazy `7.88 MB` WASM) | **P1 (Secondary)** |
| **S3. Architects & Civil Engineers (Light Edits)** | `~20%` | Quick layer cleanup, offsets, annotations, or simple floor-plan drafts without launching desktop CAD | Boots multi-GB desktop CAD (`~$2k+/yr` seat) for 2-minute edits | Medium — clears gate once `drafting_multi` (`39.1%`) reaches `>= 65%` | **P1 (Expansion)** |
| **S4. Heavy Production Drafters (50k+ entities, 3D BIM)** | `~10%` | Complex multi-sheet construction docs, 3D clash detection, native `.dwg` write-back | Full desktop CAD / BIM suites | **Out of scope for v1** (SVG `<= 5,000` entities; no 3D BIM) | **Non-Goal (v1)** |

---

## 3. UXR Validation Plan (Next Cutline)

| Research Question | Method | Sample | Pass / Pivot Signal |
| :--- | :--- | :---: | :--- |
| Is static-PDF markup actually `>= 15 min`/cycle? | Timed diary / task observation | `n >= 10` S1 reviewers | Confirms problem severity or redirects wedge |
| Do reviewers complete drop-`.dwg` → pin → `.PDF` in `< 2 min`? | Moderated usability test | `n >= 8` S1 + S2 | **Kill gate:** `< 50%` completion under `2 min` |
| Will IT/reviewers accept an opt-in `~1.1 GB` cached WebGPU download? | Concept + live prompt test | `n >= 10` | **Kill gate:** `> 30%` drop-off → keep AI opt-in |
