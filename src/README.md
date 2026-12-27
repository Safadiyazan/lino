# Web Application Source (`src/`)

Zero-install, browser-local React + TypeScript client built with Vite. All geometry parsing, command validation, execution, and optional WebGPU inference run locally without uploading raw `.dwg`/`.dxf` binaries.

## Dependency Direction

```mermaid
flowchart TD
    UI["App.tsx / components/"] --> ADK["adk/\n(Orchestration, Guardrails, Router)"]
    ADK --> Svc["services/aiClient.ts\n(LinoAgentRuntime Seam)"]
    ADK --> Eng["engine/\n(Pure CAD Kernel, Validator, Parsers)"]
    Svc --> Eng
    Eng --> Types["types/cad.ts"]
```

| Subfolder | Responsibility |
| :--- | :--- |
| [`adk/`](adk/README.md) | Browser ADK (`Perceive -> Plan -> Act -> Observe`), circuit-breaker routing, 4-layer guardrails, HITL confirmation hold, redacted trace ring buffer. |
| [`components/`](components/README.md) | Extracted UI components (`AgentRail.tsx` with `Auto (Local)` default and collapsed `ADK / Dev` drawer). |
| [`engine/`](engine/README.md) | Pure deterministic 2D CAD engine, fail-closed validator, `.DWG`/`.DXF` parsers, OSNAP helpers, `SceneDigest` sanitizer, `.PDF`/`.SVG` exporter. |
| `services/` | `aiClient.ts` — `LinoAgentRuntime` adapter seam (WebLLM / OpenAI-compatible / Level-0 fallback) with max-1 self-correction. |
| `types/` | Shared domain types (`SceneGraph`, `CadEntity`, `Layer`, `ReviewPin`). |
| `data/` | Default sample sheet (`H-101` residential plan). |
| `worker/` | Reserved Web Worker boundary for isolated `.dwg` WASM decoding. |
