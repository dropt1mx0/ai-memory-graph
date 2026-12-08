"""FastAPI entrypoint for AI Memory Graph."""

import shutil
import tempfile
import zipfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.db.database import DatabaseManager
from app.enrichment.classifier import ProviderType
from app.enrichment.service import EnrichmentRunResult, run_enrichment_pipeline
from app.exporter.obsidian import ExportResult, ObsidianVaultExporter
from app.models.schemas import (
    DatabaseStats,
    GraphEdge,
    GraphNode,
    GraphResponse,
    ProjectInfo,
    UnifiedConversation,
)
from app.parsers.registry import ImportRunResult, SourceHint, ingest_path
from app.projects.github_sync import ProjectSyncResult, sync_github_projects

db = DatabaseManager(settings.database_path)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Initialize SQLite schema and export folder on startup."""
    db.init_schema()
    settings.vault_export_path.mkdir(parents=True, exist_ok=True)
    yield


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.parsed_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _safe_extract_zip(zip_path: Path, dest_dir: Path) -> None:
    """Safely extract zip contents into dest_dir, preventing path traversal."""
    dest_resolved = dest_dir.resolve()
    with zipfile.ZipFile(zip_path, "r") as zf:
        for member in zf.infolist():
            if member.is_dir():
                continue
            target = (dest_dir / member.filename).resolve()
            if not str(target).startswith(str(dest_resolved) + "/") and target != dest_resolved:
                raise HTTPException(status_code=400, detail="Unsafe path inside zip archive")
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(member, "r") as src, target.open("wb") as dst:
                shutil.copyfileobj(src, dst)


@app.get("/api/health")
def health_check() -> dict[str, str]:
    """Liveness check verifying database readiness."""
    return {"status": "ok", "app": settings.app_name, "llm_provider": settings.llm_provider}


@app.get("/api/stats", response_model=DatabaseStats)
def get_stats() -> DatabaseStats:
    """Return aggregated counts of indexed conversations, entities, and links."""
    return db.get_stats()


@app.get("/api/conversations")
def list_conversations(source: str | None = Query(default=None)) -> list[dict]:
    """Return lightweight conversation metadata list for the File Explorer tree."""
    items = db.list_conversations(only_pending=False, include_messages=False)
    if source:
        items = [c for c in items if c.source == source]
    return [
        {
            "id": c.id,
            "source": c.source,
            "source_model": c.source_model,
            "title": c.title,
            "created_at": c.created_at.isoformat(),
            "domain": c.domain or "Unclassified",
            "subdomain": c.subdomain or "General",
            "tags": c.tags,
            "entities": c.entities,
            "summary": c.summary,
            "enrichment_status": c.enrichment_status,
        }
        for c in items
    ]


@app.get("/api/conversations/{conversation_id}", response_model=UnifiedConversation)
def get_conversation(conversation_id: str) -> UnifiedConversation:
    """Return a single conversation with all messages and extracted entities."""
    conv = db.get_conversation(conversation_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conv


@app.get("/api/conversations/{conversation_id}/backlinks")
def get_conversation_backlinks(conversation_id: str) -> list[dict]:
    """Return linked neighbor conversations and shared entities."""
    if db.get_conversation(conversation_id) is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return db.get_links_for_conversation(conversation_id)


@app.get("/api/search")
def search_conversations(
    q: str = Query(..., min_length=1),
    source: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
) -> list[dict]:
    """Full-text search across conversation titles, summaries, tags, and messages."""
    return db.search_conversations(query=q, source=source, limit=limit)


@app.post("/api/import/upload", response_model=ImportRunResult)
async def import_upload(
    file: UploadFile = File(...),
    source: SourceHint = Form(default="auto"),
) -> ImportRunResult:
    """Upload a .json, .jsonl, .md, or .zip export and ingest into SQLite."""
    filename = Path(file.filename or "export.json").name
    suffix = Path(filename).suffix.lower()
    if suffix not in (".json", ".jsonl", ".md", ".zip"):
        raise HTTPException(status_code=400, detail=f"Unsupported file extension: {suffix}")

    with tempfile.TemporaryDirectory(prefix="memory_graph_upload_") as tmp_dir:
        tmp_root = Path(tmp_dir)
        saved_path = tmp_root / filename
        with saved_path.open("wb") as out:
            while chunk := await file.read(1024 * 1024):
                out.write(chunk)

        if suffix == ".zip":
            extract_dir = tmp_root / "extracted"
            extract_dir.mkdir(parents=True, exist_ok=True)
            try:
                _safe_extract_zip(saved_path, extract_dir)
            except zipfile.BadZipFile as exc:
                raise HTTPException(status_code=400, detail="Invalid ZIP archive") from exc
            return ingest_path(db, extract_dir, source=source)

        return ingest_path(db, saved_path, source=source)


@app.post("/api/import/scan-local")
def import_scan_local() -> dict[str, object]:
    """Scan all configured LOCAL_AGENT_PATHS directories and ingest new sessions."""
    runs: list[dict] = []
    for agent_path in settings.parsed_agent_paths():
        if agent_path.exists():
            result = ingest_path(db, agent_path, source="auto")
            runs.append(result.model_dump())
    return {
        "runs": runs,
        "stats": db.get_stats().model_dump(),
    }


@app.post("/api/enrich/run", response_model=EnrichmentRunResult)
def enrich_run(
    force: bool = Query(default=False),
    provider: ProviderType | None = Query(default=None),
) -> EnrichmentRunResult:
    """Run AI/heuristic classification on conversations and rebuild graph links."""
    return run_enrichment_pipeline(db, force=force, provider=provider)


@app.post("/api/export/obsidian", response_model=ExportResult)
def export_obsidian() -> ExportResult:
    """Export all conversations and _Index.md to VAULT_EXPORT_PATH."""
    exporter = ObsidianVaultExporter(settings.vault_export_path)
    return exporter.export(db)


@app.get("/api/projects", response_model=list[ProjectInfo])
def list_projects() -> list[ProjectInfo]:
    """Return all synced GitHub and local projects with linked conversation IDs."""
    return db.list_projects()


@app.post("/api/projects/sync", response_model=ProjectSyncResult)
def sync_projects(username: str | None = Query(default=None)) -> ProjectSyncResult:
    """Sync user's GitHub repositories & READMEs and link them to conversations."""
    return sync_github_projects(db, username=username)


@app.get("/api/graph", response_model=GraphResponse)
def get_graph(
    source: str | None = Query(default=None),
    include_hierarchy: bool = Query(default=True),
    include_projects: bool = Query(default=True),
) -> GraphResponse:
    """Return nodes (domains, subdomains, conversations) and edges for react-force-graph-2d."""
    conversations = db.list_conversations(only_pending=False, include_messages=False)
    if source:
        conversations = [c for c in conversations if c.source == source]

    visible_ids = {c.id for c in conversations}
    nodes: list[GraphNode] = []
    edges: list[GraphEdge] = []
    seen_hubs: set[str] = set()

    for conv in conversations:
        domain = conv.domain or "Unclassified"
        subdomain = conv.subdomain or "General"
        domain_node_id = f"domain:{domain}"
        subdomain_node_id = f"subdomain:{domain}::{subdomain}"

        if include_hierarchy:
            if domain_node_id not in seen_hubs:
                seen_hubs.add(domain_node_id)
                nodes.append(
                    GraphNode(
                        id=domain_node_id,
                        label=domain,
                        node_type="domain",
                        domain=domain,
                        val=10.0,
                    )
                )
            if subdomain_node_id not in seen_hubs:
                seen_hubs.add(subdomain_node_id)
                nodes.append(
                    GraphNode(
                        id=subdomain_node_id,
                        label=subdomain,
                        node_type="subdomain",
                        domain=domain,
                        subdomain=subdomain,
                        val=5.0,
                    )
                )
                edges.append(
                    GraphEdge(
                        source=domain_node_id,
                        target=subdomain_node_id,
                        edge_type="hierarchy",
                        weight=0.8,
                    )
                )
            edges.append(
                GraphEdge(
                    source=subdomain_node_id,
                    target=conv.id,
                    edge_type="hierarchy",
                    weight=0.6,
                )
            )

        nodes.append(
            GraphNode(
                id=conv.id,
                label=conv.title,
                node_type="conversation",
                source=conv.source,
                domain=domain,
                subdomain=subdomain,
                val=2.0,
            )
        )

    for link in db.get_all_links():
        if link.source_id in visible_ids and link.target_id in visible_ids:
            label = ", ".join(link.shared_entities[:3]) if link.shared_entities else link.link_type
            edges.append(
                GraphEdge(
                    source=link.source_id,
                    target=link.target_id,
                    edge_type=link.link_type,
                    weight=link.weight,
                    label=label,
                )
            )

    if include_projects:
        projects = db.list_projects()
        for proj in projects:
            nodes.append(
                GraphNode(
                    id=proj.id,
                    label=proj.name,
                    node_type="project",
                    domain=proj.domain or "Код",
                    val=11.0,
                    primary_language=proj.primary_language,
                    stars=proj.stars,
                    github_url=proj.github_url,
                    homepage_url=proj.homepage_url,
                    description=proj.description,
                )
            )
            if include_hierarchy and f"domain:{proj.domain or 'Код'}" in seen_hubs:
                edges.append(
                    GraphEdge(
                        source=f"domain:{proj.domain or 'Код'}",
                        target=proj.id,
                        edge_type="hierarchy",
                        weight=0.55,
                    )
                )
        for proj_id, conv_id, reason, weight in db.get_project_links():
            if conv_id in visible_ids:
                edges.append(
                    GraphEdge(
                        source=proj_id,
                        target=conv_id,
                        edge_type="project_link",
                        weight=weight,
                        label=reason,
                    )
                )

    return GraphResponse(nodes=nodes, links=edges)
