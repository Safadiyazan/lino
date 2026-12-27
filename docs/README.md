# Documentation Index (`docs/`)

Recommended reading order for engineers, technical leads, and reviewers:

| Document | Purpose |
| :--- | :--- |
| **[`PROPOSAL.md`](PROPOSAL.md)** | Executive summary, `X-Y-Z` positioning, system diagram, Run 1 benchmark results, goals/non-goals, and trade-offs. |
| **[`LINO_DSL_SPEC.md`](LINO_DSL_SPEC.md)** | Formal language design doc for `Lino-IR v1.0.0` (frozen wire contract) and `Lino-S` (lossless S-expression RFC), hardening backlog, resource physics, ablation protocol, security DFD, and UX disclosure spec. |
| **[`ADK_PLAN.md`](ADK_PLAN.md)** | Browser + Python stdlib ADK architecture (`Perceive -> Plan -> Act -> Observe`), circuit-breaker routing, guardrails, and the `Qwen3`-only ADR. |
| **[`LLM_ARCHITECTURE.md`](LLM_ARCHITECTURE.md)** | Small-LLM modeling workbench, zero-leakage split methodology, baseline ladder, and threat model. |
| **[`ADK_COLAB_AND_CLOUDFLARE.md`](ADK_COLAB_AND_CLOUDFLARE.md)** | Operator guide for hosted GPU training notebooks and deferred stateless edge gateway deployment. |
| **[`TODO.md`](TODO.md)** | Completed milestones, Phase 1/2 roadmap, and `v1.0.1` / `v1.1` hardening checklist. |
| **[`../ml/reports/qwen3_1_7b_colab_run1.md`](../ml/reports/qwen3_1_7b_colab_run1.md)** | Verified Run 1 Tesla T4 training telemetry, GGUF export manifest, issues fixed, and `76.0%` benchmark report. |
