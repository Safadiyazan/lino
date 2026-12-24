import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Circle,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Maximize2,
  MessageSquarePlus,
  Minus,
  Moon,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  Redo2,
  RotateCcw,
  Ruler,
  Send,
  Spline,
  Square,
  Sun,
  Trash2,
  Type,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { AEC_SHEETS, type AecSheet } from './data/aecSheets.ts';
import { executeCommandBatch } from './engine/cadEngine.ts';
import { DSL_VERSION, type LinoCommandBatch } from './engine/dslSchema.ts';
import { exportScene, type ExportFormat, type ProjectMeta } from './engine/exporter.ts';
import { applyOrtho, findObjectSnap, getEntityGrips, type SnapResult } from './engine/snaps.ts';
import { LinoAgentRuntime } from './services/aiClient.ts';
import type { CadEntity, Layer, ReviewPin, SceneGraph, WorkspaceMode } from './types/cad.ts';

interface ViewState {
  x: number;
  y: number;
  zoom: number;
}

interface Snapshot {
  scene: SceneGraph;
  pins: ReviewPin[];
}

interface AgentReceipt {
  id: string;
  prompt: string;
  summary: string;
  pack: string;
  source: string;
  tokens: number;
  ok: boolean;
  timestamp: string;
}

const agentRuntime = new LinoAgentRuntime({
  backend: 'deterministic-l0',
  modelId: 'Qwen3-1.7B-q4f16_1-MLC',
});

const QUICK_GOALS = [
  { title: 'Offset curb 2.0m outward', desc: 'Creates SIDEWALK via cadEngine', prompt: 'offset CURB 2m outward onto SIDEWALK' },
  { title: 'Hide HATCH & ANNO', desc: 'Clean sheet for review export', prompt: 'hide HATCH and ANNO' },
  { title: 'Show all layers', desc: 'Restore full layer visibility', prompt: 'show all layers' },
  { title: 'Summarize open pins', desc: 'Prioritized manager recap', prompt: 'summarize open comments' },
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

function pinColor(pin: ReviewPin): string {
  if (pin.resolved) return '#64748b';
  if (pin.priority === 'high') return '#dc2626';
  if (pin.priority === 'medium') return '#d97706';
  return '#1a73e8';
}

export default function App() {
  const initialSheet = AEC_SHEETS[0];
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [sheetId, setSheetId] = useState<AecSheet['id']>(initialSheet.id);
  const [mode, setMode] = useState<WorkspaceMode>('redline');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [agentOpen, setAgentOpen] = useState(true);
  const [drawerTab, setDrawerTab] = useState<'layers' | 'pins' | 'info'>('layers');
  const [projectMeta, setProjectMeta] = useState<ProjectMeta>({
    projectName: 'Villa Olive — New Single-Family Residence',
    projectNumber: 'PRJ-2026-042',
    clientName: 'Private Residential Client',
    drawerName: 'Y. Safadi, Arch.',
    reviewerName: 'M. Haddad, PE',
    revision: 'Rev 1.2',
    issueDate: new Date().toISOString().slice(0, 10),
    sheetScale: initialSheet.scaleLabel,
    paperSize: 'ISO A3 Landscape',
    status: 'For Permit Submission',
  });
  const [showUploadPill, setShowUploadPill] = useState(true);

  const [scene, setScene] = useState<SceneGraph>(initialSheet.scene);
  const [pins, setPins] = useState<ReviewPin[]>(initialSheet.pins);
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);

  const [view, setView] = useState<ViewState>(initialSheet.defaultView);
  const [viewportSize, setViewportSize] = useState({ width: 1200, height: 800 });
  const [cursorWorld, setCursorWorld] = useState({ x: 0, y: 0 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editTool, setEditTool] = useState<'select' | 'line' | 'polyline' | 'rect' | 'circle' | 'text' | 'dim'>('select');
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
  const [polyPoints, setPolyPoints] = useState<{ x: number; y: number }[]>([]);
  const [orthoMode, setOrthoMode] = useState(false);
  const [osnapEnabled, setOsnapEnabled] = useState(true);
  const [activeSnap, setActiveSnap] = useState<SnapResult | null>(null);
  const [draggingGrip, setDraggingGrip] = useState<{ entityId: string; pointIndex: number } | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; entityId: string } | null>(null);

  const [pendingPinCoords, setPendingPinCoords] = useState<{ x: number; y: number } | null>(null);
  const [draftPinText, setDraftPinText] = useState('');
  const [prompt, setPrompt] = useState('');
  const [receipts, setReceipts] = useState<AgentReceipt[]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const dragRef = useRef<{ active: boolean; moved: boolean; startX: number; startY: number; viewX: number; viewY: number }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    viewX: 0,
    viewY: 0,
  });
  const [isPanning, setIsPanning] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const promptInputRef = useRef<HTMLInputElement>(null);

  const activeSheet = useMemo(() => AEC_SHEETS.find((s) => s.id === sheetId) ?? AEC_SHEETS[0], [sheetId]);

  const nowTime = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const pushSnapshot = useCallback((currScene: SceneGraph, currPins: ReviewPin[]) => {
    setPast((p) => [...p.slice(-24), { scene: currScene, pins: currPins }]);
    setFuture([]);
  }, []);

  const runBatch = useCallback(
    (batch: LinoCommandBatch, sourceLabel: string, rawPrompt: string, tokens = 0) => {
      const res = executeCommandBatch(scene, pins, batch, {
        idPrefix: 'ui',
        startCounter: scene.entities.length + 1,
        timestamp: nowTime(),
      });
      if (res.ok && batch.pack !== 'abstain') {
        pushSnapshot(scene, pins);
        setScene(res.scene);
        setPins(res.pins);
      }
      setReceipts((prev) => [
        {
          id: String(Date.now()),
          prompt: rawPrompt,
          summary: res.summary,
          pack: batch.pack,
          source: sourceLabel,
          tokens,
          ok: res.ok && batch.pack !== 'abstain',
          timestamp: nowTime(),
        },
        ...prev.slice(0, 14),
      ]);
      if (res.exportJob) {
        exportScene(res.scene, res.exportJob.format, res.exportJob.includePins ? res.pins : []).then(setExportMessage);
      }
      return res;
    },
    [scene, pins, pushSnapshot],
  );

  const switchSheet = useCallback((id: AecSheet['id']) => {
    const next = AEC_SHEETS.find((s) => s.id === id);
    if (!next) return;
    setSheetId(id);
    setScene(next.scene);
    setPins(next.pins);
    setView(next.defaultView);
    setPast([]);
    setFuture([]);
    setSelectedId(null);
    setDrawStart(null);
    setPendingPinCoords(null);
  }, []);

  const undo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const prev = p[p.length - 1];
      setFuture((f) => [{ scene, pins }, ...f.slice(0, 24)]);
      setScene(prev.scene);
      setPins(prev.pins);
      setSelectedId(null);
      return p.slice(0, -1);
    });
  }, [scene, pins]);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setPast((p) => [...p.slice(-24), { scene, pins }]);
      setScene(next.scene);
      setPins(next.pins);
      setSelectedId(null);
      return f.slice(1);
    });
  }, [scene, pins]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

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

  const handleAgentSubmit = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      setDrawerOpen(true);
      setAgentOpen(true);
      const plan = await agentRuntime.plan(text, scene, pins, selectedId ? [selectedId] : []);
      runBatch(plan.batch, plan.source, text, plan.promptTokensEstimate);
      setPrompt('');
    },
    [scene, pins, selectedId, runBatch],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const inInput = document.activeElement?.tagName === 'INPUT';
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setMode('agent');
        setDrawerOpen(true);
        setAgentOpen(true);
        setTimeout(() => promptInputRef.current?.focus(), 0);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !inInput) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (e.key === 'Escape') {
        setSelectedId(null);
        setDrawStart(null);
        setPendingPinCoords(null);
        setExportOpen(false);
      } else if (e.key === 'Delete' && selectedId && !inInput) {
        runBatch(
          {
            schema_version: DSL_VERSION,
            pack: 'drafting',
            intent_summary: `Delete ${selectedId}`,
            confidence: 1,
            abstain_reason: null,
            commands: [{ tool: 'delete_entities', args: { entityIds: [selectedId] } }],
          },
          'direct-edit',
          `Delete ${selectedId}`,
        );
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId, undo, redo, runBatch]);

  const layerMap = useMemo(() => new Map<string, Layer>(scene.layers.map((l) => [l.id, l])), [scene.layers]);
  const entityCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of scene.entities) m.set(e.layerId, (m.get(e.layerId) ?? 0) + 1);
    return m;
  }, [scene.entities]);
  const openPinCount = useMemo(() => pins.filter((p) => !p.resolved).length, [pins]);
  const selectedEntity = useMemo(() => scene.entities.find((e) => e.id === selectedId) ?? null, [scene.entities, selectedId]);

  const toggleLayer = (layerId: string) => {
    const target = layerMap.get(layerId);
    if (!target) return;
    runBatch(
      {
        schema_version: DSL_VERSION,
        pack: 'drafting',
        intent_summary: `${target.visible ? 'Hide' : 'Show'} ${target.name}`,
        confidence: 1,
        abstain_reason: null,
        commands: [{ tool: 'set_layer_state', args: { layers: [layerId], visible: !target.visible } }],
      },
      'direct-ui',
      `${target.visible ? 'Hide' : 'Show'} ${target.id}`,
    );
  };

  const addPin = () => {
    if (!pendingPinCoords || !draftPinText.trim()) return;
    runBatch(
      {
        schema_version: DSL_VERSION,
        pack: 'redline',
        intent_summary: 'Add review pin',
        confidence: 1,
        abstain_reason: null,
        commands: [
          {
            tool: 'add_review_pin',
            args: {
              x: Math.round(pendingPinCoords.x),
              y: Math.round(pendingPinCoords.y),
              text: draftPinText.trim().slice(0, 200),
              priority: 'medium',
              author: 'Reviewer',
            },
          },
        ],
      },
      'redline-ui',
      `Pin: ${draftPinText.trim()}`,
    );
    setDraftPinText('');
    setPendingPinCoords(null);
  };

  const openLocalFile = (file: File) => {
    setShowUploadPill(false);
    setDrawerOpen(true);
    setAgentOpen(true);
    setScene((prev) => ({ ...prev, filename: file.name }));
    setReceipts((prev) => [
      {
        id: String(Date.now()),
        prompt: `Open ${file.name}`,
        summary: `Opened "${file.name}" locally (0 bytes uploaded). Showing ${activeSheet.code} preview; binary WASM parser is queued in Phase 1.`,
        pack: 'abstain',
        source: 'local-io',
        tokens: 0,
        ok: true,
        timestamp: nowTime(),
      },
      ...prev.slice(0, 14),
    ]);
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    setView((prev) => ({ ...prev, zoom: Math.min(12, Math.max(0.6, prev.zoom * factor)) }));
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    dragRef.current = { active: true, moved: false, startX: e.clientX, startY: e.clientY, viewX: view.x, viewY: view.y };
    setIsPanning(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = e.clientX - rect.left - rect.width / 2;
    const cy = e.clientY - rect.top - rect.height / 2;
    const rawWorld = { x: (cx - view.x) / view.zoom, y: (cy - view.y) / view.zoom };

    // OSNAP detection (hold Alt to temporarily bypass snaps)
    const tolerance = Math.max(4, 14 / view.zoom);
    const snap =
      mode === 'edit' && osnapEnabled && !e.altKey
        ? findObjectSnap(rawWorld, scene, tolerance, draggingGrip?.entityId ?? null)
        : null;
    setActiveSnap(snap);
    const snappedWorld = snap ? snap.point : rawWorld;
    setCursorWorld(snappedWorld);

    // Live vertex / grip dragging
    if (draggingGrip) {
      setScene((prev) => ({
        ...prev,
        entities: prev.entities.map((ent) => {
          if (ent.id !== draggingGrip.entityId) return ent;
          if (ent.type === 'CIRCLE' && draggingGrip.pointIndex === -1) {
            return { ...ent, center: snappedWorld };
          }
          if (ent.type === 'CIRCLE' && draggingGrip.pointIndex === -2 && ent.center) {
            const r = Math.max(0.5, Math.round(Math.hypot(snappedWorld.x - ent.center.x, snappedWorld.y - ent.center.y) * 100) / 100);
            return { ...ent, radius: r };
          }
          if (ent.points && draggingGrip.pointIndex >= 0 && draggingGrip.pointIndex < ent.points.length) {
            const nextPts = ent.points.map((p, i) => (i === draggingGrip.pointIndex ? snappedWorld : p));
            return { ...ent, points: nextPts };
          }
          return ent;
        }),
      }));
      return;
    }

    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true;
    setView((prev) => ({ ...prev, x: dragRef.current.viewX + dx, y: dragRef.current.viewY + dy }));
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
    setDraggingGrip(null);
    setIsPanning(false);
  };

  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragRef.current.moved) return;
    if (mode === 'redline') {
      setPendingPinCoords({ x: cursorWorld.x, y: cursorWorld.y });
      setDrawerOpen(true);
      setDrawerTab('pins');
      setSelectedId(null);
      return;
    }
    if (mode === 'edit' && editTool !== 'select') {
      const basePt = activeSnap ? activeSnap.point : { x: Math.round(cursorWorld.x * 10) / 10, y: Math.round(cursorWorld.y * 10) / 10 };
      const anchor = editTool === 'polyline' ? polyPoints[polyPoints.length - 1] ?? null : drawStart;
      const pt = (orthoMode || e.shiftKey) && anchor ? applyOrtho(anchor, basePt) : basePt;

      const defaultLayer = scene.layers[0]?.id ?? 'ANNO';
      const appendEntities = (newEntities: CadEntity[]) => {
        setPast((p) => [...p.slice(-19), { scene, pins }]);
        setFuture([]);
        setScene((prev) => ({ ...prev, entities: [...prev.entities, ...newEntities] }));
      };

      if (editTool === 'text') {
        const label = window.prompt('Enter annotation text:', 'NEW NOTE');
        if (label && label.trim()) {
          appendEntities([
            {
              id: `txt-${Date.now()}`,
              handle: `0x${Math.floor(Math.random() * 0xffff).toString(16)}`,
              type: 'TEXT',
              layerId: scene.layers.some((l) => l.id === 'ANNO') ? 'ANNO' : defaultLayer,
              points: [pt],
              text: label.trim(),
              fontSize: 4.0,
            },
          ]);
        }
        return;
      }

      if (editTool === 'polyline') {
        setPolyPoints((prev) => [...prev, pt]);
        return;
      }

      if (!drawStart) {
        setDrawStart(pt);
        return;
      }

      if (editTool === 'line') {
        runBatch(
          {
            schema_version: DSL_VERSION,
            pack: 'drafting',
            intent_summary: `Add line on ${defaultLayer}`,
            confidence: 1,
            abstain_reason: null,
            commands: [{ tool: 'add_line', args: { p1: [drawStart.x, drawStart.y], p2: [pt.x, pt.y], layer: defaultLayer } }],
          },
          'direct-edit',
          `Add line (${drawStart.x},${drawStart.y})->(${pt.x},${pt.y})`,
        );
      } else if (editTool === 'rect') {
        runBatch(
          {
            schema_version: DSL_VERSION,
            pack: 'drafting',
            intent_summary: `Add rect on ${defaultLayer}`,
            confidence: 1,
            abstain_reason: null,
            commands: [{ tool: 'add_rect', args: { x1: drawStart.x, y1: drawStart.y, x2: pt.x, y2: pt.y, layer: defaultLayer } }],
          },
          'direct-edit',
          `Add rect (${drawStart.x},${drawStart.y})..(${pt.x},${pt.y})`,
        );
      } else if (editTool === 'circle') {
        const radius = Math.round(Math.hypot(pt.x - drawStart.x, pt.y - drawStart.y) * 100) / 100;
        if (radius > 0.2) {
          appendEntities([
            {
              id: `cir-${Date.now()}`,
              handle: `0x${Math.floor(Math.random() * 0xffff).toString(16)}`,
              type: 'CIRCLE',
              layerId: defaultLayer,
              center: drawStart,
              radius,
              strokeWidth: 1.4,
            },
          ]);
        }
      } else if (editTool === 'dim') {
        const dist = Math.hypot(pt.x - drawStart.x, pt.y - drawStart.y) / 10;
        const dimLayer = scene.layers.some((l) => l.id === 'DIMS') ? 'DIMS' : defaultLayer;
        const midX = (drawStart.x + pt.x) / 2;
        const midY = (drawStart.y + pt.y) / 2 - 2.5;
        appendEntities([
          {
            id: `dim-ln-${Date.now()}`,
            handle: `0x${Math.floor(Math.random() * 0xffff).toString(16)}`,
            type: 'LINE',
            layerId: dimLayer,
            strokeWidth: 0.9,
            lengthLabel: `${dist.toFixed(2)} m`,
            points: [drawStart, pt],
          },
          {
            id: `dim-tx-${Date.now()}`,
            handle: `0x${Math.floor(Math.random() * 0xffff).toString(16)}`,
            type: 'TEXT',
            layerId: dimLayer,
            points: [{ x: midX - 4, y: midY }],
            text: `${dist.toFixed(2)} m`,
            fontSize: 3.4,
          },
        ]);
      }
      setDrawStart(null);
      return;
    }
    setSelectedId(null);
  };

  const isDark = theme === 'dark';

  const renderEntity = (ent: CadEntity) => {
    const layer = layerMap.get(ent.layerId);
    if (!layer || !layer.visible) return null;
    const isSelected = selectedId === ent.id;
    const stroke = isSelected ? (isDark ? '#3B82F6' : '#1A73E8') : isDark ? layer.colorDark : layer.colorLight;
    const sw = isSelected ? (ent.strokeWidth ?? 1.4) + 1.0 : ent.strokeWidth ?? 1.4;
    const clickProps = {
      onClick: (e: React.MouseEvent) => {
        if (mode === 'redline') return;
        e.stopPropagation();
        setSelectedId(ent.id);
        setContextMenu(null);
      },
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setSelectedId(ent.id);
        setContextMenu({ x: e.clientX, y: e.clientY, entityId: ent.id });
      },
      style: { cursor: mode === 'redline' ? 'copy' : 'pointer' },
    };

    if ((ent.type === 'LINE' || ent.type === 'LWPOLYLINE') && ent.points?.length) {
      const pts = ent.points.map((p) => `${p.x},${p.y}`).join(' ');
      if (ent.closed) {
        return <polygon key={ent.id} points={pts} fill={isSelected ? 'rgba(26,115,232,0.08)' : 'none'} stroke={stroke} strokeWidth={sw} strokeDasharray={ent.dashed ? '6 4' : undefined} vectorEffect="non-scaling-stroke" {...clickProps} />;
      }
      return <polyline key={ent.id} points={pts} fill="none" stroke={stroke} strokeWidth={sw} strokeDasharray={ent.dashed ? '6 4' : undefined} vectorEffect="non-scaling-stroke" {...clickProps} />;
    }
    if (ent.type === 'HATCH' && ent.points?.length) {
      return <polygon key={ent.id} points={ent.points.map((p) => `${p.x},${p.y}`).join(' ')} fill="url(#hatchPattern)" stroke={stroke} strokeWidth={isSelected ? 1.8 : 0.9} vectorEffect="non-scaling-stroke" {...clickProps} />;
    }
    if (ent.type === 'CIRCLE' && ent.center && typeof ent.radius === 'number') {
      return <circle key={ent.id} cx={ent.center.x} cy={ent.center.y} r={ent.radius} fill={isSelected ? 'rgba(26,115,232,0.12)' : 'none'} stroke={stroke} strokeWidth={sw} vectorEffect="non-scaling-stroke" {...clickProps} />;
    }
    if (ent.type === 'TEXT' && ent.points?.[0]) {
      return (
        <text key={ent.id} x={ent.points[0].x} y={ent.points[0].y} fill={stroke} fontSize={ent.fontSize ?? 4.2} fontFamily="JetBrains Mono, monospace" fontWeight={isSelected ? 600 : 400} {...clickProps}>
          {ent.text}
        </text>
      );
    }
    return null;
  };

  return (
    <div
      className="studio-shell"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragActive) setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        const f = e.dataTransfer.files?.[0];
        if (f) openLocalFile(f);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".dwg,.dxf"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) openLocalFile(f);
          e.target.value = '';
        }}
      />

      {/* Full-Bleed Drafting Canvas */}
      <svg
        ref={svgRef}
        className="canvas-viewport"
        style={{ cursor: isPanning ? 'grabbing' : mode === 'redline' ? 'copy' : 'crosshair' }}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={handleCanvasClick}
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
            <line x1="0" y1="0" x2="0" y2="6" stroke={isDark ? 'rgba(250,204,21,0.28)' : 'rgba(202,138,4,0.28)'} strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#gridMajor)" />

        <g transform={`translate(${viewportSize.width / 2 + view.x}, ${viewportSize.height / 2 + view.y}) scale(${view.zoom})`}>
          {scene.entities.map(renderEntity)}
          {pins.map((pin) => (
            <g
              key={pin.id}
              onClick={(e) => {
                e.stopPropagation();
                setMode('redline');
                setDrawerOpen(true);
                setDrawerTab('pins');
              }}
              style={{ cursor: 'pointer' }}
            >
              <circle cx={pin.x} cy={pin.y} r="5.5" fill={pinColor(pin)} stroke="#ffffff" strokeWidth="1.2" />
              <text x={pin.x} y={pin.y + 1.9} textAnchor="middle" fill="#ffffff" fontSize="5.6" fontFamily="Inter, sans-serif" fontWeight="700">
                {pin.number}
              </text>
            </g>
          ))}
          {pendingPinCoords && (
            <circle cx={pendingPinCoords.x} cy={pendingPinCoords.y} r="6" fill="rgba(26,115,232,0.18)" stroke="#1a73e8" strokeWidth="1.2" strokeDasharray="2 2" />
          )}
          {mode === 'edit' && drawStart && (editTool === 'line' || editTool === 'dim') && (
            <line x1={drawStart.x} y1={drawStart.y} x2={cursorWorld.x} y2={cursorWorld.y} stroke={editTool === 'dim' ? '#BE123C' : 'var(--interactive-primary)'} strokeWidth="1.6" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
          )}
          {mode === 'edit' && polyPoints.length > 0 && editTool === 'polyline' && (
            <polyline
              points={[...polyPoints, cursorWorld].map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke="var(--interactive-primary)"
              strokeWidth="1.6"
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {mode === 'edit' && drawStart && editTool === 'circle' && (
            <circle
              cx={drawStart.x}
              cy={drawStart.y}
              r={Math.hypot(cursorWorld.x - drawStart.x, cursorWorld.y - drawStart.y)}
              fill="rgba(26,115,232,0.06)"
              stroke="var(--interactive-primary)"
              strokeWidth="1.4"
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {mode === 'edit' && drawStart && editTool === 'rect' && (
            <rect
              x={Math.min(drawStart.x, cursorWorld.x)}
              y={Math.min(drawStart.y, cursorWorld.y)}
              width={Math.abs(cursorWorld.x - drawStart.x)}
              height={Math.abs(cursorWorld.y - drawStart.y)}
              fill="rgba(26,115,232,0.08)"
              stroke="var(--interactive-primary)"
              strokeWidth="1.4"
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {/* Interactive Vertex / Center / Radius Grip Handles for Selected Entity */}
          {mode === 'edit' && selectedEntity && getEntityGrips(selectedEntity).map((g) => (
            <g
              key={`${g.entityId}-${g.pointIndex}`}
              style={{ cursor: 'crosshair' }}
              onPointerDown={(ev) => {
                ev.stopPropagation();
                setPast((p) => [...p.slice(-19), { scene, pins }]);
                setFuture([]);
                setDraggingGrip({ entityId: g.entityId, pointIndex: g.pointIndex });
              }}
            >
              <rect
                x={g.point.x - 2.6}
                y={g.point.y - 2.6}
                width="5.2"
                height="5.2"
                fill="#1d4ed8"
                stroke="#ffffff"
                strokeWidth="0.9"
              />
              <title>{g.label} grip — drag to reshape (Alt bypasses snap)</title>
            </g>
          ))}
          {/* Live OSNAP Marker (Endpoint / Midpoint / Center) */}
          {mode === 'edit' && activeSnap && (
            <g pointerEvents="none">
              {activeSnap.kind === 'endpoint' && (
                <rect x={activeSnap.point.x - 3.2} y={activeSnap.point.y - 3.2} width="6.4" height="6.4" fill="none" stroke="#16a34a" strokeWidth="1.4" />
              )}
              {activeSnap.kind === 'midpoint' && (
                <polygon
                  points={`${activeSnap.point.x},${activeSnap.point.y - 3.8} ${activeSnap.point.x - 3.4},${activeSnap.point.y + 3} ${activeSnap.point.x + 3.4},${activeSnap.point.y + 3}`}
                  fill="none"
                  stroke="#16a34a"
                  strokeWidth="1.4"
                />
              )}
              {activeSnap.kind === 'center' && (
                <circle cx={activeSnap.point.x} cy={activeSnap.point.y} r="3.4" fill="none" stroke="#16a34a" strokeWidth="1.4" />
              )}
              <text x={activeSnap.point.x + 5} y={activeSnap.point.y - 4} fill="#15803d" fontSize="3.2" fontFamily="monospace" fontWeight="700">
                {activeSnap.kind === 'endpoint' ? 'END' : activeSnap.kind === 'midpoint' ? 'MID' : 'CEN'}
              </text>
            </g>
          )}
        </g>
      </svg>

      {/* Compact Top Bar */}
      <header className="top-bar float-surface">
        <div className="bar-group">
          <LinoEmblem isDark={isDark} />
          <span className="wordmark">Lino</span>
          <span className="divider-v" />
          <div className="sheet-switcher" role="tablist" aria-label="Engineering Sheets">
            {AEC_SHEETS.map((s) => (
              <button
                key={s.id}
                role="tab"
                aria-selected={sheetId === s.id}
                className={`sheet-btn mono ${sheetId === s.id ? 'active' : ''}`}
                title={`${s.code} · ${s.title}`}
                onClick={() => switchSheet(s.id)}
              >
                {s.code}
              </button>
            ))}
          </div>
        </div>

        <div className="mode-pill" role="tablist" aria-label="Workspace Mode">
          <button
            role="tab"
            aria-selected={mode === 'redline'}
            className={`mode-btn ${mode === 'redline' ? 'active' : ''}`}
            onClick={() => {
              setMode('redline');
              setDrawerTab('pins');
              setDrawerOpen(true);
            }}
          >
            <MessageSquarePlus size={12} />
            Redline ({openPinCount})
          </button>
          <button
            role="tab"
            aria-selected={mode === 'edit'}
            className={`mode-btn ${mode === 'edit' ? 'active' : ''}`}
            onClick={() => {
              setMode('edit');
              setDrawerTab('layers');
            }}
          >
            <MousePointer2 size={12} />
            Edit
          </button>
          <button
            role="tab"
            aria-selected={mode === 'agent'}
            className={`mode-btn ${mode === 'agent' ? 'active' : ''}`}
            onClick={() => {
              setMode('agent');
              setAgentOpen(true);
              setDrawerOpen(true);
            }}
          >
            <Bot size={12} />
            Agent
          </button>
        </div>

        <div className="bar-group">
          <button className="icon-btn" title="Toggle Studio Drawer" aria-label="Toggle Studio Drawer" aria-pressed={drawerOpen} onClick={() => setDrawerOpen((o) => !o)}>
            {drawerOpen ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
          </button>
          <button className="icon-btn" title="Undo (Cmd/Ctrl+Z)" aria-label="Undo" disabled={past.length === 0} onClick={undo}>
            <Undo2 size={13} />
          </button>
          <button className="icon-btn" title="Redo (Cmd/Ctrl+Shift+Z)" aria-label="Redo" disabled={future.length === 0} onClick={redo}>
            <Redo2 size={13} />
          </button>
          <button className="icon-btn" title="Zoom to Sheet Extents" aria-label="Zoom to Extents" onClick={() => setView(activeSheet.defaultView)}>
            <Maximize2 size={13} />
          </button>
          <button className="icon-btn" title="Reset Sheet" aria-label="Reset Sheet" onClick={() => switchSheet(activeSheet.id)}>
            <RotateCcw size={13} />
          </button>
          <button className="icon-btn" title={isDark ? 'Drafting Paper (Light)' : 'Studio Slate (Dark)'} aria-label="Toggle Theme" onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}>
            {isDark ? <Sun size={13} /> : <Moon size={13} />}
          </button>
          <button
            className="btn-primary"
            onClick={() => {
              setExportMessage(null);
              setExportOpen(true);
            }}
          >
            <Download size={12} />
            Export
          </button>
        </div>
      </header>

      {/* Dismissible Open .DWG / .DXF Pill */}
      {showUploadPill && !dragActive && (
        <div className="upload-hint-pill float-surface">
          <span>{activeSheet.discipline} · Local-only (0 bytes uploaded)</span>
          <button className="upload-hint-link" onClick={() => fileInputRef.current?.click()}>
            <Upload size={11} style={{ marginRight: 4, verticalAlign: '-1px' }} />
            Open .DWG / .DXF
          </button>
          <button className="upload-hint-close" aria-label="Dismiss hint" onClick={() => setShowUploadPill(false)}>
            <X size={12} />
          </button>
        </div>
      )}

      {/* Collapsible Left Studio Drawer */}
      {drawerOpen && (
        <aside className="left-drawer float-surface" aria-label="Studio Drawer">
          <div className="drawer-tabs" role="tablist">
            <button role="tab" aria-selected={drawerTab === 'layers'} className={`drawer-tab ${drawerTab === 'layers' ? 'active' : ''}`} onClick={() => setDrawerTab('layers')}>
              Layers ({scene.layers.length})
            </button>
            <button role="tab" aria-selected={drawerTab === 'pins'} className={`drawer-tab ${drawerTab === 'pins' ? 'active' : ''}`} onClick={() => setDrawerTab('pins')}>
              Pins ({openPinCount})
            </button>
            <button role="tab" aria-selected={drawerTab === 'info'} className={`drawer-tab ${drawerTab === 'info' ? 'active' : ''}`} onClick={() => setDrawerTab('info')}>
              Info
            </button>
          </div>

          <div className="drawer-body">
            {drawerTab === 'layers' && (
              <>
                <span className="section-label">{scene.filename}</span>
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
                    {layer.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                  </button>
                ))}
              </>
            )}

            {drawerTab === 'pins' && (
              <>
                {pendingPinCoords && (
                  <div className="receipt-card" style={{ borderColor: 'var(--interactive-primary)' }}>
                    <span className="section-label" style={{ color: 'var(--interactive-primary)' }}>
                      New Pin ({Math.round(pendingPinCoords.x)}, {Math.round(pendingPinCoords.y)})
                    </span>
                    <input
                      className="studio-input"
                      autoFocus
                      value={draftPinText}
                      onChange={(e) => setDraftPinText(e.target.value)}
                      placeholder="Write review note..."
                      onKeyDown={(e) => e.key === 'Enter' && addPin()}
                    />
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn-primary" style={{ flex: 1, height: 26 }} onClick={addPin}>
                        Drop Pin
                      </button>
                      <button className="btn-secondary" style={{ height: 26 }} onClick={() => setPendingPinCoords(null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
                {pins.map((pin) => (
                  <div key={pin.id} className={`pin-card ${pin.resolved ? 'resolved' : ''}`}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="pin-badge" style={{ background: pinColor(pin) }}>
                        {pin.number}
                      </span>
                      <strong style={{ fontSize: 11, flex: 1 }}>{pin.author}</strong>
                      <span className="mono" style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
                        {pin.createdAt}
                      </span>
                    </div>
                    <div style={{ lineHeight: 1.35 }}>{pin.text}</div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="btn-secondary"
                        style={{ height: 22, fontSize: 10, padding: '0 7px' }}
                        onClick={() =>
                          runBatch(
                            {
                              schema_version: DSL_VERSION,
                              pack: 'redline',
                              intent_summary: `${pin.resolved ? 'Reopen' : 'Resolve'} pin #${pin.number}`,
                              confidence: 1,
                              abstain_reason: null,
                              commands: [{ tool: 'update_pin_status', args: { pinNumbers: [pin.number], resolved: !pin.resolved } }],
                            },
                            'redline-ui',
                            `${pin.resolved ? 'Reopen' : 'Resolve'} pin #${pin.number}`,
                          )
                        }
                      >
                        {pin.resolved ? 'Reopen' : 'Resolve'}
                      </button>
                      <button
                        className="btn-secondary"
                        style={{ height: 22, fontSize: 10, padding: '0 7px', color: 'var(--signal-err)' }}
                        onClick={() =>
                          runBatch(
                            {
                              schema_version: DSL_VERSION,
                              pack: 'redline',
                              intent_summary: `Delete pin #${pin.number}`,
                              confidence: 1,
                              abstain_reason: null,
                              commands: [{ tool: 'delete_pins', args: { pinNumbers: [pin.number] } }],
                            },
                            'redline-ui',
                            `Delete pin #${pin.number}`,
                          )
                        }
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </>
            )}
            {drawerTab === 'info' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="section-label">PDF Title Block Details</div>
                {[
                  { key: 'projectName', label: 'Project Name' },
                  { key: 'projectNumber', label: 'Project No.' },
                  { key: 'clientName', label: 'Client' },
                  { key: 'drawerName', label: 'Drawn By' },
                  { key: 'reviewerName', label: 'Checked By' },
                  { key: 'revision', label: 'Revision' },
                  { key: 'issueDate', label: 'Issue Date' },
                  { key: 'sheetScale', label: 'Scale' },
                  { key: 'status', label: 'Submission Status' },
                ].map(({ key, label }) => (
                  <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      {label}
                    </span>
                    <input
                      type="text"
                      value={projectMeta[key as keyof ProjectMeta]}
                      onChange={(e) => setProjectMeta((prev) => ({ ...prev, [key]: e.target.value }))}
                      style={{
                        width: '100%',
                        padding: '5px 7px',
                        fontSize: 11.5,
                        borderRadius: 5,
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-surface)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="drawer-footer">
            {drawerTab === 'pins' || drawerTab === 'info' ? (
              <button className="btn-primary" style={{ width: '100%' }} onClick={() => exportScene(scene, 'pdf', pins, projectMeta).then(setExportMessage)}>
                <Download size={12} />
                Export Official PDF Sheet
              </button>
            ) : (
              <button className="btn-secondary" style={{ width: '100%' }} onClick={() => fileInputRef.current?.click()}>
                <Upload size={12} />
                Open local .DWG / .DXF
              </button>
            )}
          </div>
        </aside>
      )}

      {/* Right-Side Properties Inspector (Progressive Disclosure) */}
      {selectedEntity && (
        <aside className="props-panel float-surface" aria-label="Entity Properties">
          <div className="props-header">
            <span>Properties</span>
            <button className="icon-btn" style={{ width: 20, height: 20 }} onClick={() => setSelectedId(null)} aria-label="Close Properties">
              <X size={11} />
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
              style={{ color: 'var(--signal-err)', marginTop: 2 }}
              onClick={() => {
                runBatch(
                  {
                    schema_version: DSL_VERSION,
                    pack: 'drafting',
                    intent_summary: `Delete ${selectedEntity.id}`,
                    confidence: 1,
                    abstain_reason: null,
                    commands: [{ tool: 'delete_entities', args: { entityIds: [selectedEntity.id] } }],
                  },
                  'direct-edit',
                  `Delete ${selectedEntity.id}`,
                );
                setSelectedId(null);
              }}
            >
              <Trash2 size={12} />
              Delete Entity
            </button>
          </div>
        </aside>
      )}

      {/* Minimal Bottom-Center Floating Dock */}
      <div className="bottom-dock float-surface" role="toolbar" aria-label="Primary Tools">
        {mode === 'edit' && (
          <>
            <button className={`dock-btn ${editTool === 'select' ? 'active' : ''}`} title="Select (V)" onClick={() => { setEditTool('select'); setDrawStart(null); setPolyPoints([]); }}>
              <MousePointer2 size={12} />
              Select
            </button>
            <button className={`dock-btn ${editTool === 'line' ? 'active' : ''}`} title="Line (2 clicks)" onClick={() => { setEditTool('line'); setDrawStart(null); setPolyPoints([]); setSelectedId(null); }}>
              <Minus size={12} />
              Line
            </button>
            <button className={`dock-btn ${editTool === 'polyline' ? 'active' : ''}`} title="Polyline (click vertices, Finish when done)" onClick={() => { setEditTool('polyline'); setDrawStart(null); setPolyPoints([]); setSelectedId(null); }}>
              <Spline size={12} />
              Pline
            </button>
            <button className={`dock-btn ${editTool === 'rect' ? 'active' : ''}`} title="Rectangle (2 corners)" onClick={() => { setEditTool('rect'); setDrawStart(null); setPolyPoints([]); setSelectedId(null); }}>
              <Square size={12} />
              Rect
            </button>
            <button className={`dock-btn ${editTool === 'circle' ? 'active' : ''}`} title="Circle (center + radius)" onClick={() => { setEditTool('circle'); setDrawStart(null); setPolyPoints([]); setSelectedId(null); }}>
              <Circle size={12} />
              Circle
            </button>
            <button className={`dock-btn ${editTool === 'text' ? 'active' : ''}`} title="Text note" onClick={() => { setEditTool('text'); setDrawStart(null); setPolyPoints([]); setSelectedId(null); }}>
              <Type size={12} />
              Text
            </button>
            <button className={`dock-btn ${editTool === 'dim' ? 'active' : ''}`} title="Linear dimension (2 points)" onClick={() => { setEditTool('dim'); setDrawStart(null); setPolyPoints([]); setSelectedId(null); }}>
              <Ruler size={12} />
              Dim
            </button>
            <button
              className={`dock-btn ${orthoMode ? 'active' : ''}`}
              title="Toggle Ortho lock (or hold Shift)"
              onClick={() => setOrthoMode((o) => !o)}
            >
              <Crosshair size={12} />
              Ortho
            </button>
            <button
              className={`dock-btn ${osnapEnabled ? 'active' : ''}`}
              title="Toggle Object Snaps: END/MID/CEN (hold Alt to bypass)"
              onClick={() => setOsnapEnabled((s) => !s)}
            >
              OSNAP
            </button>
            {editTool === 'polyline' && polyPoints.length >= 2 && (
              <button
                className="dock-btn active"
                title="Commit polyline"
                onClick={() => {
                  const defaultLayer = scene.layers[0]?.id ?? 'ANNO';
                  setPast((p) => [...p.slice(-19), { scene, pins }]);
                  setFuture([]);
                  setScene((prev) => ({
                    ...prev,
                    entities: [
                      ...prev.entities,
                      {
                        id: `pl-${Date.now()}`,
                        handle: `0x${Math.floor(Math.random() * 0xffff).toString(16)}`,
                        type: 'LWPOLYLINE',
                        layerId: defaultLayer,
                        points: polyPoints,
                        strokeWidth: 1.5,
                      },
                    ],
                  }));
                  setPolyPoints([]);
                }}
              >
                Finish ({polyPoints.length})
              </button>
            )}
          </>
        )}
        {mode === 'redline' && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '0 8px', fontSize: 11.5, color: 'var(--text-secondary)' }}>
            <MessageSquarePlus size={13} color="var(--interactive-primary)" />
            <span>Click anywhere on the sheet to drop a review pin</span>
          </div>
        )}
        {mode === 'agent' && (
          <form
            className="dock-prompt-form"
            onSubmit={(e) => {
              e.preventDefault();
              handleAgentSubmit(prompt);
            }}
          >
            <Bot size={14} color="var(--interactive-primary)" />
            <input
              ref={promptInputRef}
              className="dock-prompt-input"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="offset CURB 2m outward onto SIDEWALK, or hide HATCH..."
            />
            <button type="submit" className="btn-primary" style={{ height: 28, padding: '0 10px' }} aria-label="Run command">
              <Send size={12} />
            </button>
          </form>
        )}
      </div>

      {/* Bottom-Right Coordinate Telemetry HUD */}
      <div className="hud-telemetry float-surface mono">
        <span>X {cursorWorld.x.toFixed(1)}</span>
        <span>Y {(-cursorWorld.y).toFixed(1)}</span>
        <span style={{ color: 'var(--text-muted)' }}>{activeSheet.scaleLabel}</span>
        <span style={{ color: 'var(--text-muted)' }}>{Math.round(view.zoom * 100)}%</span>
      </div>

      {/* Drag Overlay */}
      {dragActive && (
        <div className="modal-backdrop" style={{ pointerEvents: 'none', border: '2px dashed var(--interactive-primary)' }}>
          <div className="modal-card float-surface" style={{ textAlign: 'center' }}>
            <h2 className="modal-title">Drop .DWG or .DXF file</h2>
            <p className="modal-desc">Stays 100% local in browser memory.</p>
          </div>
        </div>
      )}

      {/* Export Modal */}
      {exportOpen && (
        <div className="modal-backdrop" onClick={() => setExportOpen(false)}>
          <div className="modal-card float-surface" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 className="modal-title">Export {activeSheet.code}</h2>
              <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => setExportOpen(false)} aria-label="Close Export">
                <X size={12} />
              </button>
            </div>
            <p className="modal-desc">
              <strong>.PDF</strong> opens a print-ready sheet with numbered review pins. <strong>.SVG</strong> downloads vector geometry locally.
            </p>
            <div className="export-options">
              {(['pdf', 'svg', 'dxf'] as ExportFormat[]).map((fmt) => (
                <button key={fmt} className="export-option" onClick={() => exportScene(scene, fmt, pins, projectMeta).then(setExportMessage)}>
                  <strong className="mono">.{fmt.toUpperCase()}</strong>
                  <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{fmt === 'pdf' ? 'Commented' : fmt === 'svg' ? 'Vector' : 'TODO'}</span>
                </button>
              ))}
            </div>
            {exportMessage && (
              <div className="mono" style={{ fontSize: 10.5, padding: '8px 10px', borderRadius: 6, background: 'var(--surface-subtle)', border: '1px solid var(--border-hairline)', color: 'var(--text-secondary)' }}>
                {exportMessage}
              </div>
            )}
          </div>
        </div>
      )}
      {/* Right-Side IDE-Style Agent Chat Panel */}
      {agentOpen ? (
        <aside className="agent-rail float-surface" aria-label="Lino Agent Chat">
          <div className="agent-rail-header">
            <span className="agent-rail-title">
              <Bot size={14} color="var(--interactive-primary)" />
              Lino Agent
              <span className="agent-model-pill mono">Qwen3-1.7B · L0</span>
            </span>
            <button className="icon-btn" title="Close Agent panel" aria-label="Close Agent panel" onClick={() => setAgentOpen(false)}>
              <X size={13} />
            </button>
          </div>
          <div className="agent-thread">
            {receipts.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="chat-bubble-agent">
                  <div style={{ fontWeight: 600 }}>Ready to draft or review.</div>
                  <div style={{ color: 'var(--text-secondary)', fontSize: 11 }}>
                    Ask me to toggle layers, offset geometry, summarize pins, or export an official PDF sheet. Runs locally in your browser.
                  </div>
                </div>
                <span className="section-label" style={{ marginTop: 4 }}>Starter Prompts</span>
                {QUICK_GOALS.map((g) => (
                  <button key={g.title} className="goal-card" onClick={() => handleAgentSubmit(g.prompt)}>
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
                    <div className="chat-meta">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: r.ok ? 'var(--signal-ok)' : 'var(--signal-warn)' }}>
                        <CheckCircle2 size={10} />
                        {r.pack} · {r.source}
                      </span>
                      <span className="mono">{r.tokens} tok</span>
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
              handleAgentSubmit(prompt);
              setPrompt('');
            }}
          >
            <div className="agent-composer-row">
              <input
                type="text"
                className="agent-composer-input"
                placeholder="Ask Lino Agent to edit or review..."
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                aria-label="Prompt Lino Agent"
              />
              <button type="submit" className="icon-btn" title="Send" aria-label="Send prompt" disabled={!prompt.trim()}>
                <Send size={13} color={prompt.trim() ? 'var(--interactive-primary)' : 'var(--text-muted)'} />
              </button>
            </div>
            <div className="agent-composer-hint">
              <span>Deterministic · 0 bytes uploaded</span>
              <span className="mono">Enter ↵</span>
            </div>
          </form>
        </aside>
      ) : (
        <button
          className="btn-secondary float-surface"
          style={{ position: 'fixed', top: 56, right: 10, zIndex: 25 }}
          onClick={() => setAgentOpen(true)}
          aria-label="Open Agent panel"
        >
          <Bot size={13} color="var(--interactive-primary)" />
          Agent
        </button>
      )}

      {/* Right-Click Element Context Menu */}
      {contextMenu && (() => {
        const target = scene.entities.find((e) => e.id === contextMenu.entityId);
        if (!target) return null;
        const pushUndo = () => {
          setPast((p) => [...p.slice(-19), { scene, pins }]);
          setFuture([]);
        };
        const closeMenu = () => setContextMenu(null);
        const menuLeft = Math.min(contextMenu.x, Math.max(12, viewportSize.width - 216));
        const menuTop = Math.min(contextMenu.y, Math.max(12, viewportSize.height - 340));

        const bringToFront = () => {
          pushUndo();
          setScene((prev) => ({
            ...prev,
            entities: [...prev.entities.filter((e) => e.id !== target.id), target],
          }));
          closeMenu();
        };

        const sendToBack = () => {
          pushUndo();
          setScene((prev) => ({
            ...prev,
            entities: [target, ...prev.entities.filter((e) => e.id !== target.id)],
          }));
          closeMenu();
        };

        const duplicateEntity = (delta: number) => {
          pushUndo();
          const newId = `${target.id}-dup-${Date.now()}`;
          const cloned: CadEntity = {
            ...target,
            id: newId,
            handle: `0x${Math.floor(Math.random() * 0xffff).toString(16)}`,
            center: target.center ? { x: target.center.x + delta, y: target.center.y + delta } : undefined,
            radius: target.type === 'CIRCLE' && target.radius ? target.radius + (delta > 6 ? 2 : 0) : target.radius,
            points: target.points?.map((p) => ({ x: p.x + delta, y: p.y + delta })),
          };
          setScene((prev) => ({ ...prev, entities: [...prev.entities, cloned] }));
          setSelectedId(newId);
          closeMenu();
        };

        const offsetDuplicate = () => {
          pushUndo();
          const newId = `${target.id}-off-${Date.now()}`;
          const d = 10; // 1.0 m parallel offset at 1:100
          let cloned: CadEntity;
          if (target.type === 'CIRCLE' && target.radius) {
            cloned = {
              ...target,
              id: newId,
              handle: `0x${Math.floor(Math.random() * 0xffff).toString(16)}`,
              radius: target.radius + d / 2,
            };
          } else if (target.points && target.points.length >= 2) {
            const p0 = target.points[0];
            const p1 = target.points[1];
            const len = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
            const nx = -(p1.y - p0.y) / len;
            const ny = (p1.x - p0.x) / len;
            cloned = {
              ...target,
              id: newId,
              handle: `0x${Math.floor(Math.random() * 0xffff).toString(16)}`,
              points: target.points.map((p) => ({ x: Math.round((p.x + nx * d) * 100) / 100, y: Math.round((p.y + ny * d) * 100) / 100 })),
            };
          } else {
            cloned = {
              ...target,
              id: newId,
              handle: `0x${Math.floor(Math.random() * 0xffff).toString(16)}`,
              points: target.points?.map((p) => ({ x: p.x + d, y: p.y + d })),
            };
          }
          setScene((prev) => ({ ...prev, entities: [...prev.entities, cloned] }));
          setSelectedId(newId);
          closeMenu();
        };

        const assignLayer = (layerId: string) => {
          pushUndo();
          setScene((prev) => ({
            ...prev,
            entities: prev.entities.map((e) => (e.id === target.id ? { ...e, layerId } : e)),
          }));
          closeMenu();
        };

        const deleteTarget = () => {
          pushUndo();
          setScene((prev) => ({ ...prev, entities: prev.entities.filter((e) => e.id !== target.id) }));
          setSelectedId(null);
          closeMenu();
        };

        return (
          <>
            <div style={{ position: 'fixed', inset: 0, zIndex: 55 }} onClick={closeMenu} onContextMenu={(e) => { e.preventDefault(); closeMenu(); }} />
            <div className="context-menu" style={{ left: menuLeft, top: menuTop }} role="menu" aria-label="Element Actions">
              <div className="ctx-label">{target.type} · {target.handle}</div>
              <button className="ctx-item" role="menuitem" onClick={bringToFront}>Bring to Front</button>
              <button className="ctx-item" role="menuitem" onClick={sendToBack}>Send to Back</button>
              <div className="ctx-sep" />
              <button className="ctx-item" role="menuitem" onClick={() => duplicateEntity(6)}>Duplicate</button>
              <button className="ctx-item" role="menuitem" onClick={offsetDuplicate}>Offset Duplicate (+1.0 m)</button>
              <div className="ctx-sep" />
              <div className="ctx-label">Assign to Layer</div>
              {scene.layers.map((l) => (
                <button key={l.id} className="ctx-item" role="menuitem" onClick={() => assignLayer(l.id)}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span className="ctx-swatch" style={{ background: isDark ? l.colorDark : l.colorLight }} />
                    {l.name}
                  </span>
                  {target.layerId === l.id && <span style={{ color: 'var(--interactive-primary)', fontWeight: 700 }}>✓</span>}
                </button>
              ))}
              <div className="ctx-sep" />
              <button className="ctx-item danger" role="menuitem" onClick={deleteTarget}>Delete Element</button>
            </div>
          </>
        );
      })()}
    </div>
  );
}
