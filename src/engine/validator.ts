/**
 * Fail-closed pre-flight validator for Lino CAD Command Batches.
 * Strictly type-checks all required and optional arguments, enforces pack allowlists,
 * rejects locked-layer mutations, caps array/coordinate bounds, and returns narrowed
 * `ValidationResult.batch` so callers never rely on unsafe casts.
 */

import type { CadEntity, EntityType, Layer, ReviewPin, SceneGraph } from '../types/cad.ts';
import {
  DSL_LIMITS,
  DSL_VERSION,
  PACK_REGISTRY,
  STUBBED_PACKS,
  type LinoCommandBatch,
  type PackId,
  type ValidationIssue,
  type ValidationResult,
} from './dslSchema.ts';

const VALID_ENTITY_TYPES = new Set<EntityType>([
  'LINE',
  'LWPOLYLINE',
  'CIRCLE',
  'ARC',
  'TEXT',
  'HATCH',
]);
const VALID_DIRECTIONS = new Set(['outward', 'inward', 'left', 'right']);
const VALID_PRIORITIES = new Set(['high', 'medium', 'info']);
const VALID_FORMATS = new Set(['pdf', 'svg', 'dxf']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isValidCoord(v: unknown): v is number {
  return isFiniteNumber(v) && Math.abs(v) <= DSL_LIMITS.maxCoordAbs;
}

function isValidPoint(v: unknown): v is [number, number] {
  return Array.isArray(v) && v.length === 2 && isValidCoord(v[0]) && isValidCoord(v[1]);
}

function isNonEmptyString(v: unknown, maxLen: number = DSL_LIMITS.maxTextLength): v is string {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= maxLen;
}

function resolveLayer(layers: Layer[], ref: string): Layer | undefined {
  const lower = ref.toLowerCase();
  return layers.find((l) => l.id.toLowerCase() === lower || l.name.toLowerCase() === lower);
}

function pushIssue(
  issues: ValidationIssue[],
  code: string,
  commandIndex: number | null,
  message: string,
  repairHint: string,
) {
  issues.push({ code, commandIndex, message, repairHint });
}

function matchOffsetSelector(
  entities: CadEntity[],
  layers: Layer[],
  selector: Record<string, unknown>,
  commandIndex: number,
  issues: ValidationIssue[],
): CadEntity[] {
  let entityIds: Set<string> | null = null;
  if (selector.entityIds !== undefined) {
    if (
      !Array.isArray(selector.entityIds) ||
      selector.entityIds.length === 0 ||
      selector.entityIds.length > DSL_LIMITS.maxIdsPerCommand ||
      selector.entityIds.some((x) => typeof x !== 'string' || !x.trim())
    ) {
      pushIssue(issues, 'INVALID_SELECTOR', commandIndex, 'selector.entityIds must be a non-empty string[].', 'Pass valid entity ID strings.');
      return [];
    }
    entityIds = new Set(selector.entityIds);
  }

  let layerFilter: string | null = null;
  if (selector.layer !== undefined) {
    if (!isNonEmptyString(selector.layer, DSL_LIMITS.maxLayerNameLength)) {
      pushIssue(issues, 'INVALID_SELECTOR', commandIndex, 'selector.layer must be a non-empty string.', 'Specify a valid layer ID/name.');
      return [];
    }
    const found = resolveLayer(layers, selector.layer);
    layerFilter = found ? found.id : selector.layer;
  }

  let typeSet: Set<string> | null = null;
  if (selector.types !== undefined) {
    if (
      !Array.isArray(selector.types) ||
      selector.types.length === 0 ||
      selector.types.some((t) => typeof t !== 'string' || !VALID_ENTITY_TYPES.has(t as EntityType))
    ) {
      pushIssue(issues, 'INVALID_SELECTOR', commandIndex, 'selector.types must be a non-empty EntityType[].', 'Use valid CAD entity types.');
      return [];
    }
    typeSet = new Set(selector.types);
  }

  return entities.filter((ent) => {
    if (entityIds && !entityIds.has(ent.id)) return false;
    if (layerFilter && ent.layerId !== layerFilter) return false;
    if (typeSet && !typeSet.has(ent.type)) return false;
    return true;
  });
}

export interface ValidateOptions {
  allowedPacks?: readonly PackId[];
}

export function validateCommandBatch(
  batch: unknown,
  scene: SceneGraph,
  pins: ReviewPin[] = [],
  options?: ValidateOptions,
): ValidationResult {
  const issues: ValidationIssue[] = [];

  if (!batch || typeof batch !== 'object' || Array.isArray(batch)) {
    pushIssue(
      issues,
      'INVALID_ENVELOPE',
      null,
      'Batch must be a JSON object.',
      'Return a JSON object containing schema_version, pack, intent_summary, confidence, abstain_reason, and commands.',
    );
    return { valid: false, issues };
  }

  const obj = batch as Record<string, unknown>;

  if (obj.schema_version !== DSL_VERSION) {
    pushIssue(
      issues,
      'UNSUPPORTED_VERSION',
      null,
      `Expected schema_version "${DSL_VERSION}", got ${JSON.stringify(obj.schema_version)}.`,
      `Set schema_version to "${DSL_VERSION}".`,
    );
  }

  const pack = obj.pack as PackId;
  if (typeof obj.pack !== 'string' || !(obj.pack in PACK_REGISTRY)) {
    pushIssue(issues, 'UNKNOWN_PACK', null, `Unknown pack ${JSON.stringify(obj.pack)}.`, 'Set pack to "drafting", "redline", or "abstain".');
    return { valid: false, issues };
  }

  if (STUBBED_PACKS.includes(pack)) {
    pushIssue(
      issues,
      'STUBBED_PACK',
      null,
      `Pack "${pack}" is a Phase-2 TODO stub and cannot execute yet.`,
      'Return pack="abstain", commands=[], and explain that this Forma pack is scheduled for Phase 2.',
    );
    return { valid: false, issues };
  }

  if (options?.allowedPacks && !options.allowedPacks.includes(pack)) {
    pushIssue(
      issues,
      'PACK_NOT_ALLOWED',
      null,
      `Pack "${pack}" is outside scoped allowed packs (${options.allowedPacks.join(', ')}).`,
      `Use one of: ${options.allowedPacks.join(', ')}.`,
    );
    return { valid: false, issues };
  }

  if (typeof obj.intent_summary !== 'string' || obj.intent_summary.length > DSL_LIMITS.maxTextLength) {
    pushIssue(issues, 'INVALID_INTENT_SUMMARY', null, `intent_summary must be a string <= ${DSL_LIMITS.maxTextLength} chars.`, 'Provide a concise intent_summary string.');
  }

  if (!isFiniteNumber(obj.confidence) || obj.confidence < 0 || obj.confidence > 1) {
    pushIssue(issues, 'INVALID_CONFIDENCE', null, 'confidence must be a finite number in [0, 1].', 'Set confidence between 0.0 and 1.0.');
  }

  if (!Array.isArray(obj.commands)) {
    pushIssue(issues, 'INVALID_COMMANDS', null, 'commands must be an array.', 'Provide commands as a JSON array of tool call objects.');
    return { valid: false, issues };
  }

  if (obj.commands.length > DSL_LIMITS.maxCommandsPerBatch) {
    pushIssue(issues, 'TOO_MANY_COMMANDS', null, `Batch contains ${obj.commands.length} commands; max allowed is ${DSL_LIMITS.maxCommandsPerBatch}.`, `Reduce commands to <= ${DSL_LIMITS.maxCommandsPerBatch}.`);
  }

  if (pack === 'abstain') {
    if (obj.commands.length !== 0) {
      pushIssue(issues, 'ABSTAIN_HAS_COMMANDS', null, 'Abstain batches must have an empty commands array.', 'Set commands to [].');
    }
    if (!isNonEmptyString(obj.abstain_reason)) {
      pushIssue(issues, 'MISSING_ABSTAIN_REASON', null, 'Abstain batches require a non-empty abstain_reason.', 'Provide a concise explanation.');
    }
    if (issues.length === 0) {
      return { valid: true, issues: [], batch: obj as unknown as LinoCommandBatch };
    }
    return { valid: false, issues };
  }

  if (obj.abstain_reason !== null && obj.abstain_reason !== undefined) {
    if (typeof obj.abstain_reason !== 'string' || obj.abstain_reason.length > DSL_LIMITS.maxTextLength) {
      pushIssue(issues, 'INVALID_ABSTAIN_REASON', null, 'abstain_reason must be null or concise string.', 'Set abstain_reason to null.');
    }
  }

  const allowedTools = new Set<string>(PACK_REGISTRY[pack].tools);
  const entityMap = new Map(scene.entities.map((e) => [e.id, e]));
  const layerById = new Map(scene.layers.map((l) => [l.id, l]));
  const pinNumbers = new Set(pins.map((p) => p.number));

  for (let i = 0; i < obj.commands.length; i++) {
    const rawCmd = obj.commands[i];
    if (!rawCmd || typeof rawCmd !== 'object' || Array.isArray(rawCmd)) {
      pushIssue(issues, 'INVALID_COMMAND', i, 'Command must be an object.', 'Use { "tool": "...", "args": {...} }.');
      continue;
    }
    const cmd = rawCmd as Record<string, unknown>;
    const tool = cmd.tool;
    if (typeof tool !== 'string' || !allowedTools.has(tool)) {
      pushIssue(issues, 'TOOL_NOT_IN_PACK', i, `Tool ${JSON.stringify(tool)} is not permitted in pack "${pack}".`, `Use one of: ${Array.from(allowedTools).join(', ')}.`);
      continue;
    }

    if (!cmd.args || typeof cmd.args !== 'object' || Array.isArray(cmd.args)) {
      pushIssue(issues, 'INVALID_ARGS', i, `args for ${tool} must be an object.`, 'Wrap tool parameters inside args.');
      continue;
    }
    const args = cmd.args as Record<string, unknown>;

    switch (tool) {
      case 'select_entities': {
        if (args.layers !== undefined && (!Array.isArray(args.layers) || args.layers.length > DSL_LIMITS.maxIdsPerCommand || args.layers.some((l) => typeof l !== 'string'))) {
          pushIssue(issues, 'INVALID_ARG', i, 'layers must be string[] within cap.', 'Pass layers as an array of layer IDs/names.');
        }
        if (args.types !== undefined && (!Array.isArray(args.types) || args.types.some((t) => !VALID_ENTITY_TYPES.has(t as EntityType)))) {
          pushIssue(issues, 'INVALID_ARG', i, 'types contains invalid EntityType.', 'Use valid CAD entity types.');
        }
        if (args.minLength !== undefined && (!isFiniteNumber(args.minLength) || args.minLength < 0)) {
          pushIssue(issues, 'INVALID_ARG', i, 'minLength must be >= 0.', 'Provide a non-negative number.');
        }
        if (args.maxLength !== undefined && (!isFiniteNumber(args.maxLength) || args.maxLength < 0)) {
          pushIssue(issues, 'INVALID_ARG', i, 'maxLength must be >= 0.', 'Provide a non-negative number.');
        }
        if (args.textContains !== undefined && (typeof args.textContains !== 'string' || args.textContains.length > DSL_LIMITS.maxTextLength)) {
          pushIssue(issues, 'INVALID_ARG', i, `textContains must be a string <= ${DSL_LIMITS.maxTextLength} chars.`, 'Provide a concise substring.');
        }
        break;
      }

      case 'add_line': {
        if (!isValidPoint(args.p1) || !isValidPoint(args.p2)) {
          pushIssue(issues, 'INVALID_COORD', i, 'add_line requires finite p1 and p2 [x,y] within bounds.', 'Provide numeric [x,y] pairs.');
        } else {
          const len = Math.hypot(args.p2[0] - args.p1[0], args.p2[1] - args.p1[1]);
          if (len <= DSL_LIMITS.minLineLength) {
            pushIssue(issues, 'DEGENERATE_LINE', i, `Line length ${len} is too small.`, 'Make p1 and p2 distinct.');
          }
        }
        if (!isNonEmptyString(args.layer, DSL_LIMITS.maxLayerNameLength)) {
          pushIssue(issues, 'INVALID_LAYER', i, 'add_line requires a valid layer string.', 'Specify a layer ID <= 64 chars.');
        }
        if (args.dashed !== undefined && typeof args.dashed !== 'boolean') {
          pushIssue(issues, 'INVALID_ARG', i, 'dashed must be boolean.', 'Set dashed to true or false.');
        }
        break;
      }

      case 'add_rect': {
        if (!isValidCoord(args.x1) || !isValidCoord(args.y1) || !isValidCoord(args.x2) || !isValidCoord(args.y2)) {
          pushIssue(issues, 'INVALID_COORD', i, 'add_rect requires finite x1, y1, x2, y2.', 'Provide valid numeric corners.');
        } else if (Math.abs(args.x2 - args.x1) <= DSL_LIMITS.minLineLength || Math.abs(args.y2 - args.y1) <= DSL_LIMITS.minLineLength) {
          pushIssue(issues, 'DEGENERATE_RECT', i, 'add_rect width and height must be > 0.', 'Use opposite corners with distinct x and y.');
        }
        if (!isNonEmptyString(args.layer, DSL_LIMITS.maxLayerNameLength)) {
          pushIssue(issues, 'INVALID_LAYER', i, 'add_rect requires a valid layer string.', 'Specify a layer ID <= 64 chars.');
        }
        break;
      }

      case 'add_polyline': {
        if (
          !Array.isArray(args.points) ||
          args.points.length < 2 ||
          args.points.length > DSL_LIMITS.maxPointsPerPolyline ||
          args.points.some((p) => !isValidPoint(p))
        ) {
          pushIssue(
            issues,
            'INVALID_POLYLINE',
            i,
            `add_polyline requires 2..${DSL_LIMITS.maxPointsPerPolyline} valid [x,y] points.`,
            'Provide a bounded array of numeric [x,y] coordinates.',
          );
        }
        if (typeof args.closed !== 'boolean') {
          pushIssue(issues, 'INVALID_ARG', i, 'closed must be boolean.', 'Set closed to true or false.');
        }
        if (!isNonEmptyString(args.layer, DSL_LIMITS.maxLayerNameLength)) {
          pushIssue(issues, 'INVALID_LAYER', i, 'add_polyline requires a valid layer string.', 'Specify a layer ID <= 64 chars.');
        }
        break;
      }

      case 'add_circle': {
        if (!isValidPoint(args.center)) {
          pushIssue(issues, 'INVALID_COORD', i, 'add_circle requires valid center [x,y].', 'Provide numeric [x,y].');
        }
        if (!isValidCoord(args.radius) || args.radius <= 0) {
          pushIssue(issues, 'INVALID_RADIUS', i, 'add_circle radius must be finite and > 0.', 'Set radius to a positive number.');
        }
        if (!isNonEmptyString(args.layer, DSL_LIMITS.maxLayerNameLength)) {
          pushIssue(issues, 'INVALID_LAYER', i, 'add_circle requires a valid layer string.', 'Specify a layer ID <= 64 chars.');
        }
        break;
      }

      case 'offset_entities': {
        if (!isValidCoord(args.distance) || args.distance <= 0) {
          pushIssue(issues, 'INVALID_DISTANCE', i, 'offset_entities distance must be > 0.', 'Use a positive numeric distance.');
        }
        if (typeof args.direction !== 'string' || !VALID_DIRECTIONS.has(args.direction)) {
          pushIssue(issues, 'INVALID_DIRECTION', i, 'direction must be outward, inward, left, or right.', 'Set direction to "outward".');
        }
        if (args.targetLayer !== undefined && !isNonEmptyString(args.targetLayer, DSL_LIMITS.maxLayerNameLength)) {
          pushIssue(issues, 'INVALID_LAYER', i, 'targetLayer must be a non-empty string <= 64 chars.', 'Specify a valid layer name.');
        }
        if (!args.selector || typeof args.selector !== 'object' || Array.isArray(args.selector)) {
          pushIssue(issues, 'INVALID_SELECTOR', i, 'selector must be an object.', 'Pass { layer } or { entityIds }.');
        } else {
          const sel = args.selector as Record<string, unknown>;
          const hasAnyFilter = sel.entityIds !== undefined || sel.layer !== undefined || sel.types !== undefined;
          if (!hasAnyFilter) {
            pushIssue(issues, 'EMPTY_SELECTOR', i, 'offset_entities selector must specify entityIds, layer, or types.', 'Target an existing layer or entity ID.');
          } else {
            const beforeIssues = issues.length;
            const matches = matchOffsetSelector(scene.entities, scene.layers, sel, i, issues);
            if (issues.length === beforeIssues && matches.length === 0) {
              pushIssue(issues, 'NO_MATCHING_ENTITIES', i, 'offset_entities selector matched 0 entities.', `Use an existing layer from: ${scene.layers.map((l) => l.id).join(', ')}.`);
            }
          }
        }
        break;
      }

      case 'transform_entities': {
        if (!Array.isArray(args.entityIds) || args.entityIds.length === 0 || args.entityIds.length > DSL_LIMITS.maxIdsPerCommand) {
          pushIssue(issues, 'INVALID_ARG', i, `transform_entities requires 1..${DSL_LIMITS.maxIdsPerCommand} entityIds.`, 'List valid entity IDs.');
        } else {
          for (const eid of args.entityIds) {
            const ent = typeof eid === 'string' ? entityMap.get(eid) : undefined;
            if (!ent) {
              pushIssue(issues, 'ENTITY_NOT_FOUND', i, `Entity ID ${JSON.stringify(eid)} does not exist.`, 'Choose an entity ID from the scene.');
              break;
            }
            if (layerById.get(ent.layerId)?.locked) {
              pushIssue(issues, 'LAYER_LOCKED', i, `Cannot transform entity "${ent.id}" on locked layer "${ent.layerId}".`, 'Unlock the layer before transforming.');
              break;
            }
          }
        }
        if (args.dx !== undefined && !isValidCoord(args.dx)) {
          pushIssue(issues, 'INVALID_COORD', i, 'dx must be finite and within bounds.', 'Provide a valid numeric dx.');
        }
        if (args.dy !== undefined && !isValidCoord(args.dy)) {
          pushIssue(issues, 'INVALID_COORD', i, 'dy must be finite and within bounds.', 'Provide a valid numeric dy.');
        }
        if (args.scale !== undefined && (!isFiniteNumber(args.scale) || args.scale <= 0 || args.scale > DSL_LIMITS.maxScale)) {
          pushIssue(issues, 'INVALID_SCALE', i, `scale must be in (0, ${DSL_LIMITS.maxScale}].`, 'Provide a positive scale factor.');
        }
        break;
      }

      case 'set_layer_state': {
        if (!Array.isArray(args.layers) || args.layers.length === 0 || args.layers.length > DSL_LIMITS.maxIdsPerCommand) {
          pushIssue(issues, 'INVALID_ARG', i, `set_layer_state requires 1..${DSL_LIMITS.maxIdsPerCommand} layers.`, 'Specify existing layer IDs or names.');
        } else {
          for (const ref of args.layers) {
            if (typeof ref !== 'string' || !resolveLayer(scene.layers, ref)) {
              pushIssue(issues, 'LAYER_NOT_FOUND', i, `Layer ${JSON.stringify(ref)} does not exist.`, `Use an existing layer: ${scene.layers.map((l) => l.id).join(', ')}.`);
              break;
            }
          }
        }
        if (args.visible !== undefined && typeof args.visible !== 'boolean') {
          pushIssue(issues, 'INVALID_ARG', i, 'visible must be boolean.', 'Set visible to true or false.');
        }
        if (args.locked !== undefined && typeof args.locked !== 'boolean') {
          pushIssue(issues, 'INVALID_ARG', i, 'locked must be boolean.', 'Set locked to true or false.');
        }
        if (args.colorLight !== undefined && (typeof args.colorLight !== 'string' || !HEX_COLOR_RE.test(args.colorLight))) {
          pushIssue(issues, 'INVALID_ARG', i, 'colorLight must be #RRGGBB.', 'Use a 6-digit hex color.');
        }
        if (args.colorDark !== undefined && (typeof args.colorDark !== 'string' || !HEX_COLOR_RE.test(args.colorDark))) {
          pushIssue(issues, 'INVALID_ARG', i, 'colorDark must be #RRGGBB.', 'Use a 6-digit hex color.');
        }
        break;
      }

      case 'delete_entities': {
        if (!Array.isArray(args.entityIds) || args.entityIds.length === 0 || args.entityIds.length > DSL_LIMITS.maxIdsPerCommand) {
          pushIssue(issues, 'INVALID_ARG', i, `delete_entities requires 1..${DSL_LIMITS.maxIdsPerCommand} entityIds.`, 'List valid entity IDs.');
        } else {
          for (const eid of args.entityIds) {
            const ent = typeof eid === 'string' ? entityMap.get(eid) : undefined;
            if (!ent) {
              pushIssue(issues, 'ENTITY_NOT_FOUND', i, `Entity ID ${JSON.stringify(eid)} does not exist.`, 'Choose an entity ID from the scene.');
              break;
            }
            if (layerById.get(ent.layerId)?.locked) {
              pushIssue(issues, 'LAYER_LOCKED', i, `Cannot delete entity "${ent.id}" on locked layer "${ent.layerId}".`, 'Unlock the layer before deleting.');
              break;
            }
          }
        }
        break;
      }

      case 'add_review_pin': {
        if (!isValidCoord(args.x) || !isValidCoord(args.y)) {
          pushIssue(issues, 'INVALID_COORD', i, 'add_review_pin requires valid x and y.', 'Provide numeric x and y coordinates.');
        }
        if (!isNonEmptyString(args.text)) {
          pushIssue(issues, 'INVALID_TEXT', i, 'add_review_pin requires non-empty text.', 'Provide comment text <= 200 chars.');
        }
        if (typeof args.priority !== 'string' || !VALID_PRIORITIES.has(args.priority)) {
          pushIssue(issues, 'INVALID_PRIORITY', i, 'priority must be high, medium, or info.', 'Set priority to high, medium, or info.');
        }
        if (args.author !== undefined && !isNonEmptyString(args.author, 64)) {
          pushIssue(issues, 'INVALID_ARG', i, 'author must be a non-empty string <= 64 chars.', 'Provide a concise author label.');
        }
        break;
      }

      case 'update_pin_status':
      case 'delete_pins': {
        if (!Array.isArray(args.pinNumbers) || args.pinNumbers.length === 0 || args.pinNumbers.length > DSL_LIMITS.maxIdsPerCommand) {
          pushIssue(issues, 'INVALID_ARG', i, `${tool} requires 1..${DSL_LIMITS.maxIdsPerCommand} pinNumbers.`, 'Pass existing pin integers.');
        } else {
          for (const pn of args.pinNumbers) {
            if (typeof pn !== 'number' || !Number.isInteger(pn) || !pinNumbers.has(pn)) {
              pushIssue(issues, 'PIN_NOT_FOUND', i, `Pin #${JSON.stringify(pn)} does not exist.`, `Existing pins: ${Array.from(pinNumbers).join(', ') || 'none'}.`);
              break;
            }
          }
        }
        if (tool === 'update_pin_status' && typeof args.resolved !== 'boolean') {
          pushIssue(issues, 'INVALID_ARG', i, 'resolved must be boolean.', 'Set resolved to true or false.');
        }
        break;
      }

      case 'summarize_pins': {
        if (args.onlyOpen !== undefined && typeof args.onlyOpen !== 'boolean') {
          pushIssue(issues, 'INVALID_ARG', i, 'onlyOpen must be boolean.', 'Set onlyOpen to true or false.');
        }
        if (args.groupByPriority !== undefined && typeof args.groupByPriority !== 'boolean') {
          pushIssue(issues, 'INVALID_ARG', i, 'groupByPriority must be boolean.', 'Set groupByPriority to true or false.');
        }
        break;
      }

      case 'prepare_export': {
        if (typeof args.format !== 'string' || !VALID_FORMATS.has(args.format)) {
          pushIssue(issues, 'INVALID_FORMAT', i, 'format must be pdf, svg, or dxf.', 'Choose "pdf", "svg", or "dxf".');
        }
        if (typeof args.includePins !== 'boolean') {
          pushIssue(issues, 'INVALID_ARG', i, 'includePins must be boolean.', 'Set includePins to true or false.');
        }
        if (args.hideLayers !== undefined) {
          if (!Array.isArray(args.hideLayers) || args.hideLayers.length > DSL_LIMITS.maxIdsPerCommand || args.hideLayers.some((l) => typeof l !== 'string' || !l.trim())) {
            pushIssue(issues, 'INVALID_ARG', i, 'hideLayers must be a string[] of valid layer names.', 'Pass existing layer IDs/names.');
          }
        }
        break;
      }
    }
  }

  if (issues.length === 0) {
    return { valid: true, issues: [], batch: obj as unknown as LinoCommandBatch };
  }
  return { valid: false, issues };
}
