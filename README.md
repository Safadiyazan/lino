# Lino

> **Lino turns any browser tab into a zero-install, local-first 2D CAD review and lightweight drafting workspace — letting non-CAD AEC stakeholders drop a `.dwg`, run plain-English markups and edits, and export print-ready sheets with zero raw file uploads.**

Live demo: **`https://safadiyazan.github.io/lino/`** · License: **`Apache-2.0`** *(see GPL-3.0 note for bundled `.dwg` WASM in [`docs/SECURITY_AND_PRIVACY.md`](docs/SECURITY_AND_PRIVACY.md))*

## Canonical Status & Run 1 Benchmark

- **Instant Core (zero AI download):** **`343.27 kB` raw / `102.07 kB` gzip** UI shell + lazy **`7.88 MB` raw / `2.03 MB` gzip** binary `.dwg` WASM decoder *(currently duplicated in `dist/wasm/`; tracked P1)* + deterministic Level-0/L1 commands.
- **Opt-In Local AI (`Qwen3-1.7B` / `4B`, `Apache-2.0`):** Run 1 fine-tuned **`Qwen3-1.7B` for `3` epochs (`297` steps)** on a Tesla T4 (`1,056.11 MiB` GGUF exported; MLC WebGPU build pending Python `3.11`/`3.12` conversion).
- **Measured on `ml/data/golden_eval.jsonl` (`n=150`, synthetic `5–8`-entity scenes, `0%` leakage):**
  - `level0_keyword`: **`24.7% [18.5, 32.1]`** (`P50=0.02 ms` CPU)
  - `level1_rule_router`: **`34.7% [27.5, 42.6]`** (`P50=0.06 ms`, `P99=2.19 ms` CPU)
  - **`qwen3-1.7b-qlora-run1`**: **`76.0% [68.6, 82.1]`** exec match, **`100.0%`** schema valid, **`1.000`** abstention recall, `1,767 ms` P95 **on T4 CUDA** *(laptop WebGPU est. `~4.96 s`)* — `drafting_multi = 39.1%`, silent wrong-geometry = `12.0%` (`18/150`).
- **Open P0 blockers before external pilots:** Exporter XSS hardening, fail-closed confirmation default, mid-loop `250`-entity cap + Python parity, Worker auth/rate-limit/timing fixes, GPL-3.0 decoder adapter ADR, CSP, and WCAG 2.1 AA remediation. Full list: [`docs/TODO.md`](docs/TODO.md).

## Documentation Packet

Start with **[`docs/README.md`](docs/README.md)** for the full L7 `/xfn` index:
- **Strategy & Product:** [`PROPOSAL.md`](docs/PROPOSAL.md) · [`PRFAQ.md`](docs/PRFAQ.md) · [`MARKET_AND_SEGMENTS.md`](docs/MARKET_AND_SEGMENTS.md) · [`COMPETITORS_AND_POSITIONING.md`](docs/COMPETITORS_AND_POSITIONING.md) · [`BRAND_AND_GTM.md`](docs/BRAND_AND_GTM.md) · [`PRD_AND_FEASIBILITY.md`](docs/PRD_AND_FEASIBILITY.md)
- **Engineering, UX & Operations:** [`UX_AND_ACCESSIBILITY.md`](docs/UX_AND_ACCESSIBILITY.md) · [`SYSTEM_DESIGN.md`](docs/SYSTEM_DESIGN.md) · [`SECURITY_AND_PRIVACY.md`](docs/SECURITY_AND_PRIVACY.md) · [`EVALUATION_AND_SCIENCE.md`](docs/EVALUATION_AND_SCIENCE.md) · [`OPERATIONS_AND_RISKS.md`](docs/OPERATIONS_AND_RISKS.md)
- **Specs & Reports:** [`LINO_DSL_SPEC.md`](docs/LINO_DSL_SPEC.md) · [`ADK_PLAN.md`](docs/ADK_PLAN.md) · [`LLM_ARCHITECTURE.md`](docs/LLM_ARCHITECTURE.md) · [`ADK_COLAB_AND_CLOUDFLARE.md`](docs/ADK_COLAB_AND_CLOUDFLARE.md) · [`TODO.md`](docs/TODO.md) · [`ml/reports/qwen3_1_7b_colab_run1.md`](ml/reports/qwen3_1_7b_colab_run1.md)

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
make test         # Run unittest suite
```

## CI & Deployment

- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) — Typechecks (app + Worker stub), Vite build, Node engine/ADK/Worker tests, accessibility smoke check, Python ML/ADK tests, golden eval abstention gate, and dry-run pipeline checks.
- [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) — Static deployment on push to `main` *(gating deploy on CI tests is tracked P0 in [`docs/TODO.md`](docs/TODO.md))*.