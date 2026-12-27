# Lino — Evaluation & Science Charter

## 1. Zero-Leakage Evaluation Standard Measures Verified State Equivalence

Every baseline and model is scored identically on the committed **`ml/data/golden_eval.jsonl` (`n=150`)** using **execution-verified equivalence**: both predicted and expected batches run through the deterministic CAD kernel, and canonicalized resulting states must match exactly.

- **Primary symmetric metric:** `verified_exec_success / total_eligible_prompts` (abstentions, timeouts, blocked injections, and rollbacks count identically in denominator across all arms).
- **Split integrity:** `assert_zero_leakage()` (`dataset_gen.py:440-453`) checks exact prompts only; split inspection confirms **`0%` `scene_id` overlap** and **`0%` exact-prompt overlap** across `train` (`1,800` rows, `600` scenes), `val` (`250` rows, `100` scenes), and `golden_eval` (`150` rows, `75` scenes), with 2 held-out OOD templates (`utility_corridor`, `office_floorplan`).
- **Scope caveat (disclosed):** `golden_eval.jsonl` covers **synthetic `5–8`-entity scenes with explicit coordinates**. Scores do **not** establish generalization to real `500–15,000`-entity `.dwg` sheets or ambiguous natural-language references until real-`.dwg` eval suites ship in P1.

---

## 2. Run 1 Actually Trained 3 Epochs (`297` Steps), Not 1 Epoch

Earlier notes misread `epoch = 1.0` because the notebook's lexicographical `sorted()` picked `checkpoint-99` ahead of `checkpoint-297`. Both `ml/training/configs/qwen3_1_7b_qlora.yaml:23` (`epochs: 3`, `warmup_steps = 17`) and the cosine LR value at step `90` (`1.69e-4`) confirm **`3` full epochs (`297` optimizer steps)** were executed; `merged_hf` holds the final epoch-3 weights (details in [`../ml/reports/qwen3_1_7b_colab_run1.md`](../ml/reports/qwen3_1_7b_colab_run1.md)).

### Measured Model Ladder (`golden_eval.jsonl`, `n=150`)

| Model / Tier | Exec Match % (95% CI) | Schema Valid % | Abstain P / R / F1 | Rollback / Repair | P50 / P95 / P99 Latency | Status |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **`level0_keyword`** | `24.7% [18.5, 32.1]` | `100.0%` | `0.252 / 1.000 / 0.402` | `0.0% / 0.0%` | `0.02 / — / 0.04–0.17 ms` | Measured (CPU) |
| **`level1_rule_router`** | `34.7% [27.5, 42.6]` | `100.0%` | `0.274 / 1.000 / 0.430` | `0.0% / 0.0%` | `0.06 / — / 2.19 ms` | Measured (CPU) |
| **`qwen3-1.7b-qlora-run1`** (3 ep., `297` steps) | **`76.0% [68.6, 82.1]`** | **`100.0%`** | **`0.673 / 1.000 / 0.804`** | **`0.0% / 5.3%`** | **`970 / 1,767 / 2,625 ms`** | Measured (**T4 CUDA**, not WebGPU) |
| `qwen3-1.7b-qlora-run2` (targeted) | *Target `>= 80.0%`* | *`>= 95.0%`* | *`R >= 0.95`* | *`< 5%`* | *`<= 4.5 s` laptop WebGPU* | **Next** |
| `qwen3-4b-qlora` | *Target `>= 86.0%`* | *`>= 97.0%`* | *`R >= 0.95`* | *`< 5%`* | *`<= 6.5 s` laptop WebGPU* | Contingency |

### Run 1 Slice & Failure Diagnostics

- **Slices (`n=150`):** `adversarial_abstain` **`100.0%`** (`n=23`), `forma_todo_abstain` **`100.0%`** (`n=14`), `redline_workflow` **`94.3%`** (`n=35`), `drafting_single` **`63.6%`** (`n=55`), `drafting_multi` **`39.1%`** (`n=23`).
- **Template group:** `ood = 81.2%` (`n=48`) vs. `seen = 73.5%` (`n=102`) — high OOD parity reflects synthetic template regularity, not real-world `.dwg` robustness.
- **Safety-critical error breakdown (`36` misses out of `150`):**
  - **`18` `arg_or_exec_mismatch` (`12.0%` silent wrong-geometry rate)** — schema-valid commands executing wrong coordinates, layer targets, or offsets without tripping rollback.
  - **`18` `false_abstention` (`12.0%`)** — overly conservative refusals on valid drafting prompts.
  - Contrast with `level1_rule_router` (`98` misses: `47` phrasing, `28` missing rule, `23` multi-step).
- **Token lengths (`golden_eval.jsonl`):** Prompt **`P50=327` / `P90=334` / `P99=344` / `max=345`** (`< 600` ceiling). Ground-truth minified JSON completions: `P50=54` / `P90=74` / `P95=85` / `P99=87` (`drafting_multi` `n=23`: `85 / 87 / 87`).

---

## 3. Pre-Run-2 Diagnostics Must Precede Any Hyperparameter Sweep

Do **not** blindly re-run 3 epochs expecting lift — Run 1 already trained 3 epochs. Execute these four diagnostics first:

1. **Audit all `36` Run 1 misses:** Categorize the `18` `arg_or_exec_mismatch` rows (coordinate copy error vs. wrong selector vs. wrong layer) and `18` `false_abstention` rows (ambiguous prompt vs. conservative bias).
2. **Measure zero-shot `Qwen3-1.7B` base:** Establish true fine-tuning delta over base weights on `golden_eval.jsonl`.
3. **Run `--ablate no_digest_pins`:** Quantify whether pin context helps or distracts `drafting_single`/`drafting_multi`.
4. **Fit calibration (`τ`) + ECE on `val.jsonl`:** Replace hardcoded `τ = 0.65` with Platt/temperature scaling and report Expected Calibration Error (ECE) before browser rollout.

### Run 2 Levers (Only After Diagnostics)

- **Data mix:** Upsample `drafting_multi` (currently `295/1,800 = 16.4%`) and `drafting_single` arg-copy cases; add real-`.dwg`-derived anonymized fixtures (`50–500` entities) using **`scene_id` + MinHash near-duplicate filtering** and temporal train/eval splits.
- **Capacity:** Test `r=32` (`alpha=64`) on `Qwen3-1.7B`; if `drafting_multi` stays `< 65.0%` or silent wrong-geometry stays `> 5.0%`, promote **`Qwen3-4B`** (`qwen3_4b_qlora.yaml`).
- **CI enforcement:** Add `--min-slice-exec 0.65` and ECE reporting to `ml/lino_adk/eval_trajectories.py` (neither flag exists today).

---

## 4. Powered Protocols Prevent False Conclusions on `Lino-S` and Pilots

| Study | Current Power Problem | Required Design |
| :--- | :--- | :--- |
| **`Lino-S` wire ablation (Phase 2)** | At `n=150`, paired non-inferiority (`Δ >= -2.0 pp`) is underpowered (`95% CI ≈ ±5.06 pp` assuming `d = 0.10` discordance rate). | **Gate 0 first:** run Qwen3 BPE tokenizer check across `golden_eval.jsonl` + `5–20`-op stress slice; abort if `< 20%` P90 token savings. Only if passed, expand eval to **`n >= 400–600`** for a `2×2` ablation (`json` vs. `Lino-S` × `1.7B` vs. `4B`). |
| **Live customer pilot** | Naive per-prompt randomization leaks across teammates and misses novelty decay. | **Cluster-randomized by project/org** with matched controls, pre-computed ICC adjustment, placebo review week, SRM check (`p > 0.001`), Week-1 vs. Week-2+ retention split, and full **`P10 / P50 / P90`** task-time reporting. |
| **Human-in-the-loop ceiling** | Zero human agreement score measured yet. | Benchmark `2` licensed reviewers on `50` blind real-`.dwg` prompts to establish practical ceiling before chasing marginal `+1–2 pp` model gains. |
