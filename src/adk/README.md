# Browser ADK (`src/adk/`)

TypeScript Agent Development Kit mirroring [`ml/lino_adk/`](../../ml/lino_adk/README.md). Orchestrates `LinoAgentRuntime` via its `CompletionFn` seam so `src/services/aiClient.ts` and `src/engine/*` remain decoupled and unmodified.

| File | Responsibility |
| :--- | :--- |
| `types.ts` | Canonical trace types matching [`schema/lino-trace.v1.json`](../../schema/lino-trace.v1.json). |
| `skills.ts` | `AdkSkillRegistry` over `PACK_REGISTRY` (active `drafting` & `redline` packs only; zero prompt bloat). |
| `guardrails.ts` | 4-layer safety: L1 injection/bidi/secret scrubbing, L2 pack scope, L3 validator, L4 HITL confirmation flag. |
| `router.ts` | `AdkModelRouter` + `AdkCircuitBreaker` (`2` consecutive faults, `60 s` cooldown, `25 s` total cascade deadline, pinned `localhost:11434` Ollama port, explicit consent for external HTTPS). |
| `harness.ts` | `LinoAdkHarness` — `Perceive -> Plan -> Act -> Observe`, HITL pending approval hold, atomic rollback, `200`-entry redacted trace ring buffer. |
| `index.ts` | Barrel exports. |

See [`docs/ADK_PLAN.md`](../../docs/ADK_PLAN.md) for the full architecture diagram and `Qwen3`-only ADR.
