# Lino — Operations, Telemetry, Schedule & Launch Readiness

## 1. Dual-Mode Privacy-Preserving Telemetry Contract

Default browser behavior sends **zero telemetry** (strict local-first privacy). Operators and opted-in enterprise pilots choose between two explicit modes:

| Mode | Default | Data Emitted | Transport / Storage |
| :--- | :--- | :--- | :--- |
| **Zero-Egress Local (Default)** | **On** | Redacted in-memory ring buffer (`200` entries, `schema/lino-trace.v1.json`) + user-initiated redacted diagnostic bundle download. | Never leaves browser unless user exports `.json`/`.jsonl`. |
| **Opt-In Operational Counters / Self-Hosted OTLP** | Off | Aggregate non-content counters only (cold shell load ms, WebGPU tier/P95 ms, `abstain`/`repair`/`rollback` rates, WASM parse error codes). Zero `.dwg` bytes, entity text, pin comments, or author PII. | Customer-owned or consented OTLP collector endpoint. |

---

## 2. 28-Day SLI / SLO & Error-Budget Governance

| Surface | Hosting Ceiling | 28-Day Target SLO | Error Budget | Action When Budget Exhausted |
| :--- | :--- | :--- | :--- | :--- |
| **Static Web App Shell** | Demo: GitHub Pages (no SLA); Prod: multi-region CDN | `99.9%` availability; `LCP < 2.0 s` (`102.07 kB` gz) | `40.3 min/28d` | Freeze non-P0 deploys until CDN/asset regression clears. |
| **Weight Bucket (`R2`)** | Cloudflare R2 (`99.9%` SLA ceiling) | `99.5%` cold fetch success (`SHA-256` verified) | `3.36 h/28d` | Serve from mirror (`HF Hub`); degrade clients to Level-0. |
| **Level-0 / Direct Edit** | Local CPU | `P99 <= 5 ms` rule execution *(measured `2.19 ms`)* | N/A | Roll back offending regex/kernel PR. |
| **Local WebGPU `Qwen3`** | Client GPU (tier-split) | Laptop mid-tier `P95 <= 4.5 s` (`1.7B`) / `<= 6.5 s` (`4B`) *(T4 CUDA measured `1.77 s`)* | `5%` > timeout (`20 s`) | Flip `webgpu_enabled=false` kill switch (`< 60 s`) → Level-0 default. |
| **Optional Edge Gateway** | Deferred Worker | `P95 <= 12 s`/hop, `25 s` cascade, `99.5%` non-5xx | `3.36 h/28d` | Breaker opens after `2` faults (`60 s` cooldown); fail closed (`401`/`403`/`413`/`429`/`503`). |

---

## 3. Progressive Rollout, `< 60 s` Kill Switch & Key Rotation

- **Signed runtime manifest (`60 s` poll ceiling):** Serves `{ webgpu_enabled, min_client_version, active_model_sha256, max_dwg_entities }` with Ed25519 signature verification before activating model downloads.
- **Canary rings:** `Internal/CI` → `5%` opted-in pilots (48 h soak) → `25%` (72 h soak) → `100%` GA.
- **`< 60 s` emergency rollback:** Set `webgpu_enabled: false` in manifest (or user toggles `ADK / Dev` → `Auto (Local L0)`). Zero schema migration required; prior static bundle stays pinned for instant GitHub Pages / CDN revert.
- **Dual-token rotation:** `LINO_GATEWAY_TOKEN` accepts `[active, previous]` during a `24 h` rotation window before expiring `previous` (prevents client 401 outages).
- **Quarterly Game-Day drills:** (1) Simulate R2 `503` / bad `SHA-256` manifest → verify Level-0 fallback; (2) Simulate poisoned `.dwg` `TEXT` + oversized DXF → verify sandbox rejection; (3) Rotate gateway token under synthetic load.

---

## 4. Single-DRI Critical-Path Schedule & Dated Tripwires

```mermaid
flowchart LR
    T4["T-4w (DRI: /sec)\nP0 Hardening & Worker\n(XSS, HITL, mid-loop 250, CSP)"] --> T3["T-3w (DRI: /uxd)\nWCAG AA, Single Composer,\nnpm test + deploy.yml Gate"]
    T3 --> T2["T-2w (DRI: /sci)\nRun 1 36-miss Audit,\nCalibration & Run 2 / 4B"]
    T2 --> T1["T-1w (DRI: /pm)\nReal-.dwg Pilot (n=10)\n+ License Legal Sign-Off"]
    T1 --> T0["T-48h (DRI: /sre)\nGo/No-Go Review,\nSigned Manifest & Freeze"]
```

| Tripwire Date | Signal | Fallback / Pivot Action |
| :--- | :--- | :--- |
| **`T-3w`** | `mlc_llm` still broken on Python `3.13.18` | Convert saved `merged_hf/` on pinned Python `3.11`/`3.12` container or ship GGUF/Ollama desktop bridge first (do not block web app). |
| **`T-2w`** | `drafting_multi < 65%` or silent wrong-geometry `> 5%` after Run 2 | Promote `Qwen3-4B` or disable auto-drafting multi-op in default `Auto (Local)` (keep `redline` + Level-0 active). |
| **`T-1w`** | Legal rejects GPL-3.0 Worker bundling | Disable bundled `.dwg` WASM on proprietary SKU; ship ASCII `.DXF` + external CLI bridge pending commercial decoder. |

---

## 5. QA Test Pyramid, Anchored `0/1` Rubric & Go/No-Go Gate

| Layer | Live Today (`.github/workflows/ci.yml`) | Missing P0 Gate to Add |
| :--- | :--- | :--- |
| **Static & Types** | `tsc --noEmit`, `cloudflare/tsconfig.json`, `vite build` | Fix `${{ github.head_ref }}` bash injection (`ci.yml:18`); add strict CSP check. |
| **Unit / Hostile Boundary** | `node --test tests/cadEngine.test.ts tests/adk.test.ts` (`17` tests), `ml/tests` (`12` stdlib tests) | Add `"test"` script in `package.json`; gate `.github/workflows/deploy.yml` on tests; add negative XSS, `colorLight`, `locked:false`, omitted-`requireConfirmation`, and `timingSafeEqual` tests. |
| **UI / A11y** | Grep smoke check (`aria-label`, `aria-pressed`, `role="tablist"`, `aria-live`) | Automated contrast/focus/Playwright `alertdialog` `Esc` + focus-return tests. |
| **ML Eval & Dry-Runs** | `eval_trajectories.py --min-abstention-recall 0.95` + pipeline `--dry-run` checks | Add `--min-slice-exec 0.65`, ECE calculation, and real-`.dwg` fixture eval suite. |

- **Anchored `0/1` Receipt Rubric (`intent_summary` / `abstain_reason`):** Score `1` iff non-empty, `<= 200` chars, strictly factual, and names exact layer/entity/pin/stub cause; score `0` for speculation, ungrounded IDs, or truncation.
- **Launch Go/No-Go Bar:** `P0 = 0`, `P1 = 0` in security/legal/exporter/a11y; aggregate exec `>= 80.0%`, every active slice `>= 65.0%`, silent wrong-geometry `<= 5.0%` offline eval (`<= 2.0%` unapproved post-HITL in production), schema validity `>= 95.0%`, abstention recall `>= 95.0%`.

---

## 6. Top Risk Register

| Risk | L / I | Mitigation & Trigger |
| :--- | :---: | :--- |
| **Silent wrong geometry (`12.0%` in Run 1)** | High / High | Audit `18` `arg_or_exec_mismatch` misses before Run 2; require visual diff + HITL on low confidence. |
| **GPL-3.0 `.dwg` bundling** | High / High | Resolve via DWG Decoder Adapter ADR + counsel sign-off before paid distribution. |
| **Corporate laptops lack WebGPU** | High / Med | Instant Core (`102.07 kB` gz) + Level-0 + direct manipulation require zero GPU. |
| **Unmeasured `15–25 min` baseline assumption** | High / Med | Flagged as planning bound until `n=10` real-`.dwg` UXR pilot runs (`5` per core segment). |
| **`mlc_llm` wheel drift on Python `3.13`** | High / Low | GGUF exports via Unsloth; isolate `mlc_llm` in pinned Python `3.11`/`3.12` env. |
