"""Tests for AI/heuristic classifier, IDF/TF-IDF linker, Obsidian exporter, and graph API."""

from pathlib import Path

import yaml
from fastapi.testclient import TestClient

from app.config import Settings
from app.db.database import DatabaseManager
from app.enrichment.classifier import ConversationClassifier, _normalize_payload, canonicalize_entity
from app.enrichment.linker import GraphLinker
from app.enrichment.service import run_enrichment_pipeline
from app.exporter.obsidian import ObsidianVaultExporter
from app.main import app, db as app_db, settings as app_settings
from app.models.schemas import ClassificationPayload
from app.parsers.registry import ingest_path

SAMPLE_DATA_DIR = Path(__file__).resolve().parents[2] / "sample_data"


def test_classifier_normalization_and_heuristic_fallback(tmp_path: Path) -> None:
    assert canonicalize_entity("react") == "React"
    assert canonicalize_entity("threejs") == "Three.js"
    assert canonicalize_entity("file") == ""

    normalized = _normalize_payload(
        ClassificationPayload(
            domain="UnknownDomain",
            subdomain="Frontend / React",
            entities=["react", "file", "three.js", "sqlite", "fts5"],
            tags=["My Tag", "React 19"],
            summary="Тестовое саммари.",
        ),
        allowed_domains=["Код", "Дизайн и 3D", "Учеба"],
    )
    assert normalized.domain == "Код"
    assert normalized.entities == ["React", "Three.js", "SQLite", "SQLite FTS5"]
    assert all(" " not in t and t == t.lower() for t in normalized.tags)

    db = DatabaseManager(tmp_path / "fallback.db")
    db.init_schema()
    ingest_path(db, SAMPLE_DATA_DIR, source="auto")
    convs = db.list_conversations()

    # Point Ollama to an unused local port to verify graceful fallback to heuristic
    cfg = Settings(llm_provider="ollama", ollama_base_url="http://127.0.0.1:19999")
    classifier = ConversationClassifier(app_settings=cfg, fallback_to_heuristic=True)
    result = classifier.classify(convs[0])
    assert result.domain in cfg.allowed_domains
    assert 1 <= len(result.entities) <= 7
    assert len(result.tags) >= 2
    assert result.summary


def test_linker_idf_weights_and_semantic_links(tmp_path: Path) -> None:
    db = DatabaseManager(tmp_path / "linker.db")
    db.init_schema()
    ingest_path(db, SAMPLE_DATA_DIR, source="auto")
    run_enrichment_pipeline(db, provider="heuristic")

    links = db.get_all_links()
    assert len(links) >= 1
    link_types = {l.link_type for l in links}
    assert "entity_overlap" in link_types or "semantic" in link_types

    # Verify cross-AI link exists between Claude & Gemini conversations about AI Memory Graph / FastAPI
    convs = db.list_conversations(include_messages=False)
    by_source = {c.source: c.id for c in convs}
    assert "claude" in by_source and "gemini" in by_source

    linker = GraphLinker(entity_weight_threshold=0.12, semantic_threshold=0.20)
    computed = linker.build_links(db.list_conversations(include_messages=True))
    assert any(
        {l.source_id, l.target_id} == {by_source["claude"], by_source["gemini"]}
        for l in computed
    )


def test_obsidian_exporter_writes_valid_yaml_and_wikilinks(tmp_path: Path) -> None:
    db = DatabaseManager(tmp_path / "export.db")
    db.init_schema()
    ingest_path(db, SAMPLE_DATA_DIR, source="auto")
    run_enrichment_pipeline(db, provider="heuristic")

    vault_dir = tmp_path / "vault_export"
    res = ObsidianVaultExporter(vault_dir).export(db)
    assert res.exported_files == 4

    index_file = vault_dir / "_Index.md"
    assert index_file.exists()
    index_text = index_file.read_text(encoding="utf-8")
    assert "AI Memory Graph — Map of Content" in index_text
    assert "[[" in index_text

    md_files = [p for p in vault_dir.rglob("*.md") if p.name != "_Index.md"]
    assert len(md_files) == 4
    sample_md = md_files[0].read_text(encoding="utf-8")
    assert sample_md.startswith("---\n")
    _, fm_raw, body = sample_md.split("---", 2)
    fm = yaml.safe_load(fm_raw)
    assert {"id", "source", "domain", "subdomain", "tags", "entities"} <= set(fm.keys())
    assert "> [!info] Саммари" in body
    assert "## Связанные диалоги" in body
    assert "### 👤 User" in body


def test_fastapi_enrich_export_and_graph_endpoints(tmp_path: Path) -> None:
    app_db.db_path = tmp_path / "graph_api.db"
    original_vault = app_settings.vault_export_path
    app_settings.vault_export_path = tmp_path / "vault"
    try:
        with TestClient(app) as client:
            for fname in ("chatgpt_conversations.json", "claude_conversations.json", "gemini_takeout_activity.json"):
                with (SAMPLE_DATA_DIR / fname).open("rb") as fh:
                    up = client.post("/api/import/upload", files={"file": (fname, fh, "application/json")})
                    assert up.status_code == 200

            enrich_resp = client.post("/api/enrich/run?provider=heuristic")
            assert enrich_resp.status_code == 200
            assert enrich_resp.json()["classified_count"] == 4

            export_resp = client.post("/api/export/obsidian")
            assert export_resp.status_code == 200
            assert export_resp.json()["exported_files"] == 4

            graph_resp = client.get("/api/graph")
            assert graph_resp.status_code == 200
            graph = graph_resp.json()
            assert any(n["node_type"] == "domain" for n in graph["nodes"])
            assert any(n["node_type"] == "subdomain" for n in graph["nodes"])
            assert sum(1 for n in graph["nodes"] if n["node_type"] == "conversation") == 4
            assert len(graph["links"]) >= 4

            conv_list = client.get("/api/conversations").json()
            assert len(conv_list) == 4
    finally:
        app_settings.vault_export_path = original_vault
