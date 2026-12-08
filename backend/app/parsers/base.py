"""Base parser contract, content-hash deduplication, and token-budget trimming."""

import hashlib
import re
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable

from app.models.schemas import (
    CodeBlock,
    SourceType,
    UnifiedConversation,
    UnifiedMessage,
)

FENCED_CODE_RE = re.compile(r"```([a-zA-Z0-9_+-]*)\n(.*?)```", re.DOTALL)


def extract_code_blocks(text: str) -> list[CodeBlock]:
    """Extract markdown fenced code blocks from message content."""
    blocks: list[CodeBlock] = []
    for match in FENCED_CODE_RE.finditer(text):
        lang = match.group(1).strip().lower() or "text"
        code = match.group(2).strip("\n")
        if code:
            blocks.append(CodeBlock(language=lang, code=code))
    return blocks


def normalize_timestamp(value: float | int | str | None) -> datetime:
    """Convert Unix seconds/milliseconds or ISO-8601 strings to UTC datetime."""
    if value is None:
        return datetime.now(timezone.utc)
    if isinstance(value, (int, float)):
        ts = float(value)
        if ts > 1e12:
            ts /= 1000.0
        return datetime.fromtimestamp(ts, tz=timezone.utc)
    raw = str(value).strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is None:
            return dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        return datetime.now(timezone.utc)


def compute_content_hash(source: SourceType, title: str, messages: Iterable[UnifiedMessage]) -> str:
    """Build a deterministic SHA-256 hash of normalized conversation content for deduplication."""
    hasher = hashlib.sha256()
    hasher.update(source.encode("utf-8"))
    hasher.update(b"\x00")
    hasher.update(" ".join(title.split()).lower().encode("utf-8"))
    for msg in messages:
        if msg.role == "system":
            continue
        normalized = " ".join(msg.content.split())
        if not normalized:
            continue
        hasher.update(b"\x1e")
        hasher.update(msg.role.encode("utf-8"))
        hasher.update(b"\x1f")
        hasher.update(normalized.encode("utf-8"))
    return hasher.hexdigest()


def build_classification_excerpt(
    conversation: UnifiedConversation,
    head_user_messages: int = 2,
    max_chars_per_message: int = 1200,
) -> str:
    """Trim long conversations to title + first N user messages + last non-system message.

    Protects LLM token budgets when classifying multi-thousand-line coding sessions.
    """
    non_system = [m for m in conversation.messages if m.role != "system" and m.content.strip()]
    if not non_system:
        return f"Title: {conversation.title}"

    user_msgs = [m for m in non_system if m.role == "user"]
    selected: list[tuple[str, UnifiedMessage]] = []

    for idx, msg in enumerate(user_msgs[:head_user_messages], start=1):
        selected.append((f"User #{idx}", msg))

    last_msg = non_system[-1]
    if last_msg not in user_msgs[:head_user_messages]:
        selected.append((f"Last ({last_msg.role})", last_msg))

    parts = [f"Title: {conversation.title}", f"Source: {conversation.source}"]
    for label, msg in selected:
        snippet = msg.content.strip()
        if len(snippet) > max_chars_per_message:
            snippet = snippet[:max_chars_per_message].rstrip() + " ...[truncated]"
        parts.append(f"[{label}]\n{snippet}")
    return "\n\n".join(parts)


class BaseParser(ABC):
    """Abstract base class for all chat/log source adapters."""

    source: SourceType

    @abstractmethod
    def parse_path(self, path: Path) -> list[UnifiedConversation]:
        """Parse a file or directory into deduplicated UnifiedConversation records."""

    def finalize_conversation(
        self,
        *,
        external_id: str | None,
        title: str,
        messages: list[UnifiedMessage],
        created_at: datetime,
        updated_at: datetime | None = None,
        source_model: str | None = None,
        raw_path: Path | None = None,
    ) -> UnifiedConversation | None:
        """Filter empty/system-only sessions, extract code blocks, and assign deterministic ID/hash."""
        cleaned: list[UnifiedMessage] = []
        for msg in messages:
            text = msg.content.strip()
            if not text or msg.role == "system":
                continue
            blocks = msg.code_blocks or extract_code_blocks(text)
            cleaned.append(
                UnifiedMessage(
                    role=msg.role,
                    content=text,
                    code_blocks=blocks,
                    created_at=msg.created_at,
                )
            )

        if not cleaned:
            return None

        resolved_title = title.strip() or cleaned[0].content[:80].replace("\n", " ")
        content_hash = compute_content_hash(self.source, resolved_title, cleaned)
        conv_id = f"{self.source}:{external_id}" if external_id else f"{self.source}:{content_hash[:16]}"

        return UnifiedConversation(
            id=conv_id,
            external_id=external_id,
            source=self.source,
            source_model=source_model,
            title=resolved_title,
            created_at=created_at,
            updated_at=updated_at,
            messages=cleaned,
            content_hash=content_hash,
            raw_path=str(raw_path) if raw_path else None,
        )
