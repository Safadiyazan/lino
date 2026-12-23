import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  FileCode2,
  Layers,
  Maximize2,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sun,
  Terminal,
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
import type { CadEntity, CommandReceipt, Layer, SceneGraph } from './types/cad';
import { exportScene, type ExportFormat } from './engine/exporter';

interface ViewState {
  x: number;
  y: number;
  zoom: number;
}

const DEFAULT_VIEW: ViewState = { x: 0, y: 0, zoom: 2.35 };

const QUICK_PROMPTS = [
  'Offset curb 2.0m outward onto SIDEWALK',
  'Hide HATCH and ANNOTATION layers',
  'Show all layers',
  'Zoom to extents',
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
  const [layersOpen, setLayersOpen] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<ViewState>(DEFAULT_VIEW);
  const [viewportSize, setViewportSize] = useState({ width: 1200, height: 800 });
  const [cursorWorld, setCursorWorld] = useState({ x: 0, y: 0 });
  const [prompt, setPrompt] = useState('');
  const [receipt, setReceipt] = useState<CommandReceipt | null>(null);
  const [flashIds, setFlashIds] = useState<Set<string>>(new Set());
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

  const commitScene = useCallback(
    (updater: (prev: SceneGraph) => SceneGraph) => {
      setScene((prev) => {
        setHistory((h) => [...h.slice(-19), prev]);
        return updater(prev);
      });
    },
    [],
  );

  const undo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setScene(previous);
      setReceipt({
        id: String(Date.now()),
        prompt: 'Undo',
        summary: 'Reverted last transaction.',
        calls: ['history.undo()'],
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      });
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
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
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

  const selectedEntity = useMemo(
    () => scene.entities.find((e) => e.id === selectedId) ?? null,
    [scene.entities, selectedId],
  );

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
    setReceipt(null);
    setFlashIds(new Set());
  }, []);

  const runMockCommand = useCallback(
    (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      const lower = text.toLowerCase();
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

      if (lower.includes('offset') || lower.includes('sidewalk')) {
        const alreadyExists = scene.layers.some((l) => l.id === 'SIDEWALK');
        if (!alreadyExists) {
          commitScene((prev) => ({
            ...prev,
            layers: [...prev.layers, SIDEWALK_LAYER],
            entities: [...prev.entities, ...SIDEWALK_OFFSET_ENTITIES],
          }));
        }
        setFlashIds(new Set(SIDEWALK_OFFSET_ENTITIES.map((e) => e.id)));
        setTimeout(() => setFlashIds(new Set()), 700);
        setReceipt({
          id: String(Date.now()),
          prompt: text,
          summary: alreadyExists
            ? 'SIDEWALK offset layer already exists (4 polylines).'
            : 'Offset 2.00m applied to 4 polylines on layer SIDEWALK.',
          calls: ['offset_entities(layer="C-ROAD-CURB", dist=2.0, target="SIDEWALK")'],
          timestamp: now,
        });
      } else if (lower.includes('hide') && (lower.includes('hatch') || lower.includes('anno'))) {
        commitScene((prev) => ({
          ...prev,
          layers: prev.layers.map((l) =>
            l.id === 'HATCH' || l.id === 'ANNO' ? { ...l, visible: false } : l,
          ),
        }));
        setReceipt({
          id: String(Date.now()),
          prompt: text,
          summary: 'Hidden layers: A-PATT-HATCH, G-ANNO-TEXT.',
          calls: ['set_layer_visibility("HATCH", false)', 'set_layer_visibility("ANNO", false)'],
          timestamp: now,
        });
      } else if (lower.includes('show all') || lower.includes('unhide')) {
        commitScene((prev) => ({
          ...prev,
          layers: prev.layers.map((l) => ({ ...l, visible: true })),
        }));
        setReceipt({
          id: String(Date.now()),
          prompt: text,
          summary: `All ${scene.layers.length} layers set to visible.`,
          calls: ['set_all_layers_visibility(true)'],
          timestamp: now,
        });
      } else if (lower.includes('zoom') || lower.includes('fit') || lower.includes('extent')) {
        setView(DEFAULT_VIEW);
        setReceipt({
          id: String(Date.now()),
          prompt: text,
          summary: 'Camera fitted to drawing extents (350.0m × 240.0m).',
          calls: ['zoom_to_extents(padding=0.10)'],
          timestamp: now,
        });
      } else {
        setReceipt({
          id: String(Date.now()),
          prompt: text,
          summary: 'Mock mode: try offsetting the curb, hiding HATCH/ANNO, or zooming to extents.',
          calls: ['TODO: wire AI translation in src/services/aiClient.ts'],
          timestamp: now,
          isError: true,
        });
      }
      setPrompt('');
    },
    [scene.layers, commitScene],
  );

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

  const renderEntity = (ent: CadEntity) => {
    const layer = layerMap.get(ent.layerId);
    if (!layer || !layer.visible) return null;

    const isSelected = selectedId === ent.id;
    const stroke = isSelected
      ? isDark
        ? '#3B82F6'
        : '#1A73E8'
      : isDark
        ? layer.colorDark
        : layer.colorLight;
    const isFlashing = flashIds.has(ent.id);

    const commonProps = {
      onClick: (e: React.MouseEvent) => {
        e.stopPropagation();
        setSelectedId(ent.id);
      },
      style: { cursor: 'pointer' },
      className: isFlashing ? 'entity-flash' : undefined,
    };

    if (ent.type === 'LINE' || ent.type === 'LWPOLYLINE') {
      const pts = (ent.points ?? []).map((p) => `${p.x},${p.y}`).join(' ');
      if (ent.closed) {
        return (
          <polygon
            key={ent.id}
            points={pts}
            fill={isSelected ? 'rgba(26,115,232,0.08)' : 'none'}
            stroke={stroke}
            strokeWidth={isSelected ? (ent.strokeWidth ?? 1.5) + 0.9 : ent.strokeWidth ?? 1.5}
            strokeDasharray={ent.dashed ? '6 4' : undefined}
            vectorEffect="non-scaling-stroke"
            {...commonProps}
          />
        );
      }
      return (
        <polyline
          key={ent.id}
          points={pts}
          fill="none"
          stroke={stroke}
          strokeWidth={isSelected ? (ent.strokeWidth ?? 1.5) + 0.9 : ent.strokeWidth ?? 1.5}
          strokeDasharray={ent.dashed ? '6 4' : undefined}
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

  const openLocalFile = (file: File) => {
    setHasOpened(true);
    setScene((prev) => ({ ...prev, filename: file.name }));
    setReceipt({
      id: String(Date.now()),
      prompt: `Open: ${file.name}`,
      summary: `Loaded "${file.name}" locally (0 bytes uploaded). Showing sample geometry — LibreDWG WASM parsing is Phase 1 TODO.`,
      calls: ['TODO: src/worker/dwgParser.worker.ts -> dwg_read_memory()'],
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    });
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    openLocalFile(file);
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
            <path
              d="M 16 0 L 0 0 0 16"
              fill="none"
              stroke="var(--surface-grid)"
              strokeWidth="1"
            />
          </pattern>
          <pattern id="gridMajor" width="64" height="64" patternUnits="userSpaceOnUse">
            <rect width="64" height="64" fill="url(#gridMinor)" />
            <path
              d="M 64 0 L 0 0 0 64"
              fill="none"
              stroke="var(--surface-grid-major)"
              strokeWidth="1"
            />
          </pattern>
          <pattern
            id="hatchPattern"
            width="6"
            height="6"
            patternTransform="rotate(45 0 0)"
            patternUnits="userSpaceOnUse"
          >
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
          {/* Origin crosshair */}
          <line x1="-6" y1="0" x2="6" y2="0" stroke="var(--text-muted)" strokeWidth="0.6" />
          <line x1="0" y1="-6" x2="0" y2="6" stroke="var(--text-muted)" strokeWidth="0.6" />
          {scene.entities.map(renderEntity)}
        </g>
      </svg>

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

      {/* Upload-first empty state card (Journey A: Zero-Friction Open) */}
      {!hasOpened && !dragActive && (
        <div className="modal-backdrop" style={{ background: 'rgba(5, 28, 44, 0.14)' }}>
          <div className="modal-card float-surface" style={{ width: 'min(440px, calc(100% - 32px))', textAlign: 'center', alignItems: 'center', gap: 12 }}>
            <div style={{ display: 'inline-flex', padding: 10, borderRadius: 10, background: 'var(--surface-subtle)', border: '1px solid var(--border-hairline)', color: 'var(--interactive-primary)' }}>
              <Upload size={20} />
            </div>
            <h1 className="modal-title" style={{ fontSize: 18 }}>Drop a DWG or DXF to start</h1>
            <p className="modal-desc">
              Parsed 100% locally in your browser — zero bytes of proprietary drawing data leave your machine.
            </p>
            <div style={{ display: 'flex', gap: 8, width: '100%', marginTop: 4 }}>
              <button
                className="btn-primary"
                style={{ flex: 1, height: 36 }}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={14} />
                Open .DWG / .DXF
              </button>
              <button
                className="btn-secondary"
                style={{ flex: 1, height: 36 }}
                onClick={() => setHasOpened(true)}
              >
                Try Sample Drawing
              </button>
            </div>
            <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
              Concept mock · sample intersection_sample_r2018.dwg
            </span>
          </div>
        </div>
      )}

      {dragActive && (
        <div
          className="modal-backdrop"
          style={{ pointerEvents: 'none', border: '2px dashed var(--interactive-primary)' }}
        >
          <div className="modal-card float-surface" style={{ alignItems: 'center', textAlign: 'center' }}>
            <h2 className="modal-title">Drop .DWG or .DXF file</h2>
            <p className="modal-desc">
              Stays 100% in browser memory (mock handler — LibreDWG WASM queued in Phase 1).
            </p>
          </div>
        </div>
      )}

      {/* Top Header Bar */}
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
          <button
            className="icon-btn"
            title="Zoom to Extents"
            onClick={() => setView(DEFAULT_VIEW)}
          >
            <Maximize2 size={14} />
          </button>
          <button
            className="icon-btn"
            title="Reset Mock Scene"
            onClick={resetDemo}
          >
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

      {/* Collapsible Layers Drawer */}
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
                onClick={() => toggleLayer(layer.id)}
              >
                <span
                  className="layer-swatch"
                  style={{ background: isDark ? layer.colorDark : layer.colorLight }}
                />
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
            <button
              className="icon-btn"
              style={{ width: 22, height: 22 }}
              onClick={() => setSelectedId(null)}
              title="Close"
            >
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
              <span className="prop-value mono">
                {layerMap.get(selectedEntity.layerId)?.name ?? selectedEntity.layerId}
              </span>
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
                setScene((prev) => ({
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

      {/* Floating Bottom Command Bar */}
      <div className="command-container">
        {receipt && (
          <div className="receipt-pill float-surface">
            <div className="receipt-header">
              <span
                className="receipt-summary"
                style={{ color: receipt.isError ? 'var(--signal-warn)' : 'var(--signal-ok)' }}
              >
                {receipt.summary}
              </span>
              <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 10 }}>
                {receipt.timestamp}
              </span>
            </div>
            <div className="receipt-calls mono">{receipt.calls.join('  ·  ')}</div>
          </div>
        )}

        <div className="quick-chips">
          {QUICK_PROMPTS.map((q) => (
            <button key={q} className="chip" onClick={() => runMockCommand(q)}>
              {q}
            </button>
          ))}
        </div>

        <form
          className="command-bar float-surface"
          onSubmit={(e) => {
            e.preventDefault();
            runMockCommand(prompt);
          }}
        >
          <Terminal size={15} color="var(--interactive-primary)" />
          <input
            ref={inputRef}
            className="command-input"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe an edit, or type / for CAD commands..."
          />
          <span className="kbd mono">⌘K</span>
          <button type="submit" className="btn-primary">
            Run
          </button>
        </form>
      </div>

      {/* Bottom-Right Coordinate Telemetry HUD */}
      <div className="hud-telemetry float-surface mono">
        <span>X {cursorWorld.x.toFixed(2)}</span>
        <span>Y {cursorWorld.y.toFixed(2)}</span>
        <span style={{ color: 'var(--text-muted)' }}>{scene.units}</span>
        <span style={{ color: 'var(--text-muted)' }}>{Math.round(view.zoom * 100)}%</span>
      </div>

      {/* Export Modal (Mock) */}
      {exportOpen && (
        <div className="modal-backdrop" onClick={() => setExportOpen(false)}>
          <div className="modal-card float-surface" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 className="modal-title">Export Drawing</h2>
              <button
                className="icon-btn"
                style={{ width: 26, height: 26 }}
                onClick={() => setExportOpen(false)}
              >
                <X size={13} />
              </button>
            </div>
            <p className="modal-desc">
              All exports compile locally in browser memory. Select a target format (mock stub —
              see <span className="mono">src/engine/exporter.ts</span>).
            </p>
            <div className="export-options">
              {(['dxf', 'svg', 'pdf'] as ExportFormat[]).map((fmt) => (
                <button key={fmt} className="export-option" onClick={() => handleExport(fmt)}>
                  <strong className="mono">.{fmt.toUpperCase()}</strong>
                  <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                    {fmt === 'dxf' ? 'CAD R2000' : fmt === 'svg' ? 'Vector' : 'Scaled Print'}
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
