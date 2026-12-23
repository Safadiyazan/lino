/**
 * AI Command Translation Client (Stub).
 *
 * TODO (Phase 1 - BYOK):
 * 1. Support Bring-Your-Own-Key configuration (Gemini, OpenAI, Anthropic) stored locally.
 * 2. Serialize ONLY structural metadata (layer names, counts, bbox, selected IDs) — never raw DWG bytes.
 *
 * TODO (Phase 2 - Managed Proxy):
 * 1. Route requests through `cloudflare/worker.ts` for zero-config hosted AI runs and rate limiting.
 */

export interface AiCommandRequest {
  prompt: string;
  layers: string[];
  selectedEntityIds: string[];
  units: string;
}

export async function translatePromptToMockAction(req: AiCommandRequest): Promise<string> {
  // TODO: Replace local mock matching with structured LLM tool-call request.
  return `MOCK_INTENT:${req.prompt.toLowerCase()}`;
}
