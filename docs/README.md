# Documentation Index (`docs/`)

Recommended reading order for reviewers, technical leads, and investors:

## Proposal Packet (Concise Executive & `/xfn` Suite)

| Document | Lens | Purpose |
| :--- | :--- | :--- |
| **[`PROPOSAL.md`](PROPOSAL.md)** | Executive / `/pm` | Summary, `X-Y-Z` positioning, system topology, Two-Tier Footprint, Run 1 `76.0%` results, goals/non-goals, trade-offs. |
| **[`PRFAQ.md`](PRFAQ.md)** | `/pm` + `/pmm` | Working-backwards press release and 10 sharp customer + internal stakeholder FAQs. |
| **[`MARKET_AND_SEGMENTS.md`](MARKET_AND_SEGMENTS.md)** | `/pm` + `/uxr` | Bottom-up market thesis, 4 user segments/personas, workarounds, and UXR validation plan. |
| **[`COMPETITORS_AND_POSITIONING.md`](COMPETITORS_AND_POSITIONING.md)** | `/pmm` + `/pm` | Category-level competitive matrix, positioning wedge, and defensible moat. |
| **[`BRAND_AND_GTM.md`](BRAND_AND_GTM.md)** | `/pmm` + `/partner` | Brand identity, 3-phase GTM rollout, pricing hypotheses, and distribution channels. |
| **[`PRD_AND_FEASIBILITY.md`](PRD_AND_FEASIBILITY.md)** | `/pm` + `/tl` | P0/P1/P2 requirements, acceptance criteria, and technical feasibility/judgement scorecard. |
| **[`SYSTEM_DESIGN.md`](SYSTEM_DESIGN.md)** | `/tl` + `/swe` | 1-page architecture, one-way vs. two-way doors, alternatives with crossover thresholds, resource physics, failure containment. |
| **[`SECURITY_AND_PRIVACY.md`](SECURITY_AND_PRIVACY.md)** | `/sec` | 4-zone trust boundaries, STRIDE threat matrix, zero raw CAD egress, retention/erasure, license hygiene. |
| **[`EVALUATION_AND_SCIENCE.md`](EVALUATION_AND_SCIENCE.md)** | `/sci` | Zero-leakage splits, baseline-to-Run-1 ladder, failure taxonomy, calibration, Run 2 & `Lino-S` Gate 0 protocol. |
| **[`OPERATIONS_AND_RISKS.md`](OPERATIONS_AND_RISKS.md)** | `/sre` + `/qa` + `/tpm` | SLOs, graceful degradation, risk register, CI verification gates, instant rollback playbook. |

## Deep-Dive Specifications & Logs

| Document | Purpose |
| :--- | :--- |
| **[`LINO_DSL_SPEC.md`](LINO_DSL_SPEC.md)** | Formal language design doc for `Lino-IR v1.0.0` (frozen wire contract) and `Lino-S` (lossless S-expression RFC), hardening backlog, and 3-tier UX spec. |
| **[`ADK_PLAN.md`](ADK_PLAN.md)** | Browser + Python stdlib ADK architecture (`Perceive -> Plan -> Act -> Observe`), circuit-breaker routing, guardrails, and the `Qwen3`-only ADR. |
| **[`LLM_ARCHITECTURE.md`](LLM_ARCHITECTURE.md)** | Small-LLM modeling workbench, split methodology, baseline ladder, and threat model. |
| **[`ADK_COLAB_AND_CLOUDFLARE.md`](ADK_COLAB_AND_CLOUDFLARE.md)** | Operator guide for hosted GPU training notebooks and deferred stateless edge gateway deployment. |
| **[`TODO.md`](TODO.md)** | Completed milestones, Phase 1/2 roadmap, and `v1.0.1` / `v1.1` hardening checklist. |
| **[`../ml/reports/qwen3_1_7b_colab_run1.md`](../ml/reports/qwen3_1_7b_colab_run1.md)** | Verified Run 1 Tesla T4 training telemetry, GGUF export manifest, issues fixed, and `76.0%` benchmark report. |
