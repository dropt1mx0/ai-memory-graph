"""Parser for Gemini exports (Google Takeout MyActivity JSON and structured Gemini JSON)."""

import html
import json
import re
from pathlib import Path
from typing import Any

from app.models.schemas import RoleType, UnifiedConversation, UnifiedMessage
from app.parsers.base import BaseParser, normalize_timestamp

BR_RE = re.compile(r"<br\s*/?>|</p>|</div>|</li>", re.IGNORECASE)
PRE_CODE_RE = re.compile(r"<pre[^>]*>\s*<code[^>]*>(.*?)</code>\s*</pre>", re.DOTALL | re.IGNORECASE)
HTML_TAG_RE = re.compile(r"<[^>]+>")


def _html_to_markdown(raw_html: str) -> str:
    """Convert Takeout HTML snippets to clean plain text / markdown."""
    text = PRE_CODE_RE.sub(lambda m: f"\n```\n{html.unescape(m.group(1)).strip()}\n```\n", raw_html)
    text = BR_RE.sub("\n", text)
    text = HTML_TAG_RE.sub("", text)
    text = html.unescape(text)
    lines = [line.rstrip() for line in text.splitlines()]
    return "\n".join(lines).strip()


class GeminiParser(BaseParser):
    """Parse Google Takeout Gemini Apps Activity JSON and structured Gemini conversation JSON."""

    source = "gemini"

    def parse_path(self, path: Path) -> list[UnifiedConversation]:
        """Parse a Gemini JSON export file or directory."""
        files = [path] if path.is_file() else sorted(path.rglob("*.json"))
        results: list[UnifiedConversation] = []
        for file_path in files:
            try:
                raw = json.loads(file_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue

            if isinstance(raw, dict) and isinstance(raw.get("conversations"), list):
                items = raw["conversations"]
            elif isinstance(raw, list):
                items = raw
            elif isinstance(raw, dict):
                items = [raw]
            else:
                continue

            for idx, item in enumerate(items):
                if not isinstance(item, dict):
                    continue
                conv = self._parse_structured(item, file_path)
                if conv is None:
                    conv = self._parse_takeout_activity(item, idx, file_path)
                if conv is not None:
                    results.append(conv)
        return results

    def _parse_structured(self, item: dict[str, Any], raw_path: Path) -> UnifiedConversation | None:
        """Parse structured Gemini conversations ({messages|turns|contents})."""
        raw_turns = item.get("messages") or item.get("turns") or item.get("contents")
        if not isinstance(raw_turns, list):
            return None

        messages: list[UnifiedMessage] = []
        for turn in raw_turns:
            if not isinstance(turn, dict):
                continue
            raw_role = str(turn.get("role") or turn.get("author") or "").lower()
            if raw_role in ("user", "human"):
                role: RoleType = "user"
            elif raw_role in ("model", "assistant", "gemini"):
                role = "assistant"
            else:
                continue

            text = self._extract_turn_text(turn)
            if not text:
                continue

            ts_val = turn.get("create_time") or turn.get("created_at") or turn.get("timestamp")
            messages.append(
                UnifiedMessage(
                    role=role,
                    content=text,
                    created_at=normalize_timestamp(ts_val) if ts_val else None,
                )
            )

        if not messages:
            return None

        ext_id = item.get("id") or item.get("conversation_id")
        created_val = item.get("created_at") or item.get("create_time") or item.get("time")
        return self.finalize_conversation(
            external_id=str(ext_id) if ext_id else None,
            title=str(item.get("title") or item.get("name") or ""),
            messages=messages,
            created_at=normalize_timestamp(created_val),
            source_model=item.get("model") if isinstance(item.get("model"), str) else "gemini",
            raw_path=raw_path,
        )

    def _parse_takeout_activity(
        self, item: dict[str, Any], idx: int, raw_path: Path
    ) -> UnifiedConversation | None:
        """Parse Google Takeout MyActivity.json Gemini entries."""
        if "safeHtmlItem" not in item and "header" not in item:
            return None
        header = str(item.get("header") or "").lower()
        products = [str(p).lower() for p in (item.get("products") or [])]
        if header and "gemini" not in header and "bard" not in header and not any("gemini" in p for p in products):
            return None

        raw_title = str(item.get("title") or "").strip()
        prompt = raw_title
        for prefix in ("Prompted ", "Запрос: ", "Asked "):
            if prompt.startswith(prefix):
                prompt = prompt[len(prefix) :].strip()
                break

        messages: list[UnifiedMessage] = []
        created_at = normalize_timestamp(item.get("time"))
        if prompt:
            messages.append(UnifiedMessage(role="user", content=prompt, created_at=created_at))

        html_items = item.get("safeHtmlItem") or []
        if isinstance(html_items, list):
            reply_chunks = [
                _html_to_markdown(str(entry["html"]))
                for entry in html_items
                if isinstance(entry, dict) and entry.get("html")
            ]
            reply_text = "\n\n".join(c for c in reply_chunks if c)
            if reply_text:
                messages.append(UnifiedMessage(role="assistant", content=reply_text, created_at=created_at))

        if not messages:
            return None

        return self.finalize_conversation(
            external_id=f"takeout-{idx}-{int(created_at.timestamp())}",
            title=prompt[:80] if prompt else f"Gemini Activity #{idx}",
            messages=messages,
            created_at=created_at,
            source_model="gemini",
            raw_path=raw_path,
        )

    @staticmethod
    def _extract_turn_text(turn: dict[str, Any]) -> str:
        """Extract text from Gemini parts list or direct content/text fields."""
        parts = turn.get("parts")
        if isinstance(parts, list):
            chunks: list[str] = []
            for part in parts:
                if isinstance(part, str) and part.strip():
                    chunks.append(part.strip())
                elif isinstance(part, dict) and isinstance(part.get("text"), str) and part["text"].strip():
                    chunks.append(part["text"].strip())
            if chunks:
                return "\n\n".join(chunks)

        for key in ("text", "content"):
            val = turn.get(key)
            if isinstance(val, str) and val.strip():
                return val.strip()
        return ""
