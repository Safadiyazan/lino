# Python ADK (`ml/lino_adk/`)

Python 3.12 **stdlib-only** (zero third-party pip dependencies) Agent Development Kit mirroring [`src/adk/`](../../src/adk/README.md).

| Module | Responsibility |
| :--- | :--- |
| `config.py` | Loads [`schema/lino-trace.v1.json`](../../schema/lino-trace.v1.json), `MODEL_REGISTRY` (`Qwen3-1.7B/4B/8B` + optional `teacher-openai-compat`), SSRF-safe `validate_endpoint()`, and `load_api_key("TEACHER_API_KEY")`. |
| `skills.py` | Declarative `SkillRegistry` exposing active `drafting` & `redline` packs. |
| `guardrails.py` | 4-layer input/output guardrails, PII/secret redaction, HITL confirmation check. |
| `router.py` | `AdkModelRouter` + `ProviderCircuitBreaker` with total cascade deadline. |
| `agents.py` | `TriageAgent`, `DraftingSpecialist`, `RedlineReviewer`, and `LinoAdkRunner` (`Perceive -> Plan -> Act -> Observe`, max-1 JSON self-repair separate from transport errors, rollback, ring buffer). |
| `distill.py` | Optional model-agnostic offline paraphraser (`TEACHER_API_KEY`) with `assert_disjoint_from_eval()` zero-leakage gate and `retention_ttl_days: 90`. |
| `eval_trajectories.py` | Symmetric evaluation harness (`verified_exec_success / total_eligible_prompts`, Wilson 95% CIs, abstention P/R/F1, repair/rollback rates, latency quantiles, failure taxonomy). |
| `colab_utils.py` | Hosted-GPU wrapper with live subprocess streaming (`_run_cmd`), dataset prep, baseline eval, optional paraphrasing, training, export, and `write_sha256_manifest()`. |

```bash
PYTHONPATH=ml python3 -m lino_adk.colab_utils --dry-run
PYTHONPATH=ml python3 -m lino_adk.eval_trajectories \
  --eval-file ml/data/golden_eval.jsonl \
  --provider level1-deterministic \
  --min-abstention-recall 0.95
```
