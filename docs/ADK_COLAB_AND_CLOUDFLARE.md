# Lino ADK — Colab GPU Studio & Deferred Edge Gateway Guide

Operator guide for fine-tuning **`Qwen3-1.7B` / `Qwen3-4B`** (`Apache-2.0`) on a hosted GPU and deploying the optional, deferred **Worker + R2** gateway.

---

## Part 1: Running the Hosted GPU Studio

Open [`ml/notebooks/lino_adk_kimi_qwen_studio.ipynb`](../ml/notebooks/lino_adk_kimi_qwen_studio.ipynb) *(legacy filename kept to avoid breaking links; pipeline is strictly `Qwen3`-only)* on a GPU runtime (Tesla T4 16 GB fits `Qwen3-1.7B`; L4/A10G recommended for `Qwen3-4B`).

### Step-by-Step
1. **Select a GPU runtime** and run Cell 1 to clone `main` and install `ml/requirements-train.txt`.
2. **Optional offline paraphraser secret (`TEACHER_API_KEY`):**
   - Store `TEACHER_API_KEY` in the notebook platform's encrypted Secrets panel (never paste keys in cells or commit `.env` files).
   - If unset, `lino_adk.colab_utils.run_optional_teacher_distillation()` skips external calls cleanly and trains on the verified synthetic corpus.
3. **Generate datasets & run CPU baseline eval:**
   - Calls `lino_adk.colab_utils.prepare_datasets()` and `lino_adk.eval_trajectories` on `ml/data/golden_eval.jsonl` (`n=150`, `0%` `scene_id` / prompt overlap).
4. **Fine-tune `Qwen3` (`1.7B` primary or `4B` escalation):**
   - Runs `ml/training/train_qlora.py` using `ml/training/configs/qwen3_1_7b_qlora.yaml` (`epochs: 3`, `warmup_steps: 17`, `297` steps on `1,800` rows — read the highest numeric `checkpoint-<N>`, **not** lexicographical `sorted()`, which picks `checkpoint-99` after `checkpoint-297`).
5. **Export bundles & SHA-256 manifest:**
   - **GGUF direct export (works on Python `3.13.18`):** Unsloth exports `merged_hf.Q4_K_M.gguf` (`1,056.11 MiB` / `1,107,415,264` bytes in Run 1; SHA-256 verified in [`../ml/reports/qwen3_1_7b_colab_run1.md`](../ml/reports/qwen3_1_7b_colab_run1.md)).
   - **WebLLM (`q4f16_1`) export:** `mlc_llm` wheels are unavailable on Python `3.13.18`. Save `merged_hf/` to Drive and convert via `ml/training/export_webllm_and_gguf.py` inside a pinned **Python `3.11`/`3.12`** container.
   - Write `manifest.sha256.json` via `lino_adk.colab_utils.write_sha256_manifest()`.
6. **Evaluate against baselines (`level0_keyword` `24.7%`, `level1_rule_router` `34.7%`):**
   - Release gate before shipping browser weights: **`>= 80.0%`** aggregate exec match, **`>= 65.0%`** per active slice, **`<= 5.0%`** silent wrong-geometry rate, **`>= 95.0%`** schema validity & abstention recall (Run 1 hit `76.0%` aggregate with `drafting_multi = 39.1%` and `12.0%` silent mismatch — do not ship uncalibrated yet).

### Local CPU Dry-Run (No GPU or API Key Needed)

```bash
PYTHONPATH=ml python3 -m lino_adk.colab_utils --dry-run
PYTHONPATH=ml python3 -m lino_adk.eval_trajectories \
  --eval-file ml/data/golden_eval.jsonl \
  --provider level1-deterministic \
  --report-out /tmp/adk_eval.md \
  --min-abstention-recall 0.95
```

---

## Part 2: Optional Edge Gateway (Deferred)

All gateway stub files live under [`cloudflare/`](../cloudflare/) and are completely isolated from the static GitHub Pages build (`https://safadiyazan.github.io/lino/`).

> **Pre-launch blocker:** Do **not** expose `cloudflare/worker.ts` publicly until the open P0 items in [`SECURITY_AND_PRIVACY.md`](SECURITY_AND_PRIVACY.md) are fixed (constant-length token check, auth on `GET /weights/:file`, `8 KB` byte limit before `request.text()`, bound KV/Durable Object `checkQuota`, and upstream fetch timeout).

### Deployment Steps (Once P0 Hardening Lands)
1. Install CLI tooling and authenticate:
   ```bash
   cp cloudflare/wrangler.toml.example cloudflare/wrangler.toml
   npx wrangler login
   ```
2. Create an R2 bucket for cached `Qwen3` WebLLM shards (`$0/GB` egress):
   ```bash
   npx wrangler r2 bucket create lino-model-weights
   ```
3. Upload verified WebLLM shards + `manifest.sha256.json`:
   ```bash
   npx wrangler r2 object put lino-model-weights/Qwen3-1.7B-q4f16_1-MLC/manifest.sha256.json \
     --file ml/outputs/exported/manifest.sha256.json
   ```
4. Configure Worker secrets (**never** commit secrets or put them in client code):
   ```bash
   npx wrangler secret put UPSTREAM_API_KEY
   npx wrangler secret put LINO_GATEWAY_TOKEN
   ```
5. Set `ALLOWED_ORIGINS` in `cloudflare/wrangler.toml` (e.g., `https://safadiyazan.github.io`) and deploy from `cloudflare/`:
   ```bash
   npx wrangler deploy --config cloudflare/wrangler.toml
   ```
6. Connect in the Lino web app:
   - Open **Lino Agent** → **ADK / Dev** drawer → select **`Edge Gateway (OpenAI-compat)`**.
   - Paste **`https://<worker>.workers.dev/v1`** *(include `/v1` — `src/adk/router.ts:227` currently appends `/chat/completions`, whereas `worker.ts:125` serves `/v1/chat/completions`)*, enter the session-only Bearer token, and check the explicit metadata egress consent box (`0` raw `.dwg`/`.dxf` bytes transmitted).
