"""Parser for official OpenAI ChatGPT exports (conversations.json)."""

import json
from pathlib import Path
from typing import Any

from app.models.schemas import RoleType, UnifiedConversation, UnifiedMessage
from app.parsers.base import BaseParser, normalize_timestamp


class ChatGPTParser(BaseParser):
    """Parse ChatGPT conversations.json exports by walking the active mapping branch."""

    source = "chatgpt"

    def parse_path(self, path: Path) -> list[UnifiedConversation]:
        """Parse a ChatGPT JSON file or directory containing conversations.json."""
        files = [path] if path.is_file() else sorted(path.rglob("*.json"))
        results: list[UnifiedConversation] = []
        for file_path in files:
            try:
                raw = json.loads(file_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue

            items = raw if isinstance(raw, list) else [raw]
            for item in items:
                if not isinstance(item, dict) or "mapping" not in item:
                    continue
                conv = self._parse_item(item, file_path)
                if conv is not None:
                    results.append(conv)
        return results

    def _parse_item(self, item: dict[str, Any], raw_path: Path) -> UnifiedConversation | None:
        mapping = item.get("mapping")
        if not isinstance(mapping, dict) or not mapping:
            return None

        ordered_nodes = self._extract_active_branch(mapping, item.get("current_node"))
        messages: list[UnifiedMessage] = []
        detected_model: str | None = item.get("default_model_slug")

        for node in ordered_nodes:
            msg = node.get("message")
            if not isinstance(msg, dict):
                continue
            author = msg.get("author") or {}
            raw_role = str(author.get("role") or "").lower()
            if raw_role not in ("user", "assistant"):
                continue

            metadata = msg.get("metadata") or {}
            if isinstance(metadata, dict):
                if metadata.get("is_visually_hidden_from_conversation"):
                    continue
                if not detected_model and isinstance(metadata.get("model_slug"), str):
                    detected_model = metadata["model_slug"]

            text = self._extract_message_text(msg.get("content"))
            if not text:
                continue

            role: RoleType = "user" if raw_role == "user" else "assistant"
            msg_ts = normalize_timestamp(msg.get("create_time")) if msg.get("create_time") else None
            messages.append(UnifiedMessage(role=role, content=text, created_at=msg_ts))

        external_id = item.get("conversation_id") or item.get("id")
        return self.finalize_conversation(
            external_id=str(external_id) if external_id else None,
            title=str(item.get("title") or ""),
            messages=messages,
            created_at=normalize_timestamp(item.get("create_time")),
            updated_at=normalize_timestamp(item.get("update_time")) if item.get("update_time") else None,
            source_model=detected_model,
            raw_path=raw_path,
        )

    @staticmethod
    def _extract_active_branch(mapping: dict[str, Any], current_node: Any) -> list[dict[str, Any]]:
        """Walk parent pointers from current_node to root; fallback to create_time ordering."""
        if isinstance(current_node, str) and current_node in mapping:
            chain: list[dict[str, Any]] = []
            visited: set[str] = set()
            cursor: str | None = current_node
            while cursor and cursor in mapping and cursor not in visited:
                visited.add(cursor)
                node = mapping[cursor]
                if isinstance(node, dict):
                    chain.append(node)
                    parent = node.get("parent")
                    cursor = parent if isinstance(parent, str) else None
                else:
                    break
            chain.reverse()
            return chain

        nodes = [n for n in mapping.values() if isinstance(n, dict)]
        nodes.sort(key=lambda n: float(((n.get("message") or {}).get("create_time") or 0)))
        return nodes

    @staticmethod
    def _extract_message_text(content: Any) -> str:
        """Flatten ChatGPT message content dict into clean text."""
        if isinstance(content, str):
            return content.strip()
        if not isinstance(content, dict):
            return ""

        content_type = content.get("content_type")
        if content_type == "code" and isinstance(content.get("text"), str):
            return f"```\n{content['text'].strip()}\n```"

        parts = content.get("parts")
        if isinstance(parts, list):
            chunks: list[str] = []
            for part in parts:
                if isinstance(part, str):
                    if part.strip():
                        chunks.append(part.strip())
                elif isinstance(part, dict) and isinstance(part.get("text"), str):
                    if part["text"].strip():
                        chunks.append(part["text"].strip())
            return "\n\n".join(chunks)

        if isinstance(content.get("text"), str):
            return content["text"].strip()
        return ""
