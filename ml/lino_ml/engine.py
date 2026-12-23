"""Deterministic 2D CAD engine in Python stdlib mirroring `src/engine/cadEngine.ts`."""

from __future__ import annotations

import copy
import math
from typing import Any

from .schema import resolve_layer, validate_command_batch


def _r2(val: float) -> float:
    return round(float(val), 2)


def _polyline_length(points: list[dict[str, float]], closed: bool = False) -> float:
    total = 0.0
    for i in range(len(points) - 1):
        total += math.hypot(points[i + 1]["x"] - points[i]["x"], points[i + 1]["y"] - points[i]["y"])
    if closed and len(points) > 2:
        total += math.hypot(points[0]["x"] - points[-1]["x"], points[0]["y"] - points[-1]["y"])
    return total


def _polygon_area(points: list[dict[str, float]]) -> float:
    s = 0.0
    n = len(points)
    for i in range(n):
        a, b = points[i], points[(i + 1) % n]
        s += a["x"] * b["y"] - b["x"] * a["y"]
    return abs(s) / 2.0


def _centroid(points: list[dict[str, float]]) -> tuple[float, float]:
    if not points:
        return 0.0, 0.0
    return sum(p["x"] for p in points) / len(points), sum(p["y"] for p in points) / len(points)


def compute_polyline_offset(
    points: list[dict[str, float]],
    closed: bool,
    distance: float,
    direction: str,
) -> list[dict[str, float]]:
    if len(points) < 2:
        return [dict(p) for p in points]

    sign = 1.0
    if direction == "right":
        sign = -1.0
    elif direction in ("outward", "inward"):
        if closed and len(points) >= 3:
            signed_area = 0.0
            n = len(points)
            for i in range(n):
                a, b = points[i], points[(i + 1) % n]
                signed_area += a["x"] * b["y"] - b["x"] * a["y"]
            sign = 1.0 if signed_area >= 0 else -1.0
        else:
            cx, cy = _centroid(points)
            dx = points[1]["x"] - points[0]["x"]
            dy = points[1]["y"] - points[0]["y"]
            length = math.hypot(dx, dy) or 1.0
            nx, ny = -dy / length, dx / length
            sign = 1.0 if (nx * cx + ny * cy) >= 0 else -1.0
        if direction == "inward":
            sign = -sign

    d = distance * sign
    n = len(points)
    seg_count = n if closed else n - 1
    normals: list[tuple[float, float]] = []
    for i in range(seg_count):
        a, b = points[i], points[(i + 1) % n]
        dx, dy = b["x"] - a["x"], b["y"] - a["y"]
        length = math.hypot(dx, dy)
        normals.append((0.0, 0.0) if length < 1e-9 else (-dy / length, dx / length))

    miter_limit = 3.0
    out: list[dict[str, float]] = []
    for i, p in enumerate(points):
        if not closed and i == 0:
            out.append({"x": _r2(p["x"] + normals[0][0] * d), "y": _r2(p["y"] + normals[0][1] * d)})
            continue
        if not closed and i == n - 1:
            last = normals[seg_count - 1]
            out.append({"x": _r2(p["x"] + last[0] * d), "y": _r2(p["y"] + last[1] * d)})
            continue
        np_ = normals[(i - 1 + seg_count) % seg_count]
        nc = normals[i % seg_count]
        bx, by = np_[0] + nc[0], np_[1] + nc[1]
        blen = math.hypot(bx, by)
        if blen < 1e-6:
            out.append({"x": _r2(p["x"] + nc[0] * d), "y": _r2(p["y"] + nc[1] * d)})
            continue
        bx, by = bx / blen, by / blen
        cos_half = bx * nc[0] + by * nc[1]
        scale = min(miter_limit, 1.0 / cos_half) if cos_half > 1e-3 else miter_limit
        out.append({"x": _r2(p["x"] + bx * d * scale), "y": _r2(p["y"] + by * d * scale)})
    return out


def _ensure_layer(layers: list[dict[str, Any]], ref: str) -> str:
    found = resolve_layer(layers, ref)
    if found:
        return found["id"]
    layers.append(
        {
            "id": ref,
            "name": ref,
            "colorLight": "#1A73E8",
            "colorDark": "#3B82F6",
            "visible": True,
        }
    )
    return ref


def _find_layer_id(layers: list[dict[str, Any]], ref: str) -> str:
    found = resolve_layer(layers, ref)
    return found["id"] if found else ref


def execute_command_batch(
    scene: dict[str, Any],
    pins: list[dict[str, Any]],
    batch: dict[str, Any],
    *,
    id_prefix: str = "gen",
    start_counter: int = 1,
) -> dict[str, Any]:
    valid, issues = validate_command_batch(batch, scene, pins)
    if not valid:
        return {
            "ok": False,
            "scene": copy.deepcopy(scene),
            "pins": copy.deepcopy(pins),
            "issues": issues,
            "created_ids": [],
            "deleted_ids": [],
            "selected_ids": [],
            "export_job": None,
            "pin_summary": None,
        }

    if batch["pack"] == "abstain":
        return {
            "ok": True,
            "scene": copy.deepcopy(scene),
            "pins": copy.deepcopy(pins),
            "issues": [],
            "created_ids": [],
            "deleted_ids": [],
            "selected_ids": [],
            "export_job": None,
            "pin_summary": None,
            "abstained": True,
        }

    next_scene = copy.deepcopy(scene)
    next_pins = copy.deepcopy(pins)
    layers = next_scene["layers"]
    entities = next_scene["entities"]
    counter = start_counter
    created_ids: list[str] = []
    deleted_ids: list[str] = []
    selected_ids: list[str] = []
    export_job = None
    pin_summary = None

    def next_id() -> tuple[str, str]:
        nonlocal counter
        eid = f"{id_prefix}-{counter}"
        handle = f"0x{0x900 + counter:X}"
        counter += 1
        return eid, handle

    for cmd in batch["commands"]:
        tool = cmd["tool"]
        args = cmd["args"]

        if tool == "select_entities":
            lids = {_find_layer_id(layers, r) for r in args["layers"]} if args.get("layers") else None
            types = set(args["types"]) if args.get("types") else None
            needle = args.get("textContains", "").lower() or None
            selected_ids = []
            for ent in entities:
                if lids is not None and ent["layerId"] not in lids:
                    continue
                if types is not None and ent["type"] not in types:
                    continue
                if needle and needle not in str(ent.get("text", "")).lower():
                    continue
                if "minLength" in args or "maxLength" in args:
                    length = _polyline_length(ent.get("points") or [], bool(ent.get("closed")))
                    if "minLength" in args and length < args["minLength"]:
                        continue
                    if "maxLength" in args and length > args["maxLength"]:
                        continue
                selected_ids.append(ent["id"])

        elif tool == "add_line":
            lid = _ensure_layer(layers, args["layer"])
            eid, handle = next_id()
            p1 = {"x": _r2(args["p1"][0]), "y": _r2(args["p1"][1])}
            p2 = {"x": _r2(args["p2"][0]), "y": _r2(args["p2"][1])}
            length = math.hypot(p2["x"] - p1["x"], p2["y"] - p1["y"])
            entities.append(
                {
                    "id": eid,
                    "handle": handle,
                    "type": "LINE",
                    "layerId": lid,
                    "points": [p1, p2],
                    "dashed": bool(args.get("dashed", False)),
                    "strokeWidth": 1.8,
                    "lengthLabel": f"{length:.1f} m",
                }
            )
            created_ids.append(eid)

        elif tool == "add_rect":
            lid = _ensure_layer(layers, args["layer"])
            eid, handle = next_id()
            x1, y1, x2, y2 = _r2(args["x1"]), _r2(args["y1"]), _r2(args["x2"]), _r2(args["y2"])
            w, h = abs(x2 - x1), abs(y2 - y1)
            entities.append(
                {
                    "id": eid,
                    "handle": handle,
                    "type": "LWPOLYLINE",
                    "layerId": lid,
                    "closed": True,
                    "points": [
                        {"x": x1, "y": y1},
                        {"x": x2, "y": y1},
                        {"x": x2, "y": y2},
                        {"x": x1, "y": y2},
                    ],
                    "strokeWidth": 1.6,
                    "lengthLabel": f"{2 * (w + h):.1f} m",
                    "areaLabel": f"{w * h:.1f} m²",
                }
            )
            created_ids.append(eid)

        elif tool == "add_polyline":
            lid = _ensure_layer(layers, args["layer"])
            eid, handle = next_id()
            pts = [{"x": _r2(p[0]), "y": _r2(p[1])} for p in args["points"]]
            closed = bool(args["closed"])
            ent: dict[str, Any] = {
                "id": eid,
                "handle": handle,
                "type": "LWPOLYLINE",
                "layerId": lid,
                "points": pts,
                "closed": closed,
                "strokeWidth": 1.6,
                "lengthLabel": f"{_polyline_length(pts, closed):.1f} m",
            }
            if closed and len(pts) >= 3:
                ent["areaLabel"] = f"{_polygon_area(pts):.1f} m²"
            entities.append(ent)
            created_ids.append(eid)

        elif tool == "add_circle":
            lid = _ensure_layer(layers, args["layer"])
            eid, handle = next_id()
            r = _r2(args["radius"])
            entities.append(
                {
                    "id": eid,
                    "handle": handle,
                    "type": "CIRCLE",
                    "layerId": lid,
                    "center": {"x": _r2(args["center"][0]), "y": _r2(args["center"][1])},
                    "radius": r,
                    "strokeWidth": 1.4,
                    "lengthLabel": f"r = {r:.2f} m",
                    "areaLabel": f"{math.pi * r * r:.1f} m²",
                }
            )
            created_ids.append(eid)

        elif tool == "offset_entities":
            sel = args["selector"]
            id_filter = set(sel["entityIds"]) if sel.get("entityIds") else None
            layer_filter = _find_layer_id(layers, sel["layer"]) if sel.get("layer") else None
            type_filter = set(sel["types"]) if sel.get("types") else None
            targets = [
                e
                for e in list(entities)
                if (id_filter is None or e["id"] in id_filter)
                and (layer_filter is None or e["layerId"] == layer_filter)
                and (type_filter is None or e["type"] in type_filter)
            ]
            for ent in targets:
                lid = _ensure_layer(layers, args.get("targetLayer") or ent["layerId"])
                eid, handle = next_id()
                if ent["type"] in ("LINE", "LWPOLYLINE") and ent.get("points"):
                    pts = compute_polyline_offset(ent["points"], bool(ent.get("closed")), float(args["distance"]), args["direction"])
                    new_ent: dict[str, Any] = {
                        "id": eid,
                        "handle": handle,
                        "type": ent["type"],
                        "layerId": lid,
                        "points": pts,
                        "closed": bool(ent.get("closed")),
                        "dashed": bool(ent.get("dashed", False)),
                        "strokeWidth": ent.get("strokeWidth", 1.8),
                        "lengthLabel": f"{_polyline_length(pts, bool(ent.get('closed'))):.1f} m",
                    }
                    if new_ent["closed"] and len(pts) >= 3:
                        new_ent["areaLabel"] = f"{_polygon_area(pts):.1f} m²"
                    entities.append(new_ent)
                    created_ids.append(eid)
                elif ent["type"] == "CIRCLE" and ent.get("center"):
                    delta = -float(args["distance"]) if args["direction"] in ("inward", "right") else float(args["distance"])
                    nr = max(0.1, _r2(float(ent["radius"]) + delta))
                    entities.append(
                        {
                            "id": eid,
                            "handle": handle,
                            "type": "CIRCLE",
                            "layerId": lid,
                            "center": dict(ent["center"]),
                            "radius": nr,
                            "strokeWidth": ent.get("strokeWidth", 1.4),
                            "lengthLabel": f"r = {nr:.2f} m",
                            "areaLabel": f"{math.pi * nr * nr:.1f} m²",
                        }
                    )
                    created_ids.append(eid)

        elif tool == "transform_entities":
            tset = set(args["entityIds"])
            dx, dy, scale = float(args.get("dx", 0.0)), float(args.get("dy", 0.0)), float(args.get("scale", 1.0))
            for ent in entities:
                if ent["id"] not in tset:
                    continue
                if ent.get("points"):
                    cx, cy = _centroid(ent["points"])
                    ent["points"] = [
                        {"x": _r2(cx + (p["x"] - cx) * scale + dx), "y": _r2(cy + (p["y"] - cy) * scale + dy)}
                        for p in ent["points"]
                    ]
                    ent["lengthLabel"] = f"{_polyline_length(ent['points'], bool(ent.get('closed'))):.1f} m"
                    if ent.get("closed") and len(ent["points"]) >= 3:
                        ent["areaLabel"] = f"{_polygon_area(ent['points']):.1f} m²"
                if ent.get("center"):
                    ent["center"] = {"x": _r2(ent["center"]["x"] + dx), "y": _r2(ent["center"]["y"] + dy)}
                    if "radius" in ent:
                        ent["radius"] = _r2(float(ent["radius"]) * scale)
                        r_val = float(ent["radius"])
                        ent["lengthLabel"] = f"r = {r_val:.2f} m"
                        ent["areaLabel"] = f"{math.pi * r_val * r_val:.1f} m²"

        elif tool == "set_layer_state":
            rids = {_find_layer_id(layers, r) for r in args["layers"]}
            for l in layers:
                if l["id"] not in rids:
                    continue
                if "visible" in args:
                    l["visible"] = bool(args["visible"])
                if "locked" in args:
                    l["locked"] = bool(args["locked"])
                if "colorLight" in args:
                    l["colorLight"] = args["colorLight"]
                if "colorDark" in args:
                    l["colorDark"] = args["colorDark"]

        elif tool == "delete_entities":
            dset = set(args["entityIds"])
            next_scene["entities"] = [e for e in entities if e["id"] not in dset]
            entities = next_scene["entities"]
            deleted_ids.extend(args["entityIds"])

        elif tool == "add_review_pin":
            num = (max(int(p["number"]) for p in next_pins) + 1) if next_pins else 1
            pid = f"{id_prefix}-pin-{num}"
            next_pins.append(
                {
                    "id": pid,
                    "number": num,
                    "x": _r2(args["x"]),
                    "y": _r2(args["y"]),
                    "author": args.get("author", "Reviewer"),
                    "text": str(args["text"]).strip(),
                    "priority": args["priority"],
                    "resolved": False,
                    "createdAt": "00:00",
                }
            )
            created_ids.append(pid)

        elif tool == "update_pin_status":
            tnums = set(args["pinNumbers"])
            for p in next_pins:
                if int(p["number"]) in tnums:
                    p["resolved"] = bool(args["resolved"])

        elif tool == "delete_pins":
            dnums = set(args["pinNumbers"])
            next_pins = [p for p in next_pins if int(p["number"]) not in dnums]
            deleted_ids.extend(f"pin-{n}" for n in args["pinNumbers"])

        elif tool == "summarize_pins":
            pool = [p for p in next_pins if not p.get("resolved")] if args.get("onlyOpen") else next_pins
            by_prio = {"high": 0, "medium": 0, "info": 0}
            for p in pool:
                by_prio[p["priority"]] = by_prio.get(p["priority"], 0) + 1
            pin_summary = {
                "total": len(next_pins),
                "open": sum(1 for p in next_pins if not p.get("resolved")),
                "byPriority": by_prio,
            }

        elif tool == "prepare_export":
            export_job = {
                "format": args["format"],
                "includePins": bool(args["includePins"]),
                "hideLayers": sorted(_find_layer_id(layers, r) for r in args.get("hideLayers", [])),
            }

    return {
        "ok": True,
        "scene": next_scene,
        "pins": next_pins,
        "issues": [],
        "created_ids": created_ids,
        "deleted_ids": deleted_ids,
        "selected_ids": selected_ids,
        "export_job": export_job,
        "pin_summary": pin_summary,
    }


def canonicalize_execution_result(res: dict[str, Any]) -> dict[str, Any]:
    """Produce a deterministic, order-normalized post-state signature for execution-verified evals."""
    if not res.get("ok"):
        return {"ok": False}

    if res.get("abstained"):
        return {"ok": True, "abstained": True}

    def ent_sig(e: dict[str, Any]) -> tuple[Any, ...]:
        pts = tuple((round(p["x"], 1), round(p["y"], 1)) for p in (e.get("points") or []))
        ctr = (round(e["center"]["x"], 1), round(e["center"]["y"], 1)) if e.get("center") else None
        rad = round(float(e["radius"]), 1) if e.get("radius") is not None else None
        return (e["type"], e["layerId"], bool(e.get("closed", False)), pts, ctr, rad)

    return {
        "ok": True,
        "abstained": False,
        "layers": sorted((l["id"], bool(l["visible"]), bool(l.get("locked", False))) for l in res["scene"]["layers"]),
        "entities": sorted(ent_sig(e) for e in res["scene"]["entities"]),
        "pins": sorted(
            (int(p["number"]), round(float(p["x"]), 1), round(float(p["y"]), 1), p["priority"], bool(p["resolved"]), p["text"])
            for p in res["pins"]
        ),
        "selected_ids": sorted(res.get("selected_ids") or []),
        "export_job": res.get("export_job"),
        "pin_summary": res.get("pin_summary"),
    }
