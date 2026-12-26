import { PACK_REGISTRY, type PackId } from '../engine/dslSchema.ts';

export interface AdkOpenAiToolDescriptor {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, { type: string; description: string }>;
      required: string[];
    };
  };
}

export interface AdkSkill {
  id: PackId;
  status: 'active' | 'todo';
  description: string;
  tools: readonly string[];
}

const TOOL_DESCRIPTIONS: Record<string, string> = {
  add_line: 'Add a 2D line segment between p1 and p2 on a target layer.',
  add_polyline: 'Add an open or closed 2D polyline from vertex points.',
  add_rect: 'Add a closed rectangle from corners (x1, y1) and (x2, y2).',
  add_circle: 'Add a circle from center [x, y] and positive radius.',
  offset_entities: 'Create parallel offset copies of selected geometry.',
  transform_entities: 'Translate, rotate, or scale selected entities.',
  delete_entities: 'Delete specified entity IDs on unlocked layers (destructive).',
  set_layer_state: 'Toggle visibility or lock state on specified layer IDs.',
  select_entities: 'Select matching entity IDs by layer or explicit list.',
  add_review_pin: 'Place a numbered review comment pin at world (x, y).',
  resolve_pin: 'Mark numbered review pins as resolved or open.',
  delete_pins: 'Delete numbered review pins (destructive).',
  summarize_pins: 'Generate a prioritized summary of attached review pins.',
  prepare_export: 'Prepare a local vector or PDF review package export.',
};

/**
 * Declarative SkillRegistry over PACK_REGISTRY.
 * Keeps metadata strictly outside the <600-token runtime prompt budget while
 * providing OpenAI/Kimi/Qwen-compatible function descriptors for portability.
 */
export class AdkSkillRegistry {
  private readonly skills = new Map<PackId, AdkSkill>();
  private readonly toolToPack = new Map<string, PackId>();

  constructor() {
    for (const [id, spec] of Object.entries(PACK_REGISTRY) as Array<[PackId, (typeof PACK_REGISTRY)[PackId]]>) {
      const skill: AdkSkill = {
        id,
        status: spec.status,
        description: spec.description,
        tools: [...spec.tools],
      };
      this.skills.set(id, skill);
      for (const tool of spec.tools) {
        this.toolToPack.set(tool, id);
      }
    }
  }

  listSkills(): AdkSkill[] {
    return Array.from(this.skills.values());
  }

  getSkill(packId: PackId): AdkSkill | undefined {
    return this.skills.get(packId);
  }

  isPackActive(packId: PackId): boolean {
    return this.skills.get(packId)?.status === 'active';
  }

  resolveToolPack(toolName: string): PackId | null {
    return this.toolToPack.get(toolName) ?? null;
  }

  getOpenAiToolSchemas(packId?: PackId): AdkOpenAiToolDescriptor[] {
    const targets = packId
      ? [this.skills.get(packId)].filter((s): s is AdkSkill => Boolean(s && s.status === 'active'))
      : Array.from(this.skills.values()).filter((s) => s.status === 'active');

    const descriptors: AdkOpenAiToolDescriptor[] = [];
    for (const skill of targets) {
      for (const tool of skill.tools) {
        descriptors.push({
          type: 'function',
          function: {
            name: tool,
            description: TOOL_DESCRIPTIONS[tool] ?? `Execute ${tool} in pack ${skill.id}.`,
            parameters: {
              type: 'object',
              properties: {
                layer: { type: 'string', description: 'Optional target layer ID.' },
              },
              required: [],
            },
          },
        });
      }
    }
    return descriptors;
  }
}
