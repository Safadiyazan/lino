import type { CadEntity, Point2D, SceneGraph } from '../types/cad.ts';

export type SnapKind = 'endpoint' | 'midpoint' | 'center' | 'grid';

export interface SnapResult {
  point: Point2D;
  kind: SnapKind;
  entityId?: string;
}

export interface GripHandle {
  entityId: string;
  pointIndex: number; // -1 for circle center, -2 for circle radius handle
  point: Point2D;
  label: string;
}

/**
 * Find the closest object snap (endpoint, midpoint, center) within `tolerance` world units.
 * Respects layer visibility so hidden layers are never snapped to.
 */
export function findObjectSnap(
  cursor: Point2D,
  scene: SceneGraph,
  tolerance: number,
  excludeEntityId?: string | null,
): SnapResult | null {
  const visibleLayers = new Set(scene.layers.filter((l) => l.visible).map((l) => l.id));
  let best: SnapResult | null = null;
  let bestDist = tolerance;

  const consider = (pt: Point2D, kind: SnapKind, entityId: string) => {
    const d = Math.hypot(cursor.x - pt.x, cursor.y - pt.y);
    if (d < bestDist) {
      bestDist = d;
      best = { point: { x: Math.round(pt.x * 100) / 100, y: Math.round(pt.y * 100) / 100 }, kind, entityId };
    }
  };

  for (const ent of scene.entities) {
    if (!visibleLayers.has(ent.layerId)) continue;
    if (excludeEntityId && ent.id === excludeEntityId) continue;

    if (ent.type === 'CIRCLE' && ent.center) {
      consider(ent.center, 'center', ent.id);
      if (ent.radius) {
        consider({ x: ent.center.x + ent.radius, y: ent.center.y }, 'endpoint', ent.id);
        consider({ x: ent.center.x - ent.radius, y: ent.center.y }, 'endpoint', ent.id);
        consider({ x: ent.center.x, y: ent.center.y + ent.radius }, 'endpoint', ent.id);
        consider({ x: ent.center.x, y: ent.center.y - ent.radius }, 'endpoint', ent.id);
      }
      continue;
    }

    const pts = ent.points ?? [];
    for (let i = 0; i < pts.length; i++) {
      consider(pts[i], 'endpoint', ent.id);
      if (i + 1 < pts.length) {
        consider(
          { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 },
          'midpoint',
          ent.id,
        );
      }
    }
    if (ent.closed && pts.length > 2) {
      const a = pts[pts.length - 1];
      const b = pts[0];
      consider({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 'midpoint', ent.id);
    }
  }

  return best;
}

/**
 * Constrain `target` to horizontal or vertical relative to `anchor` (Ortho lock).
 */
export function applyOrtho(anchor: Point2D, target: Point2D): Point2D {
  return Math.abs(target.x - anchor.x) >= Math.abs(target.y - anchor.y)
    ? { x: target.x, y: anchor.y }
    : { x: anchor.x, y: target.y };
}

/**
 * Extract editable vertex / center / radius grip handles for a selected entity.
 */
export function getEntityGrips(ent: CadEntity | null | undefined): GripHandle[] {
  if (!ent) return [];
  if (ent.type === 'CIRCLE' && ent.center) {
    const handles: GripHandle[] = [
      { entityId: ent.id, pointIndex: -1, point: ent.center, label: 'Center' },
    ];
    if (ent.radius) {
      handles.push({
        entityId: ent.id,
        pointIndex: -2,
        point: { x: ent.center.x + ent.radius, y: ent.center.y },
        label: 'Radius',
      });
    }
    return handles;
  }
  const pts = ent.points ?? [];
  return pts.map((p, idx) => ({
    entityId: ent.id,
    pointIndex: idx,
    point: p,
    label: idx === 0 ? 'Start' : idx === pts.length - 1 ? 'End' : `V${idx + 1}`,
  }));
}
