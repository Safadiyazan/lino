/**
 * Deterministic 2D CAD Command Engine.
 *
 * Implements pure, immutable execution of validated `LinoCommandBatch` payloads
 * across both `drafting` and `redline` packs, with fail-closed pre-flight validation
 * and miter-clamped polyline offsetting.
 *
 * TODO (Phase 1 - Scale):
 * 1. Integrate `rbush` 2D R-Tree for sub-millisecond window/crossing selection and OSNAP.
 * 2. Swap `computePolylineOffset` for `clipper2-js` on self-intersecting polygon loops.
 */

import type { CadEntity, Layer, Point2D, ReviewPin, SceneGraph } from '../types/cad.ts';
import type { LinoCommandBatch, ValidationIssue } from './dslSchema.ts';
import { validateCommandBatch } from './validator.ts';

export interface OffsetParams {
  layer: string;
  distance: number;
  direction: 'OUTWARD' | 'INWARD';
  targetLayer: string;
}

export interface ExecutionResult {
  ok: boolean;
  scene: SceneGraph;
  pins: ReviewPin[];
  issues: ValidationIssue[];
  createdIds: string[];
  deletedIds: string[];
  selectedIds: string[];
  summary: string;
  exportJob?: { format: 'pdf' | 'svg' | 'dxf'; includePins: boolean; hideLayers: string[] };
  pinSummary?: { total: number; open: number; byPriority: Record<string, number> };
}

export function validateSceneGraph(scene: SceneGraph): { valid: boolean; warnings: string[] } {
  const warnings: string[] = [];
  const seenIds = new Set<string>();

  for (const ent of scene.entities) {
    if (seenIds.has(ent.id)) {
      warnings.push(`Duplicate entity ID "${ent.id}".`);
    }
    seenIds.add(ent.id);

    if (ent.points) {
      for (const p of ent.points) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
          warnings.push(`Entity "${ent.id}" contains non-finite vertex coordinate.`);
          break;
        }
      }
      if (ent.type === 'LINE' && ent.points.length >= 2) {
        const len = Math.hypot(ent.points[1].x - ent.points[0].x, ent.points[1].y - ent.points[0].y);
        if (len <= 1e-4) {
          warnings.push(`LINE "${ent.id}" has zero or near-zero length (${len}).`);
        }
      }
    }

    if (ent.type === 'CIRCLE') {
      if (!ent.center || !Number.isFinite(ent.center.x) || !Number.isFinite(ent.center.y)) {
        warnings.push(`CIRCLE "${ent.id}" has invalid center.`);
      }
      if (typeof ent.radius !== 'number' || !Number.isFinite(ent.radius) || ent.radius <= 0) {
        warnings.push(`CIRCLE "${ent.id}" has non-positive radius.`);
      }
    }
  }

  return {
    valid: warnings.length === 0,
    warnings,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function polylineLength(points: Point2D[], closed = false): number {
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    total += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  }
  if (closed && points.length > 2) {
    total += Math.hypot(points[0].x - points[points.length - 1].x, points[0].y - points[points.length - 1].y);
  }
  return total;
}

function polygonArea(points: Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

function computeCentroid(points: Point2D[]): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const p of points) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / points.length, y: sy / points.length };
}

/**
 * Compute offset polyline vertices using unit segment normals and miter-clamped
 * corner bisectors (miter limit = 3.0 to prevent acute-angle spikes).
 */
export function computePolylineOffset(
  points: Point2D[],
  closed: boolean,
  distance: number,
  direction: 'outward' | 'inward' | 'left' | 'right',
): Point2D[] {
  if (points.length < 2) return points.map((p) => ({ ...p }));

  let sign = 1;
  if (direction === 'right') sign = -1;
  else if (direction === 'outward' || direction === 'inward') {
    // Use signed area for closed polygons to orient outward normal away from centroid.
    let signedArea = 0;
    if (closed && points.length >= 3) {
      for (let i = 0; i < points.length; i++) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        signedArea += a.x * b.y - b.x * a.y;
      }
      sign = signedArea >= 0 ? 1 : -1;
    } else {
      // Open polyline: offset relative to world origin (away for outward, toward for inward).
      const c = computeCentroid(points);
      const dx = points[1].x - points[0].x;
      const dy = points[1].y - points[0].y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const dot = nx * c.x + ny * c.y;
      sign = dot >= 0 ? 1 : -1;
    }
    if (direction === 'inward') sign = -sign;
  }

  const d = distance * sign;
  const n = points.length;
  const segCount = closed ? n : n - 1;
  const normals: Point2D[] = [];

  for (let i = 0; i < segCount; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) {
      normals.push({ x: 0, y: 0 });
    } else {
      normals.push({ x: -dy / len, y: dx / len });
    }
  }

  const MITER_LIMIT = 3.0;
  const result: Point2D[] = [];

  for (let i = 0; i < n; i++) {
    const p = points[i];
    if (!closed && i === 0) {
      result.push({ x: round2(p.x + normals[0].x * d), y: round2(p.y + normals[0].y * d) });
      continue;
    }
    if (!closed && i === n - 1) {
      const last = normals[segCount - 1];
      result.push({ x: round2(p.x + last.x * d), y: round2(p.y + last.y * d) });
      continue;
    }
    const nPrev = normals[(i - 1 + segCount) % segCount];
    const nCurr = normals[i % segCount];
    let bx = nPrev.x + nCurr.x;
    let by = nPrev.y + nCurr.y;
    const bLen = Math.hypot(bx, by);
    if (bLen < 1e-6) {
      result.push({ x: round2(p.x + nCurr.x * d), y: round2(p.y + nCurr.y * d) });
      continue;
    }
    bx /= bLen;
    by /= bLen;
    const cosHalf = bx * nCurr.x + by * nCurr.y;
    const miterScale = cosHalf > 1e-3 ? Math.min(MITER_LIMIT, 1 / cosHalf) : MITER_LIMIT;
    result.push({
      x: round2(p.x + bx * d * miterScale),
      y: round2(p.y + by * d * miterScale),
    });
  }

  return result;
}

function findLayerId(layers: Layer[], ref: string): string {
  const lower = ref.toLowerCase();
  const match = layers.find((l) => l.id.toLowerCase() === lower || l.name.toLowerCase() === lower);
  return match ? match.id : ref;
}

function ensureLayer(layers: Layer[], layerRef: string): { layers: Layer[]; layerId: string } {
  const existing = layers.find(
    (l) => l.id.toLowerCase() === layerRef.toLowerCase() || l.name.toLowerCase() === layerRef.toLowerCase(),
  );
  if (existing) return { layers, layerId: existing.id };
  const newLayer: Layer = {
    id: layerRef,
    name: layerRef,
    colorLight: '#1A73E8',
    colorDark: '#3B82F6',
    visible: true,
  };
  return { layers: [...layers, newLayer], layerId: newLayer.id };
}

export function executeCommandBatch(
  scene: SceneGraph,
  pins: ReviewPin[],
  batch: LinoCommandBatch,
  options?: {
    idPrefix?: string;
    startCounter?: number;
    timestamp?: string;
    requireConfirmation?: boolean;
    confirmed?: boolean;
  },
): ExecutionResult {
  const validation = validateCommandBatch(batch, scene, pins);
  if (!validation.valid) {
    return {
      ok: false,
      scene,
      pins,
      issues: validation.issues,
      createdIds: [],
      deletedIds: [],
      selectedIds: [],
      summary: `Rejected batch (${validation.issues[0]?.code ?? 'INVALID'}). Zero state mutated.`,
    };
  }

  const hasDestructive = batch.commands.some(
    (c) => c.tool === 'delete_entities' || c.tool === 'delete_pins' || c.tool === 'prepare_export',
  );
  if (options?.requireConfirmation && hasDestructive && !options.confirmed) {
    return {
      ok: false,
      scene,
      pins,
      issues: [
        {
          code: 'CONFIRMATION_REQUIRED',
          commandIndex: null,
          message: 'Destructive or export command requires explicit host confirmation.',
          repairHint: 'Prompt user to confirm, then re-invoke executeCommandBatch with confirmed=true.',
        },
      ],
      createdIds: [],
      deletedIds: [],
      selectedIds: [],
      summary: 'Awaiting explicit user confirmation before executing destructive/export command.',
    };
  }

  if (batch.pack === 'abstain') {
    return {
      ok: true,
      scene,
      pins,
      issues: [],
      createdIds: [],
      deletedIds: [],
      selectedIds: [],
      summary: batch.abstain_reason ?? 'Abstained.',
    };
  }

  let nextLayers = scene.layers.map((l) => ({ ...l }));
  let nextEntities: CadEntity[] = scene.entities.map((e) => ({
    ...e,
    points: e.points?.map((p) => ({ ...p })),
    center: e.center ? { ...e.center } : undefined,
  }));
  let nextPins = pins.map((p) => ({ ...p }));

  const idPrefix = options?.idPrefix ?? 'gen';
  let counter = options?.startCounter ?? 1;
  const createdIds: string[] = [];
  const deletedIds: string[] = [];
  let selectedIds: string[] = [];
  let exportJob: ExecutionResult['exportJob'];
  let pinSummary: ExecutionResult['pinSummary'];
  const stamp = options?.timestamp ?? '00:00';
  const notes: string[] = [];

  const nextId = () => {
    const id = `${idPrefix}-${counter}`;
    const handle = `0x${(0x900 + counter).toString(16).toUpperCase()}`;
    counter += 1;
    return { id, handle };
  };

  for (const cmd of batch.commands) {
    switch (cmd.tool) {
      case 'select_entities': {
        const { layers, types, minLength, maxLength, textContains } = cmd.args;
        const layerIds = layers ? new Set(layers.map((r) => findLayerId(nextLayers, r))) : null;
        const typeSet = types ? new Set(types) : null;
        const needle = textContains?.toLowerCase();
        selectedIds = nextEntities
          .filter((ent) => {
            if (layerIds && !layerIds.has(ent.layerId)) return false;
            if (typeSet && !typeSet.has(ent.type)) return false;
            if (needle && !(ent.text ?? '').toLowerCase().includes(needle)) return false;
            if (minLength !== undefined || maxLength !== undefined) {
              const len = ent.points ? polylineLength(ent.points, ent.closed) : 0;
              if (minLength !== undefined && len < minLength) return false;
              if (maxLength !== undefined && len > maxLength) return false;
            }
            return true;
          })
          .map((e) => e.id);
        notes.push(`Selected ${selectedIds.length} entities.`);
        break;
      }

      case 'add_line': {
        const ensured = ensureLayer(nextLayers, cmd.args.layer);
        nextLayers = ensured.layers;
        const { id, handle } = nextId();
        const p1 = { x: round2(cmd.args.p1[0]), y: round2(cmd.args.p1[1]) };
        const p2 = { x: round2(cmd.args.p2[0]), y: round2(cmd.args.p2[1]) };
        const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        nextEntities.push({
          id,
          handle,
          type: 'LINE',
          layerId: ensured.layerId,
          points: [p1, p2],
          dashed: cmd.args.dashed,
          strokeWidth: 1.8,
          lengthLabel: `${len.toFixed(1)} m`,
        });
        createdIds.push(id);
        notes.push(`Added LINE ${id} (${len.toFixed(1)} m) on ${ensured.layerId}.`);
        break;
      }

      case 'add_rect': {
        const ensured = ensureLayer(nextLayers, cmd.args.layer);
        nextLayers = ensured.layers;
        const { id, handle } = nextId();
        const x1 = round2(cmd.args.x1);
        const y1 = round2(cmd.args.y1);
        const x2 = round2(cmd.args.x2);
        const y2 = round2(cmd.args.y2);
        const w = Math.abs(x2 - x1);
        const h = Math.abs(y2 - y1);
        nextEntities.push({
          id,
          handle,
          type: 'LWPOLYLINE',
          layerId: ensured.layerId,
          closed: true,
          points: [
            { x: x1, y: y1 },
            { x: x2, y: y1 },
            { x: x2, y: y2 },
            { x: x1, y: y2 },
          ],
          strokeWidth: 1.6,
          lengthLabel: `${(2 * (w + h)).toFixed(1)} m`,
          areaLabel: `${(w * h).toFixed(1)} m²`,
        });
        createdIds.push(id);
        notes.push(`Added RECT ${id} (${(w * h).toFixed(1)} m²) on ${ensured.layerId}.`);
        break;
      }

      case 'add_polyline': {
        const ensured = ensureLayer(nextLayers, cmd.args.layer);
        nextLayers = ensured.layers;
        const { id, handle } = nextId();
        const pts = cmd.args.points.map(([x, y]) => ({ x: round2(x), y: round2(y) }));
        const len = polylineLength(pts, cmd.args.closed);
        const entity: CadEntity = {
          id,
          handle,
          type: 'LWPOLYLINE',
          layerId: ensured.layerId,
          points: pts,
          closed: cmd.args.closed,
          strokeWidth: 1.6,
          lengthLabel: `${len.toFixed(1)} m`,
        };
        if (cmd.args.closed && pts.length >= 3) {
          entity.areaLabel = `${polygonArea(pts).toFixed(1)} m²`;
        }
        nextEntities.push(entity);
        createdIds.push(id);
        notes.push(`Added LWPOLYLINE ${id} (${pts.length} pts) on ${ensured.layerId}.`);
        break;
      }

      case 'add_circle': {
        const ensured = ensureLayer(nextLayers, cmd.args.layer);
        nextLayers = ensured.layers;
        const { id, handle } = nextId();
        const r = round2(cmd.args.radius);
        nextEntities.push({
          id,
          handle,
          type: 'CIRCLE',
          layerId: ensured.layerId,
          center: { x: round2(cmd.args.center[0]), y: round2(cmd.args.center[1]) },
          radius: r,
          strokeWidth: 1.4,
          lengthLabel: `r = ${r.toFixed(2)} m`,
          areaLabel: `${(Math.PI * r * r).toFixed(1)} m²`,
        });
        createdIds.push(id);
        notes.push(`Added CIRCLE ${id} (r=${r.toFixed(2)} m) on ${ensured.layerId}.`);
        break;
      }

      case 'offset_entities': {
        const { selector, distance, direction, targetLayer } = cmd.args;
        const idFilter = selector.entityIds ? new Set(selector.entityIds) : null;
        const layerFilter = selector.layer ? findLayerId(nextLayers, selector.layer) : null;
        const typeFilter = selector.types ? new Set(selector.types) : null;

        const targets = nextEntities.filter((ent) => {
          if (idFilter && !idFilter.has(ent.id)) return false;
          if (layerFilter && ent.layerId !== layerFilter) return false;
          if (typeFilter && !typeFilter.has(ent.type)) return false;
          return true;
        });

        let count = 0;
        for (const ent of targets) {
          const destLayerName = targetLayer ?? ent.layerId;
          const ensured = ensureLayer(nextLayers, destLayerName);
          nextLayers = ensured.layers;
          const { id, handle } = nextId();

          if ((ent.type === 'LINE' || ent.type === 'LWPOLYLINE') && ent.points && ent.points.length >= 2) {
            const offsetPts = computePolylineOffset(ent.points, Boolean(ent.closed), distance, direction);
            const len = polylineLength(offsetPts, Boolean(ent.closed));
            nextEntities.push({
              id,
              handle,
              type: ent.type,
              layerId: ensured.layerId,
              points: offsetPts,
              closed: ent.closed,
              dashed: ent.dashed,
              strokeWidth: ent.strokeWidth ?? 1.8,
              lengthLabel: `${len.toFixed(1)} m`,
              areaLabel: ent.closed && offsetPts.length >= 3 ? `${polygonArea(offsetPts).toFixed(1)} m²` : undefined,
            });
            createdIds.push(id);
            count += 1;
          } else if (ent.type === 'CIRCLE' && ent.center && typeof ent.radius === 'number') {
            const delta = direction === 'inward' || direction === 'right' ? -distance : distance;
            const newR = Math.max(0.1, round2(ent.radius + delta));
            nextEntities.push({
              id,
              handle,
              type: 'CIRCLE',
              layerId: ensured.layerId,
              center: { ...ent.center },
              radius: newR,
              strokeWidth: ent.strokeWidth ?? 1.4,
              lengthLabel: `r = ${newR.toFixed(2)} m`,
              areaLabel: `${(Math.PI * newR * newR).toFixed(1)} m²`,
            });
            createdIds.push(id);
            count += 1;
          }
        }
        notes.push(`Offset ${distance.toFixed(2)}m ${direction} applied to ${count} entities.`);
        break;
      }

      case 'transform_entities': {
        const targetSet = new Set(cmd.args.entityIds);
        const dx = cmd.args.dx ?? 0;
        const dy = cmd.args.dy ?? 0;
        const scale = cmd.args.scale ?? 1;
        for (const ent of nextEntities) {
          if (!targetSet.has(ent.id)) continue;
          if (ent.points && ent.points.length > 0) {
            const c = computeCentroid(ent.points);
            ent.points = ent.points.map((p) => ({
              x: round2(c.x + (p.x - c.x) * scale + dx),
              y: round2(c.y + (p.y - c.y) * scale + dy),
            }));
            ent.lengthLabel = `${polylineLength(ent.points, ent.closed).toFixed(1)} m`;
            if (ent.closed && ent.points.length >= 3) {
              ent.areaLabel = `${polygonArea(ent.points).toFixed(1)} m²`;
            }
          }
          if (ent.center) {
            ent.center = { x: round2(ent.center.x + dx), y: round2(ent.center.y + dy) };
            if (typeof ent.radius === 'number') {
              ent.radius = round2(ent.radius * scale);
              ent.lengthLabel = `r = ${ent.radius.toFixed(2)} m`;
              ent.areaLabel = `${(Math.PI * ent.radius * ent.radius).toFixed(1)} m²`;
            }
          }
        }
        notes.push(`Transformed ${cmd.args.entityIds.length} entities.`);
        break;
      }

      case 'set_layer_state': {
        const resolvedIds = new Set(cmd.args.layers.map((r) => findLayerId(nextLayers, r)));
        nextLayers = nextLayers.map((l) => {
          if (!resolvedIds.has(l.id)) return l;
          return {
            ...l,
            visible: cmd.args.visible ?? l.visible,
            locked: cmd.args.locked ?? l.locked,
            colorLight: cmd.args.colorLight ?? l.colorLight,
            colorDark: cmd.args.colorDark ?? l.colorDark,
          };
        });
        notes.push(`Updated state on layers: ${Array.from(resolvedIds).join(', ')}.`);
        break;
      }

      case 'delete_entities': {
        const delSet = new Set(cmd.args.entityIds);
        const before = nextEntities.length;
        nextEntities = nextEntities.filter((e) => !delSet.has(e.id));
        deletedIds.push(...cmd.args.entityIds);
        notes.push(`Deleted ${before - nextEntities.length} entities.`);
        break;
      }

      case 'add_review_pin': {
        const nextNum = nextPins.length > 0 ? Math.max(...nextPins.map((p) => p.number)) + 1 : 1;
        const id = `${idPrefix}-pin-${nextNum}`;
        nextPins.push({
          id,
          number: nextNum,
          x: round2(cmd.args.x),
          y: round2(cmd.args.y),
          author: cmd.args.author ?? 'Reviewer',
          text: cmd.args.text.trim(),
          priority: cmd.args.priority,
          resolved: false,
          createdAt: stamp,
        });
        createdIds.push(id);
        notes.push(`Added pin #${nextNum} (${cmd.args.priority}).`);
        break;
      }

      case 'update_pin_status': {
        const targetNums = new Set(cmd.args.pinNumbers);
        nextPins = nextPins.map((p) =>
          targetNums.has(p.number) ? { ...p, resolved: cmd.args.resolved } : p,
        );
        notes.push(`Marked pin(s) ${cmd.args.pinNumbers.join(', ')} ${cmd.args.resolved ? 'resolved' : 'open'}.`);
        break;
      }

      case 'delete_pins': {
        const delNums = new Set(cmd.args.pinNumbers);
        nextPins = nextPins.filter((p) => !delNums.has(p.number));
        deletedIds.push(...cmd.args.pinNumbers.map((n) => `pin-${n}`));
        notes.push(`Deleted pin(s) ${cmd.args.pinNumbers.join(', ')}.`);
        break;
      }

      case 'summarize_pins': {
        const pool = cmd.args.onlyOpen ? nextPins.filter((p) => !p.resolved) : nextPins;
        const byPriority: Record<string, number> = { high: 0, medium: 0, info: 0 };
        for (const p of pool) byPriority[p.priority] = (byPriority[p.priority] ?? 0) + 1;
        pinSummary = {
          total: nextPins.length,
          open: nextPins.filter((p) => !p.resolved).length,
          byPriority,
        };
        notes.push(`Summarized ${pool.length} pin(s) (high=${byPriority.high}, medium=${byPriority.medium}, info=${byPriority.info}).`);
        break;
      }

      case 'prepare_export': {
        const hideLayers = (cmd.args.hideLayers ?? []).map((r) => findLayerId(nextLayers, r));
        exportJob = {
          format: cmd.args.format,
          includePins: cmd.args.includePins,
          hideLayers,
        };
        notes.push(`Prepared ${cmd.args.format.toUpperCase()} export (includePins=${cmd.args.includePins}).`);
        break;
      }
    }
  }

  const MAX_CREATED_ENTITIES_PER_BATCH = 250;
  if (createdIds.length > MAX_CREATED_ENTITIES_PER_BATCH) {
    return {
      ok: false,
      scene,
      pins,
      issues: [
        {
          code: 'BATCH_AMPLIFICATION_LIMIT',
          commandIndex: null,
          message: `Batch attempted to create ${createdIds.length} entities (cap: ${MAX_CREATED_ENTITIES_PER_BATCH}). Rolled back.`,
          repairHint: 'Narrow the offset selector or split into smaller batches.',
        },
      ],
      createdIds: [],
      deletedIds: [],
      selectedIds: [],
      summary: `Rolled back batch: exceeded ${MAX_CREATED_ENTITIES_PER_BATCH} created entities cap.`,
    };
  }

  const candidateScene: SceneGraph = { ...scene, layers: nextLayers, entities: nextEntities };
  const postCheck = validateSceneGraph(candidateScene);
  if (!postCheck.valid) {
    return {
      ok: false,
      scene,
      pins,
      issues: postCheck.warnings.slice(0, 3).map((w) => ({
        code: 'POST_EXEC_INVARIANT_FAILED',
        commandIndex: null,
        message: w,
        repairHint: 'Ensure non-degenerate geometry and unique entity IDs.',
      })),
      createdIds: [],
      deletedIds: [],
      selectedIds: [],
      summary: `Rolled back batch: post-execution invariant failed (${postCheck.warnings[0]}).`,
    };
  }

  const MAX_COORD = 1_000_000;
  for (const ent of candidateScene.entities) {
    const outOfBounds =
      (ent.points?.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y) || Math.abs(p.x) > MAX_COORD || Math.abs(p.y) > MAX_COORD) ?? false) ||
      (ent.center ? !Number.isFinite(ent.center.x) || !Number.isFinite(ent.center.y) || Math.abs(ent.center.x) > MAX_COORD || Math.abs(ent.center.y) > MAX_COORD : false);
    if (outOfBounds) {
      return {
        ok: false,
        scene,
        pins,
        issues: [
          {
            code: 'POST_EXEC_COORD_BOUNDS',
            commandIndex: null,
            message: `Entity "${ent.id}" exceeded ±${MAX_COORD} coordinate bounds after execution. Rolled back.`,
            repairHint: 'Reduce translation/scale magnitude to keep geometry within bounds.',
          },
        ],
        createdIds: [],
        deletedIds: [],
        selectedIds: [],
        summary: `Rolled back batch: entity "${ent.id}" exceeded ±${MAX_COORD} bounds.`,
      };
    }
  }

  return {
    ok: true,
    scene: candidateScene,
    pins: nextPins,
    issues: [],
    createdIds,
    deletedIds,
    selectedIds,
    summary: notes.join(' '),
    exportJob,
    pinSummary,
  };
}
