# Lino ADK Cloudflare Gateway (Deferred Stub)

Stateless proxy + R2 model weights stub for optional hosted OpenAI-compatible inference and zero-egress `Qwen3` WebLLM shard hosting.

- Kept completely outside the static GitHub Pages build (`vite build` / root `tsconfig.json`).
- Typechecked in CI via `npx tsc --noEmit -p cloudflare/tsconfig.json`.
- Behavior tested offline in `tests/adk.test.ts` (CORS `403`, auth `401`/`503`, `8 KB` cap `413`, raw `.dwg`/`.dxf` block `400`, rate-limit `429`, mock upstream `200`, R2 immutable headers `200`).
- Full deployment steps: see [`../docs/ADK_COLAB_AND_CLOUDFLARE.md`](../docs/ADK_COLAB_AND_CLOUDFLARE.md).
