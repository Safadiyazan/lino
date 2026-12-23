/**
 * Cloudflare Worker Stateless AI Proxy (Placeholder).
 *
 * TODO (Phase 2 - Cloudflare Setup):
 * 1. Initialize Wrangler (`wrangler.toml`) and deploy to Cloudflare Workers.
 * 2. Configure secret bindings (`GEMINI_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY`).
 * 3. Add CORS allowlist for `https://safadiyazan.github.io` and custom domain.
 * 4. Add IP / token-based rate limiting and Supabase Auth JWT verification for Pro tier.
 * 5. Never log or persist user prompt geometry payloads.
 */

export interface Env {
  ALLOWED_ORIGIN?: string;
  // GEMINI_API_KEY: string;
  // OPENAI_API_KEY: string;
}

export default {
  async fetch(_request: Request, _env: Env): Promise<Response> {
    return new Response(
      JSON.stringify({
        status: 'not_configured',
        message: 'TODO: Wire up stateless LLM proxy in Cloudflare Workers.',
      }),
      {
        status: 501,
        headers: { 'content-type': 'application/json' },
      },
    );
  },
};
