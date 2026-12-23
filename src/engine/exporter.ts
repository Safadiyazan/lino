/**
 * Client-side vector export module (SVG + Commented PDF Report implemented; DXF stubbed).
 *
 * TODO (Phase 1 - Export):
 * 1. Implement ASCII DXF (AC1015 / R2000) serializer preserving layers and coordinates.
 * 2. Optional: Replace browser print-to-PDF sheet with direct `jsPDF` binary download.
 */

import type { ReviewPin, SceneGraph } from '../types/cad';

export type ExportFormat = 'dxf' | 'svg' | 'pdf';

function buildSvgMarkup(scene: SceneGraph, pins: ReviewPin[] = []): string {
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

  for (const pin of pins) {
    const color = pin.resolved ? '#64748b' : pin.priority === 'high' ? '#dc2626' : pin.priority === 'medium' ? '#d97706' : '#1a73e8';
    elements.push(
      `<g><circle cx="${pin.x}" cy="${pin.y}" r="6.5" fill="${color}" stroke="#ffffff" stroke-width="1.5" /><text x="${pin.x}" y="${pin.y + 2.3}" text-anchor="middle" fill="#ffffff" font-size="6.5" font-family="sans-serif" font-weight="700">${pin.number}</text></g>`,
    );
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-190 -135 380 270" width="100%" height="100%">`,
    `<rect x="-190" y="-135" width="380" height="270" fill="#ffffff" />`,
    ...elements,
    `</svg>`,
  ].join('\n');
}

export async function exportScene(
  scene: SceneGraph,
  format: ExportFormat,
  pins: ReviewPin[] = [],
): Promise<string> {
  const baseName = scene.filename.replace(/\.(dwg|dxf)$/i, '');

  if (format === 'svg') {
    const svg = buildSvgMarkup(scene, pins);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${baseName}.svg`;
    link.click();
    URL.revokeObjectURL(url);
    return `Exported ${scene.entities.length} entities + ${pins.length} pins locally to ${baseName}.svg.`;
  }

  if (format === 'pdf') {
    const svg = buildSvgMarkup(scene, pins);
    const rows = pins
      .map(
        (p) =>
          `<tr>
            <td><strong>#${p.number}</strong></td>
            <td>${p.priority.toUpperCase()}</td>
            <td>${p.author}</td>
            <td>${p.text}</td>
            <td>${p.resolved ? 'Resolved' : 'Open'}</td>
          </tr>`,
      )
      .join('');

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${baseName} — Lino Review Report</title>
  <style>
    body { font-family: Inter, -apple-system, sans-serif; color: #051c2c; padding: 28px; max-width: 960px; margin: 0 auto; }
    header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #051c2c; padding-bottom: 10px; margin-bottom: 16px; }
    .drawing { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px; height: 420px; margin-bottom: 20px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #e2e8f0; padding: 8px 10px; text-align: left; }
    th { background: #f8fafc; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; }
    @media print { button { display: none; } }
  </style>
</head>
<body>
  <header>
    <div><h2 style="margin:0;">Lino Review Package: ${scene.filename}</h2><small>Generated locally · 0 bytes uploaded</small></div>
    <button onclick="window.print()">Print / Save PDF</button>
  </header>
  <div class="drawing">${svg}</div>
  <h3>Redline Comments (${pins.length})</h3>
  <table>
    <thead><tr><th>Pin</th><th>Priority</th><th>Reviewer</th><th>Comment</th><th>Status</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="5">No review comments attached.</td></tr>'}</tbody>
  </table>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=1024,height=768');
    if (win) {
      win.document.write(html);
      win.document.close();
      return `Opened print-ready PDF review report with ${pins.length} numbered comments.`;
    }
    return `Pop-up blocked — allow pop-ups to open the print-ready PDF report.`;
  }

  // TODO: Replace DXF stub with real in-memory AC1015 serializer.
  return `[TODO] .DXF export is stubbed in src/engine/exporter.ts. Try .SVG or .PDF (Commented Report).`;
}
