# Lino

> **Lino turns any browser tab into a zero-install, local-first 2D CAD review and lightweight drafting workspace — letting non-CAD AEC stakeholders drop a `.dwg`, run plain-English markups and edits in under 2 minutes, and export print-ready deliverables with zero cloud file uploads.**

Live web app: **`https://safadiyazan.github.io/lino/`**

## Strategic Positioning (`X-Y-Z` Statement)

- **X (Acute Pain Replaced):** Eliminate the `~15–25 min`/cycle static-PDF screenshot markup workaround and `~10–20%` coordinate-loss rework *(bounded planning assumptions pending UXR)* for non-CAD-seat AEC reviewers, project managers, and owners *(bounded planning assumption: `~70–80%` of project collaborators lacking desktop CAD seats)*.
- **Y (Measurable Target & Guardrails):** Cut routine review/edit turnaround to **`< 2 min`** and raise execution-verified command match from **`34.7% [27.5, 42.6]`** (`level1_rule_router` measured today on `ml/data/golden_eval.jsonl`, `n=150`) to **`>= 80.0%`** *(target awaiting pending hosted-GPU `Qwen3` QLoRA run; **`>= 65.0%`** per active slice)*, with **`0.0%`** invalid mutations, **`< 5.0%`** undo/revert rate, **`<= 4.5 s`** WebGPU P95 goal, and **`$0.00/call`** local inference.
- **Z (Technical Mechanism):** Compile plain-English intent via browser-local **`Qwen3-1.7B/4B`** (Apache 2.0, zero external API keys required) into **`Lino-IR v1.0.0`** — a non-Turing-complete, deterministic 2D command language decoupled from viewport rendering, paired with lossless S-expression (`Lino-S`) plan receipts. See [`docs/LINO_DSL_SPEC.md`](docs/LINO_DSL_SPEC.md).

## Two-Tier Footprint & v1 Scope

- **Instant Core (works on any laptop, zero AI download):** `341.13 kB` raw / `101.93 kB` gzip UI shell + lazy `7.88 MB` raw (`2.06 MB` gzip) binary `.dwg` WASM decoder + zero-weight deterministic Level-0 commands.
- **Opt-In Local WebGPU AI (one-time cached):** `~1.1 GB` (`Qwen3-1.7B-q4f16_1`) or `~2.4 GB` (`Qwen3-4B-q4f16_1`) weights loaded lazily on WebGPU-capable laptops.

**v1 Scope & Explicit Non-Goals:**
- *Ships today:* Binary `.DWG` & ASCII `.DXF` import into sheets, layer manager, OSNAP/grip drafting, marquee multi-select, Redline review pins, commented `.PDF` & vector `.SVG` export, `AgentRail` with `Auto (Local)` + collapsed `ADK / Dev` drawer, and inline HITL approval + 1-click Undo.
- *Explicit non-goals in v1:* (1) No Turing-complete user/agent scripting (preserves halting guarantees and static verification); (2) No WebGL2 / `> 5,000`-entity mega-sheet drafting or 3D BIM/IFC in v1 (SVG today; `Canvas2D + R-Tree` -> `WebGL2` are staged Two-Way Doors); (3) No mandatory cloud storage or hosted inference (zero raw `.dwg` egress); (4) No native binary `.dwg` write-back (ASCII `.DXF` export queued next).

## Architecture Highlights & Docs

- [`docs/PROPOSAL.md`](docs/PROPOSAL.md) — **Executive & System Architecture Proposal** (one-liner, `X-Y-Z` positioning, system diagram, measured Run 1 `76.0%` results, goals/non-goals, trade-offs, release gates).
- [`docs/README.md`](docs/README.md) — Full documentation index across `docs/`, `schema/`, `src/`, `ml/`, `cloudflare/`, and `tests/`.
- [`docs/LINO_DSL_SPEC.md`](docs/LINO_DSL_SPEC.md) — **Formal Agentic Drawing Language Design Doc** (`Lino-IR v1.0.0` frozen wire contract, `Lino-S` lossless S-expression RFC, hardening backlog, resource/renderer physics, Phase-2 ablation protocol, security DFD, and 3-tier stakeholder UX).
- [`docs/ADK_PLAN.md`](docs/ADK_PLAN.md) — Browser + Python stdlib ADK architecture (`Perceive -> Plan -> Act -> Observe`, circuit-breaker routing, 4-layer guardrails, atomic rollback, `schema/lino-trace.v1.json`, `Qwen3`-only ADR).
- [`ml/reports/qwen3_1_7b_colab_run1.md`](ml/reports/qwen3_1_7b_colab_run1.md) — **Run 1 Training & Benchmark Report** (`76.0% [68.6, 82.1]` exec match vs. `34.7%` baseline, `100.0%` schema validity, `1,767 ms` T4 P95, `1,056.11 MB` GGUF).
- [`docs/ADK_COLAB_AND_CLOUDFLARE.md`](docs/ADK_COLAB_AND_CLOUDFLARE.md) — Hosted GPU notebook workflow and deferred stateless edge gateway stub (`cloudflare/`).
- [`docs/LLM_ARCHITECTURE.md`](docs/LLM_ARCHITECTURE.md) — Small-LLM modeling workbench, zero-leakage baselines (`level0_keyword`: **24.7%**, `level1_rule_router`: **34.7%**, prompt P99 = `344 < 600` tokens), and QLoRA/WebLLM export design.
- [`docs/TODO.md`](docs/TODO.md) — Phase 1/2 roadmap and `v1.0.1` / `v1.1` language hardening checklist.

## Local Development & Verification

```bash
# Web App, ADK, Worker Stub & TypeScript Engine
npm install
npm run typecheck
npx tsc --noEmit -p cloudflare/tsconfig.json
npm run build
node --test tests/cadEngine.test.ts tests/adk.test.ts

# ML Workbench & Python ADK (Python 3.12 stdlib only — zero pip install needed)
cd ml
make data         # Reproducible train/val splits (gitignored) + golden_eval.jsonl
make eval         # Benchmark Level-0 vs Level-1 baselines
make adk-eval     # Trajectory evaluation over golden_eval.jsonl (n=150)
make adk-dry-run  # Verify complete hosted-GPU ADK pipeline offline
make test         # Run unittest / pytest suite
```

## CI & Deployment

- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) — Typechecks (app + Worker stub), Vite production build, Node engine/ADK/Worker tests, accessibility smoke check, Python ML/ADK tests, golden eval gates, and dry-run pipeline checks.
- [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) — Static deployment on push to `main`.