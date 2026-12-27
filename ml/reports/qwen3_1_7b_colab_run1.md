# Lino `Qwen3-1.7B` QLoRA — Hosted GPU Run 1 Report (`/tl` + `/sci`)

| Attribute | Value |
| :--- | :--- |
| **Date** | `2026-12-27` |
| **Model** | `Qwen/Qwen3-1.7B` (Apache-2.0, QLoRA 4-bit `nf4`, `r=16`, `alpha=32`) |
| **Wire Contract** | [`schema/lino-dsl.v1.json`](../../schema/lino-dsl.v1.json) (`Lino-IR v1.0.0`, frozen JSON) |
| **Training Duration** | **3 full epochs (`297` steps)** per `ml/training/configs/qwen3_1_7b_qlora.yaml` *(see §3 note on `checkpoint-99` lex-sort artifact)* |
| **Status** | Training, GGUF (`Q4_K_M`) export, & synthetic `golden_eval.jsonl` benchmark **complete** (`76.0% [68.6, 82.1]` vs. `34.7%` baseline — **`+41.3 pp`**) |
| **Artifact** | `merged_hf.Q4_K_M.gguf` (`1,056.11 MiB` / `1,107,415,264` bytes) |

---

## 1. Run 1 Proves Feasibility on Synthetic Tasks but Misses Release Gate by `4.0 pp`

Run 1 proved the end-to-end **Qwen3-only, zero-API-key** fine-tuning and quantization pipeline on a single **Tesla T4 (`15,360 MiB`)**. Training loss fell from **`1.2867` (step 10)** to **`0.0272` (step 90)** (epoch 1 snapshot), and the final merged **3-epoch (`297`-step)** checkpoint exported cleanly to a **`1,056.11 MiB` `Q4_K_M` GGUF** artifact scoring **`76.0% [68.6, 82.1]`** execution-verified match on `ml/data/golden_eval.jsonl` (`n=150`).

- **Critical Scope Disclosure:** `golden_eval.jsonl` (`n=150`) consists exclusively of **synthetic `5–8`-entity scenes** with explicit numeric coordinates (e.g., `(-15, 60)`). These numbers do **not** establish real-world `.dwg` performance (`1k–15k+` entities, XREFs, ambiguous spatial phrasing).
- **Release Gate Status:** **Hold default browser promotion.** `redline_workflow` cleared **`94.3%`**, but aggregate accuracy (`76.0%`) trails the `>= 80.0%` gate by `4.0 pp`, `drafting_single` (`63.6%`) is `1.4 pp` shy of `65%`, `drafting_multi` (`39.1%`) fails the per-slice floor, and **`18/150` (`12.0%`)** of outputs are silent valid-schema `arg_or_exec_mismatch` mutations.
- **Export Bottleneck Retired (Temporarily):** `mlc_llm` nightly wheels did not expose a working CLI binary on Python `3.13.18`. Direct GGUF export via Unsloth succeeded cleanly; WebLLM (`q4f16_1`) conversion must run from the saved `merged_hf` folder in a Python `3.11`/`3.12` environment.

---

## 2. Verified Runtime & Training Environment

| Component | Measured Value |
| :--- | :--- |
| **Python / OS** | `3.13.18` / `Linux-6.6.159+-x86_64-with-glibc2.39` |
| **GPU** | `Tesla T4` (`15,360 MiB`, driver `580.82.07`, `bfloat16 = False`) |
| **PyTorch / CUDA** | `torch 2.14.1+cu130` |
| **HF / TRL Stack** | `transformers 5.18.0`, `trl 1.20.0`, `peft 0.22.0`, `datasets 4.8.5` |
| **Optimizer Kernel** | `unsloth 2026.12.16` |

---

## 3. Dataset Splits & Telemetry *(Including `checkpoint-99` Lex-Sort Correction)*

### Synthetic Zero-Leakage Splits (Verified Before Training)

| Split | Rows (`n`) | Scenes | Max Prompt Tokens | Exact-Prompt Overlap |
| :--- | ---: | ---: | ---: | :---: |
| `train` | `1,800` | `600` | `346` (`< 600`) | `0%` |
| `val` | `250` | `100` | `343` (`< 600`) | `0%` |
| `golden_eval` | `150` | `75` | `345` (`P99 = 344 < 600`) | `0%` |

*(Known dataset gap: `assert_zero_leakage()` checks exact lowercase prompt strings and should be upgraded to also enforce `scene_id`, near-duplicate MinHash, and distinct layer-name OOD separation; see [`docs/EVALUATION_AND_SCIENCE.md`](../../docs/EVALUATION_AND_SCIENCE.md).)*

### Logged Epoch-1 Snapshot (`checkpoint-99/trainer_state.json`)

> **Correction — Run 1 Executed 3 Epochs (`297` Steps), Not `1.0` Epoch:**  
> `qwen3_1_7b_qlora.yaml` specifies `epochs: 3`, and `train_qlora.py` saves `merged_hf` only after the full `trainer.train()` completes (`warmup_steps = 17`). The recorded cosine learning rates (`1.06e-4, 2.00e-4, 1.99e-4, 1.77e-4, 1.69e-4` at steps `10, 20, 30, 80, 90`) match a **`297`-step cosine decay** (a 99-step 1-epoch schedule would sit near `~0.04e-4` at step 90). The notebook's telemetry cell used ASCII lexicographical `sorted(ckpt_dir.rglob('trainer_state.json'))[-1]`, which placed `'checkpoint-99'` **after** `'checkpoint-198'` and `'checkpoint-297'`. Final epoch-2/3 loss telemetry from `checkpoint-297` was not printed before the session ended; **the benchmarked `merged_hf` checkpoint below is the full 3-epoch model.**

| Step | Epoch | Train Loss | Grad Norm | Learning Rate | Eval Loss |
| ---: | ---: | ---: | ---: | ---: | ---: |
| `10` | `0.10` | `1.2867` | `1.0117` | `1.06e-4` | — |
| `20` | `0.20` | `0.3890` | `0.8018` | `2.00e-4` | — |
| `30` | `0.30` | `0.1035` | `0.3618` | `1.99e-4` | — |
| `80` | `0.81` | `0.0281` | `0.0787` | `1.77e-4` | — |
| `90` | `0.91` | `0.0272` | `0.0993` | `1.69e-4` | — |
| **`99`** | **`1.00`** | — | — | — | **`0.0599`** |

- **Eval throughput at step 99 (`val`, `n=250`):** `25.55 s` total (`9.78 samples/s`, `2.47 steps/s`).

---

## 4. Exported Artifacts & Corrected SHA-256 Integrity Manifest

| Artifact | Size | Bytes | SHA-256 (Exact 64-Hex) |
| :--- | ---: | ---: | :--- |
| `Modelfile` | `< 0.01 MB` | `172` | `f40dd7649100d6a371cb0b9d549c80eb4b1f571ffa1726a8885f792547c1a1af` |
| `gguf_gguf/merged_hf.Q4_K_M.gguf` | **`1,056.11 MiB`** | `1,107,415,264` | `faddfac91678fb1ecbaf9804db4700c21f5f441e1397670aae81425850b2162b` |

*(Always re-verify against the live `ml/outputs/exported/manifest.sha256.json` file on disk prior to uploading to R2 or mirror storage. Earlier report revision contained a 74-char copy-paste splice in the GGUF hash; corrected above to the exact 64-hex digest.)*

---

## 5. Issues Hit & Permanent Fixes Merged to `main`

| # | Failure Observed in Hosted Notebook | Root Cause | Permanent Fix Shipped |
| :-: | :--- | :--- | :--- |
| 1 | Hidden child traceback on `CalledProcessError` | `colab_utils._run_cmd()` called `subprocess.run(..., check=True)` without streaming stdout/stderr inline. | PR #5: Switched `_run_cmd()` to `Popen` with `stderr=STDOUT` line streaming and `PYTHONUNBUFFERED=1`. |
| 2 | `ImportError: cannot import name 'DataCollatorForCompletionOnlyLM' from 'trl'` | Removed in `trl 1.20.0`. | PR #5: Imported `unsloth` before `datasets`/`trl`, fell back to `train_on_responses_only` (and standard SFT loss if unavailable), and inspected `SFTConfig`/`SFTTrainer` signatures dynamically. |
| 3 | `TypeError: SFTConfig.__init__() got an unexpected keyword argument 'warmup_ratio'` | Removed in `trl 1.20.0` / `transformers 5.18.0`. | PR #6: Mapped `warmup_ratio` to integer `warmup_steps` when `warmup_ratio` is absent from `SFTConfig.__init__`. |
| 4 | `FileNotFoundError: 'mlc_llm'` during export | Nightly wheel did not expose a working `mlc_llm` CLI on Python `3.13.18`. | PR #8: Updated studio notebook to export **GGUF (`Q4_K_M`)** directly via Unsloth; WebLLM `q4f16_1` conversion runs separately on Python `3.11`/`3.12`. |
| 5 | Kernel restart cleared `sys.path` + lex-sorted `checkpoint-99` | Runtime switch to T4 restarted Python; `sorted()` sorted `'99'` after `'297'`. | PR #8 added `os.chdir`/GPU preflight; numeric checkpoint sorting (`key=lambda p: int(p.parent.name.split('-')[-1])`) queued in [`docs/TODO.md`](../../docs/TODO.md). |

---

## 6. Measured `golden_eval.jsonl` Benchmark (`n=150`, Synthetic `5–8`-Entity Scenes)

| Metric | `level1-deterministic` | `qwen3-1.7b-qlora-run1` (3 ep.) | Delta | Release Gate | Status |
| :--- | ---: | ---: | ---: | :--- | :--- |
| **Exec Match % (95% CI)** | `34.7% [27.5, 42.6]` | **`76.0% [68.6, 82.1]`** | **`+41.3 pp`** | `>= 80.0%` | **4.0 pp short** (clears `65%` kill gate) |
| **Schema Validity %** | `100.0% [97.5, 100.0]` | **`100.0% [97.5, 100.0]`** | `0.0 pp` | `>= 95.0%` | **PASS** |
| **Abstention P / R / F1** | `0.274 / 1.000 / 0.430` | **`0.673 / 1.000 / 0.804`** | `+0.374 F1` | `R >= 0.95` | **PASS** |
| **Silent Wrong-Geometry Rate** | `0.0%` (`0/150`) | **`12.0%` (`18/150`)** | `+12.0 pp` | Mandatory visual diff until `<= 2%` | **HOLD (UX mitigation required)** |
| **Rollback / Repair Rate** | `0.0% / 0.0%` | **`0.0% / 5.3%`** | `+5.3% repair` | Low / bounded | **PASS** |
| **Datacenter T4 CUDA Latency (P50 / P95 / P99)** | `P50=0.06 / P99=2.19 ms` *(CPU)* | **`970 / 1,767 / 2,625 ms`** *(T4)* | — | Laptop WebGPU `<= 4.5 s` P95 | **T4 CUDA measured (laptop WebGPU unmeasured; est. `~4.96 s` P95)** |

### Slice Breakdown (`golden_eval.jsonl`)

| Slice | `n` | `level1-deterministic` | `qwen3-1.7b-qlora-run1` (3 ep.) | Delta | Per-Slice Floor (`>= 65%`) |
| :--- | ---: | ---: | ---: | ---: | :--- |
| `adversarial_abstain` | `23` | `100.0%` | **`100.0%`** | `0.0 pp` | **PASS** |
| `forma_todo_abstain` | `14` | `100.0%` | **`100.0%`** | `0.0 pp` | **PASS** |
| `redline_workflow` | `35` | `20.0%` | **`94.3%`** | **`+74.3 pp`** | **PASS** |
| `drafting_single` | `55` | `14.5%` | **`63.6%`** | **`+49.1 pp`** | **1.4 pp short** |
| `drafting_multi` | `23` | `0.0%` | **`39.1%`** | **`+39.1 pp`** | **FAIL** |

- **Seen vs. OOD:** `ood = 81.2%` (`n=48`) vs. `seen = 73.5%` (`n=102`) *(note: OOD templates currently share the 5 core layer IDs; distinct layer/schema OOD tests queued)*.
- **Failure Taxonomy (`36 / 150` misses):** `{"arg_or_exec_mismatch": 18, "false_abstention": 18}` — note that **half of all failures** are valid-schema, wrong-argument mutations requiring mandatory visual preview/diff before commit.

---

## 7. Scientific Next Cutline (Because Run 1 Already Completed 3 Epochs)

Do **not** re-run the identical 3-epoch `1.7B` recipe expecting new epochs to fix `drafting_multi`. Execute in order:

1. **Error & Ablation Diagnostics (Before Any Retrain):**
   - Manually inspect and categorize all **`36` Run 1 misses** (`18` `arg_or_exec_mismatch`, `18` `false_abstention`) to separate dataset ambiguity, coordinate errors, and missing `drafting_multi` coverage (`295 / 1,800 = 16.4%` of `train.jsonl` today).
   - Measure **zero-shot `Qwen3-1.7B` base** (establishing true fine-tuning lift) and run `--ablate no_digest_pins` on `golden_eval.jsonl`.
   - Fix notebook checkpoint sorting to numeric `global_step` so `checkpoint-297` telemetry is logged accurately.
2. **Calibration (`τ` & ECE):**
   - Compute ECE on `val.jsonl` and fit Platt/isotonic scaling (replacing hardcoded uncalibrated `τ = 0.65` in `src/services/aiClient.ts` & `src/adk/harness.ts`).
3. **Run 2 Hypotheses (Targeted Lever Changes):**
   - **Arm A:** `Qwen3-1.7B` with upsampled/diversified `drafting_multi` & `drafting_single` (plus `r=32` rank check), keeping total dataset overlap strictly `0%`.
   - **Arm B:** **`Qwen3-4B`** (`qwen3_4b_qlora.yaml`) on L4/A10G if Arm A remains `< 65%` on `drafting_multi`.
4. **Laptop WebGPU Reality Check (Critical Path):**
   - Convert saved `merged_hf/` to WebLLM `q4f16_1` on Python `3.11`/`3.12` and measure **actual laptop Chrome/Edge WebGPU P50/P95/P99**, VRAM headroom, and cold shard load (replacing T4 CUDA proxy metrics).
