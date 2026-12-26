# Lino ADK — Colab GPU Studio & Deferred Cloudflare Setup Guide

This guide walks through running the turnkey **Kimi-K2.5 -> Qwen3** distillation & fine-tuning notebook on a hosted GPU, and deploying the optional **Cloudflare Worker + R2** gateway later on.

---

## Part 1: Running the Colab / Hosted GPU Studio

Open [`ml/notebooks/lino_adk_kimi_qwen_studio.ipynb`](../ml/notebooks/lino_adk_kimi_qwen_studio.ipynb) in a GPU notebook environment (T4 16 GB works for `Qwen3-1.7B`; A10G/L4 recommended for `Qwen3-4B`).

### Step-by-Step
1. **Select a GPU runtime** and run Cell 1 to clone `main` and install `ml/requirements-train.txt`.
2. **Configure optional teacher secret (`KIMI_API_KEY`)**:
   - Store `KIMI_API_KEY` inside the notebook platform's encrypted Secrets panel (never paste keys in cells or commit `.env` files).
   - If unset, `lino_adk.colab_utils.run_kimi_distillation()` gracefully skips external calls and trains on the verified synthetic corpus.
3. **Generate datasets & run CPU baseline trajectory eval**:
   - Calls `lino_adk.colab_utils.prepare_datasets()` and `lino_adk.eval_trajectories` on `ml/data/golden_eval.jsonl` (`n=150`, 0% leakage).
4. **Run optional Kimi-K2.5 distillation**:
   - Calls `lino_adk.distill` with strict disjointness checks (`assert_disjoint_from_eval()`), numeric/layer/ID preservation checks, `< 600` token enforcement, and `retention_ttl_days: 90`.
5. **Fine-tune Qwen3 (`1.7B` primary or `4B` high-accuracy)**:
   - Runs `ml/training/train_qlora.py` using `ml/training/configs/qwen3_1_7b_qlora.yaml` (or swap to `qwen3_4b_qlora.yaml`).
6. **Export WebLLM + GGUF bundles & SHA-256 manifest**:
   - Runs `ml/training/export_webllm_and_gguf.py` and writes `manifest.sha256.json` via `lino_adk.colab_utils.write_sha256_manifest()` for R2 upload and client integrity checks.
7. **Benchmark against `level1-deterministic` (`34.7%` floor)**:
   - Release gate before shipping weights: **`>= 80.0%`** aggregate exec match, **`>= 65.0%`** per active slice, **`>= 95.0%`** schema validity & abstention recall.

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

## Part 2: Deploying the Optional Cloudflare Gateway (Deferred)

All Cloudflare files live under [`cloudflare/`](../cloudflare/) and are completely isolated from the static GitHub Pages build (`https://safadiyazan.github.io/lino/`).

### When You Are Ready to Deploy
1. Install CLI tooling and authenticate:
   ```bash
   cd cloudflare
   cp wrangler.toml.example wrangler.toml
   npx wrangler login
   ```
2. Create an R2 bucket for cached Qwen3 WebLLM weights (`$0/GB` egress):
   ```bash
   npx wrangler r2 bucket create lino-model-weights
   ```
3. Upload the exported WebLLM weight shards + `manifest.sha256.json`:
   ```bash
   npx wrangler r2 object put lino-model-weights/Qwen3-1.7B-q4f16_1-MLC/manifest.sha256.json \
     --file ../ml/outputs/exported/manifest.sha256.json
   ```
4. Set Worker secrets (**never** place these in client code or `wrangler.toml`):
   ```bash
   npx wrangler secret put KIMI_API_KEY
   npx wrangler secret put LINO_GATEWAY_TOKEN
   ```
5. Update `ALLOWED_ORIGINS` in `wrangler.toml` (e.g., `https://safadiyazan.github.io`) and deploy:
   ```bash
   npx wrangler deploy
   ```
6. Connect in the Lino web app:
   - Open the right-side **Lino Agent** rail -> click the **ADK** settings toggle -> select **`Kimi-K2.5 (Cloudflare)`**.
   - Paste your `https://<worker>.workers.dev` URL, session-only Bearer token, and check the explicit metadata egress consent box (`0` raw `.dwg`/`.dxf` bytes are ever transmitted).

### Security Defaults Built Into `cloudflare/worker.ts`
- CORS origin allowlist (`403` for unlisted origins).
- Fail-closed Bearer token check (`503` if secret unset, `401` if invalid).
- `<= 8 KB` payload cap (`413`) and raw `.dwg`/`.dxf` header blocker (`400`).
- `max_tokens <= 512` clamp and fail-closed quota/rate-limit hook (`429`/`503`).
- Immutable cache headers + `X-Content-SHA256` metadata header on `GET /weights/:file`.
