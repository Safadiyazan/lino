# Lino — Evaluation & Science Charter

## 1. Evaluation Standard & Zero-Leakage Splits

Every model and baseline is scored identically on the committed **`ml/data/golden_eval.jsonl` (`n=150`)** using **execution-verified equivalence**: both predicted and expected batches run through the deterministic CAD kernel, and canonicalized resulting states must match exactly.

- **Primary symmetric metric:** `verified_exec_success / total_eligible_prompts` (abstentions, timeouts, blocked injections, and rollbacks count identically across all arms).
- **Split integrity (`assert_zero_leakage()`):** `0%` `scene_id` overlap and `0%` exact-prompt overlap across `train` (`1,800`), `val` (`250`), and `golden_eval` (`150`), with 2 held-out OOD templates (`utility_corridor`, `office_floorplan`).

---

## 2. Measured Model Ladder (`golden_eval.jsonl`, `n=150`)

| Model / Tier | Exec Match % (95% CI) | Schema Valid % | Abstain P / R / F1 | Rollback / Repair | P95 Latency | Status |
| :--- | :---: | :---: | :---: | :---: | ---: | :--- |
| **`level0_keyword`** | `24.7% [18.5, 32.1]` | `100.0%` | `0.252 / 1.000 / 0.402` | `0.0% / 0.0%` | `0.04 ms` | Measured (CPU) |
| **`level1-deterministic`** | `34.7% [27.5, 42.6]` | `100.0%` | `0.274 / 1.000 / 0.430` | `0.0% / 0.0%` | `0.0 ms` | Measured (CPU) |
| **`qwen3-1.7b-qlora-run1`** (1 ep.) | **`76.0% [68.6, 82.1]`** | **`100.0%`** | **`0.673 / 1.000 / 0.804`** | **`0.0% / 5.3%`** | **`1,767 ms`** | Measured (T4) |
| `qwen3-1.7b-qlora-run2` (3 ep.) | *Target `>= 80.0%`* | *`>= 95.0%`* | *`R >= 0.95`* | *Low* | *`<= 4.5 s`* | **Next** |
| `qwen3-4b-qlora` | *Target `>= 86.0%`* | *`>= 97.0%`* | *`R >= 0.95`* | *Low* | *`<= 6.5 s`* | Contingency |

### Run 1 Slice & Generalization Breakdown (`qwen3-1.7b-qlora-run1`)

- **Slices:** `adversarial_abstain` **`100.0%`** (`n=23`), `forma_todo_abstain` **`100.0%`** (`n=14`), `redline_workflow` **`94.3%`** (`n=35`), `drafting_single` **`63.6%`** (`n=55`), `drafting_multi` **`39.1%`** (`n=23`).
- **Template Group:** **`ood = 81.2%`** (`n=48`) vs. **`seen = 73.5%`** (`n=102`).
- **Failure Taxonomy:** `level1` (`98` misses: `47` phrasing, `28` missing rule, `23` multi-step) → Run 1 (`36` misses: `18` `arg_or_exec_mismatch`, `18` `false_abstention`).

---

## 3. Pre-Registered Run 2 & Phase-2 Protocol

1. **Run 2 (`Qwen3-1.7B`, 3 epochs + upsampled `drafting_multi`/`drafting_single`):** Clear **`>= 80.0%`** aggregate and **`>= 65.0%`** on every active slice. If `drafting_multi` stays `< 65%`, run `Qwen3-4B` (`qwen3_4b_qlora.yaml`).
2. **Confidence calibration:** Do not hardcode `τ = 0.65` on uncalibrated verbal confidence. Fit temperature/isotonic/Platt scaling on `val.jsonl` and report ECE before browser rollout.
3. **Power note for `Lino-S` wire ablation:** At `n=150`, paired non-inferiority (`-2.0 pp`) is underpowered (`95% CI ≈ ±5.1 pp`). Expand to `n >= 400–600` before testing `Lino-S` as a wire format; run **Gate 0** (Qwen3 BPE tokenizer check, abort if `< 20%` P90 token savings) before any GPU training.
4. **Live pilot design:** Use project/org-level matched cohorts, near-dup prompt deduplication, temporal splits, and Week-1 vs. Week-2+ retention checks to separate novelty effects from durable lift.
