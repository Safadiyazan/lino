import type {
  DwgArcEntity,
  DwgCircleEntity,
  DwgEllipseEntity,
  DwgEntity,
  DwgInsertEntity,
  DwgLineEntity,
  DwgLWPolylineEntity,
  DwgMTextEntity,
  DwgPolyline2dEntity,
  DwgPolyline3dEntity,
  DwgSolidEntity,
  DwgSplineEntity,
  DwgTextEntity,
} from '@mlightcad/libredwg-web';
import type { CadEntity, Layer, Point2D, SceneGraph } from '../types/cad.ts';
import type { DxfBounds } from './dxfParser.ts';

const MAX_RENDER_ENTITIES = 15000;
const MAX_BLOCK_DEPTH = 4;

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

interface CachedBlockRecord {
  name?: string;
  handle?: string;
  basePoint?: { x?: number; y?: number };
  entities?: DwgEntity[];
}

interface CachedLibreDwg {
  dwg_read_data(fileContent: string | ArrayBuffer, fileType: number): number | undefined;
  convert(data: number): {
    tables?: {
      LAYER?: {
        entries?: Array<{ name?: string; color?: number; off?: boolean; frozen?: boolean; locked?: boolean }>;
      };
      BLOCK_RECORD?: {
        entries?: CachedBlockRecord[];
      };
    };
    entities?: DwgEntity[];
  };
  dwg_free(data: number): void;
}

interface Matrix2D {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

const IDENTITY: Matrix2D = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

function composeMatrix(parent: Matrix2D, child: Matrix2D): Matrix2D {
  return {
    a: parent.a * child.a + parent.c * child.b,
    b: parent.b * child.a + parent.d * child.b,
    c: parent.a * child.c + parent.c * child.d,
    d: parent.b * child.c + parent.d * child.d,
    tx: parent.a * child.tx + parent.c * child.ty + parent.tx,
    ty: parent.b * child.tx + parent.d * child.ty + parent.ty,
  };
}

function makeInsertMatrix(
  ix: number,
  iy: number,
  sx: number,
  sy: number,
  rotRad: number,
  bx: number,
  by: number,
): Matrix2D {
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);
  const a = cos * sx;
  const b = sin * sx;
  const c = -sin * sy;
  const d = cos * sy;
  return {
    a,
    b,
    c,
    d,
    tx: ix - (a * bx + c * by),
    ty: iy - (b * bx + d * by),
  };
}

function applyMatrixToSvg(x: number, y: number, m: Matrix2D): Point2D {
  const wx = m.a * x + m.c * y + m.tx;
  const wy = m.b * x + m.d * y + m.ty;
  return { x: wx, y: -wy };
}

function matrixScale(m: Matrix2D): number {
  const sx = Math.hypot(m.a, m.b);
  const sy = Math.hypot(m.c, m.d);
  return Math.max(1e-6, (sx + sy) / 2);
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

function rgbIntToHex(color: number | undefined): string | null {
  if (typeof color !== 'number' || !Number.isFinite(color) || color < 0 || color > 0xffffff) return null;
  return `#${color.toString(16).padStart(6, '0')}`;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 0.5;
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ensureContrast(hex: string, mode: 'light' | 'dark'): string {
  const lum = relativeLuminance(hex);
  if (mode === 'light' && lum > 0.82) return '#0F172A';
  if (mode === 'dark' && lum < 0.18) return '#F1F5F9';
  return hex;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1))));
  return sorted[idx];
}

export interface DwgParseResult {
  scene: SceneGraph;
  bounds: DxfBounds | null;
  totalEntities: number;
  truncated: boolean;
  typeSummary: string;
}

/**
 * Decode a binary .DWG ArrayBuffer completely client-side via WebAssembly.
 * Expands INSERT blocks recursively, normalizes bounds using outlier-resistant
 * quantiles, and enforces contrast-safe layer colors.
 */
function bulgedPoints(
  vs: Array<{ x: number; y: number; bulge?: number }>,
  closed: boolean,
  m: Matrix2D,
): Point2D[] {
  const out: Point2D[] = [];
  const n = closed ? vs.length : vs.length - 1;
  for (let i = 0; i < n; i++) {
    const p = vs[i];
    const q = vs[(i + 1) % vs.length];
    if (!isFinitePoint(p) || !isFinitePoint(q)) continue;
    out.push(applyMatrixToSvg(p.x, p.y, m));
    const b = p.bulge ?? 0;
    if (Math.abs(b) > 1e-6) {
      const th = 4 * Math.atan(b);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      const sinHalf = Math.sin(th / 2);
      if (d > 1e-6 && Math.abs(sinHalf) > 1e-6) {
        const r = d / (2 * sinHalf);
        const mx = (p.x + q.x) / 2;
        const my = (p.y + q.y) / 2;
        const h = r * Math.cos(th / 2);
        const nx = -(q.y - p.y) / d;
        const ny = (q.x - p.x) / d;
        const cx = mx + nx * h;
        const cy = my + ny * h;
        const a0 = Math.atan2(p.y - cy, p.x - cx);
        const R = Math.abs(r);
        for (let k = 1; k < 8; k++) {
          const a = a0 + (th * k) / 8;
          out.push(applyMatrixToSvg(cx + R * Math.cos(a), cy + R * Math.sin(a), m));
        }
      }
    }
  }
  const last = vs[closed ? 0 : vs.length - 1];
  if (isFinitePoint(last)) out.push(applyMatrixToSvg(last.x, last.y, m));
  return out;
}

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
  const modelSpaceHandle = db.tables?.BLOCK_RECORD?.entries?.find(
    (b) => b?.name && /^\*model_space$/i.test(b.name),
  )?.handle;
  const typeCounts = new Map<string, number>();
  for (const ent of rawList) {
    if (!ent?.type) continue;
    const t = ent.type.toUpperCase();
    typeCounts.set(t, (typeCounts.get(t) ?? 0) + 1);
  }
  const typeSummary = Array.from(typeCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ');

  const blockMap = new Map<string, { basePoint: Point2D; entities: DwgEntity[] }>();
  for (const rec of db.tables?.BLOCK_RECORD?.entries ?? []) {
    if (!rec?.name || !rec.entities?.length) continue;
    const bp = isFinitePoint(rec.basePoint) ? { x: rec.basePoint.x, y: rec.basePoint.y } : { x: 0, y: 0 };
    blockMap.set(rec.name.toUpperCase(), { basePoint: bp, entities: rec.entities });
  }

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

  const collectEntities = (includePaperSpace: boolean): { entities: CadEntity[]; truncated: boolean } => {
    const out: CadEntity[] = [];
    let truncated = false;

    const visit = (ent: DwgEntity | undefined, m: Matrix2D, depth: number, parentLayer: string) => {
      if (!ent || !ent.type) return;
      if (out.length >= MAX_RENDER_ENTITIES) {
        truncated = true;
        return;
      }

      const rawLayer = (ent.layer ?? '0').trim() || '0';
      const effectiveLayerName = depth > 0 && rawLayer === '0' ? parentLayer : rawLayer;
      const layerId = ensureLayer(effectiveLayerName);
      const handle = ent.handle || `0x${(out.length + 1).toString(16).padStart(3, '0')}`;
      const id = `dwg-${out.length + 1}`;
      const type = ent.type.toUpperCase();

      if (type === 'INSERT') {
        if (depth >= MAX_BLOCK_DEPTH) return;
        const ins = ent as DwgInsertEntity;
        const blockName = (ins.name ?? '').toUpperCase();
        const block = blockMap.get(blockName);
        if (!block || !isFinitePoint(ins.insertionPoint)) return;
        const sx = typeof ins.xScale === 'number' && Number.isFinite(ins.xScale) && ins.xScale !== 0 ? ins.xScale : 1;
        const sy = typeof ins.yScale === 'number' && Number.isFinite(ins.yScale) && ins.yScale !== 0 ? ins.yScale : 1;
        const rot = typeof ins.rotation === 'number' && Number.isFinite(ins.rotation) ? ins.rotation : 0;
        const localM = makeInsertMatrix(
          ins.insertionPoint.x,
          ins.insertionPoint.y,
          sx,
          sy,
          rot,
          block.basePoint.x,
          block.basePoint.y,
        );
        const nextM = composeMatrix(m, localM);
        for (const child of block.entities) {
          visit(child, nextM, depth + 1, effectiveLayerName);
          if (out.length >= MAX_RENDER_ENTITIES) {
            truncated = true;
            return;
          }
        }
        return;
      }

      if (type === 'DIMENSION') {
        const dim = ent as { name?: string; text?: string; textPoint?: { x?: number; y?: number } };
        if (dim.name) {
          const block = blockMap.get(dim.name.toUpperCase());
          if (block) {
            for (const child of block.entities) {
              visit(child, m, depth + 1, effectiveLayerName);
              if (out.length >= MAX_RENDER_ENTITIES) {
                truncated = true;
                return;
              }
            }
            return;
          }
        }
        if (dim.text && isFinitePoint(dim.textPoint)) {
          out.push({
            id,
            handle,
            type: 'TEXT',
            layerId,
            points: [applyMatrixToSvg(dim.textPoint.x, dim.textPoint.y, m)],
            text: cleanMtext(dim.text),
            fontSize: 3.5,
          });
        }
        return;
      }

      if (type === 'LINE') {
        const line = ent as DwgLineEntity;
        if (isFinitePoint(line.startPoint) && isFinitePoint(line.endPoint)) {
          out.push({
            id,
            handle,
            type: 'LINE',
            layerId,
            points: [
              applyMatrixToSvg(line.startPoint.x, line.startPoint.y, m),
              applyMatrixToSvg(line.endPoint.x, line.endPoint.y, m),
            ],
            strokeWidth: 1.3,
          });
        }
      } else if (type === 'LWPOLYLINE') {
        const poly = ent as DwgLWPolylineEntity;
        const closed = Boolean((poly.flag ?? 0) & 1);
        const pts = poly.vertices?.length ? bulgedPoints(poly.vertices, closed, m) : [];
        if (pts.length >= 2) {
          out.push({
            id,
            handle,
            type: 'LWPOLYLINE',
            layerId,
            points: pts,
            closed,
            strokeWidth: 1.3,
          });
        }
      } else if (type === 'POLYLINE2D' || type === 'POLYLINE3D' || type === 'POLYLINE') {
        const poly = ent as DwgPolyline2dEntity | DwgPolyline3dEntity;
        const closed = Boolean((poly.flag ?? 0) & 1);
        const pts = poly.vertices?.length ? bulgedPoints(poly.vertices, closed, m) : [];
        if (pts.length >= 2) {
          out.push({
            id,
            handle,
            type: 'LWPOLYLINE',
            layerId,
            points: pts,
            closed,
            strokeWidth: 1.3,
          });
        }
      } else if (type === 'CIRCLE') {
        const circle = ent as DwgCircleEntity;
        if (isFinitePoint(circle.center) && typeof circle.radius === 'number' && Number.isFinite(circle.radius) && circle.radius > 0) {
          out.push({
            id,
            handle,
            type: 'CIRCLE',
            layerId,
            center: applyMatrixToSvg(circle.center.x, circle.center.y, m),
            radius: circle.radius * matrixScale(m),
            strokeWidth: 1.3,
          });
        }
      } else if (type === 'ARC') {
        const arc = ent as DwgArcEntity;
        if (isFinitePoint(arc.center) && typeof arc.radius === 'number' && Number.isFinite(arc.radius) && arc.radius > 0) {
          let sweep = (arc.endAngle ?? Math.PI) - (arc.startAngle ?? 0);
          if (sweep <= 0) sweep += Math.PI * 2;
          if (Number.isFinite(sweep)) {
            const pts: Point2D[] = [];
            for (let s = 0; s <= 12; s++) {
              const ang = (arc.startAngle ?? 0) + (sweep * s) / 12;
              pts.push(
                applyMatrixToSvg(
                  arc.center.x + arc.radius * Math.cos(ang),
                  arc.center.y + arc.radius * Math.sin(ang),
                  m,
                ),
              );
            }
            out.push({ id, handle, type: 'LWPOLYLINE', layerId, points: pts, closed: false, strokeWidth: 1.3 });
          }
        }
      } else if (type === 'ELLIPSE') {
        const ell = ent as DwgEllipseEntity;
        if (isFinitePoint(ell.center) && isFinitePoint(ell.majorAxisEndPoint) && typeof ell.axisRatio === 'number') {
          const mx = ell.majorAxisEndPoint.x;
          const my = ell.majorAxisEndPoint.y;
          const ratio = Number.isFinite(ell.axisRatio) && ell.axisRatio > 0 ? ell.axisRatio : 1;
          const nx = -my * ratio;
          const ny = mx * ratio;
          const start = Number.isFinite(ell.startAngle) ? ell.startAngle : 0;
          let sweep = (Number.isFinite(ell.endAngle) ? ell.endAngle : Math.PI * 2) - start;
          if (sweep <= 0) sweep += Math.PI * 2;
          const pts: Point2D[] = [];
          for (let s = 0; s <= 16; s++) {
            const ang = start + (sweep * s) / 16;
            const c = Math.cos(ang);
            const sn = Math.sin(ang);
            pts.push(applyMatrixToSvg(ell.center.x + mx * c + nx * sn, ell.center.y + my * c + ny * sn, m));
          }
          out.push({ id, handle, type: 'LWPOLYLINE', layerId, points: pts, closed: Math.abs(sweep - Math.PI * 2) < 1e-2, strokeWidth: 1.2 });
        }
      } else if (type === 'SOLID' || type === '3DFACE') {
        const s = ent as DwgSolidEntity;
        const pts: Point2D[] = [];
        for (const c of [s.corner1, s.corner2, s.corner4, s.corner3]) {
          if (isFinitePoint(c)) pts.push(applyMatrixToSvg(c.x, c.y, m));
        }
        if (pts.length >= 3) {
          out.push({ id, handle, type: 'LWPOLYLINE', layerId, points: pts, closed: true, strokeWidth: 1.0 });
        }
      } else if (type === 'SPLINE') {
        const spline = ent as DwgSplineEntity;
        const source = spline.fitPoints?.length ? spline.fitPoints : spline.controlPoints ?? [];
        const pts: Point2D[] = [];
        for (const p of source) {
          if (isFinitePoint(p)) pts.push(applyMatrixToSvg(p.x, p.y, m));
        }
        if (pts.length >= 2) {
          out.push({
            id,
            handle,
            type: 'LWPOLYLINE',
            layerId,
            points: pts,
            closed: Boolean((spline.flag ?? 0) & 1),
            strokeWidth: 1.1,
          });
        }
      } else if (type === 'TEXT') {
        const t = ent as DwgTextEntity;
        const label = (t.text ?? '').trim();
        if (isFinitePoint(t.startPoint) && label) {
          out.push({
            id,
            handle,
            type: 'TEXT',
            layerId,
            points: [applyMatrixToSvg(t.startPoint.x, t.startPoint.y, m)],
            text: label,
            fontSize: (typeof t.textHeight === 'number' && Number.isFinite(t.textHeight) && t.textHeight > 0 ? t.textHeight : 3.5) * matrixScale(m),
          });
        }
      } else if (type === 'MTEXT') {
        const mt = ent as DwgMTextEntity;
        const label = cleanMtext(mt.text ?? '');
        if (isFinitePoint(mt.insertionPoint) && label) {
          out.push({
            id,
            handle,
            type: 'TEXT',
            layerId,
            points: [applyMatrixToSvg(mt.insertionPoint.x, mt.insertionPoint.y, m)],
            text: label,
            fontSize: (typeof mt.textHeight === 'number' && Number.isFinite(mt.textHeight) && mt.textHeight > 0 ? mt.textHeight : 3.5) * matrixScale(m),
          });
        }
      }
    };

    for (const ent of rawList) {
      if (!includePaperSpace) {
        if (ent?.isInPaperSpace) continue;
        if (modelSpaceHandle && ent?.ownerBlockRecordSoftId && ent.ownerBlockRecordSoftId !== modelSpaceHandle) continue;
      }
      visit(ent, IDENTITY, 0, ent?.layer ?? '0');
      if (out.length >= MAX_RENDER_ENTITIES) {
        truncated = true;
        break;
      }
    }

    return { entities: out, truncated };
  };

  let collected = collectEntities(false);
  if (collected.entities.length === 0) {
    collected = collectEntities(true);
  }

  let entities = collected.entities;
  let bounds: DxfBounds | null = null;

  const xs: number[] = [];
  const ys: number[] = [];
  for (const ent of entities) {
    if (ent.type === 'CIRCLE' && ent.center && ent.radius) {
      xs.push(ent.center.x - ent.radius, ent.center.x + ent.radius);
      ys.push(ent.center.y - ent.radius, ent.center.y + ent.radius);
    } else if (ent.points) {
      for (const p of ent.points) {
        xs.push(p.x);
        ys.push(p.y);
      }
    }
  }

  if (entities.length > 0 && xs.length > 0) {
    xs.sort((a, b) => a - b);
    ys.sort((a, b) => a - b);
    const useQuantiles = xs.length >= 20;
    let minX = useQuantiles ? quantile(xs, 0.02) : xs[0];
    let maxX = useQuantiles ? quantile(xs, 0.98) : xs[xs.length - 1];
    let minY = useQuantiles ? quantile(ys, 0.02) : ys[0];
    let maxY = useQuantiles ? quantile(ys, 0.98) : ys[ys.length - 1];

    if (maxX - minX < 1e-6 && maxY - minY < 1e-6) {
      minX = xs[0];
      maxX = xs[xs.length - 1];
      minY = ys[0];
      maxY = ys[ys.length - 1];
    }

    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const span = Math.max(maxX - minX, maxY - minY, 1);
    const scale = 280 / span;

    const tx = (p: Point2D): Point2D => ({
      x: Math.round((p.x - cx) * scale * 100) / 100,
      y: Math.round((p.y - cy) * scale * 100) / 100,
    });

    entities = entities.map((ent) => ({
      ...ent,
      center: ent.center ? tx(ent.center) : undefined,
      radius: ent.radius !== undefined ? Math.max(0.4, Math.round(ent.radius * scale * 100) / 100) : undefined,
      points: ent.points ? ent.points.map(tx) : undefined,
      fontSize:
        ent.fontSize !== undefined
          ? Math.max(2.4, Math.min(8, Math.round(ent.fontSize * scale * 100) / 100))
          : undefined,
    }));

    bounds = {
      minX: (minX - cx) * scale,
      minY: (minY - cy) * scale,
      maxX: (maxX - cx) * scale,
      maxY: (maxY - cy) * scale,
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
      colorLight: info.colorHex ? ensureContrast(info.colorHex, 'light') : fallbackLight,
      colorDark: info.colorHex ? ensureContrast(info.colorHex, 'dark') : fallbackDark,
      visible: info.visible,
      locked: info.locked,
      lineWeight: 1.3,
      lineType: 'solid',
    });
    colorIdx++;
  }

  if (layers.length > 0 && layers.every((l) => !l.visible)) {
    for (const l of layers) l.visible = true;
  }

  if (layers.length === 0) {
    layers.push({
      id: '0',
      name: '0',
      colorLight: '#0F172A',
      colorDark: '#F1F5F9',
      visible: true,
      lineWeight: 1.3,
      lineType: 'solid',
    });
  }

  return {
    scene: { filename, units: 'm', layers, entities },
    bounds,
    totalEntities: rawList.length,
    truncated: collected.truncated,
    typeSummary,
  };
}
