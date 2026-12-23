# Lino — Implementation TODOs & Roadmap

This repository currently hosts the **static UI concept mock** for `https://safadiyazan.github.io/lino/`.
Complex engines, WASM parsing, and Cloudflare infrastructure are intentionally stubbed with `TODO` tags.

## Phase 1: Core Client-Side CAD Engine
- [ ] **LibreDWG WASM Worker** ([`src/worker/dwgParser.worker.ts`](../src/worker/dwgParser.worker.ts))
  - Install `@mlightcad/libredwg-web` and serve `libredwg.wasm` from `/public/wasm/`.
  - Lazy-load WASM on first drag-and-drop and cache via CacheStorage.
  - Keep execution isolated inside the Web Worker for GPL-3.0 hygiene.
  - Call `libredwg.dwg_free(dwgStruct)` in `finally` to prevent heap leaks.
- [ ] **WebGL2 2D Viewport**
  - Replace the SVG mock canvas in [`src/App.tsx`](../src/App.tsx) with Three.js (`OrthographicCamera` + batched `LineSegments` / `LineSegments2`).
  - Maintain 60fps pan/zoom up to 50,000 segments.
- [ ] **Geometry & Spatial Indexing** ([`src/engine/cadEngine.ts`](../src/engine/cadEngine.ts))
  - Add `rbush` 2D R-Tree for window/crossing selection and OSNAP (endpoint, midpoint, center).
  - Add `clipper2-js` for true polyline offsets, fillets, and booleans.
  - Add Zustand + Immer for atomic Undo/Redo transaction history.
- [ ] **Client-Side Export** ([`src/engine/exporter.ts`](../src/engine/exporter.ts))
  - Implement ASCII DXF (AC1015 / R2000) serializer.
  - Implement clean SVG export respecting layer visibility.
  - Integrate `jsPDF` for scaled vector PDF plotting.
- [ ] **BYOK AI Command Bar** ([`src/services/aiClient.ts`](../src/services/aiClient.ts))
  - Add settings dialog for user-supplied API keys (Gemini, OpenAI, Anthropic).
  - Serialize structural metadata only (never raw DWG geometry).

## Phase 2: Cloudflare & Managed Services
- [ ] **Cloudflare Worker AI Proxy** ([`cloudflare/worker.ts`](../cloudflare/worker.ts))
  - Add `wrangler.toml` and deploy stateless proxy (~30 LOC).
  - Configure secret bindings (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`).
  - Add CORS allowlist (`https://safadiyazan.github.io` + custom domain) and rate limiting.
- [ ] **Auth & Billing**
  - Add Supabase Auth / Google SSO for hosted AI credit quotas.
  - Wire Paddle or Lemon Squeezy for Pro tier subscriptions.
