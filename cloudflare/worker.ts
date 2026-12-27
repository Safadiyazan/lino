/**
 * Deferred Cloudflare Worker Gateway & R2 Model Weights Stub.
 *
 * Security Guarantees (fail-closed by default):
 * - CORS origin allowlist (`403` on unlisted origins).
 * - Constant-time Bearer token authentication (`503` if secret unset, `401` if invalid).
 * - Payload byte cap `<= 8192` (`413`) and raw `.dwg`/`.dxf` header blocking (`400`).
 * - Rate-limit / daily spend quota hook (`429` exceeded, `503` on limiter fault).
 * - Upstream API key strictly read from Worker secret (`env.UPSTREAM_API_KEY`).
 * - R2 model shards served with immutable caching and `X-Content-SHA256` digest header.
 */

export interface R2ObjectLike {
  body: BodyInit | null;
  httpMetadata?: { contentType?: string };
  customMetadata?: Record<string, string>;
}

export interface R2BucketLike {
  get(key: string): Promise<R2ObjectLike | null>;
}

export interface CloudflareEnv {
  ALLOWED_ORIGINS?: string;
  LINO_GATEWAY_TOKEN?: string;
  UPSTREAM_API_KEY?: string;
  UPSTREAM_API_BASE?: string;
  UPSTREAM_MODEL?: string;
  R2_WEIGHTS_BUCKET?: R2BucketLike;
}

export interface QuotaCheckResult {
  allowed: boolean;
  reason?: string;
}

export interface GatewayDeps {
  fetchFn?: typeof fetch;
  checkQuota?: (clientId: string) => Promise<QuotaCheckResult>;
}

const MAX_PAYLOAD_BYTES = 8192;
const MAX_OUTPUT_TOKENS = 512;
const RAW_DWG_HEADER_RE = /AC10\d\d/;
const RAW_DXF_HEADER_RE = /SECTION\s+2\s+ENTITIES/i;

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function parseAllowedOrigins(raw: string | undefined): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

function jsonResponse(body: unknown, status: number, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...extraHeaders },
  });
}

export async function handleGatewayRequest(
  request: Request,
  env: CloudflareEnv,
  deps: GatewayDeps = {},
): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get('origin') ?? '';
  const allowedOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  const corsHeaders: Record<string, string> = {};

  if (origin) {
    if (!allowedOrigins.has(origin)) {
      return jsonResponse({ error: 'ORIGIN_FORBIDDEN' }, 403);
    }
    corsHeaders['access-control-allow-origin'] = origin;
    corsHeaders['access-control-allow-methods'] = 'GET, POST, OPTIONS';
    corsHeaders['access-control-allow-headers'] = 'authorization, content-type';
    corsHeaders['vary'] = 'Origin';
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  // GET /weights/:file — immutable R2 model weight delivery with SHA-256 header
  if (request.method === 'GET' && url.pathname.startsWith('/weights/')) {
    if (!env.R2_WEIGHTS_BUCKET) {
      return jsonResponse(
        { error: 'R2_UNBOUND', message: 'TODO: bind R2_WEIGHTS_BUCKET in wrangler.toml.' },
        501,
        corsHeaders,
      );
    }
    const key = url.pathname.slice('/weights/'.length);
    if (!key || key.includes('..') || key.startsWith('/')) {
      return jsonResponse({ error: 'INVALID_WEIGHT_KEY' }, 400, corsHeaders);
    }
    const obj = await env.R2_WEIGHTS_BUCKET.get(key);
    if (!obj || obj.body === null) {
      return jsonResponse({ error: 'WEIGHT_NOT_FOUND' }, 404, corsHeaders);
    }
    const headers: Record<string, string> = {
      ...corsHeaders,
      'cache-control': 'public, max-age=31536000, immutable',
      'content-type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
    };
    const sha256 = obj.customMetadata?.sha256;
    if (sha256) headers['x-content-sha256'] = sha256;
    return new Response(obj.body, { status: 200, headers });
  }

  // POST /v1/chat/completions — authenticated OpenAI-compatible proxy
  if (request.method === 'POST' && url.pathname === '/v1/chat/completions') {
    if (!env.LINO_GATEWAY_TOKEN) {
      return jsonResponse({ error: 'GATEWAY_TOKEN_UNCONFIGURED' }, 503, corsHeaders);
    }
    const auth = request.headers.get('authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!token || !timingSafeEqual(token, env.LINO_GATEWAY_TOKEN)) {
      return jsonResponse({ error: 'UNAUTHORIZED' }, 401, corsHeaders);
    }

    const rawBody = await request.text();
    const byteLen = new TextEncoder().encode(rawBody).byteLength;
    if (byteLen > MAX_PAYLOAD_BYTES) {
      return jsonResponse({ error: 'PAYLOAD_TOO_LARGE', maxBytes: MAX_PAYLOAD_BYTES }, 413, corsHeaders);
    }

    if (RAW_DWG_HEADER_RE.test(rawBody) || RAW_DXF_HEADER_RE.test(rawBody)) {
      return jsonResponse({ error: 'RAW_CAD_FORBIDDEN' }, 400, corsHeaders);
    }

    let parsed: { messages?: unknown; max_tokens?: number };
    try {
      parsed = JSON.parse(rawBody) as { messages?: unknown; max_tokens?: number };
    } catch {
      return jsonResponse({ error: 'INVALID_JSON' }, 400, corsHeaders);
    }
    if (!Array.isArray(parsed.messages) || parsed.messages.length === 0) {
      return jsonResponse({ error: 'MISSING_MESSAGES' }, 400, corsHeaders);
    }

    // Durable quota / daily spend check (fail-closed if limiter throws)
    if (deps.checkQuota) {
      const clientId = request.headers.get('cf-connecting-ip') ?? 'anonymous';
      try {
        const quota = await deps.checkQuota(clientId);
        if (!quota.allowed) {
          return jsonResponse({ error: 'RATE_LIMITED', reason: quota.reason ?? 'Quota exceeded' }, 429, corsHeaders);
        }
      } catch {
        return jsonResponse({ error: 'LIMITER_UNAVAILABLE' }, 503, corsHeaders);
      }
    }

    if (!env.UPSTREAM_API_KEY) {
      return jsonResponse({ error: 'UPSTREAM_KEY_UNCONFIGURED' }, 503, corsHeaders);
    }

    const upstreamBase = (env.UPSTREAM_API_BASE ?? 'https://api.openai.com/v1').replace(/\/$/, '');
    const upstreamModel = env.UPSTREAM_MODEL ?? 'qwen3-4b';
    const upstreamFetch = deps.fetchFn ?? fetch;
    const maxTokens = Math.min(MAX_OUTPUT_TOKENS, Math.max(32, Math.floor(parsed.max_tokens ?? 256)));
    const upstreamRes = await upstreamFetch(`${upstreamBase}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${env.UPSTREAM_API_KEY}`,
      },
      body: JSON.stringify({
        model: upstreamModel,
        temperature: 0,
        max_tokens: maxTokens,
        messages: parsed.messages,
      }),
    });

    const upstreamText = await upstreamRes.text();
    return new Response(upstreamText, {
      status: upstreamRes.status,
      headers: { ...corsHeaders, 'content-type': 'application/json; charset=utf-8' },
    });
  }

  return jsonResponse({ error: 'NOT_FOUND' }, 404, corsHeaders);
}

export default {
  fetch(request: Request, env: CloudflareEnv): Promise<Response> {
    return handleGatewayRequest(request, env);
  },
};
