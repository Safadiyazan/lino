# Lino — Operations, Risks & Launch Readiness

## 1. SLOs & Graceful Degradation

| Surface | Target | Degradation When Exceeded / Unavailable |
| :--- | :--- | :--- |
| **Static Web App Shell** | Loads `< 2 s` (`102 kB` gzip) | Pure static CDN; zero backend dependency. |
| **Level-0 / Direct Editing** | `<= 5 ms` rule execution | Always available; zero GPU or network needed. |
| **Local WebGPU `Qwen3`** | `<= 4.5 s` P95 *(measured `1.77 s` on T4)* | `20 s` timeout → falls back to Level-0 / error message; no partial scene mutation. |
| **Optional Edge Gateway** | `<= 12 s` per hop, `25 s` cascade | Circuit breaker opens after `2` faults (`60 s` cooldown); fails closed (`401`/`403`/`413`/`429`/`503`). |
| **SVG Viewport** | `>= 30 fps` up to `5,000` entities | Upgrade path: `Canvas2D + rbush` (`5k–30k`) → `WebGL2` (`> 30k`, with `webglcontextlost` fallback). |

---

## 2. Top Risk Register

| Risk | Likelihood / Impact | Mitigation & Owner Trigger |
| :--- | :---: | :--- |
| **`drafting_multi` lags release gate (`39.1%` Run 1)** | High / High | Run 2 trains 3 epochs with upsampled multi-step batches; escalate to `Qwen3-4B` if still `< 65%`. |
| **Corporate laptops lack WebGPU** | High / Medium | Instant Core + Level-0 + direct manipulation work with zero GPU; local Ollama remains optional. |
| **Large `.dwg` sheets slow SVG DOM** | Medium / Medium | Scope v1 to `<= 5,000` entities; implement `Canvas2D + rbush` before `WebGL2`. |
| **`mlc_llm` wheel drift on Python 3.13** | High / Low | Export GGUF via Unsloth in Colab; run `mlc_llm` WebLLM conversion from saved `merged_hf/` on Python `3.11`/`3.12`. |
| **Unmeasured user baseline times (`15–25 min`)** | High / Medium | Explicitly marked as planning assumptions pending Day-5 UXR pilot (`n >= 10` workflows). |
| **Binary `.dwg` GPL-3.0 hygiene** | Low / High | Isolate `@mlightcad/libredwg-web` inside dedicated Web Worker (`src/worker/dwgParser.worker.ts`). |

---

## 3. CI Gates & Rollback Playbook

Every push and PR to `main` executes [`.github/workflows/ci.yml`](../.github/workflows/ci.yml):
1. `npm run typecheck`, `npx tsc --noEmit -p cloudflare/tsconfig.json`, and `npm run build`.
2. `node --test tests/cadEngine.test.ts tests/adk.test.ts` (`17/17` tests covering parity, engine, ADK, Worker stub, hostile boundaries).
3. UI accessibility smoke check (`aria-label=`, `aria-pressed=`, `role="tablist"`, `aria-live="polite"`).
4. `PYTHONPATH=ml python3 -m unittest discover -s ml/tests -p 'test_*.py' -v` (`12/12` stdlib tests).
5. Golden eval abstention gate (`>= 0.95` recall) + `distill`, `colab_utils`, `train_qlora`, and `export_webllm_and_gguf` `--dry-run` checks.

**Instant Rollback:** Switch runtime profile in `AgentRail` (`ADK / Dev`) back to `Auto (Local L0)` — zero state migration or schema downgrade required. GitHub Pages redeploys deterministically on revert to prior `main` commit.
