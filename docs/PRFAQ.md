# Lino — Press Release & Hard FAQs (`PR/FAQ`)

## Press Release — Zero-Install `.DWG` Review Without Cloud Uploads

**Lino brings fast, local-first 2D CAD review and lightweight drafting to any browser tab.**

Most people who review construction and engineering drawings do not hold full desktop CAD seats *(bounded assumption: `~70–80%` of project collaborators — pending UXR)*. They mark up flattened PDF screenshots and email revision notes — losing layers, scale, and coordinate precision while spending `~15–25 min` per cycle *(pending UXR)*.

With Lino, a reviewer opens a `.dwg` or `.dxf` locally in a browser tab, toggles layers, places numbered comments pinned to world coordinates, applies plain-English review actions, and exports clean deliverables — with **zero installer, zero seat license, and zero drawing files uploaded to the cloud**.

Every edit runs through strict safety checks with clear visual preview, approval before destructive changes, and 1-click Undo.

*(Technical architecture, footprints, and benchmark metrics live exclusively in [`PROPOSAL.md`](PROPOSAL.md).)*

---

## Ten Hard Customer, IT & Executive FAQs

1. **Why not just use a `$0` free local desktop `.dwg` viewer?**  
   Free desktop viewers have superior full-fidelity `.dwg`/XREF/SHX viewing today — we do not pretend otherwise. They fail on **zero-install browser sharing, rapid collaborative markup, lightweight edits, and plain-English batch review**. Lino targets non-CAD reviewers on `<= 5,000`-entity sheets where opening a link beats installing a multi-GB OS-locked viewer.

2. **Doesn't a flattened PDF markup tool already solve reviewing?**  
   PDF markup loses layer toggles, vector snapping, exact measurements, and world coordinates — creating downstream rework when drafters re-interpret screenshot arrows. Lino keeps semantic layers and pinned world coordinates intact (with `.DXF`/BCF coordinate round-trip prioritized in P1 to close the loop completely; *today's `.PDF` uses browser `window.print()` pop-up, replaced by direct binary PDF export in P0*).

3. **Can regulated municipal or defense IT audit and air-gap Lino?**  
   Public `github.io` hosting is **not** assumed to pass regulated IT review. For regulated buyers, Lino targets a **self-hosted, air-gapped single static bundle** (removing the external web-font stylesheet currently in `index.html:7-12`, locking CSP `connect-src`, and mirroring optional local AI weights internally on S3/Artifactory or host Ollama).

4. **How do you resolve GPL-3.0 copyleft risk on the `.dwg` decoder?**  
   `@mlightcad/libredwg-web` is GPL-3.0; Web Worker isolation alone does **not** break copyleft in a bundled commercial web app. Our commercial path separates an Apache-2.0 `.DXF`-native core behind a pluggable **`DwgDecoderAdapter`**: commercial enterprise builds swap in a licensed OEM `.dwg` SDK, while open-source builds remain GPLv3-compliant with source offer ([`BRAND_AND_GTM.md`](BRAND_AND_GTM.md)).

5. **Doesn't `76.0%` on synthetic `5–8`-entity scenes hide real-`.dwg` failure?**  
   **Yes — and we state that openly.** Run 1 (`3` epochs / `297` steps) proves small-model compilation feasibility on synthetic tasks (`94.3%` `redline_workflow`, `39.1%` `drafting_multi`), **not** production reliability on `15,000`-entity sheets with XREFs and implicit phrasing. P0 builds a real-`.dwg` evaluation corpus and contextual-inquiry test before making external accuracy claims.

6. **What stops the `12%` silent wrong-geometry errors from corrupting drawings?**  
   In Run 1, `18/150` outputs passed schema validation yet targeted wrong arguments or coordinates. Before promoting local AI beyond `Auto (Local L0)` defaults, **every geometry/coordinate mutation requires a visual before/after canvas diff + explicit human approval** until calibrated precision reaches `>= 98%`, backed by unified `Layer.locked` enforcement and 1-click atomic Undo.

7. **Can users inspect the AI's plan without learning syntax?**  
   **Planned in P1 (not shipped yet):** Default view shows plain-English impact diffs and canvas previews. An optional `"Inspect plan"` disclosure will display the compact `Lino-S` receipt for engineering audit trails, while raw `Lino-IR` JSON stays tucked inside the collapsed developer drawer.

8. **How do you measure latency, crashes, and undo rate without uploading drawings?**  
   Via a **dual-mode telemetry contract** ([`OPERATIONS_AND_RISKS.md`](OPERATIONS_AND_RISKS.md)): default-off, opt-in anonymous operational counters (GPU tier, latency bucket, error code, undo/abstain boolean — strictly zero geometry, text, or filenames), plus a 1-click redacted diagnostic bundle and optional on-prem OTLP collector for enterprises.

9. **Why would zero-egress enterprises ever pay if the local core is `$0`?**  
   Teams do **not** pay for cloud inference that violates their privacy policy. Phase-3 monetization targets an **Air-Gapped / Self-Hosted Enterprise SKU**: single-bundle deployment, internal weight mirror, licensed commercial `.dwg` adapter, SSO, immutable audit trails, and support SLAs.

10. **What exact evidence kills or pivots this project?**  
    - **UXR stop gate:** `< 60%` unassisted `< 2 min` completion on users' own `.dwg` files **or** Week-2 repeat use `< 25%` → halt expansion and pivot workflow.
    - **ML pivot gate:** `redline` precision `< 95%`, false-abstention `> 5%`, or `drafting_multi < 65%` after `Qwen3-4B` escalation → scope v1 strictly to deterministic editing + `redline`-scoped AI.
    - **Ecosystem gate:** Commercial `.dwg` licensing unviable → pivot to `.DXF`-first core.
