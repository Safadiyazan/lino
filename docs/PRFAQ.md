# Lino — Press Release & Frequently Asked Questions (`PR/FAQ`)

## Press Release

**Lino brings zero-install, local-first 2D CAD review and lightweight drafting to any browser tab.**

Non-CAD AEC stakeholders — project managers, design reviewers, and owners *(bounded planning assumption: `~70–80%` of project collaborators)* — routinely mark up static PDF screenshots and email revision notes because they lack heavy desktop CAD seats. Each cycle loses coordinate precision and adds `~15–25 min` of coordination overhead and `~10–20%` rework *(bounded planning assumptions pending UXR)*.

With Lino, a reviewer drops a `.dwg` or `.dxf` directly into a browser tab, pins numbered comments at world coordinates, runs plain-English layer/offset/redline edits, and exports a commented `.PDF` or vector `.SVG` in under 2 minutes. No software install, no seat license, and **zero raw drawing bytes leave the device**.

Under the hood, Lino compiles plain-English requests via local `Qwen3-1.7B/4B` weights into `Lino-IR v1.0.0` — a non-Turing-complete command format executed by a deterministic 2D kernel with fail-closed validation and 1-click Undo.

---

## Customer FAQs

1. **Do I need to install desktop software or upload confidential `.dwg` files?**  
   No. Binary `.dwg` decoding runs locally via WebAssembly, and optional AI inference runs locally via WebGPU or local Ollama (`localhost:11434`). Default mode uploads **0 bytes**.

2. **How large is the download?**  
   Two tiers: the **Instant Core** UI shell is `341 kB` raw (`102 kB` gzip) plus a lazy `7.88 MB` `.dwg` WASM decoder (`2.06 MB` gzip) and works with zero AI download. **Opt-in local AI** adds a one-time cached `~1.06 GB` (`Q4_K_M` GGUF) or `~1.1–2.4 GB` WebLLM weight download.

3. **Do reviewers need to learn a new command syntax?**  
   No. The default UI accepts plain English and direct clicks. A compact S-expression receipt (`Lino-S`) is optional and hidden behind an `"Inspect plan"` disclosure; raw JSON lives inside the collapsed `ADK / Dev` drawer.

4. **What happens if the AI proposes a destructive or wrong edit?**  
   Destructive commands (`delete_entities`, `delete_pins`), exports (`prepare_export`), and low-confidence plans pause for inline **Approve / Cancel**. Invalid geometry rolls back atomically, and every applied turn has 1-click **Undo**.

5. **What does Lino export today?**  
   Commented print-ready `.PDF` reports and vector `.SVG` ship today. ASCII `.DXF` export is queued next in Phase 1; native binary `.dwg` write-back is an explicit v1 non-goal.

---

## Internal Stakeholder FAQs

6. **Why not call a large cloud model directly?**  
   Municipal, utility, and defense drawings often forbid cloud egress. Cloud APIs also add recurring per-call COGS and API-key friction. Local `Qwen3-1.7B` Run 1 already hit **`76.0% [68.6, 82.1]`** execution-verified match (`100.0%` schema validity, `100.0%` abstention recall, `1,767 ms` T4 P95) at **`$0.00/call`**.

7. **Why not let the model generate arbitrary scripts or SVG?**  
   Turing-complete scripts lack static halting guarantees and inflate the security surface. Direct SVG generation destroys semantic layers, OSNAP, and DXF export while multiplying output tokens `10–100×`.

8. **Why is `Qwen3-1.7B` not yet the default browser runtime?**  
   Run 1 (`epoch = 1.0`) scored **`76.0%`** aggregate — **`4.0 pp` below** the **`>= 80.0%`** release gate — with `drafting_multi` at `39.1%` (`redline_workflow` already cleared **`94.3%`**). Default stays `Auto (Local L0)` until Run 2 (`3` epochs + upsampled `drafting_multi`, or `Qwen3-4B`) passes every slice gate (`>= 65.0%`).

9. **What if a corporate laptop has no WebGPU?**  
   The Instant Core (`.DWG`/`.DXF` import, direct editing, redline pins, `.PDF`/`.SVG` export, and zero-token Level-0 commands) remains 100% functional without a GPU.

10. **What kills or pivots this bet?**  
    - *ML pivot gate:* `< 65.0%` exec match after Run 2 / `4B` → keep v1 deterministic + `redline`-scoped AI.
    - *Product kill gate:* `< 50%` pilot completion under `2 min` or `> 30%` opt-in weight-download drop-off → keep WebGPU AI opt-in for workstations.
