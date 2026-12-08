"""Tests for GitHub project persistence, conversation matching, and /api/projects endpoints."""

from pathlib import Path

from fastapi.testclient import TestClient

from app.db.database import DatabaseManager
from app.main import app, db as app_db
from app.models.schemas import ProjectInfo
from app.parsers.registry import ingest_path
from app.projects.github_sync import _clean_readme_summary, _match_project_conversations

SAMPLE_DATA_DIR = Path(__file__).resolve().parents[2] / "sample_data"


def test_readme_cleaner_strips_badges_and_html() -> None:
    raw = """
    <div align="center">
    <h1>Forge3D</h1>
    [![Build](https://img.shields.io/badge/build-ok-green)](https://example.com)
    </div>
    **Forge3D Studio** is an open-source 3D creation app built with [Rust](https://rust-lang.org).
    """
    cleaned = _clean_readme_summary(raw)
    assert "Forge3D Studio is an open-source 3D creation app built with Rust." in cleaned
    assert "<div" not in cleaned
    assert "shields.io" not in cleaned


def test_project_matching_and_graph_endpoint(tmp_path: Path) -> None:
    db = DatabaseManager(tmp_path / "proj.db")
    db.init_schema()
    ingest_path(db, SAMPLE_DATA_DIR, source="auto")

    proj = ProjectInfo(
        id="gh:example-user/tiermap",
        slug="tiermap",
        name="tiermap",
        description="Parametric 2D/3D stadium seating configurator",
        readme_summary="Three.js & React Three Fiber stadium viewer.",
        github_url="https://github.com/example-user/tiermap",
        homepage_url="https://example-user.github.io/tiermap/",
        primary_language="TypeScript",
        topics=["threejs", "r3f"],
        aliases=["tiermap", "Three.js Shader Ocean"],
        stars=2,
        domain="Дизайн и 3D",
    )
    db.upsert_projects([proj])
    convs = db.list_conversations(include_messages=True)
    pairs = _match_project_conversations([proj], convs)
    assert len(pairs) >= 1
    db.replace_project_links(pairs)

    app_db.db_path = db.db_path
    with TestClient(app) as client:
        projs = client.get("/api/projects").json()
        assert len(projs) == 1
        assert len(projs[0]["linked_conversation_ids"]) >= 1

        graph = client.get("/api/graph").json()
        assert any(n["node_type"] == "project" and n["label"] == "tiermap" for n in graph["nodes"])
        assert any(e["edge_type"] == "project_link" for e in graph["links"])
