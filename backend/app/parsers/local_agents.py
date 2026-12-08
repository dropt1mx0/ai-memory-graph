"""Parsers for local CLI agent logs (OpenAI Codex JSONL, Antigravity transcripts, generic JSONL/Markdown)."""

import json
import re
from pathlib import Path
from typing import Any

from app.models.schemas import RoleType, UnifiedConversation, UnifiedMessage
from app.parsers.base import BaseParser, normalize_timestamp

ENV_CONTEXT_RE = re.compile(r"<environment_context>.*?</environment_context>", re.DOTALL)
AGENTS_MD_RE = re.compile(r"^#\s*AGENTS\.md instructions.*$", re.DOTALL)
USER_QUERY_TAG_RE = re.compile(r"<USER_REQUEST>(.*?)</USER_REQUEST>", re.DOTALL)
MD_ROLE_HEADING_RE = re.compile(
    r"^(?:#{1,3}\s+(User|Human|Assistant|Claude|Codex|Gemini|Model):?|\*\*(User|Human|Assistant|Claude|Codex|Gemini|Model):?\*\*:?)\s*$",
    re.IGNORECASE | re.MULTILINE,
)


def _extract_codex_text(content: Any) -> str:
    """Flatten Codex response_item content blocks (input_text / output_text) into text."""
    if isinstance(content, str):
        text = content
    elif isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str) and item.strip():
                parts.append(item.strip())
            elif isinstance(item, dict):
                item_type = str(item.get("type") or "")
                if item_type in ("input_text", "output_text", "text", "") and isinstance(item.get("text"), str):
                    if item["text"].strip():
                        parts.append(item["text"].strip())
        text = "\n\n".join(parts)
    else:
        return ""

    text = ENV_CONTEXT_RE.sub("", text).strip()
    if text.startswith("# AGENTS.md instructions"):
        return ""
    if text.startswith("<permissions instructions>"):
        return ""
    return text


class CodexSessionParser(BaseParser):
    """Parse OpenAI Codex CLI session rollouts (~/.codex/sessions/**/*.jsonl)."""

    source = "codex"

    def parse_path(self, path: Path) -> list[UnifiedConversation]:
        """Parse a Codex .jsonl file or recursively scan a Codex sessions directory."""
        files = [path] if path.is_file() else sorted(path.rglob("*.jsonl"))
        results: list[UnifiedConversation] = []
        for file_path in files:
            conv = self._parse_file(file_path)
            if conv is not None:
                results.append(conv)
        return results

    def _parse_file(self, file_path: Path) -> UnifiedConversation | None:
        session_id: str | None = None
        created_at = None
        cwd_name: str | None = None
        model_name: str | None = None
        messages: list[UnifiedMessage] = []
        saw_codex_record = False

        try:
            with file_path.open("r", encoding="utf-8") as fh:
                for line in fh:
                    raw = line.strip()
                    if not raw:
                        continue
                    try:
                        record = json.loads(raw)
                    except json.JSONDecodeError:
                        continue
                    if not isinstance(record, dict):
                        continue

                    rec_type = record.get("type")
                    payload = record.get("payload")
                    if not isinstance(payload, dict):
                        continue

                    if rec_type == "session_meta":
                        saw_codex_record = True
                        session_id = str(payload.get("session_id") or payload.get("id") or "") or None
                        if payload.get("timestamp"):
                            created_at = normalize_timestamp(payload["timestamp"])
                        if isinstance(payload.get("cwd"), str) and payload["cwd"]:
                            cwd_name = Path(payload["cwd"]).name or payload["cwd"]

                    elif rec_type == "turn_context":
                        saw_codex_record = True
                        if isinstance(payload.get("model"), str):
                            model_name = payload["model"]

                    elif rec_type == "response_item" and payload.get("type") == "message":
                        saw_codex_record = True
                        raw_role = str(payload.get("role") or "").lower()
                        if raw_role not in ("user", "assistant"):
                            continue
                        text = _extract_codex_text(payload.get("content"))
                        if not text:
                            continue
                        role: RoleType = "user" if raw_role == "user" else "assistant"
                        msg_ts = (
                            normalize_timestamp(record.get("timestamp"))
                            if record.get("timestamp")
                            else None
                        )
                        messages.append(UnifiedMessage(role=role, content=text, created_at=msg_ts))
        except OSError:
            return None

        if not saw_codex_record or not messages:
            return None

        first_user = next((m.content for m in messages if m.role == "user"), messages[0].content)
        snippet = first_user.splitlines()[0].strip()[:70]
        title = f"[{cwd_name}] {snippet}" if cwd_name else snippet

        return self.finalize_conversation(
            external_id=session_id or file_path.stem,
            title=title,
            messages=messages,
            created_at=created_at or normalize_timestamp(file_path.stat().st_mtime),
            source_model=model_name,
            raw_path=file_path,
        )


class GenericAgentLogParser(BaseParser):
    """Universal parser for local agent .jsonl transcripts (Antigravity, Claude Code, custom) and .md logs."""

    source = "agent"

    def parse_path(self, path: Path) -> list[UnifiedConversation]:
        """Parse a .jsonl or .md file, or scan a directory excluding noise folders."""
        if path.is_file():
            targets = [path]
        else:
            targets = sorted(
                p
                for p in path.rglob("*")
                if p.is_file()
                and p.suffix.lower() in (".jsonl", ".md")
                and "chunks" not in p.parts
                and ".git" not in p.parts
                and "transcript_full.jsonl" != p.name
            )

        results: list[UnifiedConversation] = []
        for file_path in targets:
            if file_path.suffix.lower() == ".jsonl":
                conv = self._parse_jsonl(file_path)
            else:
                conv = self._parse_markdown(file_path)
            if conv is not None:
                results.append(conv)
        return results

    def _parse_jsonl(self, file_path: Path) -> UnifiedConversation | None:
        messages: list[UnifiedMessage] = []
        first_ts = None
        ext_id: str | None = None

        try:
            with file_path.open("r", encoding="utf-8") as fh:
                for line in fh:
                    raw = line.strip()
                    if not raw:
                        continue
                    try:
                        obj = json.loads(raw)
                    except json.JSONDecodeError:
                        continue
                    if not isinstance(obj, dict):
                        continue

                    # Skip Codex rollout files (handled by CodexSessionParser)
                    if obj.get("type") in ("session_meta", "turn_context", "response_item"):
                        return None

                    parsed = self._parse_jsonl_entry(obj)
                    if parsed is None:
                        continue
                    msg, ts = parsed
                    if first_ts is None and ts is not None:
                        first_ts = ts
                    if ext_id is None and isinstance(obj.get("sessionId"), str):
                        ext_id = obj["sessionId"]
                    messages.append(msg)
        except OSError:
            return None

        if not messages:
            return None

        # Use parent UUID folder name if reading Antigravity .system_generated/logs/transcript.jsonl
        if ext_id is None:
            if file_path.name == "transcript.jsonl" and len(file_path.parents) >= 3:
                ext_id = file_path.parents[2].name
            else:
                ext_id = file_path.stem

        first_user = next((m.content for m in messages if m.role == "user"), messages[0].content)
        title = first_user.splitlines()[0].strip()[:80]
        return self.finalize_conversation(
            external_id=ext_id,
            title=title,
            messages=messages,
            created_at=first_ts or normalize_timestamp(file_path.stat().st_mtime),
            raw_path=file_path,
        )

    @staticmethod
    def _parse_jsonl_entry(obj: dict[str, Any]) -> tuple[UnifiedMessage, Any] | None:
        # 1. Antigravity transcript.jsonl shape
        ev_type = obj.get("type")
        if ev_type in ("USER_INPUT", "PLANNER_RESPONSE", "GENERIC", "SYSTEM_MESSAGE"):
            if ev_type == "SYSTEM_MESSAGE":
                return None
            content = obj.get("content")
            if not isinstance(content, str) or not content.strip():
                return None
            match = USER_QUERY_TAG_RE.search(content)
            clean_text = match.group(1).strip() if match else content.strip()
            role: RoleType = "user" if ev_type == "USER_INPUT" else "assistant"
            ts = normalize_timestamp(obj.get("created_at")) if obj.get("created_at") else None
            return UnifiedMessage(role=role, content=clean_text, created_at=ts), ts

        # 2. Claude Code / generic JSONL shape
        msg_obj = obj.get("message") if isinstance(obj.get("message"), dict) else obj
        raw_role = str(msg_obj.get("role") or obj.get("type") or obj.get("sender") or "").lower()
        if raw_role in ("user", "human"):
            role = "user"
        elif raw_role in ("assistant", "model", "agent"):
            role = "assistant"
        else:
            return None

        raw_content = msg_obj.get("content") if "content" in msg_obj else msg_obj.get("text")
        text = _extract_codex_text(raw_content) if isinstance(raw_content, list) else str(raw_content or "").strip()
        if not text:
            return None

        ts_raw = obj.get("timestamp") or obj.get("created_at")
        ts = normalize_timestamp(ts_raw) if ts_raw else None
        return UnifiedMessage(role=role, content=text, created_at=ts), ts

    def _parse_markdown(self, file_path: Path) -> UnifiedConversation | None:
        try:
            text = file_path.read_text(encoding="utf-8")
        except OSError:
            return None

        matches = list(MD_ROLE_HEADING_RE.finditer(text))
        if not matches:
            return None

        messages: list[UnifiedMessage] = []
        for idx, match in enumerate(matches):
            raw_role = (match.group(1) or match.group(2) or "").lower()
            role: RoleType = "user" if raw_role in ("user", "human") else "assistant"
            start = match.end()
            end = matches[idx + 1].start() if idx + 1 < len(matches) else len(text)
            body = text[start:end].strip()
            if body:
                messages.append(UnifiedMessage(role=role, content=body))

        if not messages:
            return None

        return self.finalize_conversation(
            external_id=file_path.stem,
            title=file_path.stem.replace("_", " ").replace("-", " "),
            messages=messages,
            created_at=normalize_timestamp(file_path.stat().st_mtime),
            raw_path=file_path,
        )
