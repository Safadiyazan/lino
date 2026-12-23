# Lino

> Zero-install, browser-local AEC review, drafting & agentic 2D CAD.  
> **Drop a DWG. Comment, edit, or run a local AI model. Export in seconds.**

Live UI concept mock (GitHub Pages): **`https://safadiyazan.github.io/lino/`**

## Architecture Highlights
- **Precision Minimalism UI** — Light (**Drafting Paper**) & Dark (**Studio Slate**) themes, **Redline / Edit / Agent** modes, clickable review pins, live `.SVG` & print-ready commented `.PDF` export.
- **Canonical Small-LLM DSL (`schema/lino-dsl.v1.json`)** — Single source of truth for **2 active v1 packs** (`drafting`: 9 tools, `redline`: 5 tools), safe `abstain`, and **2 stubbed Phase-2 Autodesk Forma packs** (`site_massing`, `forma_analysis`).
- **100% Local Browser AI Seam (`src/engine/`, `src/services/aiClient.ts`)** — Zero-token Level-0 router, sanitized `<SCENE_DATA>` digest (measured P99 = `344` tokens, ceiling `< 600`), fail-closed pre-flight validator, deterministic 2D CAD engine with miter-clamped offsets, and optional **WebLLM (`Qwen3-1.7B` / `Qwen3-4B`, Apache 2.0)** adapter with max-1 self-correction.
- **Complete ML Workbench (`ml/`)** — Stdlib-only Python dataset generator (1,800 train / 250 val / 150 committed `golden_eval.jsonl` with 2 held-out OOD templates), execution-verified eval harness, optional `MoonshotAI/Kimi-K2.5` offline teacher paraphraser, Unsloth/TRL QLoRA configs, MLC WebLLM + GGUF export scripts, and 1-click Colab notebook.

See [`docs/LLM_ARCHITECTURE.md`](docs/LLM_ARCHITECTURE.md) for full trade-offs, threat model, and measured zero-leakage baseline metrics (`level0_keyword`: **24.7%**, `level1_rule_router`: **34.7%** exec match, P99 = `344` tokens), and [`docs/TODO.md`](docs/TODO.md) for Phase 1/2 roadmap items.

## Local Development & Verification

```bash
# Web App & TypeScript Engine
npm install
npm run typecheck
npm run build
node --test tests/cadEngine.test.ts

# ML Workbench (Python 3.12 stdlib only — zero pip install needed)
cd ml
make data      # Reproducible train/val splits (gitignored) + golden_eval.jsonl
make eval      # Benchmark Level-0 vs Level-1 baselines
make test      # Run unittest / pytest suite
make dry-run   # Validate QLoRA trainer, WebLLM/GGUF exporter, and Kimi-K2.5 script
```

## GitHub Actions
- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) — Typecheck, Vite build, Node engine/parity tests, Python ML tests, and dry-run smoke checks (SHA-256 repo safe).
- [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) — GitHub Pages deploy on push to `main`.