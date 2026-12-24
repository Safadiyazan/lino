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

export interface ProjectMeta {
  projectName: string;
  projectNumber: string;
  clientName: string;
  drawerName: string;
  reviewerName: string;
  revision: string;
  issueDate: string;
  sheetScale: string;
  paperSize: string;
  status: string;
}

const DEFAULT_META: ProjectMeta = {
  projectName: 'Villa Olive — New Single-Family Residence',
  projectNumber: 'PRJ-2026-042',
  clientName: 'Private Residential Client',
  drawerName: 'Y. Safadi, Arch.',
  reviewerName: 'M. Haddad, PE',
  revision: 'Rev 1.2',
  issueDate: new Date().toISOString().slice(0, 10),
  sheetScale: '1:100',
  paperSize: 'ISO A3 Landscape',
  status: 'For Permit Submission',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function exportScene(
  scene: SceneGraph,
  format: ExportFormat,
  pins: ReviewPin[] = [],
  metaInput?: Partial<ProjectMeta>,
): Promise<string> {
  const baseName = scene.filename.replace(/\.(dwg|dxf)$/i, '');
  const meta: ProjectMeta = { ...DEFAULT_META, ...metaInput };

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
    const layerRows = scene.layers
      .map(
        (l) =>
          `<div class="layer-chip">
            <span class="swatch" style="background:${l.visible ? l.colorLight : '#cbd5e1'}"></span>
            <span class="layer-name">${escapeHtml(l.name)}</span>
            <span class="layer-state">${l.visible ? 'ON' : 'OFF'}</span>
          </div>`,
      )
      .join('');

    const pinRows = pins
      .map(
        (p) =>
          `<tr>
            <td><strong>#${p.number}</strong></td>
            <td>${escapeHtml(p.priority.toUpperCase())}</td>
            <td>${escapeHtml(p.author)}</td>
            <td>${escapeHtml(p.text)}</td>
            <td>${p.resolved ? 'Resolved' : 'Open'}</td>
          </tr>`,
      )
      .join('');

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(baseName)} — ${escapeHtml(meta.projectName)}</title>
  <style>
    @page { size: A3 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body { font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; color: #0f172a; margin: 0; padding: 14px; background: #f1f5f9; }
    .toolbar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
    .toolbar h2 { margin: 0; font-size: 14px; }
    .toolbar button { background: #0f172a; color: #fff; border: 0; padding: 7px 14px; border-radius: 5px; font-weight: 600; cursor: pointer; }
    .sheet { background: #fff; border: 2px solid #0f172a; display: grid; grid-template-columns: 1fr 270px; min-height: 610px; }
    .viewport { padding: 10px; display: flex; align-items: center; justify-content: center; border-right: 2px solid #0f172a; background: #ffffff; }
    .viewport svg { width: 100%; height: 100%; max-height: 590px; }
    .title-block { display: flex; flex-direction: column; font-size: 10.5px; }
    .tb-section { border-bottom: 1px solid #0f172a; padding: 8px 10px; }
    .tb-section:last-child { border-bottom: 0; flex: 1; }
    .tb-brand { background: #0f172a; color: #fff; padding: 10px; }
    .tb-brand .studio { font-size: 12px; font-weight: 700; letter-spacing: 0.08em; }
    .tb-brand .sub { font-size: 9.5px; opacity: 0.8; margin-top: 2px; }
    .tb-label { font-size: 8.5px; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; font-weight: 700; margin-bottom: 2px; }
    .tb-value { font-size: 11px; font-weight: 600; color: #0f172a; }
    .tb-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .rev-badge { display: inline-block; background: #e2e8f0; color: #0f172a; padding: 1px 6px; border-radius: 3px; font-weight: 700; font-size: 10px; }
    .layer-chip { display: flex; align-items: center; gap: 6px; margin: 3px 0; font-size: 9.5px; font-family: ui-monospace, monospace; }
    .swatch { width: 10px; height: 10px; border-radius: 2px; border: 1px solid rgba(15,23,42,0.25); flex-shrink: 0; }
    .layer-name { flex: 1; }
    .layer-state { color: #64748b; font-size: 8.5px; }
    table { width: 100%; border-collapse: collapse; font-size: 10px; margin-top: 10px; background: #fff; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; }
    th { background: #f8fafc; font-size: 9px; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; }
    .rev-table td, .rev-table th { font-size: 9px; padding: 3px 4px; }
    @media print { body { background: #fff; padding: 0; } .toolbar { display: none; } }
  </style>
</head>
<body>
  <div class="toolbar">
    <h2>Official Sheet Preview · ${escapeHtml(meta.paperSize)} · ${escapeHtml(scene.filename)}</h2>
    <button onclick="window.print()">Print / Save PDF</button>
  </div>
  <div class="sheet">
    <div class="viewport">${svg}</div>
    <aside class="title-block">
      <div class="tb-brand">
        <div class="studio">LINO DRAFTING STUDIO</div>
        <div class="sub">Local Vector Plan · 0 bytes uploaded</div>
      </div>
      <div class="tb-section">
        <div class="tb-label">Project</div>
        <div class="tb-value">${escapeHtml(meta.projectName)}</div>
        <div style="color:#475569;font-size:9.5px;margin-top:2px;">No. ${escapeHtml(meta.projectNumber)}</div>
      </div>
      <div class="tb-section">
        <div class="tb-label">Client</div>
        <div class="tb-value">${escapeHtml(meta.clientName)}</div>
      </div>
      <div class="tb-section">
        <div class="tb-grid">
          <div><div class="tb-label">Revision</div><span class="rev-badge">${escapeHtml(meta.revision)}</span></div>
          <div><div class="tb-label">Issue Date</div><div class="tb-value">${escapeHtml(meta.issueDate)}</div></div>
          <div><div class="tb-label">Drawn By</div><div class="tb-value">${escapeHtml(meta.drawerName)}</div></div>
          <div><div class="tb-label">Checked By</div><div class="tb-value">${escapeHtml(meta.reviewerName)}</div></div>
          <div><div class="tb-label">Scale</div><div class="tb-value">${escapeHtml(meta.sheetScale)}</div></div>
          <div><div class="tb-label">Units</div><div class="tb-value">${escapeHtml(scene.units.toUpperCase())}</div></div>
        </div>
      </div>
      <div class="tb-section">
        <div class="tb-label">Status</div>
        <div class="tb-value">${escapeHtml(meta.status)}</div>
      </div>
      <div class="tb-section">
        <div class="tb-label">Layer Color Key (${scene.layers.filter((l) => l.visible).length}/${scene.layers.length} ON)</div>
        ${layerRows}
      </div>
      <div class="tb-section">
        <div class="tb-label">Revision History</div>
        <table class="rev-table" style="margin-top:4px;">
          <thead><tr><th>Rev</th><th>Date</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td>1.0</td><td>2026-12-10</td><td>Concept layout</td></tr>
            <tr><td>1.1</td><td>2026-12-18</td><td>Dimensions & doors</td></tr>
            <tr><td><strong>${escapeHtml(meta.revision)}</strong></td><td>${escapeHtml(meta.issueDate)}</td><td>Current issue</td></tr>
          </tbody>
        </table>
      </div>
    </aside>
  </div>
  ${pins.length > 0 ? `<h3 style="font-size:11px;margin:12px 0 4px;">Attached Review Comments (${pins.length})</h3>
  <table>
    <thead><tr><th>Pin</th><th>Priority</th><th>Reviewer</th><th>Comment</th><th>Status</th></tr></thead>
    <tbody>${pinRows}</tbody>
  </table>` : ''}
</body>
</html>`;

    const win = window.open('', '_blank', 'width=1200,height=820');
    if (win) {
      win.document.write(html);
      win.document.close();
      return `Opened official ${meta.paperSize} PDF sheet (${meta.revision}) with title block & ${scene.layers.length} colored layers.`;
    }
    return `Pop-up blocked — allow pop-ups to open the print-ready PDF sheet.`;
  }

  // TODO: Replace DXF stub with real in-memory AC1015 serializer.
  return `[TODO] .DXF export is stubbed in src/engine/exporter.ts. Try .SVG or .PDF (Commented Report).`;
}
