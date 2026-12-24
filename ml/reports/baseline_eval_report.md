# Lino CAD LLM — Baseline Evaluation Report

- **Eval Set:** `ml/data/golden_eval.jsonl` (`n=150`, disjoint scenes=75)
- **Dataset Prompt Token Budget (ChatML target input):** P50=`327` / P90=`334` / P99=`344` (ceiling `< 600`)
- **Templates Included:** arterial_intersection, commercial_site, highway_corridor, office_floorplan, residential_subdivision, utility_corridor

## Overall Leaderboard (with 95% Wilson CI & Uncalibrated ECE)

| Predictor | Schema Valid % (95% CI) | Pack Acc % | **Exec Match % (95% CI)** | Abstain P / R / F1 | ECE | Latency P50/P99 ms | Comp Tok P50/P90 |
| :--- | :---: | ---: | :---: | :---: | ---: | :---: | :---: |
| `level0_keyword` | 100.0% [97.5,100.0] | 26.7% | **24.7% [18.5,32.1]** | 0.252 / 1.0 / 0.402 | 0.6923 | 0.02 / 0.17 | 44 / 44 |
| `level1_rule_router` | 100.0% [97.5,100.0] | 34.7% | **34.7% [27.5,42.6]** | 0.274 / 1.0 / 0.43 | 0.6033 | 0.05 / 1.61 | 52 / 54 |

## Seen vs. Held-Out OOD Template Split

| Template Group | n | `level0_keyword` | `level1_rule_router` |
| :--- | ---: | ---: | ---: |
| `seen` | 102 | 23.5% (24/102) | 33.3% (34/102) |
| `ood` | 48 | 27.1% (13/48) | 37.5% (18/48) |

## Per-Slice Execution Match Breakdown

| Slice | n | `level0_keyword` | `level1_rule_router` |
| :--- | ---: | ---: | ---: |
| `adversarial_abstain` | 23 | 100.0% (23/23) | 100.0% (23/23) |
| `drafting_multi` | 23 | 0.0% (0/23) | 0.0% (0/23) |
| `drafting_single` | 55 | 0.0% (0/55) | 14.5% (8/55) |
| `forma_todo_abstain` | 14 | 100.0% (14/14) | 100.0% (14/14) |
| `redline_workflow` | 35 | 0.0% (0/35) | 20.0% (7/35) |

## Failure Taxonomy (with `false_abstention` Root-Cause Sub-Buckets)

- **`level0_keyword`**: `{"arg_or_geometry_mismatch": 3, "fa_missing_rule_tool": 28, "fa_multi_step": 23, "fa_phrasing_variant": 59}`
- **`level1_rule_router`**: `{"fa_missing_rule_tool": 28, "fa_multi_step": 23, "fa_phrasing_variant": 47}`

> **Note:** Fine-tuned `Qwen3-1.7B` and `Qwen3-4B` checkpoints are not evaluated here yet because this build VM is CPU-only. Run `ml/notebooks/train_lino_qwen3.ipynb` on Colab/Kaggle GPU and evaluate via `--openai-endpoint` and `--ablate`.
