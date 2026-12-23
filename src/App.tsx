import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  Layers,
  Maximize2,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Send,
  ShieldCheck,
  Sun,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import {
  INITIAL_SAMPLE_SCENE,
  SIDEWALK_LAYER,
  SIDEWALK_OFFSET_ENTITIES,
} from './data/sampleScene';
import type { CadEntity, Layer, SceneGraph } from './types/cad';
import { exportScene, type ExportFormat } from './engine/exporter';

interface ViewState {
  x: number;
  y: number;
  zoom: number;
}

type ProposalType = 'sidewalk' | 'clean_layers' | null;

interface AgentStep {
  label: string;
  status: 'done' | 'warn';
}

interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  steps?: AgentStep[];
  proposal?: {
    id: string;
    type: ProposalType;
    title: string;
    summary: string;
    applied?: boolean;
    discarded?: boolean;
  };
  timestamp: string;
}

const DEFAULT_VIEW: ViewState = { x: 80, y: 12, zoom: 2.05 };

const AGENT_GOALS = [
  {
    title: 'Add 2.0m ADA sidewalks & check ROW',
    desc: 'Offsets 4 curb polylines onto SIDEWALK and previews diff before commit.',
    prompt: 'Add 2.0m ADA sidewalks along all curb polylines and verify ROW clearance.',
  },
  {
    title: 'Audit utility conflicts',
    desc: 'Checks C-UTIL-PIPE manholes against proposed curb & building envelopes.',
    prompt: 'Audit utility pipe and manhole conflicts in the intersection corridor.',
  },
  {
    title: 'Prep clean client presentation sheet',
    desc: 'Hides noisy HATCH and ANNO layers for executive review or SVG export.',
    prompt: 'Clean layers for client presentation — hide HATCH and ANNO.',
  },
];

function LinoEmblem({ isDark }: { isDark: boolean }) {
  const stroke = isDark ? '#F8FAFC' : '#051C2C';
  const accent = isDark ? '#3B82F6' : '#1A73E8';
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <line x1="8" y1="1" x2="8" y2="15" stroke={stroke} strokeWidth="1.5" />
      <line x1="1" y1="8" x2="15" y2="8" stroke={stroke} strokeWidth="1.5" />
      <rect x="6.5" y="6.5" width="3" height="3" fill={accent} />
    </svg>
  );
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [scene, setScene] = useState<SceneGraph>(INITIAL_SAMPLE_SCENE);
  const [history, setHistory] = useState<SceneGraph[]>([]);
  const [agentOpen, setAgentOpen] = useState(true);
  const [layersOpen, setLayersOpen] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<ViewState>(DEFAULT_VIEW);
  const [viewportSize, setViewportSize] = useState({ width: 1200, height: 800 });
  const [cursorWorld, setCursorWorld] = useState({ x: 0, y: 0 });
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [pendingProposal, setPendingProposal] = useState<ProposalType>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);

  const dragRef = useRef<{ active: boolean; startX: number; startY: number; viewX: number; viewY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    viewX: 0,
    viewY: 0,
  });
  const [isPanning, setIsPanning] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const threadEndRef = useRef<HTMLDivElement>(null);

  const commitScene = useCallback((updater: (prev: SceneGraph) => SceneGraph) => {
    setScene((prev) => {
      setHistory((h) => [...h.slice(-19), prev]);
      return updater(prev);
    });
  }, []);

  const undo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setScene(previous);
      return h.slice(0, -1);
    });
  }, []);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setViewportSize({ width: rect.width, height: rect.height });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAgentOpen(true);
        setTimeout(() => inputRef.current?.focus(), 0);
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && document.activeElement !== inputRef.current) {
        e.preventDefault();
        undo();
      } else if (e.key === 'Escape') {
        setSelectedId(null);
        setExportOpen(false);
      } else if (e.key === 'Delete' && selectedId && document.activeElement !== inputRef.current) {
        commitScene((prev) => ({
          ...prev,
          entities: prev.entities.filter((ent) => ent.id !== selectedId),
        }));
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId, undo, commitScene]);

  const layerMap = useMemo(() => {
    const map = new Map<string, Layer>();
    for (const l of scene.layers) map.set(l.id, l);
    return map;
  }, [scene.layers]);

  const entityCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of scene.entities) {
      counts.set(e.layerId, (counts.get(e.layerId) ?? 0) + 1);
    }
    return counts;
  }, [scene.entities]);

  const hasSidewalk = useMemo(() => scene.layers.some((l) => l.id === 'SIDEWALK'), [scene.layers]);

  const selectedEntity = useMemo(
    () => scene.entities.find((e) => e.id === selectedId) ?? null,
    [scene.entities, selectedId],
  );

  const nowTime = () =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const toggleLayer = useCallback(
    (layerId: string) => {
      commitScene((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === layerId ? { ...l, visible: !l.visible } : l)),
      }));
    },
    [commitScene],
  );

  const resetDemo = useCallback(() => {
    setScene(INITIAL_SAMPLE_SCENE);
    setHistory([]);
    setSelectedId(null);
    setView(DEFAULT_VIEW);
    setMessages([]);
    setPendingProposal(null);
  }, []);

  const applyProposal = useCallback(
    (msgId: string, type: ProposalType) => {
      if (type === 'sidewalk') {
        commitScene((prev) => {
          if (prev.layers.some((l) => l.id === 'SIDEWALK')) return prev;
          return {
            ...prev,
            layers: [...prev.layers, SIDEWALK_LAYER],
            entities: [...prev.entities, ...SIDEWALK_OFFSET_ENTITIES],
          };
        });
      } else if (type === 'clean_layers') {
        commitScene((prev) => ({
          ...prev,
          layers: prev.layers.map((l) =>
            l.id === 'HATCH' || l.id === 'ANNO' ? { ...l, visible: false } : l,
          ),
        }));
      }
      setPendingProposal(null);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.proposal
            ? { ...m, proposal: { ...m.proposal, applied: true } }
            : m,
        ),
      );
    },
    [commitScene],
  );

  const discardProposal = useCallback((msgId: string) => {
    setPendingProposal(null);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.proposal
          ? { ...m, proposal: { ...m.proposal, discarded: true } }
          : m,
      ),
    );
  }, []);

  const runAgentGoal = useCallback(
    (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      setHasOpened(true);
      const lower = text.toLowerCase();
      const userMsg: AgentMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text,
        timestamp: nowTime(),
      };

      let assistantMsg: AgentMessage;

      if (lower.includes('sidewalk') || lower.includes('offset') || lower.includes('row')) {
        setPendingProposal('sidewalk');
        assistantMsg = {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: 'Prepared a deterministic 2.00m outward offset preview across all 4 curb polylines. Review the dashed blue preview on the canvas before committing.',
          steps: [
            { label: 'Inspected layer C-ROAD-CURB (4 polylines, 786.4m total)', status: 'done' },
            { label: 'Computed outward 2.00m offset & checked ROW 64.0m', status: 'done' },
            { label: 'Staged preview on SIDEWALK (awaiting approval)', status: 'done' },
          ],
          proposal: hasSidewalk
            ? undefined
            : {
                id: `p-${Date.now()}`,
                type: 'sidewalk',
                title: 'Proposed Diff: +4 LWPOLYLINE on SIDEWALK',
                summary: 'Clears building setbacks. ADA width 2.00m PASS.',
              },
          timestamp: nowTime(),
        };
      } else if (lower.includes('utility') || lower.includes('conflict') || lower.includes('audit')) {
        assistantMsg = {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: 'Utility audit complete: C-UTIL-PIPE main (330.0m) clears all 3 building footprints. 2 manholes (0x402, 0x403) sit 14.0m south of the north curb.',
          steps: [
            { label: 'Queried C-UTIL-PIPE (1 line, 2 circles)', status: 'done' },
            { label: 'Checked clearances vs A-BLDG-WALL & C-ROAD-CURB', status: 'done' },
            { label: '1 advisory: MH-0x402 near eastbound lane edge', status: 'warn' },
          ],
          timestamp: nowTime(),
        };
      } else if (lower.includes('clean') || lower.includes('hide') || lower.includes('presentation')) {
        setPendingProposal('clean_layers');
        assistantMsg = {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: 'Ready to declutter the viewport for executive review by hiding A-PATT-HATCH and G-ANNO-TEXT.',
          steps: [
            { label: 'Scanned 6 layers for annotation & hatch density', status: 'done' },
            { label: 'Flagged A-PATT-HATCH (1) and G-ANNO-TEXT (4)', status: 'done' },
          ],
          proposal: {
            id: `p-${Date.now()}`,
            type: 'clean_layers',
            title: 'Proposed Diff: Hide 2 annotation layers',
            summary: 'Preserves curb, centerline, building, and utility vectors.',
          },
          timestamp: nowTime(),
        };
      } else if (lower.includes('show all') || lower.includes('unhide')) {
        commitScene((prev) => ({
          ...prev,
          layers: prev.layers.map((l) => ({ ...l, visible: true })),
        }));
        assistantMsg = {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: `Restored visibility across all ${scene.layers.length} layers.`,
          steps: [{ label: 'set_all_layers_visibility(true)', status: 'done' }],
          timestamp: nowTime(),
        };
      } else if (lower.includes('zoom') || lower.includes('fit')) {
        setView(DEFAULT_VIEW);
        assistantMsg = {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: 'Camera fitted to drawing extents (350.0m × 240.0m).',
          steps: [{ label: 'zoom_to_extents(padding=0.10)', status: 'done' }],
          timestamp: nowTime(),
        };
      } else {
        assistantMsg = {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: 'Concept mock mode: try asking to add 2.0m ADA sidewalks, audit utility conflicts, or clean layers for presentation. (Live LLM routing is stubbed in src/services/aiClient.ts.)',
          steps: [{ label: 'TODO: connect BYOK / Cloudflare Worker proxy', status: 'warn' }],
          timestamp: nowTime(),
        };
      }

      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setPrompt('');
    },
    [commitScene, hasSidewalk, scene.layers.length],
  );

  const openLocalFile = (file: File) => {
    setHasOpened(true);
    setScene((prev) => ({ ...prev, filename: file.name }));
    setMessages((prev) => [
      ...prev,
      {
        id: `sys-${Date.now()}`,
        role: 'assistant',
        text: `Loaded "${file.name}" locally in browser memory (0 bytes uploaded). Displaying sample intersection geometry while LibreDWG WASM parsing is stubbed.`,
        steps: [
          { label: 'File read locally (no network request)', status: 'done' },
          { label: 'TODO: src/worker/dwgParser.worker.ts -> dwg_read_memory()', status: 'warn' },
        ],
        timestamp: nowTime(),
      },
    ]);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    openLocalFile(file);
  };

  const handleExport = async (format: ExportFormat) => {
    const msg = await exportScene(scene, format);
    setExportMessage(msg);
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    setView((prev) => ({
      ...prev,
      zoom: Math.min(12, Math.max(0.6, prev.zoom * factor)),
    }));
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      viewX: view.x,
      viewY: view.y,
    };
    setIsPanning(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = e.clientX - rect.left - rect.width / 2;
    const cy = e.clientY - rect.top - rect.height / 2;
    setCursorWorld({
      x: (cx - view.x) / view.zoom,
      y: -(cy - view.y) / view.zoom,
    });

    if (!dragRef.current.active) return;
    setView((prev) => ({
      ...prev,
      x: dragRef.current.viewX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.viewY + (e.clientY - dragRef.current.startY),
    }));
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
    setIsPanning(false);
  };

  const isDark = theme === 'dark';

  const renderEntity = (ent: CadEntity, isPreview = false) => {
    const layer = layerMap.get(ent.layerId);
    if (!isPreview && (!layer || !layer.visible)) return null;

    const isSelected = !isPreview && selectedId === ent.id;
    const stroke = isPreview
      ? isDark
        ? '#60A5FA'
        : '#1A73E8'
      : isSelected
        ? isDark
          ? '#3B82F6'
          : '#1A73E8'
        : isDark
          ? layer!.colorDark
          : layer!.colorLight;

    const commonProps = isPreview
      ? { className: 'preview-entity' }
      : {
          onClick: (e: React.MouseEvent) => {
            e.stopPropagation();
            setSelectedId(ent.id);
          },
          style: { cursor: 'pointer' },
        };

    if (ent.type === 'LINE' || ent.type === 'LWPOLYLINE') {
      const pts = (ent.points ?? []).map((p) => `${p.x},${p.y}`).join(' ');
      const dash = isPreview ? '5 4' : ent.dashed ? '6 4' : undefined;
      if (ent.closed) {
        return (
          <polygon
            key={isPreview ? `pre-${ent.id}` : ent.id}
            points={pts}
            fill={isSelected ? 'rgba(26,115,232,0.08)' : 'none'}
            stroke={stroke}
            strokeWidth={isSelected ? (ent.strokeWidth ?? 1.5) + 0.9 : ent.strokeWidth ?? 1.5}
            strokeDasharray={dash}
            vectorEffect="non-scaling-stroke"
            {...commonProps}
          />
        );
      }
      return (
        <polyline
          key={isPreview ? `pre-${ent.id}` : ent.id}
          points={pts}
          fill="none"
          stroke={stroke}
          strokeWidth={isPreview ? 2.4 : isSelected ? (ent.strokeWidth ?? 1.5) + 0.9 : ent.strokeWidth ?? 1.5}
          strokeDasharray={dash}
          vectorEffect="non-scaling-stroke"
          {...commonProps}
        />
      );
    }

    if (ent.type === 'HATCH' && ent.points) {
      const pts = ent.points.map((p) => `${p.x},${p.y}`).join(' ');
      return (
        <polygon
          key={ent.id}
          points={pts}
          fill="url(#hatchPattern)"
          stroke={stroke}
          strokeWidth={isSelected ? 1.8 : 0.9}
          vectorEffect="non-scaling-stroke"
          {...commonProps}
        />
      );
    }

    if (ent.type === 'CIRCLE' && ent.center && ent.radius) {
      return (
        <circle
          key={ent.id}
          cx={ent.center.x}
          cy={ent.center.y}
          r={ent.radius}
          fill={isSelected ? 'rgba(26,115,232,0.14)' : 'none'}
          stroke={stroke}
          strokeWidth={isSelected ? 2.2 : ent.strokeWidth ?? 1.4}
          vectorEffect="non-scaling-stroke"
          {...commonProps}
        />
      );
    }

    if (ent.type === 'TEXT' && ent.points?.[0]) {
      const p = ent.points[0];
      return (
        <text
          key={ent.id}
          x={p.x}
          y={p.y}
          fill={stroke}
          fontSize={ent.fontSize ?? 6}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={isSelected ? 600 : 400}
          {...commonProps}
        >
          {ent.text}
        </text>
      );
    }

    return null;
  };

  return (
    <div
      className="lino-shell"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragActive) setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={handleDrop}
    >
      {/* Hidden local file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".dwg,.dxf"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) openLocalFile(file);
          e.target.value = '';
        }}
      />

      {/* Full-bleed Drafting Canvas */}
      <svg
        ref={svgRef}
        className={`canvas-viewport ${isPanning ? 'panning' : ''}`}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={() => setSelectedId(null)}
        aria-label="Lino 2D Drafting Canvas"
      >
        <defs>
          <pattern id="gridMinor" width="16" height="16" patternUnits="userSpaceOnUse">
            <path d="M 16 0 L 0 0 0 16" fill="none" stroke="var(--surface-grid)" strokeWidth="1" />
          </pattern>
          <pattern id="gridMajor" width="64" height="64" patternUnits="userSpaceOnUse">
            <rect width="64" height="64" fill="url(#gridMinor)" />
            <path d="M 64 0 L 0 0 0 64" fill="none" stroke="var(--surface-grid-major)" strokeWidth="1" />
          </pattern>
          <pattern id="hatchPattern" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="6"
              stroke={isDark ? 'rgba(250,204,21,0.35)' : 'rgba(202,138,4,0.35)'}
              strokeWidth="1"
            />
          </pattern>
        </defs>

        <rect width="100%" height="100%" fill="url(#gridMajor)" />

        <g transform={`translate(${viewportSize.width / 2 + view.x}, ${viewportSize.height / 2 + view.y}) scale(${view.zoom})`}>
          <line x1="-6" y1="0" x2="6" y2="0" stroke="var(--text-muted)" strokeWidth="0.6" />
          <line x1="0" y1="-6" x2="0" y2="6" stroke="var(--text-muted)" strokeWidth="0.6" />
          {scene.entities.map((ent) => renderEntity(ent))}
          {pendingProposal === 'sidewalk' &&
            !hasSidewalk &&
            SIDEWALK_OFFSET_ENTITIES.map((ent) => renderEntity(ent, true))}
        </g>
      </svg>

      {/* Top Bar */}
      <header className="top-bar float-surface">
        <div className="brand-group">
          <LinoEmblem isDark={isDark} />
          <span className="wordmark">Lino</span>
          <span className="divider-v" />
          <span className="file-pill mono">
            <FileCode2 size={13} />
            {scene.filename}
          </span>
          <span className="privacy-badge">
            <ShieldCheck size={12} />
            Concept Mock · Local-only
          </span>
        </div>

        <div className="actions-group">
          <button
            className="icon-btn"
            title={agentOpen ? 'Hide Agent Panel' : 'Show Agent Panel'}
            aria-label="Toggle Agent Panel"
            aria-pressed={agentOpen}
            onClick={() => setAgentOpen((o) => !o)}
          >
            {agentOpen ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
          </button>
          <button
            className="btn-secondary"
            title="Open local .DWG or .DXF file"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={13} />
            Open
          </button>
          <button
            className="icon-btn"
            title="Undo (Cmd/Ctrl+Z)"
            aria-label="Undo last action"
            disabled={history.length === 0}
            style={{ opacity: history.length === 0 ? 0.4 : 1 }}
            onClick={undo}
          >
            <Undo2 size={14} />
          </button>
          <button
            className="icon-btn"
            title="Toggle Layers"
            aria-label="Toggle Layers Drawer"
            aria-pressed={layersOpen}
            onClick={() => setLayersOpen((o) => !o)}
          >
            <Layers size={14} />
          </button>
          <button className="icon-btn" title="Zoom to Extents" onClick={() => setView(DEFAULT_VIEW)}>
            <Maximize2 size={14} />
          </button>
          <button className="icon-btn" title="Reset Demo" onClick={resetDemo}>
            <RotateCcw size={14} />
          </button>
          <button
            className="icon-btn"
            title={isDark ? 'Drafting Paper (Light)' : 'Studio Slate (Dark)'}
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          >
            {isDark ? <Sun size={14} /> : <Moon size={14} />}
          </button>
          <button
            className="btn-primary"
            onClick={() => {
              setExportMessage(null);
              setExportOpen(true);
            }}
          >
            <Download size={13} />
            Export
          </button>
        </div>
      </header>

      {/* Left Agentic AEC Workspace Panel */}
      {agentOpen && (
        <aside className="agent-panel float-surface" aria-label="Lino AEC Agent">
          <div className="agent-header">
            <span className="agent-title">
              <span className="agent-status-dot" />
              Lino Agent
            </span>
            <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
              local-first · ⌘K
            </span>
          </div>

          <div className="agent-body">
            <span className="section-label">Agentic AEC Workflows</span>
            <div className="goal-grid">
              {AGENT_GOALS.map((g) => (
                <button key={g.title} className="goal-card" onClick={() => runAgentGoal(g.prompt)}>
                  <div>
                    <div className="goal-card-title">{g.title}</div>
                    <div className="goal-card-desc">{g.desc}</div>
                  </div>
                </button>
              ))}
            </div>

            {messages.length > 0 && <span className="section-label" style={{ marginTop: 4 }}>Activity</span>}
            {messages.map((msg) => (
              <div key={msg.id} className={`agent-msg ${msg.role}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-muted)' }}>
                  <strong>{msg.role === 'user' ? 'Engineer' : 'Lino Agent'}</strong>
                  <span className="mono">{msg.timestamp}</span>
                </div>
                <div>{msg.text}</div>
                {msg.steps && (
                  <div className="step-list">
                    {msg.steps.map((s) => (
                      <div key={s.label} className="step-item mono">
                        {s.status === 'done' ? (
                          <CheckCircle2 size={11} color="var(--signal-ok)" />
                        ) : (
                          <AlertTriangle size={11} color="var(--signal-warn)" />
                        )}
                        <span>{s.label}</span>
                      </div>
                    ))}
                  </div>
                )}
                {msg.proposal && (
                  <div className="proposal-card">
                    <div className="proposal-title">{msg.proposal.title}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{msg.proposal.summary}</div>
                    {msg.proposal.applied ? (
                      <div className="mono" style={{ fontSize: 10, color: 'var(--signal-ok)' }}>
                        ✓ Applied to canvas (Cmd/Ctrl+Z to undo)
                      </div>
                    ) : msg.proposal.discarded ? (
                      <div className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                        Discarded
                      </div>
                    ) : (
                      <div className="proposal-actions">
                        <button
                          className="btn-primary"
                          style={{ flex: 1, height: 28, fontSize: 11 }}
                          onClick={() => applyProposal(msg.id, msg.proposal!.type)}
                        >
                          Apply Changes
                        </button>
                        <button
                          className="btn-secondary"
                          style={{ height: 28, fontSize: 11 }}
                          onClick={() => discardProposal(msg.id)}
                        >
                          Discard
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            <div ref={threadEndRef} />
          </div>

          <form
            className="agent-composer"
            onSubmit={(e) => {
              e.preventDefault();
              runAgentGoal(prompt);
            }}
          >
            <input
              ref={inputRef}
              className="agent-input"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Assign an AEC goal to the agent..."
            />
            <button type="submit" className="btn-primary" style={{ height: 32, padding: '0 10px' }} aria-label="Send goal">
              <Send size={13} />
            </button>
          </form>
        </aside>
      )}

      {/* Live AEC Metrics Strip (Top Right) */}
      <div className="metrics-strip">
        <div className="metric-chip float-surface">
          <span className="metric-label">ROW Width</span>
          <span className="metric-value mono">64.0 m</span>
        </div>
        <div className="metric-chip float-surface">
          <span className="metric-label">Sidewalks</span>
          <span className="metric-value mono" style={{ color: hasSidewalk ? 'var(--signal-ok)' : 'var(--signal-warn)' }}>
            {hasSidewalk ? '2.0 m ✓' : 'Missing'}
          </span>
        </div>
        <div className="metric-chip float-surface">
          <span className="metric-label">GFA Parcel</span>
          <span className="metric-value mono">9,392 m²</span>
        </div>
      </div>

      {/* Layers Drawer (Right) */}
      {layersOpen && (
        <aside className="layers-drawer float-surface" aria-label="Layers">
          <div className="drawer-header">
            <span>Layers ({scene.layers.length})</span>
            <span className="mono">{scene.entities.length} obj</span>
          </div>
          <div className="layers-list">
            {scene.layers.map((layer) => (
              <button
                key={layer.id}
                className={`layer-row ${layer.visible ? '' : 'hidden-layer'}`}
                aria-pressed={layer.visible}
                onClick={() => toggleLayer(layer.id)}
              >
                <span className="layer-swatch" style={{ background: isDark ? layer.colorDark : layer.colorLight }} />
                <span className="layer-name mono">{layer.name}</span>
                <span className="layer-count mono">{entityCounts.get(layer.id) ?? 0}</span>
                {layer.visible ? <Eye size={13} /> : <EyeOff size={13} />}
              </button>
            ))}
          </div>
        </aside>
      )}

      {/* Entity Properties Popover */}
      {selectedEntity && (
        <aside className="props-panel float-surface" aria-label="Entity Properties">
          <div className="drawer-header">
            <span>Properties</span>
            <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => setSelectedId(null)} title="Close">
              <X size={12} />
            </button>
          </div>
          <div className="props-body">
            <div className="prop-row">
              <span className="prop-label">Handle</span>
              <span className="prop-value mono">{selectedEntity.handle}</span>
            </div>
            <div className="prop-row">
              <span className="prop-label">Type</span>
              <span className="prop-value mono">{selectedEntity.type}</span>
            </div>
            <div className="prop-row">
              <span className="prop-label">Layer</span>
              <span className="prop-value mono">{layerMap.get(selectedEntity.layerId)?.name ?? selectedEntity.layerId}</span>
            </div>
            {selectedEntity.lengthLabel && (
              <div className="prop-row">
                <span className="prop-label">Length</span>
                <span className="prop-value mono">{selectedEntity.lengthLabel}</span>
              </div>
            )}
            {selectedEntity.areaLabel && (
              <div className="prop-row">
                <span className="prop-label">Area</span>
                <span className="prop-value mono">{selectedEntity.areaLabel}</span>
              </div>
            )}
            <button
              className="btn-secondary"
              style={{ marginTop: 4, color: 'var(--signal-err)' }}
              onClick={() => {
                commitScene((prev) => ({
                  ...prev,
                  entities: prev.entities.filter((e) => e.id !== selectedEntity.id),
                }));
                setSelectedId(null);
              }}
            >
              <Trash2 size={12} />
              Delete Entity
            </button>
          </div>
        </aside>
      )}

      {/* Telemetry HUD */}
      <div className="hud-telemetry float-surface mono">
        <span>X {cursorWorld.x.toFixed(2)}</span>
        <span>Y {cursorWorld.y.toFixed(2)}</span>
        <span style={{ color: 'var(--text-muted)' }}>{scene.units}</span>
        <span style={{ color: 'var(--text-muted)' }}>{Math.round(view.zoom * 100)}%</span>
      </div>

      {/* Upload-first Welcome Card */}
      {!hasOpened && !dragActive && (
        <div className="modal-backdrop" style={{ background: 'rgba(5, 28, 44, 0.14)' }}>
          <div className="modal-card float-surface" style={{ textAlign: 'center', alignItems: 'center', gap: 12 }}>
            <div style={{ display: 'inline-flex', padding: 10, borderRadius: 10, background: 'var(--surface-subtle)', border: '1px solid var(--border-hairline)', color: 'var(--interactive-primary)' }}>
              <Upload size={20} />
            </div>
            <h1 className="modal-title" style={{ fontSize: 18 }}>Drop a DWG or DXF to start</h1>
            <p className="modal-desc">
              Agentic 2D AEC workspace running 100% locally in your browser. Zero bytes uploaded — review every AI proposal directly on the canvas before committing.
            </p>
            <div style={{ display: 'flex', gap: 8, width: '100%', marginTop: 4 }}>
              <button className="btn-primary" style={{ flex: 1, height: 36 }} onClick={() => fileInputRef.current?.click()}>
                <Upload size={14} />
                Open .DWG / .DXF
              </button>
              <button className="btn-secondary" style={{ flex: 1, height: 36 }} onClick={() => setHasOpened(true)}>
                Try Sample Site
              </button>
            </div>
            <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
              Concept mock · intersection_sample_r2018.dwg
            </span>
          </div>
        </div>
      )}

      {/* Drag Active Overlay */}
      {dragActive && (
        <div className="modal-backdrop" style={{ pointerEvents: 'none', border: '2px dashed var(--interactive-primary)' }}>
          <div className="modal-card float-surface" style={{ alignItems: 'center', textAlign: 'center' }}>
            <h2 className="modal-title">Drop .DWG or .DXF file</h2>
            <p className="modal-desc">Stays 100% in browser memory (LibreDWG WASM queued in Phase 1).</p>
          </div>
        </div>
      )}

      {/* Export Modal */}
      {exportOpen && (
        <div className="modal-backdrop" onClick={() => setExportOpen(false)}>
          <div className="modal-card float-surface" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 className="modal-title">Export Drawing</h2>
              <button className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => setExportOpen(false)}>
                <X size={13} />
              </button>
            </div>
            <p className="modal-desc">
              <strong>.SVG</strong> compiles and downloads locally right now. .DXF and .PDF are stubbed in <span className="mono">src/engine/exporter.ts</span>.
            </p>
            <div className="export-options">
              {(['dxf', 'svg', 'pdf'] as ExportFormat[]).map((fmt) => (
                <button key={fmt} className="export-option" onClick={() => handleExport(fmt)}>
                  <strong className="mono">.{fmt.toUpperCase()}</strong>
                  <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                    {fmt === 'dxf' ? 'TODO' : fmt === 'svg' ? 'Live' : 'TODO'}
                  </span>
                </button>
              ))}
            </div>
            {exportMessage && (
              <div
                className="mono"
                style={{
                  fontSize: 11,
                  padding: '8px 10px',
                  borderRadius: 6,
                  background: 'var(--surface-subtle)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {exportMessage}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
