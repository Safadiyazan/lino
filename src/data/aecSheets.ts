import type { CadEntity, Layer, Point2D, ReviewPin, SceneGraph } from '../types/cad.ts';

export interface AecSheet {
  id: 'H-101' | 'C-101' | 'A-101' | 'A-201';
  code: string;
  title: string;
  discipline: string;
  scaleLabel: string;
  defaultView: { x: number; y: number; zoom: number };
  scene: SceneGraph;
  pins: ReviewPin[];
}

function arcPoints(cx: number, cy: number, r: number, startDeg: number, endDeg: number, steps = 10): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((startDeg + ((endDeg - startDeg) * i) / steps) * Math.PI) / 180;
    pts.push({ x: Math.round((cx + r * Math.cos(a)) * 100) / 100, y: Math.round((cy + r * Math.sin(a)) * 100) / 100 });
  }
  return pts;
}

// ---------------------------------------------------------------------------
// Sheet 1: C-101 — Signalized Urban Intersection & Utility Plan
// ---------------------------------------------------------------------------
const C101_LAYERS: Layer[] = [
  { id: 'CURB', name: 'C-ROAD-CURB', colorLight: '#0F172A', colorDark: '#E2E8F0', visible: true },
  { id: 'MARKINGS', name: 'C-ROAD-MRKG', colorLight: '#475569', colorDark: '#CBD5E1', visible: true },
  { id: 'CENTERLINE', name: 'C-ROAD-CL', colorLight: '#E11D48', colorDark: '#F43F5E', visible: true },
  { id: 'SIGNAL', name: 'C-TRFC-SIGL', colorLight: '#D97706', colorDark: '#FBBF24', visible: true },
  { id: 'UTILITY', name: 'C-UTIL-PIPE', colorLight: '#0D9488', colorDark: '#2DD4BF', visible: true },
  { id: 'BUILDING', name: 'A-BLDG-WALL', colorLight: '#2563EB', colorDark: '#60A5FA', visible: true },
  { id: 'HATCH', name: 'A-PATT-HATCH', colorLight: '#CA8A04', colorDark: '#FACC15', visible: true },
  { id: 'ANNO', name: 'G-ANNO-TEXT', colorLight: '#64748B', colorDark: '#94A3B8', visible: true },
];

const C101_ENTITIES: CadEntity[] = [
  // Sheet border & title block
  { id: 'c-border', handle: '0x001', type: 'LWPOLYLINE', layerId: 'ANNO', closed: true, strokeWidth: 1.0, points: [{ x: -185, y: -120 }, { x: 185, y: -120 }, { x: 185, y: 120 }, { x: -185, y: 120 }] },
  { id: 'c-tb', handle: '0x002', type: 'LWPOLYLINE', layerId: 'ANNO', closed: true, strokeWidth: 0.9, points: [{ x: 96, y: 88 }, { x: 185, y: 88 }, { x: 185, y: 120 }, { x: 96, y: 120 }] },
  { id: 'c-tb-t1', handle: '0x003', type: 'TEXT', layerId: 'ANNO', points: [{ x: 102, y: 98 }], text: 'SHEET C-101 · INTERSECTION PLAN', fontSize: 4.1 },
  { id: 'c-tb-t2', handle: '0x004', type: 'TEXT', layerId: 'ANNO', points: [{ x: 102, y: 106 }], text: 'MAIN ST & 4TH AVE · SCALE 1:500', fontSize: 3.4 },
  { id: 'c-tb-t3', handle: '0x005', type: 'TEXT', layerId: 'ANNO', points: [{ x: 102, y: 114 }], text: 'REV B · FOR REVIEW · UNITS: M', fontSize: 3.2 },

  // North arrow
  { id: 'c-na-1', handle: '0x010', type: 'CIRCLE', layerId: 'ANNO', center: { x: 168, y: -102 }, radius: 8, strokeWidth: 0.9 },
  { id: 'c-na-2', handle: '0x011', type: 'LINE', layerId: 'ANNO', points: [{ x: 168, y: -95 }, { x: 168, y: -109 }], strokeWidth: 1.2 },
  { id: 'c-na-3', handle: '0x012', type: 'LWPOLYLINE', layerId: 'ANNO', points: [{ x: 165.5, y: -104 }, { x: 168, y: -109 }, { x: 170.5, y: -104 }], strokeWidth: 1.1 },
  { id: 'c-na-t', handle: '0x013', type: 'TEXT', layerId: 'ANNO', points: [{ x: 166.2, y: -112 }], text: 'N', fontSize: 4.2 },

  // Scale bar (0 - 20 - 40 m)
  { id: 'c-sb-1', handle: '0x014', type: 'LINE', layerId: 'ANNO', points: [{ x: -172, y: 108 }, { x: -132, y: 108 }], strokeWidth: 1.2 },
  { id: 'c-sb-2', handle: '0x015', type: 'LINE', layerId: 'ANNO', points: [{ x: -172, y: 105 }, { x: -172, y: 111 }], strokeWidth: 1.0 },
  { id: 'c-sb-3', handle: '0x016', type: 'LINE', layerId: 'ANNO', points: [{ x: -152, y: 106 }, { x: -152, y: 110 }], strokeWidth: 0.9 },
  { id: 'c-sb-4', handle: '0x017', type: 'LINE', layerId: 'ANNO', points: [{ x: -132, y: 105 }, { x: -132, y: 111 }], strokeWidth: 1.0 },
  { id: 'c-sb-t', handle: '0x018', type: 'TEXT', layerId: 'ANNO', points: [{ x: -174, y: 103 }], text: '0       20      40 m', fontSize: 3.3 },

  // Radiused Curb Returns (NW, NE, SW, SE)
  { id: 'curb-nw', handle: '0x101', type: 'LWPOLYLINE', layerId: 'CURB', strokeWidth: 1.8, lengthLabel: '164.2 m', points: [{ x: -175, y: -26 }, { x: -38, y: -26 }, ...arcPoints(-38, -38, 12, 90, 0, 8), { x: -26, y: -112 }] },
  { id: 'curb-ne', handle: '0x102', type: 'LWPOLYLINE', layerId: 'CURB', strokeWidth: 1.8, lengthLabel: '164.2 m', points: [{ x: 175, y: -26 }, { x: 38, y: -26 }, ...arcPoints(38, -38, 12, 90, 180, 8), { x: 26, y: -112 }] },
  { id: 'curb-sw', handle: '0x103', type: 'LWPOLYLINE', layerId: 'CURB', strokeWidth: 1.8, lengthLabel: '164.2 m', points: [{ x: -175, y: 26 }, { x: -38, y: 26 }, ...arcPoints(-38, 38, 12, 270, 360, 8), { x: -26, y: 112 }] },
  { id: 'curb-se', handle: '0x104', type: 'LWPOLYLINE', layerId: 'CURB', strokeWidth: 1.8, lengthLabel: '164.2 m', points: [{ x: 175, y: 26 }, { x: 38, y: 26 }, ...arcPoints(38, 38, 12, 270, 180, 8), { x: 26, y: 112 }] },

  // Back-of-sidewalk outer edges
  { id: 'sw-edge-nw', handle: '0x111', type: 'LWPOLYLINE', layerId: 'MARKINGS', strokeWidth: 0.9, points: [{ x: -175, y: -33 }, { x: -38, y: -33 }, ...arcPoints(-38, -38, 5, 90, 0, 6), { x: -33, y: -112 }] },
  { id: 'sw-edge-ne', handle: '0x112', type: 'LWPOLYLINE', layerId: 'MARKINGS', strokeWidth: 0.9, points: [{ x: 175, y: -33 }, { x: 38, y: -33 }, ...arcPoints(38, -38, 5, 90, 180, 6), { x: 33, y: -112 }] },
  { id: 'sw-edge-sw', handle: '0x113', type: 'LWPOLYLINE', layerId: 'MARKINGS', strokeWidth: 0.9, points: [{ x: -175, y: 33 }, { x: -38, y: 33 }, ...arcPoints(-38, 38, 5, 270, 360, 6), { x: -33, y: 112 }] },
  { id: 'sw-edge-se', handle: '0x114', type: 'LWPOLYLINE', layerId: 'MARKINGS', strokeWidth: 0.9, points: [{ x: 175, y: 33 }, { x: 38, y: 33 }, ...arcPoints(38, 38, 5, 270, 180, 6), { x: 33, y: 112 }] },

  // Centerlines
  { id: 'cl-ew', handle: '0x201', type: 'LINE', layerId: 'CENTERLINE', dashed: true, strokeWidth: 1.1, lengthLabel: '350.0 m', points: [{ x: -175, y: 0 }, { x: 175, y: 0 }] },
  { id: 'cl-ns', handle: '0x202', type: 'LINE', layerId: 'CENTERLINE', dashed: true, strokeWidth: 1.1, lengthLabel: '224.0 m', points: [{ x: 0, y: -112 }, { x: 0, y: 112 }] },

  // Lane lines (dashed dividers)
  { id: 'lane-w1', handle: '0x210', type: 'LINE', layerId: 'MARKINGS', dashed: true, strokeWidth: 0.9, points: [{ x: -175, y: -13 }, { x: -46, y: -13 }] },
  { id: 'lane-w2', handle: '0x211', type: 'LINE', layerId: 'MARKINGS', dashed: true, strokeWidth: 0.9, points: [{ x: -175, y: 13 }, { x: -46, y: 13 }] },
  { id: 'lane-e1', handle: '0x212', type: 'LINE', layerId: 'MARKINGS', dashed: true, strokeWidth: 0.9, points: [{ x: 46, y: -13 }, { x: 175, y: -13 }] },
  { id: 'lane-e2', handle: '0x213', type: 'LINE', layerId: 'MARKINGS', dashed: true, strokeWidth: 0.9, points: [{ x: 46, y: 13 }, { x: 175, y: 13 }] },
  { id: 'lane-n1', handle: '0x214', type: 'LINE', layerId: 'MARKINGS', dashed: true, strokeWidth: 0.9, points: [{ x: -13, y: -112 }, { x: -13, y: -46 }] },
  { id: 'lane-n2', handle: '0x215', type: 'LINE', layerId: 'MARKINGS', dashed: true, strokeWidth: 0.9, points: [{ x: 13, y: -112 }, { x: 13, y: -46 }] },
  { id: 'lane-s1', handle: '0x216', type: 'LINE', layerId: 'MARKINGS', dashed: true, strokeWidth: 0.9, points: [{ x: -13, y: 46 }, { x: -13, y: 112 }] },
  { id: 'lane-s2', handle: '0x217', type: 'LINE', layerId: 'MARKINGS', dashed: true, strokeWidth: 0.9, points: [{ x: 13, y: 46 }, { x: 13, y: 112 }] },

  // Stop bars
  { id: 'stop-w', handle: '0x220', type: 'LINE', layerId: 'CURB', strokeWidth: 2.2, points: [{ x: -45, y: 2 }, { x: -45, y: 24 }] },
  { id: 'stop-e', handle: '0x221', type: 'LINE', layerId: 'CURB', strokeWidth: 2.2, points: [{ x: 45, y: -24 }, { x: 45, y: -2 }] },
  { id: 'stop-n', handle: '0x222', type: 'LINE', layerId: 'CURB', strokeWidth: 2.2, points: [{ x: -24, y: -45 }, { x: -2, y: -45 }] },
  { id: 'stop-s', handle: '0x223', type: 'LINE', layerId: 'CURB', strokeWidth: 2.2, points: [{ x: 2, y: 45 }, { x: 24, y: 45 }] },

  // Crosswalk zebra bars (West & East approaches)
  ...[-22, -16, -10, -4, 4, 10, 16, 22].map((y, idx) => ({
    id: `xw-w-${idx}`, handle: `0x23${idx}`, type: 'LINE' as const, layerId: 'MARKINGS', strokeWidth: 2.0,
    points: [{ x: -41, y }, { x: -31, y }],
  })),
  ...[-22, -16, -10, -4, 4, 10, 16, 22].map((y, idx) => ({
    id: `xw-e-${idx}`, handle: `0x24${idx}`, type: 'LINE' as const, layerId: 'MARKINGS', strokeWidth: 2.0,
    points: [{ x: 31, y }, { x: 41, y }],
  })),

  // Traffic signal poles & mast arms
  { id: 'sig-nw', handle: '0x301', type: 'CIRCLE', layerId: 'SIGNAL', center: { x: -30, y: -30 }, radius: 2.2, strokeWidth: 1.5 },
  { id: 'sig-arm-nw', handle: '0x302', type: 'LINE', layerId: 'SIGNAL', strokeWidth: 1.4, points: [{ x: -30, y: -30 }, { x: -30, y: -8 }] },
  { id: 'sig-se', handle: '0x303', type: 'CIRCLE', layerId: 'SIGNAL', center: { x: 30, y: 30 }, radius: 2.2, strokeWidth: 1.5 },
  { id: 'sig-arm-se', handle: '0x304', type: 'LINE', layerId: 'SIGNAL', strokeWidth: 1.4, points: [{ x: 30, y: 30 }, { x: 30, y: 8 }] },
  { id: 'sig-ne', handle: '0x305', type: 'CIRCLE', layerId: 'SIGNAL', center: { x: 30, y: -30 }, radius: 2.2, strokeWidth: 1.5 },
  { id: 'sig-sw', handle: '0x306', type: 'CIRCLE', layerId: 'SIGNAL', center: { x: -30, y: 30 }, radius: 2.2, strokeWidth: 1.5 },

  // Utility storm / sanitary main & manholes
  { id: 'util-main', handle: '0x401', type: 'LINE', layerId: 'UTILITY', dashed: true, strokeWidth: 1.2, lengthLabel: '350.0 m', points: [{ x: -175, y: 19 }, { x: 175, y: 19 }] },
  { id: 'util-mh1', handle: '0x402', type: 'CIRCLE', layerId: 'UTILITY', center: { x: -64, y: 19 }, radius: 3.4, strokeWidth: 1.4, lengthLabel: 'r = 3.40 m' },
  { id: 'util-mh2', handle: '0x403', type: 'CIRCLE', layerId: 'UTILITY', center: { x: 64, y: 19 }, radius: 3.4, strokeWidth: 1.4, lengthLabel: 'r = 3.40 m' },
  { id: 'util-sd', handle: '0x404', type: 'LINE', layerId: 'UTILITY', dashed: true, strokeWidth: 1.0, points: [{ x: -19, y: -112 }, { x: -19, y: 112 }] },

  // Adjacent building footprints
  { id: 'bldg-nw', handle: '0x501', type: 'LWPOLYLINE', layerId: 'BUILDING', closed: true, strokeWidth: 1.5, areaLabel: '4,290 m²', points: [{ x: -158, y: -102 }, { x: -48, y: -102 }, { x: -48, y: -48 }, { x: -158, y: -48 }] },
  { id: 'bldg-ne', handle: '0x502', type: 'LWPOLYLINE', layerId: 'BUILDING', closed: true, strokeWidth: 1.5, areaLabel: '3,920 m²', points: [{ x: 48, y: -102 }, { x: 148, y: -102 }, { x: 148, y: -48 }, { x: 48, y: -48 }] },
  { id: 'hatch-sw', handle: '0x503', type: 'HATCH', layerId: 'HATCH', closed: true, strokeWidth: 0.9, areaLabel: '2,860 m²', points: [{ x: -150, y: 46 }, { x: -48, y: 46 }, { x: -48, y: 92 }, { x: -150, y: 92 }] },

  // Annotations & Stations
  { id: 'anno-st1', handle: '0x601', type: 'TEXT', layerId: 'ANNO', points: [{ x: -146, y: -74 }], text: 'PARCEL A · COMMERCIAL', fontSize: 4.4 },
  { id: 'anno-st2', handle: '0x602', type: 'TEXT', layerId: 'ANNO', points: [{ x: 60, y: -74 }], text: 'PARCEL B · MIXED-USE', fontSize: 4.4 },
  { id: 'anno-plz', handle: '0x603', type: 'TEXT', layerId: 'ANNO', points: [{ x: -130, y: 72 }], text: 'CIVIC PLAZA & ADA ACCESS', fontSize: 4.2 },
  { id: 'anno-rd1', handle: '0x604', type: 'TEXT', layerId: 'ANNO', points: [{ x: -132, y: -4 }], text: 'MAIN ST · STA 10+00', fontSize: 3.8 },
  { id: 'anno-rd2', handle: '0x605', type: 'TEXT', layerId: 'ANNO', points: [{ x: 76, y: -4 }], text: 'MAIN ST · STA 12+50', fontSize: 3.8 },
  { id: 'anno-dim', handle: '0x606', type: 'TEXT', layerId: 'ANNO', points: [{ x: -14, y: -15 }], text: 'ROW 52.0m', fontSize: 3.8 },
];

const C101_PINS: ReviewPin[] = [
  { id: 'pin-1', number: 1, x: -34, y: -34, author: 'Senior PM', text: 'Confirm R=12.0m NW curb return clears transit bus turning envelope.', priority: 'high', resolved: false, createdAt: '09:15' },
  { id: 'pin-2', number: 2, x: -64, y: 19, author: 'Senior PM', text: 'Verify MH-0x402 rim elevation sits flush outside eastbound wheel path.', priority: 'medium', resolved: false, createdAt: '09:18' },
  { id: 'pin-3', number: 3, x: -41, y: 26, author: 'Accessibility Lead', text: 'Add tactile dome callout & slope note (<= 8.3%) for SW ramp.', priority: 'info', resolved: false, createdAt: '09:22' },
];

// ---------------------------------------------------------------------------
// Sheet 2: A-101 — Commercial Site Plan & Parking Layout
// ---------------------------------------------------------------------------
const A101_LAYERS: Layer[] = [
  { id: 'SITE', name: 'C-SITE-BNDY', colorLight: '#0F172A', colorDark: '#E2E8F0', visible: true },
  { id: 'SETBACK', name: 'C-SITE-SETB', colorLight: '#E11D48', colorDark: '#F43F5E', visible: true },
  { id: 'BUILDING', name: 'A-BLDG-FOOT', colorLight: '#2563EB', colorDark: '#60A5FA', visible: true },
  { id: 'PARKING', name: 'C-PARK-STRP', colorLight: '#475569', colorDark: '#CBD5E1', visible: true },
  { id: 'CONTOUR', name: 'C-TOPO-CONT', colorLight: '#0D9488', colorDark: '#2DD4BF', visible: true },
  { id: 'HATCH', name: 'L-PLAZ-HATCH', colorLight: '#CA8A04', colorDark: '#FACC15', visible: true },
  { id: 'ANNO', name: 'G-ANNO-TEXT', colorLight: '#64748B', colorDark: '#94A3B8', visible: true },
];

const parkingStalls: CadEntity[] = [];
for (let i = 0; i < 10; i++) {
  const x = -110 + i * 11;
  parkingStalls.push({ id: `pk-n-${i}`, handle: `0xA1${i}`, type: 'LINE', layerId: 'PARKING', strokeWidth: 0.9, points: [{ x, y: 34 }, { x, y: 52 }] });
  parkingStalls.push({ id: `pk-s-${i}`, handle: `0xA2${i}`, type: 'LINE', layerId: 'PARKING', strokeWidth: 0.9, points: [{ x, y: 68 }, { x, y: 86 }] });
}

const A101_ENTITIES: CadEntity[] = [
  { id: 'a1-border', handle: '0x001', type: 'LWPOLYLINE', layerId: 'ANNO', closed: true, strokeWidth: 1.0, points: [{ x: -185, y: -120 }, { x: 185, y: -120 }, { x: 185, y: 120 }, { x: -185, y: 120 }] },
  { id: 'a1-tb', handle: '0x002', type: 'LWPOLYLINE', layerId: 'ANNO', closed: true, strokeWidth: 0.9, points: [{ x: 96, y: 88 }, { x: 185, y: 88 }, { x: 185, y: 120 }, { x: 96, y: 120 }] },
  { id: 'a1-tb-1', handle: '0x003', type: 'TEXT', layerId: 'ANNO', points: [{ x: 102, y: 99 }], text: 'SHEET A-101 · SITE PLAN', fontSize: 4.1 },
  { id: 'a1-tb-2', handle: '0x004', type: 'TEXT', layerId: 'ANNO', points: [{ x: 102, y: 108 }], text: 'LOT 14 COMMERCIAL · 1:400', fontSize: 3.4 },

  { id: 'site-bndy', handle: '0x101', type: 'LWPOLYLINE', layerId: 'SITE', closed: true, strokeWidth: 1.8, areaLabel: '28,800 m²', points: [{ x: -155, y: -96 }, { x: 155, y: -96 }, { x: 155, y: 96 }, { x: -155, y: 96 }] },
  { id: 'setback', handle: '0x102', type: 'LWPOLYLINE', layerId: 'SETBACK', closed: true, dashed: true, strokeWidth: 1.0, points: [{ x: -140, y: -82 }, { x: 140, y: -82 }, { x: 140, y: 82 }, { x: -140, y: 82 }] },
  { id: 'bldg-main', handle: '0x201', type: 'LWPOLYLINE', layerId: 'BUILDING', closed: true, strokeWidth: 2.0, areaLabel: '10,400 m²', points: [{ x: -115, y: -64 }, { x: 45, y: -64 }, { x: 45, y: 14 }, { x: -115, y: 14 }] },
  { id: 'bldg-wing', handle: '0x202', type: 'LWPOLYLINE', layerId: 'BUILDING', closed: true, strokeWidth: 1.8, areaLabel: '3,120 m²', points: [{ x: 45, y: -52 }, { x: 118, y: -52 }, { x: 118, y: -4 }, { x: 45, y: -4 }] },
  { id: 'plaza-h', handle: '0x301', type: 'HATCH', layerId: 'HATCH', closed: true, strokeWidth: 0.9, points: [{ x: 52, y: 2 }, { x: 122, y: 2 }, { x: 122, y: 50 }, { x: 52, y: 50 }] },

  { id: 'pk-top', handle: '0x401', type: 'LINE', layerId: 'PARKING', strokeWidth: 1.0, points: [{ x: -110, y: 34 }, { x: -11, y: 34 }] },
  { id: 'pk-mid1', handle: '0x402', type: 'LINE', layerId: 'PARKING', strokeWidth: 1.0, points: [{ x: -110, y: 52 }, { x: -11, y: 52 }] },
  { id: 'pk-mid2', handle: '0x403', type: 'LINE', layerId: 'PARKING', strokeWidth: 1.0, points: [{ x: -110, y: 68 }, { x: -11, y: 68 }] },
  { id: 'pk-bot', handle: '0x404', type: 'LINE', layerId: 'PARKING', strokeWidth: 1.0, points: [{ x: -110, y: 86 }, { x: -11, y: 86 }] },
  ...parkingStalls,

  // Grading contours
  { id: 'cnt-1', handle: '0x501', type: 'LWPOLYLINE', layerId: 'CONTOUR', dashed: true, strokeWidth: 0.8, points: [{ x: -155, y: -70 }, { x: -130, y: -48 }, { x: -124, y: 12 }, { x: -155, y: 65 }] },
  { id: 'cnt-2', handle: '0x502', type: 'LWPOLYLINE', layerId: 'CONTOUR', dashed: true, strokeWidth: 0.8, points: [{ x: 132, y: -96 }, { x: 136, y: -20 }, { x: 128, y: 40 }, { x: 155, y: 78 }] },

  { id: 'a1-t1', handle: '0x601', type: 'TEXT', layerId: 'ANNO', points: [{ x: -82, y: -24 }], text: 'MAIN BUILDING · 3F · 10,400 m²', fontSize: 4.4 },
  { id: 'a1-t2', handle: '0x602', type: 'TEXT', layerId: 'ANNO', points: [{ x: 56, y: -26 }], text: 'EAST ANNEX', fontSize: 4.0 },
  { id: 'a1-t3', handle: '0x603', type: 'TEXT', layerId: 'ANNO', points: [{ x: 60, y: 28 }], text: 'ENTRY PLAZA', fontSize: 4.0 },
  { id: 'a1-t4', handle: '0x604', type: 'TEXT', layerId: 'ANNO', points: [{ x: -92, y: 62 }], text: '20 PARKING STALLS · 7.0m AISLE', fontSize: 3.5 },
];

const A101_PINS: ReviewPin[] = [
  { id: 'a1-p1', number: 1, x: -105, y: 42, author: 'Site Lead', text: 'Reserve 2 stalls closest to plaza entry as ADA accessible spaces.', priority: 'high', resolved: false, createdAt: '10:05' },
  { id: 'a1-p2', number: 2, x: 134, y: -20, author: 'Civil Reviewer', text: 'Verify retaining slope along EL 102.0 contour inside 15m setback.', priority: 'medium', resolved: false, createdAt: '10:19' },
];

// ---------------------------------------------------------------------------
// Sheet 3: A-201 — Office Floor Plan (Gridlines, Walls, Door Swings)
// ---------------------------------------------------------------------------
const A201_LAYERS: Layer[] = [
  { id: 'WALLS', name: 'A-WALL-FULL', colorLight: '#0F172A', colorDark: '#E2E8F0', visible: true },
  { id: 'DOORS', name: 'A-DOOR-SWNG', colorLight: '#2563EB', colorDark: '#60A5FA', visible: true },
  { id: 'GRID', name: 'S-GRID-LINE', colorLight: '#E11D48', colorDark: '#F43F5E', visible: true },
  { id: 'HATCH', name: 'A-CORE-HATCH', colorLight: '#CA8A04', colorDark: '#FACC15', visible: true },
  { id: 'ANNO', name: 'A-ANNO-ROOM', colorLight: '#64748B', colorDark: '#94A3B8', visible: true },
];

const A201_ENTITIES: CadEntity[] = [
  { id: 'a2-border', handle: '0x001', type: 'LWPOLYLINE', layerId: 'ANNO', closed: true, strokeWidth: 1.0, points: [{ x: -185, y: -120 }, { x: 185, y: -120 }, { x: 185, y: 120 }, { x: -185, y: 120 }] },
  { id: 'a2-tb', handle: '0x002', type: 'LWPOLYLINE', layerId: 'ANNO', closed: true, strokeWidth: 0.9, points: [{ x: 96, y: 88 }, { x: 185, y: 88 }, { x: 185, y: 120 }, { x: 96, y: 120 }] },
  { id: 'a2-tb-1', handle: '0x003', type: 'TEXT', layerId: 'ANNO', points: [{ x: 102, y: 99 }], text: 'SHEET A-201 · LEVEL 2 PLAN', fontSize: 4.1 },
  { id: 'a2-tb-2', handle: '0x004', type: 'TEXT', layerId: 'ANNO', points: [{ x: 102, y: 108 }], text: 'OFFICE CORE · SCALE 1:200', fontSize: 3.4 },

  // Structural Gridlines A–D & 1–3
  ...[-120, -40, 40, 120].flatMap((x, i) => [
    { id: `gx-${i}`, handle: `0xG1${i}`, type: 'LINE' as const, layerId: 'GRID', dashed: true, strokeWidth: 0.7, points: [{ x, y: -96 }, { x, y: 74 }] },
    { id: `gb-${i}`, handle: `0xG2${i}`, type: 'CIRCLE' as const, layerId: 'GRID', center: { x, y: -102 }, radius: 6, strokeWidth: 0.9 },
    { id: `gt-${i}`, handle: `0xG3${i}`, type: 'TEXT' as const, layerId: 'GRID', points: [{ x: x - 1.7, y: -100.3 }], text: String.fromCharCode(65 + i), fontSize: 4.2 },
  ]),
  ...[-72, 0, 62].flatMap((y, i) => [
    { id: `gy-${i}`, handle: `0xG4${i}`, type: 'LINE' as const, layerId: 'GRID', dashed: true, strokeWidth: 0.7, points: [{ x: -145, y }, { x: 138, y }] },
    { id: `gnb-${i}`, handle: `0xG5${i}`, type: 'CIRCLE' as const, layerId: 'GRID', center: { x: -151, y }, radius: 6, strokeWidth: 0.9 },
    { id: `gnt-${i}`, handle: `0xG6${i}`, type: 'TEXT' as const, layerId: 'GRID', points: [{ x: -152.5, y: y + 1.6 }], text: String(i + 1), fontSize: 4.2 },
  ]),

  // Exterior shell & interior partitions
  { id: 'w-ext', handle: '0x101', type: 'LWPOLYLINE', layerId: 'WALLS', closed: true, strokeWidth: 2.2, areaLabel: '32,160 m²', points: [{ x: -120, y: -72 }, { x: 120, y: -72 }, { x: 120, y: 62 }, { x: -120, y: 62 }] },
  { id: 'w-p1', handle: '0x102', type: 'LINE', layerId: 'WALLS', strokeWidth: 1.5, points: [{ x: -40, y: -72 }, { x: -40, y: -10 }] },
  { id: 'w-p2', handle: '0x103', type: 'LINE', layerId: 'WALLS', strokeWidth: 1.5, points: [{ x: -120, y: -10 }, { x: -58, y: -10 }] },
  { id: 'w-p3', handle: '0x104', type: 'LINE', layerId: 'WALLS', strokeWidth: 1.5, points: [{ x: -40, y: 12 }, { x: -40, y: 62 }] },
  { id: 'w-p4', handle: '0x105', type: 'LINE', layerId: 'WALLS', strokeWidth: 1.5, points: [{ x: 40, y: -72 }, { x: 40, y: 12 }] },
  { id: 'w-p5', handle: '0x106', type: 'LINE', layerId: 'WALLS', strokeWidth: 1.5, points: [{ x: 40, y: 12 }, { x: 102, y: 12 }] },
  { id: 'core-h', handle: '0x107', type: 'HATCH', layerId: 'HATCH', closed: true, strokeWidth: 1.1, points: [{ x: 64, y: 20 }, { x: 112, y: 20 }, { x: 112, y: 54 }, { x: 64, y: 54 }] },

  // Door swings (leaf + 90deg arc)
  { id: 'd1-l', handle: '0x201', type: 'LINE', layerId: 'DOORS', strokeWidth: 1.1, points: [{ x: -58, y: -10 }, { x: -58, y: -24 }] },
  { id: 'd1-a', handle: '0x202', type: 'LWPOLYLINE', layerId: 'DOORS', strokeWidth: 0.9, points: arcPoints(-58, -10, 14, -90, 0, 8) },
  { id: 'd2-l', handle: '0x203', type: 'LINE', layerId: 'DOORS', strokeWidth: 1.1, points: [{ x: 102, y: 12 }, { x: 102, y: -2 }] },
  { id: 'd2-a', handle: '0x204', type: 'LWPOLYLINE', layerId: 'DOORS', strokeWidth: 0.9, points: arcPoints(102, 12, 14, -90, 0, 8) },

  // Room labels
  { id: 'rm-1', handle: '0x301', type: 'TEXT', layerId: 'ANNO', points: [{ x: -104, y: -42 }], text: 'BOARDROOM 201', fontSize: 4.5 },
  { id: 'rm-2', handle: '0x302', type: 'TEXT', layerId: 'ANNO', points: [{ x: -18, y: -38 }], text: 'OPEN STUDIO', fontSize: 4.5 },
  { id: 'rm-3', handle: '0x303', type: 'TEXT', layerId: 'ANNO', points: [{ x: -104, y: 28 }], text: 'FOCUS SUITE 204', fontSize: 4.2 },
  { id: 'rm-4', handle: '0x304', type: 'TEXT', layerId: 'ANNO', points: [{ x: 56, y: -34 }], text: 'DESIGN LAB 205', fontSize: 4.2 },
  { id: 'rm-5', handle: '0x305', type: 'TEXT', layerId: 'ANNO', points: [{ x: 70, y: 38 }], text: 'STAIR / ELEV CORE', fontSize: 3.6 },
];

const A201_PINS: ReviewPin[] = [
  { id: 'a2-p1', number: 1, x: -51, y: -10, author: 'Lead Architect', text: 'Verify 915mm clear opening meets egress width requirement.', priority: 'high', resolved: false, createdAt: '11:02' },
];

// ---------------------------------------------------------------------------
// Sheet 0 (Default): H-101 — Single-Family Residential House Plan
// ---------------------------------------------------------------------------
const H101_LAYERS: Layer[] = [
  { id: 'WALL_EXT', name: 'A-WALL-EXTR', colorLight: '#0F172A', colorDark: '#F1F5F9', visible: true },
  { id: 'WALL_INT', name: 'A-WALL-INTR', colorLight: '#334155', colorDark: '#CBD5E1', visible: true },
  { id: 'DOORS', name: 'A-DOOR-WIND', colorLight: '#1D4ED8', colorDark: '#60A5FA', visible: true },
  { id: 'DIMS', name: 'A-ANNO-DIMS', colorLight: '#BE123C', colorDark: '#FB7185', visible: true },
  { id: 'FIXTURES', name: 'A-FLOR-FIXT', colorLight: '#0F766E', colorDark: '#2DD4BF', visible: true },
  { id: 'GRID', name: 'S-GRID-LINE', colorLight: '#64748B', colorDark: '#94A3B8', visible: true },
  { id: 'HATCH', name: 'A-PATT-HATCH', colorLight: '#CA8A04', colorDark: '#FACC15', visible: true },
  { id: 'ANNO', name: 'G-ANNO-TEXT', colorLight: '#475569', colorDark: '#CBD5E1', visible: true },
];

const H101_ENTITIES: CadEntity[] = [
  // Sheet border
  { id: 'h-border', handle: '0x001', type: 'LWPOLYLINE', layerId: 'ANNO', closed: true, strokeWidth: 0.9, points: [{ x: -185, y: -120 }, { x: 185, y: -120 }, { x: 185, y: 120 }, { x: -185, y: 120 }] },

  // North arrow
  { id: 'h-na-1', handle: '0x010', type: 'CIRCLE', layerId: 'ANNO', center: { x: 164, y: -98 }, radius: 8, strokeWidth: 0.9 },
  { id: 'h-na-2', handle: '0x011', type: 'LINE', layerId: 'ANNO', points: [{ x: 164, y: -91 }, { x: 164, y: -105 }], strokeWidth: 1.2 },
  { id: 'h-na-3', handle: '0x012', type: 'LWPOLYLINE', layerId: 'ANNO', points: [{ x: 161.5, y: -100 }, { x: 164, y: -105 }, { x: 166.5, y: -100 }], strokeWidth: 1.1 },
  { id: 'h-na-t', handle: '0x013', type: 'TEXT', layerId: 'ANNO', points: [{ x: 162.2, y: -108 }], text: 'N', fontSize: 4.2 },

  // Scale bar (0 - 5 - 10 m)
  { id: 'h-sb-1', handle: '0x014', type: 'LINE', layerId: 'ANNO', points: [{ x: -170, y: 108 }, { x: -120, y: 108 }], strokeWidth: 1.2 },
  { id: 'h-sb-2', handle: '0x015', type: 'LINE', layerId: 'ANNO', points: [{ x: -170, y: 105 }, { x: -170, y: 111 }], strokeWidth: 1.0 },
  { id: 'h-sb-3', handle: '0x016', type: 'LINE', layerId: 'ANNO', points: [{ x: -145, y: 106 }, { x: -145, y: 110 }], strokeWidth: 0.9 },
  { id: 'h-sb-4', handle: '0x017', type: 'LINE', layerId: 'ANNO', points: [{ x: -120, y: 105 }, { x: -120, y: 111 }], strokeWidth: 1.0 },
  { id: 'h-sb-t', handle: '0x018', type: 'TEXT', layerId: 'ANNO', points: [{ x: -171, y: 103 }], text: '0       5      10 m   (SCALE 1:100)', fontSize: 3.3 },

  // Structural Gridlines A-D / 1-3
  { id: 'h-gr-a', handle: '0x021', type: 'LINE', layerId: 'GRID', dashed: true, strokeWidth: 0.65, points: [{ x: -120, y: -86 }, { x: -120, y: 80 }] },
  { id: 'h-gr-b', handle: '0x022', type: 'LINE', layerId: 'GRID', dashed: true, strokeWidth: 0.65, points: [{ x: -30, y: -86 }, { x: -30, y: 80 }] },
  { id: 'h-gr-c', handle: '0x023', type: 'LINE', layerId: 'GRID', dashed: true, strokeWidth: 0.65, points: [{ x: 40, y: -86 }, { x: 40, y: 80 }] },
  { id: 'h-gr-d', handle: '0x024', type: 'LINE', layerId: 'GRID', dashed: true, strokeWidth: 0.65, points: [{ x: 110, y: -86 }, { x: 110, y: 80 }] },
  { id: 'h-gr-1', handle: '0x025', type: 'LINE', layerId: 'GRID', dashed: true, strokeWidth: 0.65, points: [{ x: -146, y: -64 }, { x: 132, y: -64 }] },
  { id: 'h-gr-2', handle: '0x026', type: 'LINE', layerId: 'GRID', dashed: true, strokeWidth: 0.65, points: [{ x: -146, y: -4 }, { x: 132, y: -4 }] },
  { id: 'h-gr-3', handle: '0x027', type: 'LINE', layerId: 'GRID', dashed: true, strokeWidth: 0.65, points: [{ x: -146, y: 58 }, { x: 132, y: 58 }] },

  // Grid Bubbles
  ...[
    { id: 'ga', x: -120, y: -93, t: 'A' }, { id: 'gb', x: -30, y: -93, t: 'B' },
    { id: 'gc', x: 40, y: -93, t: 'C' }, { id: 'gd', x: 110, y: -93, t: 'D' },
    { id: 'g1', x: -153, y: -64, t: '1' }, { id: 'g2', x: -153, y: -4, t: '2' }, { id: 'g3', x: -153, y: 58, t: '3' },
  ].flatMap((g, idx) => [
    { id: `h-bub-${g.id}`, handle: `0x03${idx}`, type: 'CIRCLE' as const, layerId: 'GRID', center: { x: g.x, y: g.y }, radius: 5.5, strokeWidth: 0.8 },
    { id: `h-bubt-${g.id}`, handle: `0x04${idx}`, type: 'TEXT' as const, layerId: 'GRID', points: [{ x: g.x - 1.6, y: g.y + 1.5 }], text: g.t, fontSize: 3.6 },
  ]),

  // Exterior Deck / Terrace Hatch (North-West rear patio)
  { id: 'h-patio', handle: '0x090', type: 'HATCH', layerId: 'HATCH', closed: true, strokeWidth: 0.8, areaLabel: '42.0 m²', points: [{ x: -120, y: -64 }, { x: -30, y: -64 }, { x: -30, y: -82 }, { x: -120, y: -82 }] },
  { id: 'h-patio-t', handle: '0x091', type: 'TEXT', layerId: 'ANNO', points: [{ x: -98, y: -72 }], text: 'COVERED TERRACE (42 m²)', fontSize: 3.4 },

  // Outer Exterior Wall Shell (double-line drafting feel: 230mm wall)
  { id: 'h-ext-out', handle: '0x101', type: 'LWPOLYLINE', layerId: 'WALL_EXT', closed: true, strokeWidth: 2.4, areaLabel: '280.6 m²', lengthLabel: '70.4 m', points: [{ x: -120, y: -64 }, { x: 110, y: -64 }, { x: 110, y: 58 }, { x: -120, y: 58 }] },
  { id: 'h-ext-in', handle: '0x102', type: 'LWPOLYLINE', layerId: 'WALL_EXT', closed: true, strokeWidth: 1.0, points: [{ x: -116, y: -60 }, { x: 106, y: -60 }, { x: 106, y: 54 }, { x: -116, y: 54 }] },

  // Interior Partition Walls
  { id: 'h-wi-1', handle: '0x111', type: 'LINE', layerId: 'WALL_INT', strokeWidth: 1.6, points: [{ x: -30, y: -60 }, { x: -30, y: 54 }] },
  { id: 'h-wi-2', handle: '0x112', type: 'LINE', layerId: 'WALL_INT', strokeWidth: 1.6, points: [{ x: 40, y: -60 }, { x: 40, y: 54 }] },
  { id: 'h-wi-3', handle: '0x113', type: 'LINE', layerId: 'WALL_INT', strokeWidth: 1.6, points: [{ x: -116, y: -4 }, { x: -30, y: -4 }] },
  { id: 'h-wi-4', handle: '0x114', type: 'LINE', layerId: 'WALL_INT', strokeWidth: 1.6, points: [{ x: 40, y: -4 }, { x: 106, y: -4 }] },
  { id: 'h-wi-5', handle: '0x115', type: 'LINE', layerId: 'WALL_INT', strokeWidth: 1.4, points: [{ x: -30, y: 12 }, { x: 40, y: 12 }] },
  { id: 'h-wi-6', handle: '0x116', type: 'LINE', layerId: 'WALL_INT', strokeWidth: 1.4, points: [{ x: 4, y: 12 }, { x: 4, y: 54 }] },

  // Kitchen Island & Fixtures
  { id: 'h-fix-island', handle: '0x151', type: 'LWPOLYLINE', layerId: 'FIXTURES', closed: true, strokeWidth: 1.1, points: [{ x: -14, y: -38 }, { x: 24, y: -38 }, { x: 24, y: -24 }, { x: -14, y: -24 }] },
  { id: 'h-fix-counter', handle: '0x152', type: 'LWPOLYLINE', layerId: 'FIXTURES', closed: true, strokeWidth: 1.0, points: [{ x: -28, y: -58 }, { x: 38, y: -58 }, { x: 38, y: -49 }, { x: -28, y: -49 }] },
  { id: 'h-fix-bath1', handle: '0x153', type: 'LWPOLYLINE', layerId: 'FIXTURES', closed: true, strokeWidth: 0.9, points: [{ x: 8, y: 42 }, { x: 36, y: 42 }, { x: 36, y: 52 }, { x: 8, y: 52 }] },
  { id: 'h-fix-garage', handle: '0x154', type: 'LINE', layerId: 'FIXTURES', dashed: true, strokeWidth: 0.9, points: [{ x: 48, y: 58 }, { x: 102, y: 58 }] },

  // Door Swings
  { id: 'h-dr-entry', handle: '0x201', type: 'LWPOLYLINE', layerId: 'DOORS', strokeWidth: 1.0, points: [{ x: -14, y: 58 }, ...arcPoints(-14, 58, 12, 270, 360, 8)] },
  { id: 'h-dr-mstr', handle: '0x202', type: 'LWPOLYLINE', layerId: 'DOORS', strokeWidth: 1.0, points: [{ x: 40, y: -22 }, ...arcPoints(40, -22, 10, 90, 180, 8)] },
  { id: 'h-dr-bed2', handle: '0x203', type: 'LWPOLYLINE', layerId: 'DOORS', strokeWidth: 1.0, points: [{ x: -30, y: 22 }, ...arcPoints(-30, 22, 10, 180, 270, 8)] },
  { id: 'h-dr-bath', handle: '0x204', type: 'LWPOLYLINE', layerId: 'DOORS', strokeWidth: 1.0, points: [{ x: 16, y: 12 }, ...arcPoints(16, 12, 9, 0, 90, 8)] },

  // Window Glazing Indicators (Exterior Wall)
  { id: 'h-win-1', handle: '0x211', type: 'LINE', layerId: 'DOORS', strokeWidth: 2.2, points: [{ x: -102, y: -62 }, { x: -48, y: -62 }] },
  { id: 'h-win-2', handle: '0x212', type: 'LINE', layerId: 'DOORS', strokeWidth: 2.2, points: [{ x: -10, y: -62 }, { x: 22, y: -62 }] },
  { id: 'h-win-3', handle: '0x213', type: 'LINE', layerId: 'DOORS', strokeWidth: 2.2, points: [{ x: 56, y: -62 }, { x: 94, y: -62 }] },
  { id: 'h-win-4', handle: '0x214', type: 'LINE', layerId: 'DOORS', strokeWidth: 2.2, points: [{ x: -118, y: -42 }, { x: -118, y: -18 }] },
  { id: 'h-win-5', handle: '0x215', type: 'LINE', layerId: 'DOORS', strokeWidth: 2.2, points: [{ x: -118, y: 14 }, { x: -118, y: 40 }] },

  // Dimension Strings (Top Overall + Sub-bays + Left Overall)
  { id: 'h-dim-top', handle: '0x301', type: 'LINE', layerId: 'DIMS', strokeWidth: 0.9, lengthLabel: '23.00 m', points: [{ x: -120, y: -88 }, { x: 110, y: -88 }] },
  { id: 'h-dim-t1', handle: '0x302', type: 'TEXT', layerId: 'DIMS', points: [{ x: -16, y: -90 }], text: '23.00 m OVERALL', fontSize: 3.4 },
  { id: 'h-dim-b1', handle: '0x303', type: 'LINE', layerId: 'DIMS', strokeWidth: 0.8, points: [{ x: -120, y: 72 }, { x: -30, y: 72 }] },
  { id: 'h-dim-b1t', handle: '0x304', type: 'TEXT', layerId: 'DIMS', points: [{ x: -82, y: 78 }], text: '9.00 m', fontSize: 3.4 },
  { id: 'h-dim-b2', handle: '0x305', type: 'LINE', layerId: 'DIMS', strokeWidth: 0.8, points: [{ x: -30, y: 72 }, { x: 40, y: 72 }] },
  { id: 'h-dim-b2t', handle: '0x306', type: 'TEXT', layerId: 'DIMS', points: [{ x: -2, y: 78 }], text: '7.00 m', fontSize: 3.4 },
  { id: 'h-dim-b3', handle: '0x307', type: 'LINE', layerId: 'DIMS', strokeWidth: 0.8, points: [{ x: 40, y: 72 }, { x: 110, y: 72 }] },
  { id: 'h-dim-b3t', handle: '0x308', type: 'TEXT', layerId: 'DIMS', points: [{ x: 68, y: 78 }], text: '7.00 m', fontSize: 3.4 },
  { id: 'h-dim-left', handle: '0x309', type: 'LINE', layerId: 'DIMS', strokeWidth: 0.9, lengthLabel: '12.20 m', points: [{ x: -136, y: -64 }, { x: -136, y: 58 }] },
  { id: 'h-dim-lt', handle: '0x310', type: 'TEXT', layerId: 'DIMS', points: [{ x: -162, y: 2 }], text: '12.20 m', fontSize: 3.3 },

  // Room Labels
  { id: 'h-rm-1', handle: '0x401', type: 'TEXT', layerId: 'ANNO', points: [{ x: -94, y: -32 }], text: 'LIVING / GREAT ROOM', fontSize: 4.1 },
  { id: 'h-rm-2', handle: '0x402', type: 'TEXT', layerId: 'ANNO', points: [{ x: -84, y: -25 }], text: '54.0 m² · FFL +0.00', fontSize: 2.9 },
  { id: 'h-rm-3', handle: '0x403', type: 'TEXT', layerId: 'ANNO', points: [{ x: -14, y: -12 }], text: 'KITCHEN & DINING', fontSize: 3.9 },
  { id: 'h-rm-4', handle: '0x404', type: 'TEXT', layerId: 'ANNO', points: [{ x: -90, y: 28 }], text: 'BEDROOM 2 · 28 m²', fontSize: 3.8 },
  { id: 'h-rm-5', handle: '0x405', type: 'TEXT', layerId: 'ANNO', points: [{ x: -24, y: 34 }], text: 'ENTRY', fontSize: 3.5 },
  { id: 'h-rm-6', handle: '0x406', type: 'TEXT', layerId: 'ANNO', points: [{ x: 12, y: 28 }], text: 'BATH', fontSize: 3.4 },
  { id: 'h-rm-7', handle: '0x407', type: 'TEXT', layerId: 'ANNO', points: [{ x: 52, y: -32 }], text: 'MASTER SUITE', fontSize: 4.0 },
  { id: 'h-rm-8', handle: '0x408', type: 'TEXT', layerId: 'ANNO', points: [{ x: 56, y: -25 }], text: '38.5 m²', fontSize: 2.9 },
  { id: 'h-rm-9', handle: '0x409', type: 'TEXT', layerId: 'ANNO', points: [{ x: 56, y: 28 }], text: 'GARAGE (2-CAR)', fontSize: 3.8 },
];

const H101_PINS: ReviewPin[] = [
  { id: 'h1-p1', number: 1, x: -116, y: 26, author: 'Lead Architect', text: 'Confirm egress window sill height ≤ 1.10 m for Bedroom 2 permit compliance.', priority: 'high', resolved: false, createdAt: '09:18' },
  { id: 'h1-p2', number: 2, x: 6, y: -31, author: 'Civil Reviewer', text: 'Verify 1.20 m clear circulation around kitchen island before submission.', priority: 'medium', resolved: false, createdAt: '09:42' },
];

export const AEC_SHEETS: AecSheet[] = [
  {
    id: 'H-101',
    code: 'H-101',
    title: 'Residential House Plan',
    discipline: 'Architecture',
    scaleLabel: '1:100',
    defaultView: { x: 18, y: 6, zoom: 2.4 },
    scene: { filename: 'H-101_villa_olive_floorplan.dwg', units: 'm', layers: H101_LAYERS, entities: H101_ENTITIES },
    pins: H101_PINS,
  },
  {
    id: 'C-101',
    code: 'C-101',
    title: 'Intersection & Utility Plan',
    discipline: 'Civil / Traffic',
    scaleLabel: '1:500',
    defaultView: { x: 24, y: 8, zoom: 2.3 },
    scene: { filename: 'C-101_intersection_revB.dwg', units: 'm', layers: C101_LAYERS, entities: C101_ENTITIES },
    pins: C101_PINS,
  },
  {
    id: 'A-101',
    code: 'A-101',
    title: 'Commercial Site Plan',
    discipline: 'Site / Civil',
    scaleLabel: '1:400',
    defaultView: { x: 24, y: 8, zoom: 2.3 },
    scene: { filename: 'A-101_commercial_site.dwg', units: 'm', layers: A101_LAYERS, entities: A101_ENTITIES },
    pins: A101_PINS,
  },
  {
    id: 'A-201',
    code: 'A-201',
    title: 'Office Floor Plan',
    discipline: 'Architecture',
    scaleLabel: '1:200',
    defaultView: { x: 24, y: 8, zoom: 2.3 },
    scene: { filename: 'A-201_office_level2.dwg', units: 'm', layers: A201_LAYERS, entities: A201_ENTITIES },
    pins: A201_PINS,
  },
];
