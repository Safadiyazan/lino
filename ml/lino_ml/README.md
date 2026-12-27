# Core ML Workbench (`ml/lino_ml/`)

Python 3.12 **stdlib-only** deterministic engine, synthetic dataset generator, baselines, and evaluation harness mirroring [`src/engine/`](../../src/engine/README.md).

| Module | Responsibility |
| :--- | :--- |
| `schema.py` | Python mirror of [`schema/lino-dsl.v1.json`](../../schema/lino-dsl.v1.json), `validate_command_batch()`, `build_scene_digest()`, and `< 600`-token prompt builders. |
| `engine.py` | Pure deterministic 2D CAD execution kernel and `canonicalize_execution_result()` for exact execution-verified grading. |
| `dataset_gen.py` | Generates reproducible disjoint splits (`1,800` train / `250` val / `150` `golden_eval.jsonl` with 2 held-out OOD templates) and enforces `0%` scene/prompt overlap. |
| `baselines.py` | `level0_keyword` (`24.7%`), `level1_rule_router` (`34.7%`), and generic `OpenAICompatPredictor`. |
| `eval_harness.py` | Wilson 95% CIs, ECE calculation, latency quantiles, and seen vs. OOD slice reporting. |
