"""Auto-detection registry and unified ingestion runner."""

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from pydantic import BaseModel

from app.db.database import DatabaseManager
from app.models.schemas import UnifiedConversation
from app.parsers.base import BaseParser
from app.parsers.chatgpt import ChatGPTParser
from app.parsers.claude import ClaudeParser
from app.parsers.gemini import GeminiParser
from app.parsers.local_agents import CodexSessionParser, GenericAgentLogParser

SourceHint = Literal["auto", "chatgpt", "claude", "gemini", "codex", "agent"]

PARSER_MAP: dict[str, BaseParser] = {
    "chatgpt": ChatGPTParser(),
    "claude": ClaudeParser(),
    "gemini": GeminiParser(),
    "codex": CodexSessionParser(),
    "agent": GenericAgentLogParser(),
}


class ImportRunResult(BaseModel):
    """Summary metrics for an ETL ingestion run."""

    source: str
    input_path: str
    total_seen: int
    inserted: int
    skipped_duplicates: int
    skipped_empty: int


def _detect_json_source(file_path: Path) -> str | None:
    """Inspect top-level keys of a JSON file to select ChatGPT, Claude, or Gemini parser."""
    try:
        raw = json.loads(file_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None

    sample = None
    if isinstance(raw, list) and raw:
        sample = raw[0]
    elif isinstance(raw, dict):
        if isinstance(raw.get("conversations"), list):
            return "gemini"
        sample = raw

    if not isinstance(sample, dict):
        return None
    if "mapping" in sample:
        return "chatgpt"
    if "chat_messages" in sample:
        return "claude"
    if any(k in sample for k in ("safeHtmlItem", "turns", "contents", "messages", "header")):
        return "gemini"
    return None


def _detect_jsonl_source(file_path: Path) -> str:
    """Inspect initial lines of a JSONL file to distinguish Codex sessions from generic agent logs."""
    try:
        with file_path.open("r", encoding="utf-8") as fh:
            for _ in range(5):
                line = fh.readline()
                if not line:
                    break
                line = line.strip()
                if not line:
                    continue
                obj = json.loads(line)
                if isinstance(obj, dict) and obj.get("type") in (
                    "session_meta",
                    "turn_context",
                    "response_item",
                ):
                    return "codex"
    except (OSError, json.JSONDecodeError):
        pass
    return "agent"


def detect_and_parse(path: Path, source: SourceHint = "auto") -> list[UnifiedConversation]:
    """Automatically detect format (or use explicit source) and parse into UnifiedConversation list."""
    if not path.exists():
        return []

    if source != "auto":
        parser = PARSER_MAP[source]
        return parser.parse_path(path)

    if path.is_file():
        suffix = path.suffix.lower()
        if suffix == ".json":
            detected = _detect_json_source(path)
            if detected:
                return PARSER_MAP[detected].parse_path(path)
            return []
        if suffix == ".jsonl":
            detected = _detect_jsonl_source(path)
            return PARSER_MAP[detected].parse_path(path)
        if suffix == ".md":
            return PARSER_MAP["agent"].parse_path(path)
        return []

    conversations: list[UnifiedConversation] = []
    for file_path in sorted(path.rglob("*")):
        if not file_path.is_file():
            continue
        if any(part in file_path.parts for part in ("chunks", ".git", "node_modules", ".venv")):
            continue
        if file_path.name == "transcript_full.jsonl":
            continue
        if file_path.suffix.lower() in (".json", ".jsonl", ".md"):
            conversations.extend(detect_and_parse(file_path, source="auto"))
    return conversations


def ingest_path(
    db: DatabaseManager,
    path: Path,
    source: SourceHint = "auto",
) -> ImportRunResult:
    """Parse a path, upsert conversations into SQLite with dedup, and record an import_runs entry."""
    started_at = datetime.now(timezone.utc).isoformat()
    conversations = detect_and_parse(path, source=source)

    inserted = 0
    skipped_duplicates = 0
    skipped_empty = 0
    for conv in conversations:
        if not conv.messages:
            skipped_empty += 1
            continue
        if db.upsert_conversation(conv):
            inserted += 1
        else:
            skipped_duplicates += 1

    finished_at = datetime.now(timezone.utc).isoformat()
    result = ImportRunResult(
        source=source,
        input_path=str(path),
        total_seen=len(conversations),
        inserted=inserted,
        skipped_duplicates=skipped_duplicates,
        skipped_empty=skipped_empty,
    )
    db.record_import_run(
        source=result.source,
        input_path=result.input_path,
        total_seen=result.total_seen,
        inserted=result.inserted,
        skipped_duplicates=result.skipped_duplicates,
        skipped_empty=result.skipped_empty,
        started_at=started_at,
        finished_at=finished_at,
    )
    return result
