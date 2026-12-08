"""Comprehensive tests for all source parsers, registry auto-detection, and import endpoints."""

import json
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient

from app.db.database import DatabaseManager
from app.main import app, db as app_db
from app.parsers.chatgpt import ChatGPTParser
from app.parsers.claude import ClaudeParser
from app.parsers.gemini import GeminiParser
from app.parsers.local_agents import CodexSessionParser, GenericAgentLogParser
from app.parsers.registry import detect_and_parse, ingest_path

SAMPLE_DATA_DIR = Path(__file__).resolve().parents[2] / "sample_data"


def test_chatgpt_parser_walks_active_branch_only() -> None:
    convs = ChatGPTParser().parse_path(SAMPLE_DATA_DIR / "chatgpt_conversations.json")
    assert len(convs) == 1
    conv = convs[0]
    assert conv.source == "chatgpt"
    assert conv.source_model == "gpt-4o"
    assert conv.title == "Three.js Shader Ocean & React Fiber"
    assert len(conv.messages) == 4
    joined = "\n".join(m.content for m in conv.messages)
    assert "Устаревшая ветка" not in joined
    assert conv.messages[1].code_blocks[0].language == "glsl"


def test_claude_parser_extracts_text_blocks_and_skips_thinking() -> None:
    convs = ClaudeParser().parse_path(SAMPLE_DATA_DIR / "claude_conversations.json")
    assert len(convs) == 1
    conv = convs[0]
    assert conv.source == "claude"
    assert conv.source_model == "claude-3-5-sonnet"
    assert [m.role for m in conv.messages] == ["user", "assistant"]
    assert "Internal reasoning" not in conv.messages[1].content
    assert conv.messages[1].code_blocks[0].language == "python"


def test_gemini_parser_supports_takeout_and_structured(tmp_path: Path) -> None:
    takeout_convs = GeminiParser().parse_path(SAMPLE_DATA_DIR / "gemini_takeout_activity.json")
    assert len(takeout_convs) == 2
    assert takeout_convs[0].source == "gemini"
    assert takeout_convs[0].messages[0].role == "user"
    assert takeout_convs[0].messages[1].role == "assistant"
    assert "AI Memory Graph" in takeout_convs[0].messages[1].content

    structured_file = tmp_path / "gemini_structured.json"
    structured_file.write_text(
        json.dumps(
            {
                "conversations": [
                    {
                        "id": "gem-1",
                        "title": "Rust Ownership Deep Dive",
                        "created_at": "2026-12-03T08:00:00Z",
                        "contents": [
                            {"role": "user", "parts": [{"text": "Explain Pin<Box<T>> in Rust."}]},
                            {"role": "model", "parts": [{"text": "`Pin` prevents moving self-referential futures."}]},
                        ],
                    }
                ]
            }
        ),
        encoding="utf-8",
    )
    structured_convs = GeminiParser().parse_path(structured_file)
    assert len(structured_convs) == 1
    assert structured_convs[0].title == "Rust Ownership Deep Dive"
    assert [m.role for m in structured_convs[0].messages] == ["user", "assistant"]


def test_codex_session_parser_matches_real_rollout_schema(tmp_path: Path) -> None:
    rollout = tmp_path / "rollout-2026-12-01.jsonl"
    lines = [
        {
            "timestamp": "2026-12-01T10:00:00Z",
            "type": "session_meta",
            "payload": {
                "id": "codex-sess-001",
                "session_id": "codex-sess-001",
                "timestamp": "2026-12-01T10:00:00Z",
                "cwd": "/workspace/ai-memory-graph",
                "model_provider": "openai",
            },
        },
        {
            "timestamp": "2026-12-01T10:00:01Z",
            "type": "turn_context",
            "payload": {"model": "gpt-6-luna"},
        },
        {
            "timestamp": "2026-12-01T10:00:02Z",
            "type": "response_item",
            "payload": {
                "type": "message",
                "role": "developer",
                "content": [{"type": "input_text", "text": "System instructions"}],
            },
        },
        {
            "timestamp": "2026-12-01T10:00:03Z",
            "type": "response_item",
            "payload": {
                "type": "message",
                "role": "user",
                "content": [{"type": "input_text", "text": "<environment_context>\n<cwd>/tmp</cwd>\n</environment_context>"}],
            },
        },
        {
            "timestamp": "2026-12-01T10:00:04Z",
            "type": "response_item",
            "payload": {
                "type": "message",
                "role": "user",
                "content": [{"type": "input_text", "text": "Fix SQLite WAL locking in database.py"}],
            },
        },
        {
            "timestamp": "2026-12-01T10:00:05Z",
            "type": "response_item",
            "payload": {"type": "reasoning", "summary": ["Thinking..."]},
        },
        {
            "timestamp": "2026-12-01T10:00:06Z",
            "type": "response_item",
            "payload": {"type": "custom_tool_call", "name": "exec_command", "input": "ls"},
        },
        {
            "timestamp": "2026-12-01T10:00:07Z",
            "type": "response_item",
            "payload": {
                "type": "message",
                "role": "assistant",
                "content": [{"type": "output_text", "text": "Updated `database.py` with `timeout=30.0`."}],
            },
        },
    ]
    rollout.write_text("\n".join(json.dumps(x) for x in lines), encoding="utf-8")

    convs = CodexSessionParser().parse_path(rollout)
    assert len(convs) == 1
    conv = convs[0]
    assert conv.source == "codex"
    assert conv.source_model == "gpt-6-luna"
    assert conv.external_id == "codex-sess-001"
    assert conv.title.startswith("[ai-memory-graph]")
    assert [m.role for m in conv.messages] == ["user", "assistant"]


def test_generic_agent_parser_supports_antigravity_and_markdown(tmp_path: Path) -> None:
    conv_dir = tmp_path / "uuid-1234" / ".system_generated" / "logs"
    conv_dir.mkdir(parents=True)
    transcript = conv_dir / "transcript.jsonl"
    transcript.write_text(
        "\n".join(
            [
                json.dumps({"type": "SYSTEM_MESSAGE", "source": "SYSTEM", "content": "hidden", "created_at": "2026-12-01T10:00:00Z"}),
                json.dumps({"type": "USER_INPUT", "source": "USER_EXPLICIT", "content": "<USER_REQUEST>\nBuild graph UI\n</USER_REQUEST>", "created_at": "2026-12-01T10:00:01Z"}),
                json.dumps({"type": "PLANNER_RESPONSE", "source": "MODEL", "content": "Created `GraphView.tsx`.", "created_at": "2026-12-01T10:00:05Z"}),
            ]
        ),
        encoding="utf-8",
    )

    md_log = tmp_path / "agent_session.md"
    md_log.write_text(
        "## User\nCheck Nginx config\n\n## Assistant\nVerified `/etc/nginx/nginx.conf`.",
        encoding="utf-8",
    )

    convs = GenericAgentLogParser().parse_path(tmp_path)
    assert len(convs) == 2
    by_id = {c.external_id: c for c in convs}
    assert "uuid-1234" in by_id
    assert by_id["uuid-1234"].messages[0].content == "Build graph UI"
    assert "agent_session" in by_id


def test_registry_auto_detect_and_dedup_ingestion(tmp_path: Path) -> None:
    detected = detect_and_parse(SAMPLE_DATA_DIR, source="auto")
    assert len(detected) == 4
    assert {c.source for c in detected} == {"chatgpt", "claude", "gemini"}

    db = DatabaseManager(tmp_path / "ingest.db")
    db.init_schema()

    first = ingest_path(db, SAMPLE_DATA_DIR, source="auto")
    assert first.total_seen == 4
    assert first.inserted == 4
    assert first.skipped_duplicates == 0

    second = ingest_path(db, SAMPLE_DATA_DIR, source="auto")
    assert second.total_seen == 4
    assert second.inserted == 0
    assert second.skipped_duplicates == 4


def test_import_upload_and_zip_endpoints(tmp_path: Path) -> None:
    app_db.db_path = tmp_path / "upload_api.db"
    zip_path = tmp_path / "bundle.zip"
    with zipfile.ZipFile(zip_path, "w") as zf:
        zf.write(SAMPLE_DATA_DIR / "chatgpt_conversations.json", arcname="chatgpt/conversations.json")
        zf.write(SAMPLE_DATA_DIR / "claude_conversations.json", arcname="claude/conversations.json")

    with TestClient(app) as client:
        with zip_path.open("rb") as fh:
            resp = client.post(
                "/api/import/upload",
                files={"file": ("bundle.zip", fh, "application/zip")},
                data={"source": "auto"},
            )
        assert resp.status_code == 200
        body = resp.json()
        assert body["inserted"] == 2
        assert body["skipped_duplicates"] == 0

        stats = client.get("/api/stats").json()
        assert stats["total_conversations"] == 2
        assert stats["by_source"] == {"chatgpt": 1, "claude": 1}
