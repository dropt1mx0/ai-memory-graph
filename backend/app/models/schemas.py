"""Unified Pydantic schemas for ingestion, enrichment, search, and graph API."""

from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field

SourceType = Literal["chatgpt", "claude", "gemini", "codex", "agent"]
RoleType = Literal["user", "assistant", "tool", "system"]
EnrichmentStatus = Literal["pending", "processed", "failed", "skipped"]
LinkType = Literal["entity_overlap", "semantic", "explicit_wikilink"]


class CodeBlock(BaseModel):
    """Extracted fenced code block from a message."""

    language: str = "text"
    code: str


class UnifiedMessage(BaseModel):
    """Normalized single message inside a conversation."""

    role: RoleType
    content: str
    code_blocks: list[CodeBlock] = Field(default_factory=list)
    created_at: datetime | None = None


class UnifiedConversation(BaseModel):
    """Canonical representation produced by every source parser."""

    id: str
    external_id: str | None = None
    source: SourceType
    source_model: str | None = None
    title: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime | None = None
    messages: list[UnifiedMessage] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    summary: str | None = None
    domain: str | None = None
    subdomain: str | None = None
    entities: list[str] = Field(default_factory=list)
    embedding: list[float] | None = None
    content_hash: str = ""
    enrichment_status: EnrichmentStatus = "pending"
    raw_path: str | None = None


class ClassificationPayload(BaseModel):
    """Strict JSON structure expected from the LLM classifier."""

    domain: str
    subdomain: str
    entities: list[str] = Field(min_length=1, max_length=7)
    summary: str
    tags: list[str] = Field(default_factory=list)


class ConversationLink(BaseModel):
    """Weighted edge connecting two conversations in the knowledge graph."""

    source_id: str
    target_id: str
    link_type: LinkType
    weight: float = 1.0
    shared_entities: list[str] = Field(default_factory=list)


class ProjectInfo(BaseModel):
    """GitHub / local engineering project synced into the knowledge graph."""

    id: str
    slug: str
    name: str
    description: str = ""
    readme_summary: str = ""
    github_url: str
    homepage_url: str | None = None
    primary_language: str | None = None
    topics: list[str] = Field(default_factory=list)
    aliases: list[str] = Field(default_factory=list)
    stars: int = 0
    is_private: bool = False
    domain: str | None = None
    updated_at: str | None = None
    linked_conversation_ids: list[str] = Field(default_factory=list)


class GraphNode(BaseModel):
    """Node emitted to the frontend force-directed graph."""

    id: str
    label: str
    node_type: Literal["domain", "subdomain", "conversation", "project"]
    source: SourceType | None = None
    domain: str | None = None
    subdomain: str | None = None
    val: float = 1.0
    primary_language: str | None = None
    stars: int | None = None
    github_url: str | None = None
    homepage_url: str | None = None
    description: str | None = None


class GraphEdge(BaseModel):
    """Edge emitted to the frontend force-directed graph."""

    source: str
    target: str
    edge_type: Literal[
        "hierarchy",
        "entity_overlap",
        "semantic",
        "explicit_wikilink",
        "project_link",
    ]
    weight: float = 1.0
    label: str | None = None


class GraphResponse(BaseModel):
    """Complete graph payload for react-force-graph-2d."""

    nodes: list[GraphNode]
    links: list[GraphEdge]


class DatabaseStats(BaseModel):
    """Summary metrics returned by /api/stats."""

    total_conversations: int
    total_messages: int
    total_entities: int
    total_links: int
    total_projects: int = 0
    by_source: dict[str, int]
    by_domain: dict[str, int]
