# UI Components (`src/components/`)

| Component | Responsibility |
| :--- | :--- |
| `AgentRail.tsx` | Right-side agentic chat rail implementing progressive disclosure: defaults to zero-config **`Auto (Local)`**; hides runtime profile selector, pinned Ollama URL, deferred gateway URL/token/consent checkbox, trace pills, breaker pills, and `.jsonl` export inside a collapsed **`ADK / Dev`** drawer. Renders `aria-live="polite"` status updates, inline HITL **Approve / Cancel** confirmation card, and 1-click **Undo** chip. |

Design contract: [`docs/LINO_DSL_SPEC.md`](../../docs/LINO_DSL_SPEC.md) (Section 9 — 3-Tier Progressive Disclosure & Accessibility Bar).
