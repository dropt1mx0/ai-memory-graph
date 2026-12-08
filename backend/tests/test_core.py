"""Core unit tests for database schema, BaseParser, deduplication, FTS5, and FastAPI."""

from datetime import datetime, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from app.db.database import DatabaseManager
from app.main import app, db as app_db
from app.models.schemas import ConversationLink, UnifiedConversation, UnifiedMessage
from app.parsers.base import BaseParser, build_classification_excerpt


class _MemoryTestParser(BaseParser):
    """Concrete BaseParser implementation used in core scaffold tests."""

    source = "claude"

    def parse_path(self, path: Path) -> list[UnifiedConversation]:
        return []


def test_base_parser_filters_empty_and_extracts_code() -> None:
    parser = _MemoryTestParser()
    conv = parser.finalize_conversation(
        external_id="conv-1",
        title="FastAPI SQLite Setup",
        created_at=datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc),
        messages=[
            UnifiedMessage(role="system", content="You are a helpful assistant."),
            UnifiedMessage(role="user", content="   "),
            UnifiedMessage(role="user", content="Как подключить SQLite FTS5 в Python?"),
            UnifiedMessage(
                role="assistant",
                content="Используй виртуальную таблицу:\n```sql\nCREATE VIRTUAL TABLE docs USING fts5(body);\n```",
            ),
        ],
    )
    assert conv is not None
    assert len(conv.messages) == 2
    assert conv.messages[1].code_blocks[0].language == "sql"
    assert "fts5" in conv.messages[1].code_blocks[0].code
    assert len(conv.content_hash) == 64


def test_database_upsert_dedup_links_and_fts(tmp_path: Path) -> None:
    db = DatabaseManager(tmp_path / "test.db")
    db.init_schema()
    parser = _MemoryTestParser()

    conv1 = parser.finalize_conversation(
        external_id="c1",
        title="Graph UI на React",
        created_at=datetime(2026, 12, 1, tzinfo=timezone.utc),
        messages=[
            UnifiedMessage(role="user", content="Настрой react-force-graph-2d с Tailwind"),
            UnifiedMessage(role="assistant", content="Вот базовый компонент графа."),
        ],
    )
    conv2 = parser.finalize_conversation(
        external_id="c2",
        title="Backend на FastAPI",
        created_at=datetime(2026, 12, 2, tzinfo=timezone.utc),
        messages=[
            UnifiedMessage(role="user", content="Сделай API для графа на FastAPI и SQLite"),
        ],
    )
    assert conv1 is not None and conv2 is not None
    conv1.domain = "Код"
    conv1.subdomain = "Frontend / React"
    conv1.entities = ["React", "Obsidian", "Graph"]
    conv2.domain = "Код"
    conv2.subdomain = "Backend / Python"
    conv2.entities = ["FastAPI", "Graph"]

    assert db.upsert_conversation(conv1) is True
    # Duplicate import with same content_hash must be skipped
    assert db.upsert_conversation(conv1) is False
    assert db.upsert_conversation(conv2) is True

    db.upsert_link(
        ConversationLink(
            source_id=conv2.id,
            target_id=conv1.id,
            link_type="entity_overlap",
            weight=0.85,
            shared_entities=["Graph"],
        )
    )

    loaded = db.get_conversation(conv1.id)
    assert loaded is not None
    assert loaded.entities == ["Graph", "Obsidian", "React"]

    hits = db.search_conversations("Tailwind")
    assert len(hits) == 1
    assert hits[0]["id"] == conv1.id

    stats = db.get_stats()
    assert stats.total_conversations == 2
    assert stats.total_messages == 3
    assert stats.total_entities == 4
    assert stats.total_links == 1


def test_classification_excerpt_trims_long_messages() -> None:
    parser = _MemoryTestParser()
    long_code = "x" * 2500
    conv = parser.finalize_conversation(
        external_id="long-1",
        title="Huge Debug Log",
        created_at=datetime(2026, 12, 1, tzinfo=timezone.utc),
        messages=[
            UnifiedMessage(role="user", content="First question " + long_code),
            UnifiedMessage(role="assistant", content="First reply"),
            UnifiedMessage(role="user", content="Second question"),
            UnifiedMessage(role="user", content="Third question should be skipped"),
            UnifiedMessage(role="assistant", content="Final fix " + long_code),
        ],
    )
    assert conv is not None
    excerpt = build_classification_excerpt(conv, head_user_messages=2, max_chars_per_message=200)
    assert "First question" in excerpt
    assert "Second question" in excerpt
    assert "Third question" not in excerpt
    assert "Final fix" in excerpt
    assert "...[truncated]" in excerpt


def test_fastapi_endpoints(tmp_path: Path) -> None:
    app_db.db_path = tmp_path / "api.db"
    with TestClient(app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ok"

        stats = client.get("/api/stats")
        assert stats.status_code == 200
        assert stats.json()["total_conversations"] == 0

        missing = client.get("/api/conversations/nonexistent")
        assert missing.status_code == 404
