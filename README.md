# Lino

> Zero-install, prompt-driven 2D CAD in the browser.  
> **Drop a DWG. Prompt the change. Export in seconds.**

This repository currently contains the **client-side static UI concept mock**, configured to deploy via GitHub Pages at **`https://safadiyazan.github.io/lino/`**.

## What's Included (Mock v0.1)
- **Precision Minimalism UI** — Light (**Drafting Paper**) and Dark (**Studio Slate**) themes inspired by Google, McKinsey, Autodesk, and Figma.
- **Interactive 2D Canvas** — Pan (drag), zoom (scroll), click-to-select entities, live `X, Y` coordinate HUD (`JetBrains Mono`, `tabular-nums`).
- **Layers Drawer & Properties Panel** — Toggle layer visibility and inspect entity handles, types, lengths, and areas.
- **AI Command Bar (`Cmd/Ctrl + K`)** — Deterministic mock execution with principal-engineer receipts (e.g., offsetting the curb onto `SIDEWALK`, hiding layers, zooming to extents).
- **Stubbed Architecture with `TODO` Tags**:
  - [`src/worker/dwgParser.worker.ts`](src/worker/dwgParser.worker.ts) — LibreDWG WASM Web Worker stub
  - [`src/engine/cadEngine.ts`](src/engine/cadEngine.ts) — `rbush` / `clipper2-js` / Immer engine stub
  - [`src/engine/exporter.ts`](src/engine/exporter.ts) — DXF / SVG / PDF exporter stub
  - [`src/services/aiClient.ts`](src/services/aiClient.ts) — BYOK & proxy AI client stub
  - [`cloudflare/worker.ts`](cloudflare/worker.ts) — Stateless Cloudflare Worker proxy placeholder

See [`docs/TODO.md`](docs/TODO.md) for the full Phase 1 & Phase 2 checklist.

## Local Development

```bash
npm install
npm run dev
```

## Build & Typecheck

```bash
npm run typecheck
npm run build
```

## GitHub Pages Deployment
Push to `main` to trigger [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). Make sure **Settings → Pages → Source** is set to **GitHub Actions**.