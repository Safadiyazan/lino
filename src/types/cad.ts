export interface Point2D {
  x: number;
  y: number;
}

export type EntityType = 'LINE' | 'LWPOLYLINE' | 'CIRCLE' | 'ARC' | 'TEXT' | 'HATCH';

export interface Layer {
  id: string;
  name: string;
  colorLight: string;
  colorDark: string;
  visible: boolean;
  locked?: boolean;
  lineWeight?: number;
  lineType?: 'solid' | 'dashed';
}

export interface CadEntity {
  id: string;
  handle: string;
  type: EntityType;
  layerId: string;
  /** Optional group ID linking related entities (e.g., dimension line + label). */
  groupId?: string;
  /** Optional polyline/line vertices in world coordinates (meters). */
  points?: Point2D[];
  closed?: boolean;
  /** Optional circle center & radius. */
  center?: Point2D;
  radius?: number;
  /** Optional text content & anchor. */
  text?: string;
  fontSize?: number;
  rotation?: number;
  /** Dashed stroke for centerlines or hidden elements. */
  dashed?: boolean;
  strokeWidth?: number;
  /** Computed mock metadata for properties popover. */
  lengthLabel?: string;
  areaLabel?: string;
}

export interface SceneGraph {
  filename: string;
  units: 'm' | 'mm' | 'ft';
  layers: Layer[];
  entities: CadEntity[];
}

export interface CommandReceipt {
  id: string;
  prompt: string;
  summary: string;
  calls: string[];
  timestamp: string;
  isError?: boolean;
}

export type WorkspaceMode = 'redline' | 'edit' | 'agent';

export interface ReviewPin {
  id: string;
  number: number;
  x: number;
  y: number;
  author: string;
  text: string;
  priority: 'high' | 'medium' | 'info';
  resolved: boolean;
  createdAt: string;
}

// TODO: Expand SceneGraph schema to cover ARC angles, MTEXT formatting,
// INSERT block definitions, and ACI-to-RGB color lookup tables per the TDD.
