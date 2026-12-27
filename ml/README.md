# Lino ML Workbench — Small Browser-Local AEC Drawing Models

This directory contains the reproducible **CPU workbench** (Python 3.12 stdlib only) and **GPU QLoRA pipeline** to train tiny Apache-2.0 models (**Qwen3-1.7B** primary ~1.1 GB `q4f16_1` WebGPU, **Qwen3-4B** ~2.4 GB high-accuracy) that compile natural-language AEC goals into strict `schema/lino-dsl.v1.json` commands with **zero external APIs**.

## Why Tiny Local Student (`Qwen3`) + Zero-API Default?
- Large MoE frontier models are impossible to run inside a browser tab and introduce API-key, cost, and privacy drag.
- Lino standardizes **100% on `Qwen3-1.7B` / `Qwen3-4B`** (Apache 2.0, browser WebGPU / local Ollama) behind a zero-token **Level-0 deterministic router**, keeping `scripts/enrich_with_teacher.py` and `lino_adk/distill.py` as an **optional, model-agnostic offline paraphraser** (`TEACHER_API_KEY`, skipped by default).

## Quickstart (CPU-Only, Zero Pip Install)

```bash
cd ml
make data      # Generate 1,800 train / 250 val (gitignored) + 150 golden_eval.jsonl (committed)
make eval      # Run Level-0 keyword vs Level-1 rule router on golden_eval.jsonl
make test      # Run unittest suite (works with both unittest and pytest)
make dry-run   # Validate train_qlora.py, export_webllm_and_gguf.py, and teacher script
```

## Directory Layout
- `lino_ml/schema.py` — Canonical loader for `../schema/lino-dsl.v1.json`, sanitizer, digest builder, validator
- `lino_ml/engine.py` — Deterministic 2D CAD engine mirroring `src/engine/cadEngine.ts`
- `lino_ml/scenes.py` — 6 procedural AEC scene templates (2 held out strictly for `golden_eval`)
- `lino_ml/dataset_gen.py` — Execution-verified synthetic dataset generator (enforces `< 600` prompt tokens)
- `lino_ml/baselines.py` — Level-0 floor, Level-1 deterministic router, and OpenAI-compatible HTTP predictor
- `lino_ml/eval_harness.py` — Execution-verified leaderboard, abstention P/R/F1, slice table, failure taxonomy
- `scripts/enrich_with_teacher.py` — Optional Kimi-K2.5 paraphraser with rejection sampling
- `training/` — Unsloth + TRL QLoRA configs (`qwen3_1_7b_qlora.yaml`, `qwen3_4b_qlora.yaml`), trainer & WebLLM/GGUF exporter
- `notebooks/train_lino_qwen3.ipynb` — 1-click Colab / Kaggle GPU notebook
- `data/golden_eval.jsonl` — Committed 150-case golden eval suite (disjoint scenes + OOD templates)
- `reports/baseline_eval_report.md` — Measured Level-0 & Level-1 benchmark report

## Active vs. Stubbed Packs
- **Active v1:** `drafting` (9 tools), `redline` (5 tools), `abstain`
- **Stubbed Phase-2 Analysis TODOs:** `site_massing`, `forma_analysis` (validated to fail closed unless emitted as `pack: "abstain"`)

## ADK Package (`lino_adk/`) & Studio Notebook
- `lino_adk/` (Python 3.12 stdlib only) wraps `lino_ml/` with `config`, `skills`, `guardrails`, `router`, `agents`, `distill` (Kimi-K2.5 teacher -> Qwen3 student with 0% eval overlap), `eval_trajectories`, and `colab_utils`.
- Turnkey notebook: `notebooks/lino_adk_kimi_qwen_studio.ipynb` (see `../docs/ADK_PLAN.md` and `../docs/ADK_COLAB_AND_CLOUDFLARE.md`).
- Run `make adk-eval` or `make adk-dry-run` inside `ml/`.
