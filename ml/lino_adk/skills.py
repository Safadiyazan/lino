"""Declarative Skill & SkillRegistry wrapping lino_ml PACKS and deterministic engine."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any

from lino_ml.engine import execute_command_batch
from lino_ml.schema import PACKS

_TOOL_DESCRIPTIONS: dict[str, str] = {
    "add_line": "Add a 2D line segment between p1 and p2 on a layer.",
    "add_polyline": "Add an open or closed 2D polyline from vertex coordinates.",
    "add_rect": "Add a closed rectangle from corners (x1, y1) and (x2, y2).",
    "add_circle": "Add a circle from center [x, y] and positive radius.",
    "offset_entities": "Create parallel offset copies of selected geometry.",
    "transform_entities": "Translate, rotate, or scale selected entities.",
    "delete_entities": "Delete entity IDs on unlocked layers (destructive).",
    "set_layer_state": "Set visibility or lock state for layer IDs.",
    "select_entities": "Select entities by layer or explicit ID list.",
    "add_review_pin": "Place a numbered review comment pin at (x, y).",
    "resolve_pin": "Mark numbered review pins resolved or open.",
    "delete_pins": "Delete numbered review pins (destructive).",
    "summarize_pins": "Summarize attached review pins by priority.",
    "prepare_export": "Prepare local SVG or PDF review export.",
}


class Skill(ABC):
    """Base contract for a Lino ADK skill pack."""

    @property
    @abstractmethod
    def name(self) -> str:
        ...

    @property
    @abstractmethod
    def status(self) -> str:
        ...

    @property
    @abstractmethod
    def description(self) -> str:
        ...

    @abstractmethod
    def get_tools(self) -> list[dict[str, Any]]:
        ...

    @abstractmethod
    def execute(self, scene: dict[str, Any], pins: list[dict[str, Any]], batch: dict[str, Any]) -> dict[str, Any]:
        ...


class PackSkill(Skill):
    """Wraps a canonical pack entry from schema/lino-dsl.v1.json."""

    def __init__(self, pack_id: str, spec: dict[str, Any]) -> None:
        self._name = pack_id
        self._status = spec["status"]
        self._description = spec["description"]
        self._tool_names: list[str] = list(spec["tools"].keys())

    @property
    def name(self) -> str:
        return self._name

    @property
    def status(self) -> str:
        return self._status

    @property
    def description(self) -> str:
        return self._description

    @property
    def tool_names(self) -> list[str]:
        return list(self._tool_names)

    def get_tools(self) -> list[dict[str, Any]]:
        if self._status != "active":
            return []
        return [
            {
                "type": "function",
                "function": {
                    "name": tool_name,
                    "description": _TOOL_DESCRIPTIONS.get(tool_name, f"Execute {tool_name}."),
                    "parameters": {
                        "type": "object",
                        "properties": {"layer": {"type": "string", "description": "Optional target layer ID."}},
                        "required": [],
                    },
                },
            }
            for tool_name in self._tool_names
        ]

    def execute(self, scene: dict[str, Any], pins: list[dict[str, Any]], batch: dict[str, Any]) -> dict[str, Any]:
        if self._status != "active":
            return {"ok": False, "summary": f"Skill pack {self._name!r} is stubbed (Phase 2).", "scene": scene, "pins": pins}
        return execute_command_batch(scene, pins, batch)


class SkillRegistry:
    """Indexes skills and exposes active tool schemas for OpenAI/Qwen portability."""

    def __init__(self) -> None:
        self._skills: dict[str, PackSkill] = {}
        self._tool_to_skill: dict[str, str] = {}
        for pack_id, spec in PACKS.items():
            skill = PackSkill(pack_id, spec)
            self.register(skill)

    def register(self, skill: PackSkill) -> None:
        self._skills[skill.name] = skill
        for tool_name in skill.tool_names:
            self._tool_to_skill[tool_name] = skill.name

    def get(self, name: str) -> PackSkill | None:
        return self._skills.get(name)

    def list_skills(self) -> list[PackSkill]:
        return list(self._skills.values())

    def is_active(self, name: str) -> bool:
        skill = self._skills.get(name)
        return bool(skill and skill.status == "active")

    def resolve_tool_pack(self, tool_name: str) -> str | None:
        return self._tool_to_skill.get(tool_name)

    def get_openai_tools(self, pack_id: str | None = None) -> list[dict[str, Any]]:
        if pack_id is not None:
            skill = self._skills.get(pack_id)
            return skill.get_tools() if skill else []
        out: list[dict[str, Any]] = []
        for skill in self._skills.values():
            out.extend(skill.get_tools())
        return out
