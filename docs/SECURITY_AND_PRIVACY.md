# Lino — Security, Privacy & License Charter

## 1. Four-Zone Trust Boundary Keeps Raw CAD Inside Browser Memory

```mermaid
flowchart LR
    Z1["Zone 1: Untrusted Inputs\n(.dwg/.dxf text, filenames, prompts)"] --> Z2["Zone 2: Sanitize & Guard\n(<SCENE_DATA> fence, L1/L2, PII scrub)"]
    Z2 --> Z3["Zone 3: Untrusted Model Output\n(Lino-IR v1.0.0 JSON)"]
    Z3 --> Z4["Zone 4: Trusted Fail-Closed Core\n(Validator + HITL + Atomic Kernel)"]
```

Raw `.dwg`/`.dxf` binaries never leave browser memory. Only a sanitized `<SCENE_DATA>` digest (`P99 = 344`, `max = 345 < 600` tokens, zero vertex arrays) crosses an optional external endpoint when the user explicitly opts in.

---

## 2. STRIDE Matrix Splits Verified Live Controls From Open P0 Blockers

> **Zero-spin rule:** Controls listed in *Open P0 Hardening Blockers* are **not live today** and gate external customer pilots or public gateway launch.

| Threat | Attack Vector | Verified Live Today | Open P0 Hardening Blockers (Exact Location) |
| :--- | :--- | :--- | :--- |
| **Tampering / Prompt Injection** | Instructions in DWG `TEXT`, filenames, bidi/RTL overrides, unknown JSON keys | `sanitizeDrawingText()` strips control/bidi chars (`\u202a–\u202e`, `\u2066–\u2069`), `<`/`>`, override phrases; `<SCENE_DATA>` tagged untrusted. | `src/engine/validator.ts:216-218` snapshots once & allows unknown keys → emit strict JSON Schema 2020-12 (`additionalProperties: false`) and enforce sequential state-threaded validation. |
| **Output XSS / HTML Injection** | Malicious layer colors/names, pin text, or SVG attribute breakout | `escapeHtml()` escapes `&`, `<`, `>`, `"` in text fields (`src/engine/exporter.ts:90`). | `src/engine/exporter.ts:20,44,125,184` interpolates `layer.colorLight` **unescaped** into SVG & `style` attributes, omits `'` in `escapeHtml()`, uses `window.open()` + `document.write()` + inline `onclick="window.print()"`. Add strict hex allowlist, full HTML/attr escaping, Blob/iframe print flow, and XSS regression tests. |
| **Info Disclosure / SSRF / CSP** | Arbitrary local port probing, raw CAD egress, external fonts, leaked emails/tokens | `validateAdkEndpoint()` requires explicit consent for HTTPS; `redactSecrets()` scrubs keys/emails from error text; zero raw vertices in `SceneDigest`. | `src/adk/router.ts:10,43` allows empty port (`''`, matching localhost `80`/`443`) → pin strictly to `11434`. `index.html:7-10` loads external web fonts with **no CSP** → self-host fonts + ship strict CSP (`connect-src` allowlist). `App.tsx:254,400` ignores `exportJob.hideLayers`; `App.tsx:1629,1846` forces pins on export. |
| **DoS / Resource Exhaustion** | Chained `offset_entities` (`2^20`), `scale=1000`, huge DXF/DWG, hung WebLLM | `DSL_LIMITS` (`20` cmds, `256` pts, `100` IDs); post-exec `±1e6` rollback; `20 s / 12 s / 25 s` HTTP timeouts; breaker (`2` faults / `60 s`). | `src/engine/cadEngine.ts:614-679` checks `MAX_CREATED_ENTITIES_PER_BATCH = 250` **post-loop** (move mid-loop); cap absent in `ml/lino_ml/engine.py:427-437`. `src/engine/dxfParser.ts` is uncapped. `src/adk/router.ts:204` ignores `AbortSignal` on WebLLM. Add Worker size/timeout watchdog + guaranteed `dwg_free()`. |
| **Destructive / Bypassed HITL** | Omitted `requireConfirmation`, unlocked layers, silent pin deletion | Inline **Approve / Cancel** card in `AgentRail` for flagged ops. | `src/engine/cadEngine.ts:256` **fails open** when `requireConfirmation` is omitted (invert to default `true`). `Layer.locked` unchecked on `add_*`, `offset_entities.targetLayer`, and `locked: false` unlock. Bind approval to batch SHA-256 capability. |
| **Gateway Abuse (`cloudflare/worker.ts`)** | Unauth weight scraping, body-bomb OOM, timing leak, runaway spend | CORS allowlist (`403`), `max_tokens <= 512`, raw CAD header blocker (`400`). | `:47-48` `timingSafeEqual` early-returns on length mismatch (**token-length leak**). `:98-122` `GET /weights/:file` has **no auth**. `:135` calls `request.text()` **before** `8 KB` cap check. `:156` skips quota when `deps.checkQuota` is unbound (**fails open in default `fetch()`**). No upstream fetch `AbortSignal` timeout. |
| **CI Supply Chain** | Branch-name script injection, untested deploy | Typechecks + unit tests + eval recall gate run in `.github/workflows/ci.yml`. | `.github/workflows/ci.yml:18` interpolates `${{ github.head_ref || github.ref_name }}` directly in bash (pass via `env:`). `package.json` lacks `npm test`; `.github/workflows/deploy.yml` deploys without gating on tests. |

---

## 3. Data Retention, Erasure, and License Hygiene

- **Trace buffer (`schema/lino-trace.v1.json:9`):** Capped at `200` entries in browser memory with **`retentionTtlDays: 90`** *(not `7` days; zero automatic TTL eviction code runs today)*. `purgeWorkspaceData()` exists at `src/adk/harness.ts:487` but is **not yet wired** to a button in `AgentRail`.
- **Synthetic corpora:** Gitignored under `ml/data/generated/`, stamped with `retention_ttl_days: 90`.
- **Secrets:** Optional `TEACHER_API_KEY` (offline ML) and `UPSTREAM_API_KEY` / `LINO_GATEWAY_TOKEN` (deferred Worker) live strictly in environment secrets — never committed or bundled client-side.
- **License truth (`LICENSE:1-2`):** App code is **`Apache-2.0`** (not MIT); `Qwen3` weights are **`Apache-2.0`**. **`@mlightcad/libredwg-web` is GPL-3.0.** Web Worker isolation alone does **not** eliminate GPL-3.0 copyleft obligations for a bundled proprietary distribution — resolve via the **DWG Decoder Adapter ADR** in [`BRAND_AND_GTM.md`](BRAND_AND_GTM.md) (option A: open-source `Apache-2.0` core + user-installed/separate GPL process; option B: commercial/permissive clean-room `.dwg` decoder for closed enterprise SKUs; legal sign-off required before paid distribution).
- **Verified Run 1 GGUF artifact integrity:** `merged_hf.Q4_K_M.gguf` (`1,107,415,264` bytes) SHA-256 = `faddfac91678fb1ecbaf9804db4700c21f5f441e1397670aae81425850b2162b` (exact 64-hex, `1,056.11 MiB`; recorded from Colab Run 1 `manifest.sha256.json` — `ml/outputs/` is gitignored and not committed locally).
