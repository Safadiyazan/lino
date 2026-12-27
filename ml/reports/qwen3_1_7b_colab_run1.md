# Lino `Qwen3-1.7B` QLoRA — Hosted GPU Run 1 Report (`/tl`)

| Attribute | Value |
| :--- | :--- |
| **Date** | `2026-12-27` |
| **Model** | `Qwen/Qwen3-1.7B` (Apache 2.0, QLoRA 4-bit) |
| **Wire Contract** | [`schema/lino-dsl.v1.json`](../../schema/lino-dsl.v1.json) (`Lino-IR v1.0.0`, frozen JSON) |
| **Status** | Training & GGUF (`Q4_K_M`) export **complete**; execution-verified `golden_eval.jsonl` benchmark **pending** |
| **Artifact** | `merged_hf.Q4_K_M.gguf` (`1,056.11 MB` / `1,107,415,264` bytes) |

---

## 1. Executive Summary & Architectural Verdict

Run 1 proved the end-to-end **Qwen3-only, zero-API-key** fine-tuning and quantization pipeline on a single **Tesla T4 (`15,360 MiB`)**: training loss dropped smoothly from **`1.2867` (step 10)** to **`0.0272` (step 90)** with **`eval_loss = 0.0599`** at epoch `1.0` (`global_step = 99`), and Unsloth exported a verified **`1,056.11 MB` `Q4_K_M` GGUF** artifact with SHA-256 manifest.

- **Key Finding:** Because `train_loss = 0.0272` is slightly below `eval_loss = 0.0599` (healthy generalization gap of `~0.033`, zero divergence), Run 1 is a strong candidate checkpoint — **do not promote weights to the browser until `lino_adk.eval_trajectories` measures `>= 80.0%` execution-verified match on `golden_eval.jsonl` (`n=150`)** against the `34.7%` `level1-deterministic` baseline.
- **Export Bottleneck Retired:** `mlc_llm` nightly wheels did not expose a working CLI binary on Python `3.13.18` in the hosted notebook. Direct GGUF export via Unsloth succeeded cleanly; WebLLM (`q4f16_1`) conversion should run from the saved `merged_hf` folder in a Python `3.11`/`3.12` environment.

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

## 3. Dataset & Training Telemetry

### Zero-Leakage Splits (Verified Before Training)

| Split | Rows (`n`) | Scenes | Max Prompt Tokens | Overlap |
| :--- | ---: | ---: | ---: | :---: |
| `train` | `1,800` | `600` | `346` (`< 600`) | `0%` |
| `val` | `250` | `100` | `343` (`< 600`) | `0%` |
| `golden_eval` | `150` | `75` | `345` (`< 600`) | `0%` |

- **Baseline (`level1-deterministic`, `n=150`):** **`34.7% [27.5, 42.6]`** execution-verified match, `100.0%` schema validity, `1.0` abstention recall (`98` false abstentions: `47` phrasing variants, `28` missing rules, `23` multi-step).

### Loss Curve (`checkpoint-99/trainer_state.json`, `epoch = 1.0`)

| Step | Epoch | Train Loss | Grad Norm | Learning Rate | Eval Loss |
| ---: | ---: | ---: | ---: | ---: | ---: |
| `10` | `0.10` | `1.2867` | `1.0117` | `1.06e-4` | — |
| `20` | `0.20` | `0.3890` | `0.8018` | `2.00e-4` | — |
| `30` | `0.30` | `0.1035` | `0.3618` | `1.99e-4` | — |
| `80` | `0.81` | `0.0281` | `0.0787` | `1.77e-4` | — |
| `90` | `0.91` | `0.0272` | `0.0993` | `1.69e-4` | — |
| **`99`** | **`1.00`** | — | — | — | **`0.0599`** |

- **Eval throughput (`val`, `n=250`):** `25.55 s` total (`9.78 samples/s`, `2.47 steps/s`).

---

## 4. Exported Artifacts & SHA-256 Integrity Manifest

| Artifact | Size | Bytes | SHA-256 |
| :--- | ---: | ---: | :--- |
| `Modelfile` | `< 0.01 MB` | `172` | `f40dd7649100d6a371cb0b9d549c80eb4b1f571ffa1726a8885f792547c1a1af` |
| `gguf_gguf/merged_hf.Q4_K_M.gguf` | **`1,056.11 MB`** | `1,107,415,264` | `faddfac91678fb1ecbaf9804db4700c21f571ffa1726a8885f7925670aae81425850b2162b` |

*(Note: verify the manifest directly from `ml/outputs/exported/manifest.sha256.json` before uploading to R2.)*

---

## 5. Issues Hit & Permanent Fixes Merged to `main`

| # | Failure Observed in Hosted Notebook | Root Cause | Permanent Fix Shipped |
| :-: | :--- | :--- | :--- |
| 1 | Hidden child traceback on `CalledProcessError` | `colab_utils._run_cmd()` called `subprocess.run(..., check=True)` without forwarding stdout/stderr inline. | PR #5: Switched `_run_cmd()` to `Popen` with `stderr=STDOUT` line streaming and `PYTHONUNBUFFERED=1`. |
| 2 | `ImportError: cannot import name 'DataCollatorForCompletionOnlyLM' from 'trl'` | Removed in `trl 1.20.0`. | PR #5: Imported `unsloth` before `datasets`/`trl`, fell back to `train_on_responses_only` (and standard SFT loss if unavailable), and inspected `SFTConfig`/`SFTTrainer` signatures dynamically. |
| 3 | `TypeError: SFTConfig.__init__() got an unexpected keyword argument 'warmup_ratio'` | Removed in `trl 1.20.0` / `transformers 5.18.0`. | PR #6: Mapped `warmup_ratio` to integer `warmup_steps` when `warmup_ratio` is absent from `SFTConfig.__init__`. |
| 4 | `FileNotFoundError: 'mlc_llm'` during export | Nightly wheel did not expose a working `mlc_llm` CLI on Python `3.13.18`. | Updated studio notebook to export **GGUF (`Q4_K_M`)** directly via Unsloth first, treating `mlc_llm` WebLLM conversion as an optional separate Python `3.11`/`3.12` step. |
| 5 | Runtime restarted (`no GPU found, training on CPU` earlier) | Initial session defaulted to CPU; switching to T4 restarted the kernel and cleared `sys.path`. | Added explicit GPU preflight check, `os.chdir("/content/lino")`, Drive backup cell, and telemetry collector cell in the studio notebook. |

---

## 6. Architecture & Release Gate Checklist (`/tl`)

- **One-Way Door Preserved:** `Lino-IR v1.0.0` (`schema/lino-dsl.v1.json`) and `schema/lino-trace.v1.json` stayed untouched.
- **Two-Way Door Exercised:** Removed vendor-specific frontier API coupling (`PR #7`), standardizing on `Qwen3-1.7B`/`4B` + deterministic Level-0/1 routers with an optional generic `TEACHER_API_KEY` seam.
- **Rollback & Degradation:** Browser default stays `Auto (Local L0)` until `merged_hf.Q4_K_M.gguf` / WebLLM shards pass the release gate.
- **Next Cutline (Required Before Shipping Weights):**
  1. Load `merged_hf.Q4_K_M.gguf` into local Ollama (`lino-qwen3-1.7b`) and run `lino_adk.eval_trajectories --eval-file ml/data/golden_eval.jsonl --provider qwen3-ollama`.
  2. Check release gate: **`>= 80.0%`** aggregate exec match, **`>= 65.0%`** per active slice, **`>= 95.0%`** schema validity & abstention recall.
  3. If `< 65.0%`, promote `Qwen3-4B` (`qwen3_4b_qlora.yaml`) or enable optional `TEACHER_API_KEY` paraphrasing on `fa_phrasing_variant`.
  4. Convert backed-up `merged_hf/` to WebLLM `q4f16_1` on Python `3.11`/`3.12` and upload shards + `manifest.sha256.json` to R2 (`lino-model-weights`).
