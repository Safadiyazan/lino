# Documentation Index (`docs/`)

Recommended reading order for reviewers, technical leads, security counsel, and investors. Each document owns one canonical lens — numbers link back to single-source truth in [`PROPOSAL.md`](PROPOSAL.md) and [`../ml/reports/qwen3_1_7b_colab_run1.md`](../ml/reports/qwen3_1_7b_colab_run1.md).

## Canonical Proposal Packet (L7 `/xfn` Suite)

| Document | Primary Owner / Lens | Scope |
| :--- | :--- | :--- |
| **[`PROPOSAL.md`](PROPOSAL.md)** | Executive / `/pm` | Summary, `X-Y-Z` framing, canonical metrics table, `Apache-2.0`, kill/pivot gates, steelmanned dissent, Decision Ask. |
| **[`PRFAQ.md`](PRFAQ.md)** | `/pm` + `/pmm` | Working-backwards press release, truthful unshipped status notes, 10 customer/IT/legal/exec FAQs. |
| **[`MARKET_AND_SEGMENTS.md`](MARKET_AND_SEGMENTS.md)** | `/pm` + `/uxr` | Bottom-up cohort math, evidence map, non-leading `n=5`/segment real-`.dwg` pilot protocol, error-trust matrix. |
| **[`COMPETITORS_AND_POSITIONING.md`](COMPETITORS_AND_POSITIONING.md)** | `/pmm` + `/pm` | 7-row category teardown (incl. `$0` desktop `.dwg` viewers), real-`.dwg` fidelity gaps, moat. |
| **[`BRAND_AND_GTM.md`](BRAND_AND_GTM.md)** | `/pmm` + `/partner` | DWG Decoder Adapter ADR (`Apache-2.0` vs. GPL-3.0), veto-holder map, pilot data ladder, give-get & air-gapped SKU. |
| **[`PRD_AND_FEASIBILITY.md`](PRD_AND_FEASIBILITY.md)** | `/pm` + `/tl` | Reconciled P0/P1/P2 cutline, edge-context resilience matrix, honest feasibility scorecard. |
| **[`UX_AND_ACCESSIBILITY.md`](UX_AND_ACCESSIBILITY.md)** | `/uxd` + `/uxr` | Workspace IA gaps, 5-state interaction matrix, 3-tier disclosure, live WCAG 2.1 AA contrast/focus/ARIA audit. |
| **[`SYSTEM_DESIGN.md`](SYSTEM_DESIGN.md)** | `/tl` + `/swe` | Live-vs-target seams table, `343.27 kB` / `102.07 kB` gz + duplicate WASM, 1x/Mid/10x resource physics, doors & breakers. |
| **[`SECURITY_AND_PRIVACY.md`](SECURITY_AND_PRIVACY.md)** | `/sec` | 4-zone trust boundary, **Verified Live vs. Open P0** STRIDE matrix, `Apache-2.0` & GPL-3.0 license truth, 64-hex hash. |
| **[`EVALUATION_AND_SCIENCE.md`](EVALUATION_AND_SCIENCE.md)** | `/sci` | `3`-epoch (`297`-step) Run 1 correction, synthetic scope caveat, `12.0%` silent wrong-geometry, pre-Run-2 diagnostics, power math. |
| **[`OPERATIONS_AND_RISKS.md`](OPERATIONS_AND_RISKS.md)** | `/sre` + `/qa` + `/tpm` | Dual-mode telemetry, 28-day SLOs/error budgets, canary/kill-switch, critical-path DAG, tripwires, QA Go/No-Go bar. |

## Deep-Dive Specifications & Logs

| Document | Purpose |
| :--- | :--- |
| **[`LINO_DSL_SPEC.md`](LINO_DSL_SPEC.md)** | Formal language spec for `Lino-IR v1.0.0` (wire contract) and `Lino-S` (lossless S-expression RFC), hardening backlog. |
| **[`ADK_PLAN.md`](ADK_PLAN.md)** | Browser + Python stdlib ADK architecture (`Perceive -> Plan -> Act -> Observe`), circuit-breaker routing, `Qwen3`-only ADR. |
| **[`LLM_ARCHITECTURE.md`](LLM_ARCHITECTURE.md)** | Small-LLM workbench design, split methodology, baselines, and modeling trade-offs. |
| **[`ADK_COLAB_AND_CLOUDFLARE.md`](ADK_COLAB_AND_CLOUDFLARE.md)** | Hosted GPU training guide (Py `3.13` GGUF vs. Py `3.11`/`3.12` `mlc_llm`) and deferred Worker deployment checklist. |
| **[`TODO.md`](TODO.md)** | Single reconciled backlog: Completed, P0 Launch Blockers, P1 Expansion, P2 Deferred. |
| **[`../ml/reports/qwen3_1_7b_colab_run1.md`](../ml/reports/qwen3_1_7b_colab_run1.md)** | Verified Run 1 Tesla T4 telemetry (`3` epochs / `297` steps), exact 64-hex GGUF manifest, and `76.0%` benchmark report. |
