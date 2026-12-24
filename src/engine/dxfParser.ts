import type { CadEntity, Layer, Point2D, SceneGraph } from '../types/cad.ts';

export interface DxfBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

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

/**
 * Parse an ASCII DXF string (ENTITIES section) into a normalized SceneGraph.
 * Negates Y coordinates because DXF uses Y-up while SVG uses Y-down.
 */
export function parseDxfToScene(
  content: string,
  filename: string,
): { scene: SceneGraph; bounds: DxfBounds | null } {
  const lines = content.split(/\r?\n/);
  const pairs: Array<{ code: number; value: string }> = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number.parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) continue;
    pairs.push({ code, value: lines[i + 1].trim() });
  }

  let inEntities = false;
  const rawEntities: CadEntity[] = [];
  const layerNames = new Map<string, string>();

  const ensureLayer = (rawName: string): string => {
    const label = rawName.trim() || '0';
    const id = sanitizeLayerId(label);
    if (!layerNames.has(id)) layerNames.set(id, label);
    return id;
  };

  let i = 0;
  while (i < pairs.length) {
    const p = pairs[i];
    if (p.code === 0 && p.value === 'SECTION') {
      const next = pairs[i + 1];
      if (next && next.code === 2 && next.value.toUpperCase() === 'ENTITIES') {
        inEntities = true;
        i += 2;
        continue;
      }
    }
    if (p.code === 0 && p.value === 'ENDSEC' && inEntities) {
      break;
    }

    if (inEntities && p.code === 0) {
      const type = p.value.toUpperCase();
      const props: Array<{ code: number; value: string }> = [];
      let j = i + 1;
      while (j < pairs.length && pairs[j].code !== 0) {
        props.push(pairs[j]);
        j++;
      }

      const layerProp = props.find((x) => x.code === 8)?.value ?? '0';
      const layerId = ensureLayer(layerProp);
      const handle = `0x${(rawEntities.length + 1).toString(16).padStart(3, '0')}`;
      const id = `dxf-${rawEntities.length + 1}`;

      if (type === 'LINE') {
        const x1 = Number(props.find((x) => x.code === 10)?.value ?? 0);
        const y1 = Number(props.find((x) => x.code === 20)?.value ?? 0);
        const x2 = Number(props.find((x) => x.code === 11)?.value ?? 0);
        const y2 = Number(props.find((x) => x.code === 21)?.value ?? 0);
        if ([x1, y1, x2, y2].every(Number.isFinite)) {
          rawEntities.push({
            id,
            handle,
            type: 'LINE',
            layerId,
            points: [
              { x: x1, y: -y1 },
              { x: x2, y: -y2 },
            ],
            strokeWidth: 1.4,
          });
        }
      } else if (type === 'LWPOLYLINE') {
        const pts: Point2D[] = [];
        let pendingX: number | null = null;
        for (const prop of props) {
          if (prop.code === 10) {
            pendingX = Number(prop.value);
          } else if (prop.code === 20 && pendingX !== null) {
            const y = Number(prop.value);
            if (Number.isFinite(pendingX) && Number.isFinite(y)) {
              pts.push({ x: pendingX, y: -y });
            }
            pendingX = null;
          }
        }
        const flags = Number.parseInt(props.find((x) => x.code === 70)?.value ?? '0', 10);
        if (pts.length >= 2) {
          rawEntities.push({
            id,
            handle,
            type: 'LWPOLYLINE',
            layerId,
            points: pts,
            closed: Boolean(flags & 1),
            strokeWidth: 1.4,
          });
        }
      } else if (type === 'CIRCLE') {
        const cx = Number(props.find((x) => x.code === 10)?.value ?? 0);
        const cy = Number(props.find((x) => x.code === 20)?.value ?? 0);
        const r = Number(props.find((x) => x.code === 40)?.value ?? 0);
        if ([cx, cy, r].every(Number.isFinite) && r > 0) {
          rawEntities.push({
            id,
            handle,
            type: 'CIRCLE',
            layerId,
            center: { x: cx, y: -cy },
            radius: r,
            strokeWidth: 1.4,
          });
        }
      } else if (type === 'TEXT' || type === 'MTEXT') {
        const x = Number(props.find((x) => x.code === 10)?.value ?? 0);
        const y = Number(props.find((x) => x.code === 20)?.value ?? 0);
        const h = Number(props.find((x) => x.code === 40)?.value ?? 3.5);
        const rawText = props.filter((x) => x.code === 1 || x.code === 3).map((x) => x.value).join('');
        const text = type === 'MTEXT' ? cleanMtext(rawText) : rawText.trim();
        if ([x, y].every(Number.isFinite) && text) {
          rawEntities.push({
            id,
            handle,
            type: 'TEXT',
            layerId,
            points: [{ x, y: -y }],
            text,
            fontSize: Number.isFinite(h) && h > 0 ? h : 3.5,
          });
        }
      }

      i = j;
      continue;
    }

    i++;
  }

  // Compute raw bounding box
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
    // Normalize very large/small drawings into a comfortable ~300-unit sheet span centered at (0,0)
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

  const layers: Layer[] =
    layerNames.size > 0
      ? Array.from(layerNames.entries()).map(([id, name], idx) => ({
          id,
          name,
          colorLight: LAYER_PALETTE_LIGHT[idx % LAYER_PALETTE_LIGHT.length],
          colorDark: LAYER_PALETTE_DARK[idx % LAYER_PALETTE_DARK.length],
          visible: true,
          lineWeight: 1.4,
          lineType: 'solid',
        }))
      : [
          {
            id: '0',
            name: '0',
            colorLight: '#0F172A',
            colorDark: '#F1F5F9',
            visible: true,
            lineWeight: 1.4,
            lineType: 'solid',
          },
        ];

  return {
    scene: {
      filename,
      units: 'm',
      layers,
      entities,
    },
    bounds,
  };
}
