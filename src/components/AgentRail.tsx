import { useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Download,
  Send,
  Settings2,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type {
  AdkCircuitState,
  AdkProfileId,
  AdkTraceStep,
} from '../adk/types.ts';
import type { LinoCommandBatch } from '../engine/dslSchema.ts';

export interface AgentReceiptItem {
  id: string;
  prompt: string;
  summary: string;
  pack: string;
  source: string;
  tokens: number;
  ok: boolean;
  timestamp: string;
  canUndo?: boolean;
  steps?: AdkTraceStep[];
  latencyMs?: number;
}

export interface PendingConfirmation {
  id: string;
  prompt: string;
  summary: string;
  batch: LinoCommandBatch;
}

interface QuickGoal {
  title: string;
  desc: string;
  prompt: string;
}

export interface AgentRailProps {
  open: boolean;
  onToggle: (open: boolean) => void;
  prompt: string;
  onPromptChange: (value: string) => void;
  onSubmitPrompt: (raw: string) => void;
  receipts: AgentReceiptItem[];
  quickGoals: QuickGoal[];
  isBusy: boolean;
  statusMessage: string;
  pendingConfirmation: PendingConfirmation | null;
  onApprovePending: () => void;
  onCancelPending: () => void;
  onUndoReceipt: () => void;
  profile: AdkProfileId;
  onProfileChange: (profile: AdkProfileId) => void;
  ollamaUrl: string;
  onOllamaUrlChange: (url: string) => void;
  gatewayUrl: string;
  onGatewayUrlChange: (url: string) => void;
  gatewayToken: string;
  onGatewayTokenChange: (token: string) => void;
  externalConsent: boolean;
  onExternalConsentChange: (consent: boolean) => void;
  circuitStates: AdkCircuitState[];
  traceCount: number;
  onExportTraces: () => void;
  onClearTraces: () => void;
}

const PROFILE_LABELS: Record<AdkProfileId, string> = {
  'level0-deterministic': 'Auto (Local)',
  'qwen3-1.7b-webgpu': 'Qwen3-1.7B',
  'qwen3-4b-webgpu': 'Qwen3-4B',
  'qwen3-local-ollama': 'Ollama',
  'edge-gateway-openai': 'Edge Gateway',
};

export function AgentRail({
  open,
  onToggle,
  prompt,
  onPromptChange,
  onSubmitPrompt,
  receipts,
  quickGoals,
  isBusy,
  statusMessage,
  pendingConfirmation,
  onApprovePending,
  onCancelPending,
  onUndoReceipt,
  profile,
  onProfileChange,
  ollamaUrl,
  onOllamaUrlChange,
  gatewayUrl,
  onGatewayUrlChange,
  gatewayToken,
  onGatewayTokenChange,
  externalConsent,
  onExternalConsentChange,
  circuitStates,
  traceCount,
  onExportTraces,
  onClearTraces,
}: AgentRailProps) {
  const [devOpen, setDevOpen] = useState(false);
  const [showTraces, setShowTraces] = useState(false);

  if (!open) {
    return (
      <button
        className="btn-secondary float-surface"
        style={{ position: 'fixed', top: 56, right: 10, zIndex: 25 }}
        onClick={() => onToggle(true)}
        aria-label="Open Agent panel"
      >
        <Bot size={13} color="var(--interactive-primary)" />
        Agent
      </button>
    );
  }

  return (
    <aside className="agent-rail float-surface" aria-label="Lino Agent Chat">
      <div className="agent-rail-header">
        <span className="agent-rail-title">
          <Bot size={14} color="var(--interactive-primary)" />
          Lino Agent
          <span className="agent-model-pill mono">{PROFILE_LABELS[profile]}</span>
        </span>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
          <button
            className="icon-btn"
            title="ADK / Dev settings"
            aria-label="Toggle ADK settings"
            aria-expanded={devOpen}
            onClick={() => setDevOpen((v) => !v)}
          >
            <Settings2 size={13} color={devOpen ? 'var(--interactive-primary)' : undefined} />
          </button>
          <button className="icon-btn" title="Close Agent panel" aria-label="Close Agent panel" onClick={() => onToggle(false)}>
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Collapsed by default: zero clutter for drafters; full ADK controls for ML/devs */}
      {devOpen && (
        <div className="adk-drawer" role="region" aria-label="ADK Runtime Settings">
          <label className="adk-field">
            <span className="adk-label">Runtime Profile</span>
            <select
              className="studio-input mono"
              aria-label="ADK runtime profile"
              value={profile}
              onChange={(e) => onProfileChange(e.target.value as AdkProfileId)}
            >
              <option value="level0-deterministic">Auto (Local L0 — 0 tok)</option>
              <option value="qwen3-1.7b-webgpu">Qwen3-1.7B (WebGPU)</option>
              <option value="qwen3-4b-webgpu">Qwen3-4B (WebGPU)</option>
              <option value="qwen3-local-ollama">Qwen3 Local (Ollama)</option>
              <option value="edge-gateway-openai">Optional Edge Gateway (Deferred)</option>
            </select>
          </label>

          {profile === 'qwen3-local-ollama' && (
            <label className="adk-field">
              <span className="adk-label">Local Ollama URL (port 11434)</span>
              <input
                type="url"
                className="studio-input mono"
                value={ollamaUrl}
                onChange={(e) => onOllamaUrlChange(e.target.value)}
                placeholder="http://localhost:11434/v1"
                aria-label="Local Ollama URL"
              />
            </label>
          )}

          {profile === 'edge-gateway-openai' && (
            <>
              <label className="adk-field">
                <span className="adk-label">Cloudflare Gateway URL (deferred)</span>
                <input
                  type="url"
                  className="studio-input mono"
                  value={gatewayUrl}
                  onChange={(e) => onGatewayUrlChange(e.target.value)}
                  placeholder="https://lino-gateway.<acct>.workers.dev"
                  aria-label="Cloudflare gateway URL"
                />
              </label>
              <label className="adk-field">
                <span className="adk-label">Session Bearer Token (memory only)</span>
                <input
                  type="password"
                  className="studio-input mono"
                  value={gatewayToken}
                  onChange={(e) => onGatewayTokenChange(e.target.value)}
                  placeholder="Set via wrangler secret put"
                  aria-label="Gateway bearer token"
                />
              </label>
              <label className="adk-checkbox-row">
                <input
                  type="checkbox"
                  checked={externalConsent}
                  onChange={(e) => onExternalConsentChange(e.target.checked)}
                />
                <span>Allow sanitized metadata egress (&lt;600 tok, 0 DWG bytes)</span>
              </label>
            </>
          )}

          <label className="adk-checkbox-row">
            <input
              type="checkbox"
              checked={showTraces}
              onChange={(e) => setShowTraces(e.target.checked)}
            />
            <span>Show step traces inside chat bubbles</span>
          </label>

          {circuitStates.length > 0 && (
            <div className="adk-breakers">
              {circuitStates.map((cs) => (
                <span key={cs.provider} className={`adk-breaker-pill mono ${cs.state}`}>
                  {cs.provider}: {cs.state}
                </span>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn-secondary"
              style={{ flex: 1, fontSize: 10.5 }}
              onClick={onExportTraces}
              disabled={traceCount === 0}
            >
              <Download size={11} />
              Traces ({traceCount})
            </button>
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: 10.5 }}
              onClick={onClearTraces}
              disabled={traceCount === 0}
              aria-label="Clear traces"
              title="Clear recorded traces"
            >
              <Trash2 size={11} />
            </button>
          </div>
        </div>
      )}

      <div className="agent-thread">
        {pendingConfirmation && (
          <div className="confirm-card" role="alertdialog" aria-label="Confirm pending CAD command">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 11.5 }}>
              <AlertTriangle size={13} color="#d97706" />
              Confirm action before applying
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.35 }}>
              {pendingConfirmation.summary}
            </div>
            <div className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
              {pendingConfirmation.batch.commands.map((c) => c.tool).join(', ') || pendingConfirmation.batch.pack}
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
              <button type="button" className="btn-primary" style={{ flex: 1 }} onClick={onApprovePending}>
                Approve
              </button>
              <button type="button" className="btn-secondary" style={{ flex: 1 }} onClick={onCancelPending}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {receipts.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="chat-bubble-agent">
              <div style={{ fontWeight: 600 }}>Ready to draft or review.</div>
              <div style={{ color: 'var(--text-secondary)', fontSize: 11 }}>
                Runs locally with 0 bytes uploaded. Destructive or low-confidence plans ask before applying.
              </div>
            </div>
            <span className="section-label" style={{ marginTop: 4 }}>Starter Prompts</span>
            {quickGoals.map((g) => (
              <button key={g.title} className="goal-card" disabled={isBusy} onClick={() => onSubmitPrompt(g.prompt)}>
                <div className="goal-title">{g.title}</div>
                <div className="goal-desc">{g.desc}</div>
              </button>
            ))}
          </div>
        ) : (
          [...receipts].reverse().map((r) => (
            <div key={r.id} className="chat-msg">
              <div className="chat-bubble-user">{r.prompt}</div>
              <div className="chat-bubble-agent">
                <div>{r.summary}</div>
                {showTraces && r.steps && r.steps.length > 0 && (
                  <div className="trace-pills">
                    {r.steps.map((s, idx) => (
                      <span key={`${r.id}-${s.phase}-${idx}`} className={`trace-pill mono ${s.status}`} title={s.detail}>
                        {s.phase}
                      </span>
                    ))}
                    {typeof r.latencyMs === 'number' && <span className="trace-pill mono">{r.latencyMs}ms</span>}
                  </div>
                )}
                <div className="chat-meta">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: r.ok ? 'var(--signal-ok)' : 'var(--signal-warn)' }}>
                    <CheckCircle2 size={10} />
                    {r.pack} · {r.source}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {r.canUndo && (
                      <button type="button" className="undo-chip" onClick={onUndoReceipt} title="Undo last change">
                        <Undo2 size={9} />
                        Undo
                      </button>
                    )}
                    <span className="mono">{r.tokens} tok</span>
                  </span>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      <form
        className="agent-composer"
        onSubmit={(e) => {
          e.preventDefault();
          if (isBusy || !prompt.trim()) return;
          onSubmitPrompt(prompt);
          onPromptChange('');
        }}
      >
        <div className="agent-composer-row">
          <input
            type="text"
            className="agent-composer-input"
            placeholder={isBusy ? 'Planning…' : 'Ask Lino Agent to edit or review...'}
            value={prompt}
            disabled={isBusy}
            onChange={(e) => onPromptChange(e.target.value)}
            aria-label="Prompt Lino Agent"
          />
          <button type="submit" className="icon-btn" title="Send" aria-label="Send prompt" disabled={isBusy || !prompt.trim()}>
            <Send size={13} color={!isBusy && prompt.trim() ? 'var(--interactive-primary)' : 'var(--text-muted)'} />
          </button>
        </div>
        <div className="agent-composer-hint" aria-live="polite">
          <span>{statusMessage}</span>
          <span className="mono">Enter ↵</span>
        </div>
      </form>
    </aside>
  );
}
