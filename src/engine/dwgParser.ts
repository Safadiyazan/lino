import type { DwgArcEntity, DwgCircleEntity, DwgEntity, DwgLineEntity, DwgLWPolylineEntity, DwgMTextEntity, DwgPolyline2dEntity, DwgPolyline3dEntity, DwgSplineEntity, DwgTextEntity } from '@mlightcad/libredwg-web';
import type { CadEntity, Layer, Point2D, SceneGraph } from '../types/cad.ts';
import type { DxfBounds } from './dxfParser.ts';

const MAX_RENDER_ENTITIES = 15000;

const LAYER_PALETTE_LIGHT = [
  '#0F172A',
  '#1D4ED8',
  '#0F766E',
  '#BE123C',
  '#B45309',
  '#6D28D9',
  '#334155',
  '#0369A1',
];

const LAYER_PALETTE_DARK = [
  '#F1F5F9',
  '#60A5FA',
  '#2DD4BF',
  '#FB7185',
  '#FBBF24',
  '#A78BFA',
  '#CBD5E1',
  '#38BDF8',
];

interface CachedLibreDwg {
  dwg_read_data(fileContent: string | ArrayBuffer, fileType: number): number | undefined;
  convert(data: number): {
    tables?: {
      LAYER?: {
        entries?: Array<{ name?: string; color?: number; off?: boolean; frozen?: boolean; locked?: boolean }>;
      };
    };
    entities?: DwgEntity[];
  };
  dwg_free(data: number): void;
}

let libredwgPromise: Promise<{ instance: CachedLibreDwg; dwgFileType: number }> | null = null;

async function getLibreDwg() {
  if (!libredwgPromise) {
    libredwgPromise = (async () => {
      const mod = await import('@mlightcad/libredwg-web');
      const metaEnv = (import.meta as { env?: { BASE_URL?: string } }).env;
      const base = (metaEnv?.BASE_URL ?? '/').replace(/\/$/, '');
      const wasmDir = `${base}/wasm`;
      const instance = await mod.LibreDwg.create(wasmDir);
      return { instance, dwgFileType: mod.Dwg_File_Type.DWG };
    })();
  }
  return libredwgPromise;
}

function sanitizeLayerId(name: string): string {
  const cleaned = name.trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, '_');
  return cleaned || '0';
}

function cleanMtext(raw: string): string {
  return raw
    .replace(/\\P/gi, ' ')
    .replace(/\\[A-Za-z][^;]*;/g, '')
    .replace(/[{}]/g, '')
    .trim();
}

function isFinitePoint(p: { x?: number; y?: number } | undefined | null): p is { x: number; y: number } {
  return Boolean(p && typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y));
}

function arcToPoints(cx: number, cy: number, r: number, startRad: number, endRad: number, segments = 12): Point2D[] {
  let sweep = endRad - startRad;
  if (sweep <= 0) sweep += Math.PI * 2;
  if (!Number.isFinite(sweep)) return [];
  const pts: Point2D[] = [];
  for (let s = 0; s <= segments; s++) {
    const a = startRad + (sweep * s) / segments;
    pts.push({
      x: cx + r * Math.cos(a),
      y: -(cy + r * Math.sin(a)),
    });
  }
  return pts;
}

function rgbIntToHex(color: number | undefined): string | null {
  if (typeof color !== 'number' || !Number.isFinite(color) || color <= 0 || color > 0xffffff) return null;
  return `#${color.toString(16).padStart(6, '0')}`;
}

export interface DwgParseResult {
  scene: SceneGraph;
  bounds: DxfBounds | null;
  totalEntities: number;
  truncated: boolean;
}

/**
 * Decode a binary .DWG ArrayBuffer completely client-side via WebAssembly.
 * Always frees native WASM memory inside a finally block.
 */
export async function parseDwgToScene(buffer: ArrayBuffer, filename: string): Promise<DwgParseResult> {
  const { instance, dwgFileType } = await getLibreDwg();
  const dwgPtr = instance.dwg_read_data(buffer, dwgFileType);
  if (dwgPtr == null || dwgPtr === 0) {
    throw new Error('Binary DWG decoder could not read this file (unsupported version or corrupted header).');
  }

  let db: ReturnType<CachedLibreDwg['convert']>;
  try {
    db = instance.convert(dwgPtr);
  } finally {
    instance.dwg_free(dwgPtr);
  }

  const rawList = db.entities ?? [];
  const totalEntities = rawList.length;
  const layerMeta = new Map<string, { name: string; colorHex: string | null; visible: boolean; locked: boolean }>();

  const ensureLayer = (rawName: string | undefined): string => {
    const label = (rawName ?? '0').trim() || '0';
    const id = sanitizeLayerId(label);
    if (!layerMeta.has(id)) {
      layerMeta.set(id, { name: label, colorHex: null, visible: true, locked: false });
    }
    return id;
  };

  for (const entry of db.tables?.LAYER?.entries ?? []) {
    if (!entry?.name) continue;
    const id = sanitizeLayerId(entry.name);
    layerMeta.set(id, {
      name: entry.name.trim() || '0',
      colorHex: rgbIntToHex(entry.color),
      visible: !entry.off && !entry.frozen,
      locked: Boolean(entry.locked),
    });
  }

  const rawEntities: CadEntity[] = [];
  let truncated = false;

  for (let i = 0; i < rawList.length; i++) {
    if (rawEntities.length >= MAX_RENDER_ENTITIES) {
      truncated = true;
      break;
    }

    const ent = rawList[i];
    if (!ent || !ent.type) continue;
    if (ent.isInPaperSpace) continue;

    const layerId = ensureLayer(ent.layer);
    const handle = ent.handle || `0x${(rawEntities.length + 1).toString(16).padStart(3, '0')}`;
    const id = `dwg-${rawEntities.length + 1}`;
    const type = ent.type.toUpperCase();

    if (type === 'LINE') {
      const line = ent as DwgLineEntity;
      if (isFinitePoint(line.startPoint) && isFinitePoint(line.endPoint)) {
        rawEntities.push({
          id,
          handle,
          type: 'LINE',
          layerId,
          points: [
            { x: line.startPoint.x, y: -line.startPoint.y },
            { x: line.endPoint.x, y: -line.endPoint.y },
          ],
          strokeWidth: 1.4,
        });
      }
    } else if (type === 'LWPOLYLINE') {
      const poly = ent as DwgLWPolylineEntity;
      const pts: Point2D[] = [];
      for (const v of poly.vertices ?? []) {
        if (isFinitePoint(v)) pts.push({ x: v.x, y: -v.y });
      }
      if (pts.length >= 2) {
        rawEntities.push({
          id,
          handle,
          type: 'LWPOLYLINE',
          layerId,
          points: pts,
          closed: Boolean((poly.flag ?? 0) & 1),
          strokeWidth: 1.4,
        });
      }
    } else if (type === 'POLYLINE2D' || type === 'POLYLINE3D' || type === 'POLYLINE') {
      const poly = ent as DwgPolyline2dEntity | DwgPolyline3dEntity;
      const pts: Point2D[] = [];
      for (const v of poly.vertices ?? []) {
        if (isFinitePoint(v)) pts.push({ x: v.x, y: -v.y });
      }
      if (pts.length >= 2) {
        rawEntities.push({
          id,
          handle,
          type: 'LWPOLYLINE',
          layerId,
          points: pts,
          closed: Boolean((poly.flag ?? 0) & 1),
          strokeWidth: 1.4,
        });
      }
    } else if (type === 'CIRCLE') {
      const circle = ent as DwgCircleEntity;
      if (isFinitePoint(circle.center) && typeof circle.radius === 'number' && Number.isFinite(circle.radius) && circle.radius > 0) {
        rawEntities.push({
          id,
          handle,
          type: 'CIRCLE',
          layerId,
          center: { x: circle.center.x, y: -circle.center.y },
          radius: circle.radius,
          strokeWidth: 1.4,
        });
      }
    } else if (type === 'ARC') {
      const arc = ent as DwgArcEntity;
      if (isFinitePoint(arc.center) && typeof arc.radius === 'number' && Number.isFinite(arc.radius) && arc.radius > 0) {
        const pts = arcToPoints(arc.center.x, arc.center.y, arc.radius, arc.startAngle ?? 0, arc.endAngle ?? Math.PI, 12);
        if (pts.length >= 2) {
          rawEntities.push({
            id,
            handle,
            type: 'LWPOLYLINE',
            layerId,
            points: pts,
            closed: false,
            strokeWidth: 1.4,
          });
        }
      }
    } else if (type === 'SPLINE') {
      const spline = ent as DwgSplineEntity;
      const source = spline.fitPoints?.length ? spline.fitPoints : spline.controlPoints ?? [];
      const pts: Point2D[] = [];
      for (const p of source) {
        if (isFinitePoint(p)) pts.push({ x: p.x, y: -p.y });
      }
      if (pts.length >= 2) {
        rawEntities.push({
          id,
          handle,
          type: 'LWPOLYLINE',
          layerId,
          points: pts,
          closed: Boolean((spline.flag ?? 0) & 1),
          strokeWidth: 1.2,
        });
      }
    } else if (type === 'TEXT') {
      const t = ent as DwgTextEntity;
      const label = (t.text ?? '').trim();
      if (isFinitePoint(t.startPoint) && label) {
        rawEntities.push({
          id,
          handle,
          type: 'TEXT',
          layerId,
          points: [{ x: t.startPoint.x, y: -t.startPoint.y }],
          text: label,
          fontSize: typeof t.textHeight === 'number' && Number.isFinite(t.textHeight) && t.textHeight > 0 ? t.textHeight : 3.5,
        });
      }
    } else if (type === 'MTEXT') {
      const m = ent as DwgMTextEntity;
      const label = cleanMtext(m.text ?? '');
      if (isFinitePoint(m.insertionPoint) && label) {
        rawEntities.push({
          id,
          handle,
          type: 'TEXT',
          layerId,
          points: [{ x: m.insertionPoint.x, y: -m.insertionPoint.y }],
          text: label,
          fontSize: typeof m.textHeight === 'number' && Number.isFinite(m.textHeight) && m.textHeight > 0 ? m.textHeight : 3.5,
        });
      }
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includePt = (p: Point2D) => {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  };

  for (const ent of rawEntities) {
    if (ent.type === 'CIRCLE' && ent.center && ent.radius) {
      includePt({ x: ent.center.x - ent.radius, y: ent.center.y - ent.radius });
      includePt({ x: ent.center.x + ent.radius, y: ent.center.y + ent.radius });
    } else if (ent.points) {
      for (const p of ent.points) includePt(p);
    }
  }

  let entities = rawEntities;
  let bounds: DxfBounds | null = null;

  if (rawEntities.length > 0 && Number.isFinite(minX)) {
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const span = Math.max(maxX - minX, maxY - minY, 1);
    const shouldNormalize = Math.abs(cx) > 250 || Math.abs(cy) > 250 || span > 600 || span < 40;
    const scale = shouldNormalize ? 280 / span : 1;
    const offsetX = shouldNormalize ? cx : 0;
    const offsetY = shouldNormalize ? cy : 0;

    const tx = (p: Point2D): Point2D => ({
      x: Math.round((p.x - offsetX) * scale * 100) / 100,
      y: Math.round((p.y - offsetY) * scale * 100) / 100,
    });

    entities = rawEntities.map((ent) => ({
      ...ent,
      center: ent.center ? tx(ent.center) : undefined,
      radius: ent.radius !== undefined ? Math.round(ent.radius * scale * 100) / 100 : undefined,
      points: ent.points ? ent.points.map(tx) : undefined,
      fontSize:
        ent.fontSize !== undefined
          ? Math.max(2.6, Math.min(10, Math.round(ent.fontSize * scale * 100) / 100))
          : undefined,
    }));

    bounds = {
      minX: (minX - offsetX) * scale,
      minY: (minY - offsetY) * scale,
      maxX: (maxX - offsetX) * scale,
      maxY: (maxY - offsetY) * scale,
    };
  }

  const usedLayers = new Set(entities.map((e) => e.layerId));
  const layers: Layer[] = [];
  let colorIdx = 0;
  for (const [id, info] of layerMeta.entries()) {
    if (entities.length > 0 && !usedLayers.has(id)) continue;
    const fallbackLight = LAYER_PALETTE_LIGHT[colorIdx % LAYER_PALETTE_LIGHT.length];
    const fallbackDark = LAYER_PALETTE_DARK[colorIdx % LAYER_PALETTE_DARK.length];
    layers.push({
      id,
      name: info.name,
      colorLight: info.colorHex ?? fallbackLight,
      colorDark: info.colorHex ?? fallbackDark,
      visible: info.visible,
      locked: info.locked,
      lineWeight: 1.4,
      lineType: 'solid',
    });
    colorIdx++;
  }

  if (layers.length === 0) {
    layers.push({
      id: '0',
      name: '0',
      colorLight: '#0F172A',
      colorDark: '#F1F5F9',
      visible: true,
      lineWeight: 1.4,
      lineType: 'solid',
    });
  }

  return {
    scene: { filename, units: 'm', layers, entities },
    bounds,
    totalEntities,
    truncated,
  };
}
