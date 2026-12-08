"""Parser for official Anthropic Claude exports (conversations.json)."""

import json
from pathlib import Path
from typing import Any

from app.models.schemas import RoleType, UnifiedConversation, UnifiedMessage
from app.parsers.base import BaseParser, normalize_timestamp


class ClaudeParser(BaseParser):
    """Parse Anthropic Claude conversations.json exports."""

    source = "claude"

    def parse_path(self, path: Path) -> list[UnifiedConversation]:
        """Parse a Claude JSON export file or directory."""
        files = [path] if path.is_file() else sorted(path.rglob("*.json"))
        results: list[UnifiedConversation] = []
        for file_path in files:
            try:
                raw = json.loads(file_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue

            items = raw if isinstance(raw, list) else [raw]
            for item in items:
                if not isinstance(item, dict) or "chat_messages" not in item:
                    continue
                conv = self._parse_item(item, file_path)
                if conv is not None:
                    results.append(conv)
        return results

    def _parse_item(self, item: dict[str, Any], raw_path: Path) -> UnifiedConversation | None:
        raw_messages = item.get("chat_messages")
        if not isinstance(raw_messages, list):
            return None

        messages: list[UnifiedMessage] = []
        for msg in raw_messages:
            if not isinstance(msg, dict):
                continue
            sender = str(msg.get("sender") or msg.get("role") or "").lower()
            if sender in ("human", "user"):
                role: RoleType = "user"
            elif sender == "assistant":
                role = "assistant"
            else:
                continue

            text = self._extract_text(msg)
            if not text:
                continue

            msg_ts = normalize_timestamp(msg.get("created_at")) if msg.get("created_at") else None
            messages.append(UnifiedMessage(role=role, content=text, created_at=msg_ts))

        external_id = item.get("uuid") or item.get("id")
        return self.finalize_conversation(
            external_id=str(external_id) if external_id else None,
            title=str(item.get("name") or item.get("title") or ""),
            messages=messages,
            created_at=normalize_timestamp(item.get("created_at")),
            updated_at=normalize_timestamp(item.get("updated_at")) if item.get("updated_at") else None,
            source_model=item.get("model") if isinstance(item.get("model"), str) else None,
            raw_path=raw_path,
        )

    @staticmethod
    def _extract_text(msg: dict[str, Any]) -> str:
        """Extract visible text from Claude's content blocks or legacy text field."""
        content = msg.get("content")
        if isinstance(content, list):
            chunks: list[str] = []
            for block in content:
                if isinstance(block, str) and block.strip():
                    chunks.append(block.strip())
                elif isinstance(block, dict):
                    btype = block.get("type", "text")
                    if btype == "text" and isinstance(block.get("text"), str):
                        if block["text"].strip():
                            chunks.append(block["text"].strip())
            if chunks:
                return "\n\n".join(chunks)

        if isinstance(msg.get("text"), str):
            return msg["text"].strip()
        if isinstance(content, str):
            return content.strip()
        return ""
