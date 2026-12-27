import type { CompletionFn } from '../services/aiClient.ts';
import type {
  AdkCircuitState,
  AdkMessage,
  AdkProviderConfig,
  AdkProviderId,
  AdkTransportFn,
} from './types.ts';

const PINNED_LOCAL_OLLAMA_PORTS = new Set(['11434', '']);
const PINNED_EXTERNAL_HOSTS = new Set(['api.openai.com']);

export const DEFAULT_MODEL_IDS: Record<Exclude<AdkProviderId, 'level0-deterministic'>, string> = {
  'qwen3-1.7b-webgpu': 'Qwen3-1.7B-q4f16_1-MLC',
  'qwen3-4b-webgpu': 'Qwen3-4B-q4f16_1-MLC',
  'qwen3-local-ollama': 'lino-qwen3-1.7b',
  'edge-gateway-openai': 'qwen3-4b',
};

interface WebLlmLike {
  chat: {
    completions: {
      create: (opts: unknown) => Promise<{ choices: Array<{ message: { content: string } }> }>;
    };
  };
  unload?: () => Promise<void>;
}

/**
 * Enforce SSRF & consent boundaries on router endpoints.
 * - Localhost Ollama is pinned to port 11434 (prevents arbitrary local-port probing).
 * - External HTTPS origins (allowlisted OpenAI-compatible API or *.workers.dev gateway) require explicit user consent.
 */
export function validateAdkEndpoint(rawUrl: string, allowExternalConsent: boolean): string {
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === 'localhost' || host === '127.0.0.1';

  if (isLoopback) {
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Disallowed local protocol "${parsed.protocol}".`);
    }
    if (!PINNED_LOCAL_OLLAMA_PORTS.has(parsed.port)) {
      throw new Error(`Local endpoint port "${parsed.port}" is not pinned for Ollama (use 11434).`);
    }
    return parsed.toString().replace(/\/$/, '');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error(`External endpoint "${parsed.origin}" must use HTTPS.`);
  }
  if (!allowExternalConsent) {
    throw new Error('External gateway egress requires explicit user consent.');
  }
  const isPinned = PINNED_EXTERNAL_HOSTS.has(host) || host.endsWith('.workers.dev');
  if (!isPinned) {
    throw new Error(`Host "${host}" is not in the pinned ADK egress allowlist.`);
  }
  return parsed.toString().replace(/\/$/, '');
}

export class AdkCircuitBreaker {
  private failures = 0;
  private lastFailureMs = 0;
  readonly provider: AdkProviderId;
  readonly threshold: number;
  readonly cooldownMs: number;

  constructor(provider: AdkProviderId, threshold = 2, cooldownMs = 60_000) {
    this.provider = provider;
    this.threshold = Math.max(1, threshold);
    this.cooldownMs = Math.max(100, cooldownMs);
  }

  canAttempt(now = Date.now()): boolean {
    if (this.failures < this.threshold) return true;
    return now - this.lastFailureMs >= this.cooldownMs;
  }

  recordSuccess(): void {
    this.failures = 0;
    this.lastFailureMs = 0;
  }

  recordFailure(now = Date.now()): void {
    this.failures += 1;
    this.lastFailureMs = now;
  }

  snapshot(now = Date.now()): AdkCircuitState {
    let state: AdkCircuitState['state'] = 'closed';
    if (this.failures >= this.threshold) {
      state = now - this.lastFailureMs >= this.cooldownMs ? 'half-open' : 'open';
    }
    return {
      provider: this.provider,
      state,
      failures: this.failures,
      lastFailureMs: this.lastFailureMs,
      cooldownMs: this.cooldownMs,
    };
  }
}

export interface AdkRouterOptions {
  providers: AdkProviderConfig[];
  breakerThreshold?: number;
  breakerCooldownMs?: number;
  totalDeadlineMs?: number;
  nowFn?: () => number;
  transportFn?: AdkTransportFn;
}

/**
 * Multi-provider model router with per-provider circuit breakers, single-active
 * WebLLM lifecycle (`dispose()` before swap), and total cascade deadline.
 *
 * Designed to be injected into `LinoAgentRuntime` via its `CompletionFn` seam so
 * breakers observe raw transport faults (HTTP 429/5xx, timeout, WebGPU unavailable)
 * without confusing healthy `pack: "abstain"` responses with outages.
 */
export class AdkModelRouter {
  private providers: AdkProviderConfig[];
  private readonly breakers = new Map<AdkProviderId, AdkCircuitBreaker>();
  private readonly totalDeadlineMs: number;
  private readonly nowFn: () => number;
  private readonly transportFn?: AdkTransportFn;
  private activeWebLlm: WebLlmLike | null = null;
  private activeWebLlmModelId: string | null = null;
  private webLlmLoadPromise: Promise<WebLlmLike> | null = null;
  lastUsedProvider: AdkProviderId = 'level0-deterministic';

  constructor(opts: AdkRouterOptions) {
    this.providers = [...opts.providers];
    this.totalDeadlineMs = Math.max(500, opts.totalDeadlineMs ?? 25_000);
    this.nowFn = opts.nowFn ?? (() => Date.now());
    this.transportFn = opts.transportFn;

    const threshold = opts.breakerThreshold ?? 2;
    const cooldown = opts.breakerCooldownMs ?? 60_000;
    for (const p of this.providers) {
      this.breakers.set(p.id, new AdkCircuitBreaker(p.id, threshold, cooldown));
    }
  }

  setProviders(providers: AdkProviderConfig[]): void {
    this.providers = [...providers];
    for (const p of providers) {
      if (!this.breakers.has(p.id)) {
        this.breakers.set(p.id, new AdkCircuitBreaker(p.id));
      }
    }
  }

  getCircuitStates(): AdkCircuitState[] {
    const now = this.nowFn();
    return this.providers.map((p) => {
      let br = this.breakers.get(p.id);
      if (!br) {
        br = new AdkCircuitBreaker(p.id);
        this.breakers.set(p.id, br);
      }
      return br.snapshot(now);
    });
  }

  private async ensureWebLlm(modelId: string): Promise<WebLlmLike> {
    if (this.activeWebLlm && this.activeWebLlmModelId === modelId) {
      return this.activeWebLlm;
    }
    // Single-active WebLLM invariant: unload previous weights before allocating new model in VRAM.
    if (this.activeWebLlm && this.activeWebLlmModelId !== modelId) {
      await this.dispose();
    }
    if (!this.webLlmLoadPromise) {
      this.webLlmLoadPromise = (async () => {
        const pkgName = '@mlc-ai/web-llm';
        const mod = (await import(/* @vite-ignore */ pkgName)) as {
          CreateMLCEngine: (id: string) => Promise<WebLlmLike>;
        };
        const engine = await mod.CreateMLCEngine(modelId);
        this.activeWebLlm = engine;
        this.activeWebLlmModelId = modelId;
        return engine;
      })().finally(() => {
        this.webLlmLoadPromise = null;
      });
    }
    return this.webLlmLoadPromise;
  }

  async dispose(): Promise<void> {
    if (this.activeWebLlm?.unload) {
      await this.activeWebLlm.unload();
    }
    this.activeWebLlm = null;
    this.activeWebLlmModelId = null;
    this.webLlmLoadPromise = null;
  }

  private async invokeProvider(
    cfg: AdkProviderConfig,
    messages: AdkMessage[],
    signal: AbortSignal,
  ): Promise<string> {
    if (this.transportFn) {
      return this.transportFn(cfg, messages, signal);
    }

    if (cfg.id === 'qwen3-1.7b-webgpu' || cfg.id === 'qwen3-4b-webgpu') {
      const engine = await this.ensureWebLlm(cfg.modelId);
      const res = await engine.chat.completions.create({
        messages,
        temperature: 0,
        max_tokens: Math.min(512, cfg.maxOutputTokens ?? 256),
        response_format: { type: 'json_object' },
      });
      return res.choices[0]?.message?.content ?? '';
    }

    if (!cfg.endpointUrl) {
      throw new Error(`Provider "${cfg.id}" requires an endpointUrl.`);
    }
    const safeBase = validateAdkEndpoint(cfg.endpointUrl, Boolean(cfg.allowExternalConsent));
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (cfg.apiKey) headers.authorization = `Bearer ${cfg.apiKey}`;
    const res = await fetch(`${safeBase}/chat/completions`, {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({
        model: cfg.modelId,
        temperature: 0,
        max_tokens: Math.min(512, cfg.maxOutputTokens ?? 256),
        messages,
      }),
    });
    if (!res.ok) {
      throw new Error(`Provider "${cfg.id}" returned HTTP ${res.status}`);
    }
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content ?? '';
  }

  async complete(messages: AdkMessage[]): Promise<string> {
    const startMs = this.nowFn();
    const errors: string[] = [];

    for (const cfg of this.providers) {
      if (cfg.id === 'level0-deterministic') continue;
      let breaker = this.breakers.get(cfg.id);
      if (!breaker) {
        breaker = new AdkCircuitBreaker(cfg.id);
        this.breakers.set(cfg.id, breaker);
      }

      const now = this.nowFn();
      if (!breaker.canAttempt(now)) {
        errors.push(`${cfg.id}:circuit-open`);
        continue;
      }

      const elapsed = now - startMs;
      const remainingMs = this.totalDeadlineMs - elapsed;
      if (remainingMs <= 0) {
        errors.push('total-deadline-exceeded');
        break;
      }

      const hopTimeoutMs = Math.min(cfg.timeoutMs ?? 15_000, remainingMs);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error(`Timeout after ${hopTimeoutMs}ms`)), hopTimeoutMs);

      try {
        const text = await this.invokeProvider(cfg, messages, controller.signal);
        breaker.recordSuccess();
        this.lastUsedProvider = cfg.id;
        return text;
      } catch (err) {
        breaker.recordFailure(this.nowFn());
        errors.push(`${cfg.id}:${(err as Error).message}`);
      } finally {
        clearTimeout(timer);
      }
    }

    throw new Error(`All ADK providers failed (${errors.join('; ') || 'none configured'}).`);
  }

  createCompletionFn(): CompletionFn {
    return (messages) => this.complete(messages);
  }
}
