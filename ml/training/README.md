# Training & Export Pipeline (`ml/training/`)

QLoRA fine-tuning and quantization scripts for Apache-2.0 `Qwen3-1.7B` and `Qwen3-4B` student models. Both scripts support `--dry-run` on CPU-only machines.

| File | Responsibility |
| :--- | :--- |
| `train_qlora.py` | 4-bit QLoRA trainer compatible with latest `unsloth` / `trl 1.20+` / `transformers 5.x` (dynamic `max_length` vs `max_seq_length`, `processing_class` vs `tokenizer`, `warmup_steps` vs `warmup_ratio`, `train_on_responses_only` fallback). |
| `export_webllm_and_gguf.py` | Builds MLC WebLLM (`q4f16_1`), GGUF (`q4_k_m`), and Ollama `Modelfile` export commands. *(Note: on Python 3.13 Colab, export GGUF directly via Unsloth; run `mlc_llm` on Python 3.11/3.12.)* |
| `configs/qwen3_1_7b_qlora.yaml` | Primary browser target (`r=16`, `alpha=32`, `epochs=3`, `lr=2e-4`, `~1.45 GB` WebGPU VRAM). |
| `configs/qwen3_4b_qlora.yaml` | High-accuracy target (`~2.95 GB` WebGPU VRAM) if `1.7B` misses per-slice gates. |

Verified Run 1 telemetry & `76.0%` benchmark: [`ml/reports/qwen3_1_7b_colab_run1.md`](../reports/qwen3_1_7b_colab_run1.md).
