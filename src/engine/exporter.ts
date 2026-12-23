/**
 * Client-side vector export module (SVG implemented; DXF & PDF stubbed).
 *
 * TODO (Phase 1 - Export):
 * 1. Implement ASCII DXF (AC1015 / R2000) serializer preserving layers and coordinates.
 * 2. Integrate `jsPDF` for scaled vector PDF plotting with optional title blocks.
 */

import type { SceneGraph } from '../types/cad';

export type ExportFormat = 'dxf' | 'svg' | 'pdf';

function buildSvgMarkup(scene: SceneGraph): string {
  const layerMap = new Map(scene.layers.map((l) => [l.id, l]));
  const elements: string[] = [];

  for (const ent of scene.entities) {
    const layer = layerMap.get(ent.layerId);
    if (!layer || !layer.visible) continue;
    const stroke = layer.colorLight;
    const sw = ent.strokeWidth ?? 1.5;
    const dash = ent.dashed ? ' stroke-dasharray="6 4"' : '';

    if ((ent.type === 'LINE' || ent.type === 'LWPOLYLINE') && ent.points?.length) {
      const pts = ent.points.map((p) => `${p.x},${p.y}`).join(' ');
      elements.push(
        ent.closed
          ? `<polygon points="${pts}" fill="none" stroke="${stroke}" stroke-width="${sw}"${dash} />`
          : `<polyline points="${pts}" fill="none" stroke="${stroke}" stroke-width="${sw}"${dash} />`,
      );
    } else if (ent.type === 'HATCH' && ent.points?.length) {
      const pts = ent.points.map((p) => `${p.x},${p.y}`).join(' ');
      elements.push(
        `<polygon points="${pts}" fill="rgba(202,138,4,0.12)" stroke="${stroke}" stroke-width="1" />`,
      );
    } else if (ent.type === 'CIRCLE' && ent.center && ent.radius) {
      elements.push(
        `<circle cx="${ent.center.x}" cy="${ent.center.y}" r="${ent.radius}" fill="none" stroke="${stroke}" stroke-width="${sw}" />`,
      );
    } else if (ent.type === 'TEXT' && ent.points?.[0]) {
      const p = ent.points[0];
      elements.push(
        `<text x="${p.x}" y="${p.y}" fill="${stroke}" font-size="${ent.fontSize ?? 6}" font-family="monospace">${ent.text ?? ''}</text>`,
      );
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-190 -135 380 270" width="1200" height="850">`,
    `<rect x="-190" y="-135" width="380" height="270" fill="#ffffff" />`,
    ...elements,
    `</svg>`,
  ].join('\n');
}

export async function exportScene(scene: SceneGraph, format: ExportFormat): Promise<string> {
  const baseName = scene.filename.replace(/\.(dwg|dxf)$/i, '');

  if (format === 'svg') {
    const svg = buildSvgMarkup(scene);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${baseName}.svg`;
    link.click();
    URL.revokeObjectURL(url);
    return `Exported ${scene.entities.length} entities locally to ${baseName}.svg (0 bytes uploaded).`;
  }

  // TODO: Replace DXF/PDF stubs with real in-memory Blob generators.
  return `[TODO] .${format.toUpperCase()} export is stubbed in src/engine/exporter.ts. Try .SVG for a live client-side download.`;
}
