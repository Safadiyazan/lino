# Lino — Enterprise Partner, Licensing, Brand & Go-To-Market Charter

## 1. DWG Decoder Adapter ADR Resolves GPL-3.0 Commercial Diligence Risk

**Correction:** The repository license is **`Apache-2.0`** (`LICENSE:1-2`), **not** `MIT`. More critically, **`@mlightcad/libredwg-web` is GPL-3.0**: running it inside a Web Worker improves main-thread responsiveness, **it does NOT break GPL-3.0 copyleft** for a bundled proprietary client web app (and today `src/engine/dwgParser.ts:131` still imports it on the main thread).

- **Two-Path Licensing Strategy (`DwgDecoderAdapter` Interface):**
  1. **Permissive Core (Always `Apache-2.0`):** `.DXF`-native parsing, scene graph, validator, `cadEngine`, ADK, and UI carry zero GPL-3.0 dependencies.
  2. **Commercial / Enterprise `.DWG` Path:** Plug in a **licensed commercial OEM `.dwg` SDK** behind `DwgDecoderAdapter` for proprietary or acquisition-ready enterprise deployments (clean IP provenance).
  3. **Open-Source / Evaluation `.DWG` Path:** Distribute the GPL-3.0 `@mlightcad/libredwg-web` build strictly under **GPLv3-compliant terms** (complete corresponding source offer + attribution notice) OR as an out-of-process, user-installed local converter sidecar.

---

## 2. Enterprise Veto-Holder Map Addresses Real Procurement Blockers

Public `github.io` links **do not** bypass enterprise IT approval. Four veto holders gate every AEC pilot:

| Veto Holder | Likely Objection | Concrete Architectural & Contractual Mitigation |
| :--- | :--- | :--- |
| **CISO / InfoSec** | *"External scripts/fonts or hidden egress?"* | Remove external web-font stylesheet (`index.html:7-12`), enforce strict CSP `connect-src`, ship a single air-gapped static bundle, prove `0` raw CAD bytes leave device via network capture. |
| **IT Network Admin** | *"Firewall blocks `*.github.io` and `1.1–2.4 GB` external weight hosts."* | Provide **BYO Enterprise Weight Mirror BATNA**: serve SHA-256-verified shards from internal S3, Artifactory, or host Ollama (`localhost:11434`). |
| **CAD Manager** | *"Flat PDFs break downstream drafting coordination."* | Prioritize ASCII **`.DXF` / BCF coordinate round-trip** (P1) + explicit `.dwg` truncation/XREF banners (P0). |
| **Legal / Risk** | *"Who is liable if AI misplaces geometry on a stamped drawing?"* | Mandatory *"Review Reference Only — Not Stamped Construction Output"* watermark/red-line banner, visual diff before commit on geometry edits, Phase-3 DPA/SOC2 roadmap, and documented ToS clearance for weight hosting (R2 / HF Hub) and any optional offline teacher paraphrasing. |

---

## 3. Pilot Data-Sharing Ladder & Give-to-Get Ledger

| Step | Data Scope | Where Data Lives | Required Approval |
| :---: | :--- | :--- | :--- |
| **1. Sandbox Demo** | Synthetic / public sample `.dwg` (`H-101`, municipal sample) | Browser memory | None (self-serve) |
| **2. Zero-Egress Pilot** | Customer's active `.dwg` files | **Customer laptop only (`0` bytes uploaded)** | Team Lead / CAD Manager |
| **3. Telemetry Feedback** | Default-off opt-in operational counters (GPU tier, latency bucket, error code, undo bool — **zero CAD geometry/text/filenames**) | Optional self-hosted OTLP or opt-in collector | IT / Security sign-off |

| Lino Gives (Pilot Design Partners) | Partner Gives (Measurable Return) | Red Lines (Never Cross) |
| :--- | :--- | :--- |
| Free self-hosted bundle + BYO mirror config + early `.DXF`/BCF round-trip priority | Timed `n >= 5` S1/S2 usability observations + real-`.dwg` fidelity bug list (anonymized metrics only) | **Never** require raw `.dwg` upload, **never** train on customer drawings without explicit written opt-in |

---

## 4. Brand Identity & Monetization Aligned With Zero-Egress Privacy

- **Brand:** **Lino** (*Drafting Paper* light / *Studio Slate* dark themes; calm, factual voice; zero compiler/AI jargon on default UI).
- **External Tagline:** *Drop a `.dwg`. Review, edit, export in under 2 minutes — 100% in your browser.*
- **Aligned Revenue Model *(Fixing Zero-Egress vs. Cloud SaaS Tension)*:**
  - **Local Individual Core (`$0`):** Static app, local parsing, local WebGPU/Ollama, `.PDF`/`.SVG` export — never paywalled.
  - **Primary Enterprise Revenue — Air-Gapped / Self-Hosted SKU *(Hypothesis)*:** Per-team annual license covering the single air-gapped bundle, **licensed commercial `.dwg` SDK adapter**, internal weight-mirror installer, SSO, immutable audit trail, and optional on-prem OTLP dashboard.
  - **Optional Managed Edge Proxy (`cloudflare/worker.ts`):** Secondary convenience add-on solely for non-regulated thin-client teams that explicitly opt into hosted inference.

## 5. Three-Phase Rollout Sequence
1. **Phase 1 (S1 Wedge):** Verified Instant Core + `redline_workflow` + self-hosted air-gap bundle + real-`.dwg` UXR (`n=10`).
2. **Phase 2 (Team Loop):** `.DXF`/BCF coordinate round-trip + calibrated `Qwen3` (`>= 80%` aggregate, `>= 65%` per slice) + S2/S3 expansion.
3. **Phase 3 (Enterprise SKU):** Commercial `DwgDecoderAdapter` + BYO mirror + SSO/audit trail (validated WTP across `n >= 10` pilot teams).
