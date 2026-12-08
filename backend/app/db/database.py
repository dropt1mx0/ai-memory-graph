"""SQLite persistence layer with WAL mode, FTS5 search, and deduplicated upserts."""

import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from app.models.schemas import (
    CodeBlock,
    ConversationLink,
    DatabaseStats,
    ProjectInfo,
    UnifiedConversation,
    UnifiedMessage,
)

SCHEMA_FILE = Path(__file__).with_name("schema.sql")


class DatabaseManager:
    """Thread-safe SQLite manager for AI Memory Graph."""

    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path

    def init_schema(self) -> None:
        """Create database directory if needed and apply schema.sql."""
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        sql = SCHEMA_FILE.read_text(encoding="utf-8")
        with self.connection() as conn:
            conn.executescript(sql)

    @contextmanager
    def connection(self) -> Iterator[sqlite3.Connection]:
        """Yield a configured SQLite connection inside a transaction."""
        conn = sqlite3.connect(self.db_path, timeout=30.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def upsert_conversation(self, conv: UnifiedConversation) -> bool:
        """Insert a conversation if its content_hash is new. Returns True if inserted."""
        if not conv.messages:
            return False

        tags_json = json.dumps(conv.tags, ensure_ascii=False)
        created_iso = conv.created_at.isoformat()
        updated_iso = conv.updated_at.isoformat() if conv.updated_at else None

        with self.connection() as conn:
            existing = conn.execute(
                "SELECT id FROM conversations WHERE content_hash = ?",
                (conv.content_hash,),
            ).fetchone()
            if existing is not None:
                return False

            conn.execute(
                """
                INSERT INTO conversations (
                    id, external_id, source, source_model, title, created_at, updated_at,
                    content_hash, message_count, summary, domain, subdomain, tags_json,
                    enrichment_status, raw_path
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    title = excluded.title,
                    updated_at = excluded.updated_at,
                    content_hash = excluded.content_hash,
                    message_count = excluded.message_count
                """,
                (
                    conv.id,
                    conv.external_id,
                    conv.source,
                    conv.source_model,
                    conv.title,
                    created_iso,
                    updated_iso,
                    conv.content_hash,
                    len(conv.messages),
                    conv.summary,
                    conv.domain,
                    conv.subdomain,
                    tags_json,
                    conv.enrichment_status,
                    conv.raw_path,
                ),
            )

            conn.execute("DELETE FROM messages WHERE conversation_id = ?", (conv.id,))
            conn.executemany(
                """
                INSERT INTO messages (
                    conversation_id, seq_index, role, content, code_blocks_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        conv.id,
                        idx,
                        msg.role,
                        msg.content,
                        json.dumps([b.model_dump() for b in msg.code_blocks], ensure_ascii=False),
                        msg.created_at.isoformat() if msg.created_at else None,
                    )
                    for idx, msg in enumerate(conv.messages)
                ],
            )

            if conv.entities:
                self._attach_entities(conn, conv.id, conv.entities)

            self._sync_fts_row(conn, conv)
            return True

    def _attach_entities(self, conn: sqlite3.Connection, conversation_id: str, entities: list[str]) -> None:
        """Upsert entity rows and link them to the conversation."""
        for raw_name in entities:
            clean_name = raw_name.strip()
            if not clean_name:
                continue
            normalized = " ".join(clean_name.lower().split())
            conn.execute(
                """
                INSERT INTO entities (name, normalized_name)
                VALUES (?, ?)
                ON CONFLICT(normalized_name) DO NOTHING
                """,
                (clean_name, normalized),
            )
            row = conn.execute(
                "SELECT id FROM entities WHERE normalized_name = ?",
                (normalized,),
            ).fetchone()
            if row is not None:
                conn.execute(
                    """
                    INSERT OR IGNORE INTO conversation_entities (conversation_id, entity_id)
                    VALUES (?, ?)
                    """,
                    (conversation_id, row["id"]),
                )

    def _sync_fts_row(self, conn: sqlite3.Connection, conv: UnifiedConversation) -> None:
        """Refresh the FTS5 document for a conversation."""
        conn.execute("DELETE FROM conversations_fts WHERE conversation_id = ?", (conv.id,))
        body_text = "\n".join(m.content for m in conv.messages if m.role != "system")
        conn.execute(
            """
            INSERT INTO conversations_fts (conversation_id, title, summary, tags_text, body_text)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                conv.id,
                conv.title,
                conv.summary or "",
                " ".join(conv.tags),
                body_text,
            ),
        )

    def upsert_link(self, link: ConversationLink) -> None:
        """Persist an edge between two conversations with canonical undirected ordering."""
        src, dst = link.source_id, link.target_id
        if src == dst:
            return
        if link.link_type != "explicit_wikilink" and src > dst:
            src, dst = dst, src

        with self.connection() as conn:
            conn.execute(
                """
                INSERT INTO conversation_links (
                    source_id, target_id, link_type, weight, shared_entities_json
                ) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(source_id, target_id, link_type) DO UPDATE SET
                    weight = excluded.weight,
                    shared_entities_json = excluded.shared_entities_json
                """,
                (
                    src,
                    dst,
                    link.link_type,
                    link.weight,
                    json.dumps(link.shared_entities, ensure_ascii=False),
                ),
            )

    def get_conversation(self, conversation_id: str) -> UnifiedConversation | None:
        """Fetch a single conversation along with its messages and entities."""
        with self.connection() as conn:
            row = conn.execute(
                "SELECT * FROM conversations WHERE id = ?",
                (conversation_id,),
            ).fetchone()
            if row is None:
                return None

            msg_rows = conn.execute(
                "SELECT * FROM messages WHERE conversation_id = ? ORDER BY seq_index ASC",
                (conversation_id,),
            ).fetchall()
            entity_rows = conn.execute(
                """
                SELECT e.name
                FROM entities e
                JOIN conversation_entities ce ON ce.entity_id = e.id
                WHERE ce.conversation_id = ?
                ORDER BY e.name ASC
                """,
                (conversation_id,),
            ).fetchall()

        messages = [
            UnifiedMessage(
                role=m["role"],
                content=m["content"],
                code_blocks=[CodeBlock(**blk) for blk in json.loads(m["code_blocks_json"])],
                created_at=m["created_at"],
            )
            for m in msg_rows
        ]
        return UnifiedConversation(
            id=row["id"],
            external_id=row["external_id"],
            source=row["source"],
            source_model=row["source_model"],
            title=row["title"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
            messages=messages,
            tags=json.loads(row["tags_json"]),
            summary=row["summary"],
            domain=row["domain"],
            subdomain=row["subdomain"],
            entities=[e["name"] for e in entity_rows],
            content_hash=row["content_hash"],
            enrichment_status=row["enrichment_status"],
            raw_path=row["raw_path"],
        )

    def search_conversations(self, query: str, source: str | None = None, limit: int = 50) -> list[dict]:
        """Full-text search via SQLite FTS5 with optional source filter."""
        safe_query = query.strip().replace('"', '""')
        if not safe_query:
            return []

        fts_expr = f'"{safe_query}"'
        sql = """
            SELECT c.id, c.source, c.title, c.domain, c.subdomain, c.summary, c.created_at,
                   bm25(conversations_fts) AS rank
            FROM conversations_fts
            JOIN conversations c ON c.id = conversations_fts.conversation_id
            WHERE conversations_fts MATCH ?
        """
        params: list[object] = [fts_expr]
        if source:
            sql += " AND c.source = ?"
            params.append(source)
        sql += " ORDER BY rank LIMIT ?"
        params.append(limit)

        with self.connection() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [dict(row) for row in rows]

    def get_stats(self) -> DatabaseStats:
        """Return aggregated counts grouped by source and domain."""
        with self.connection() as conn:
            total_conversations = conn.execute("SELECT COUNT(*) FROM conversations").fetchone()[0]
            total_messages = conn.execute("SELECT COUNT(*) FROM messages").fetchone()[0]
            total_entities = conn.execute("SELECT COUNT(*) FROM entities").fetchone()[0]
            total_links = conn.execute("SELECT COUNT(*) FROM conversation_links").fetchone()[0]
            total_projects = conn.execute("SELECT COUNT(*) FROM projects").fetchone()[0]

            source_rows = conn.execute(
                "SELECT source, COUNT(*) AS cnt FROM conversations GROUP BY source"
            ).fetchall()
            domain_rows = conn.execute(
                "SELECT COALESCE(domain, 'Unclassified') AS d, COUNT(*) AS cnt FROM conversations GROUP BY d"
            ).fetchall()

        return DatabaseStats(
            total_conversations=total_conversations,
            total_messages=total_messages,
            total_entities=total_entities,
            total_links=total_links,
            total_projects=total_projects,
            by_source={r["source"]: r["cnt"] for r in source_rows},
            by_domain={r["d"]: r["cnt"] for r in domain_rows},
        )

    def record_import_run(
        self,
        *,
        source: str,
        input_path: str,
        total_seen: int,
        inserted: int,
        skipped_duplicates: int,
        skipped_empty: int,
        started_at: str,
        finished_at: str,
    ) -> int:
        """Persist an audit entry in import_runs and return its row ID."""
        with self.connection() as conn:
            cursor = conn.execute(
                """
                INSERT INTO import_runs (
                    source, input_path, total_seen, inserted,
                    skipped_duplicates, skipped_empty, started_at, finished_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    source,
                    input_path,
                    total_seen,
                    inserted,
                    skipped_duplicates,
                    skipped_empty,
                    started_at,
                    finished_at,
                ),
            )
            return int(cursor.lastrowid)

    def list_conversations(
        self,
        *,
        only_pending: bool = False,
        include_messages: bool = True,
    ) -> list[UnifiedConversation]:
        """Load conversations (optionally filtered by enrichment_status != 'processed')."""
        sql = "SELECT id FROM conversations"
        if only_pending:
            sql += " WHERE enrichment_status != 'processed'"
        sql += " ORDER BY created_at DESC"

        with self.connection() as conn:
            ids = [r["id"] for r in conn.execute(sql).fetchall()]

        if include_messages:
            result: list[UnifiedConversation] = []
            for cid in ids:
                conv = self.get_conversation(cid)
                if conv is not None:
                    result.append(conv)
            return result

        with self.connection() as conn:
            rows = conn.execute(
                "SELECT * FROM conversations"
                + (" WHERE enrichment_status != 'processed'" if only_pending else "")
                + " ORDER BY created_at DESC"
            ).fetchall()
            entity_map: dict[str, list[str]] = {}
            for erow in conn.execute(
                """
                SELECT ce.conversation_id, e.name
                FROM conversation_entities ce
                JOIN entities e ON e.id = ce.entity_id
                ORDER BY e.name ASC
                """
            ).fetchall():
                entity_map.setdefault(erow["conversation_id"], []).append(erow["name"])

        return [
            UnifiedConversation(
                id=row["id"],
                external_id=row["external_id"],
                source=row["source"],
                source_model=row["source_model"],
                title=row["title"],
                created_at=row["created_at"],
                updated_at=row["updated_at"],
                messages=[],
                tags=json.loads(row["tags_json"]),
                summary=row["summary"],
                domain=row["domain"],
                subdomain=row["subdomain"],
                entities=entity_map.get(row["id"], []),
                content_hash=row["content_hash"],
                enrichment_status=row["enrichment_status"],
                raw_path=row["raw_path"],
            )
            for row in rows
        ]

    def update_conversation_enrichment(
        self,
        *,
        conversation_id: str,
        domain: str,
        subdomain: str,
        entities: list[str],
        tags: list[str],
        summary: str,
    ) -> None:
        """Persist classification results, replace entity links, and refresh FTS5 index."""
        with self.connection() as conn:
            conn.execute(
                """
                UPDATE conversations
                SET domain = ?, subdomain = ?, tags_json = ?, summary = ?, enrichment_status = 'processed'
                WHERE id = ?
                """,
                (domain, subdomain, json.dumps(tags, ensure_ascii=False), summary, conversation_id),
            )
            conn.execute("DELETE FROM conversation_entities WHERE conversation_id = ?", (conversation_id,))
            if entities:
                self._attach_entities(conn, conversation_id, entities)

        conv = self.get_conversation(conversation_id)
        if conv is not None:
            with self.connection() as conn:
                self._sync_fts_row(conn, conv)

    def replace_links(self, links: list[ConversationLink]) -> int:
        """Replace computed graph links inside a single transaction and return inserted count."""
        with self.connection() as conn:
            conn.execute("DELETE FROM conversation_links")
            count = 0
            for link in links:
                src, dst = link.source_id, link.target_id
                if src == dst:
                    continue
                if link.link_type != "explicit_wikilink" and src > dst:
                    src, dst = dst, src
                conn.execute(
                    """
                    INSERT INTO conversation_links (
                        source_id, target_id, link_type, weight, shared_entities_json
                    ) VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(source_id, target_id, link_type) DO UPDATE SET
                        weight = excluded.weight,
                        shared_entities_json = excluded.shared_entities_json
                    """,
                    (
                        src,
                        dst,
                        link.link_type,
                        link.weight,
                        json.dumps(link.shared_entities, ensure_ascii=False),
                    ),
                )
                count += 1
        return count

    def get_all_links(self) -> list[ConversationLink]:
        """Return all persisted graph edges ordered by weight descending."""
        with self.connection() as conn:
            rows = conn.execute(
                """
                SELECT source_id, target_id, link_type, weight, shared_entities_json
                FROM conversation_links
                ORDER BY weight DESC
                """
            ).fetchall()
        return [
            ConversationLink(
                source_id=r["source_id"],
                target_id=r["target_id"],
                link_type=r["link_type"],
                weight=float(r["weight"]),
                shared_entities=json.loads(r["shared_entities_json"]),
            )
            for r in rows
        ]

    def get_links_for_conversation(self, conversation_id: str) -> list[dict]:
        """Return neighbor conversations and link metadata for a specific conversation."""
        with self.connection() as conn:
            rows = conn.execute(
                """
                SELECT
                    CASE WHEN l.source_id = ? THEN l.target_id ELSE l.source_id END AS neighbor_id,
                    l.link_type,
                    l.weight,
                    l.shared_entities_json,
                    c.title AS neighbor_title,
                    c.source AS neighbor_source,
                    c.domain AS neighbor_domain,
                    c.subdomain AS neighbor_subdomain
                FROM conversation_links l
                JOIN conversations c
                  ON c.id = CASE WHEN l.source_id = ? THEN l.target_id ELSE l.source_id END
                WHERE l.source_id = ? OR l.target_id = ?
                ORDER BY l.weight DESC
                """,
                (conversation_id, conversation_id, conversation_id, conversation_id),
            ).fetchall()
        return [
            {
                "id": r["neighbor_id"],
                "title": r["neighbor_title"],
                "source": r["neighbor_source"],
                "domain": r["neighbor_domain"],
                "subdomain": r["neighbor_subdomain"],
                "link_type": r["link_type"],
                "weight": float(r["weight"]),
                "shared_entities": json.loads(r["shared_entities_json"]),
            }
            for r in rows
        ]

    def upsert_projects(self, projects: list[ProjectInfo]) -> int:
        """Upsert synced GitHub/local projects into SQLite."""
        with self.connection() as conn:
            for proj in projects:
                conn.execute(
                    """
                    INSERT INTO projects (
                        id, slug, name, description, readme_summary, github_url, homepage_url,
                        primary_language, topics_json, aliases_json, stars, is_private, domain, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        name = excluded.name,
                        description = excluded.description,
                        readme_summary = excluded.readme_summary,
                        github_url = excluded.github_url,
                        homepage_url = excluded.homepage_url,
                        primary_language = excluded.primary_language,
                        topics_json = excluded.topics_json,
                        aliases_json = excluded.aliases_json,
                        stars = excluded.stars,
                        is_private = excluded.is_private,
                        domain = excluded.domain,
                        updated_at = excluded.updated_at
                    """,
                    (
                        proj.id,
                        proj.slug,
                        proj.name,
                        proj.description,
                        proj.readme_summary,
                        proj.github_url,
                        proj.homepage_url,
                        proj.primary_language,
                        json.dumps(proj.topics, ensure_ascii=False),
                        json.dumps(proj.aliases, ensure_ascii=False),
                        proj.stars,
                        1 if proj.is_private else 0,
                        proj.domain,
                        proj.updated_at,
                    ),
                )
        return len(projects)

    def replace_project_links(self, pairs: list[tuple[str, str, str, float]]) -> int:
        """Replace project <-> conversation links inside a transaction."""
        with self.connection() as conn:
            conn.execute("DELETE FROM project_conversations")
            conn.executemany(
                """
                INSERT OR IGNORE INTO project_conversations (
                    project_id, conversation_id, match_reason, weight
                ) VALUES (?, ?, ?, ?)
                """,
                pairs,
            )
        return len(pairs)

    def list_projects(self) -> list[ProjectInfo]:
        """Return all synced projects with linked conversation IDs."""
        with self.connection() as conn:
            rows = conn.execute(
                "SELECT * FROM projects ORDER BY stars DESC, updated_at DESC, name ASC"
            ).fetchall()
            link_rows = conn.execute(
                "SELECT project_id, conversation_id FROM project_conversations ORDER BY weight DESC"
            ).fetchall()

        linked_map: dict[str, list[str]] = {}
        for lr in link_rows:
            linked_map.setdefault(lr["project_id"], []).append(lr["conversation_id"])

        return [
            ProjectInfo(
                id=r["id"],
                slug=r["slug"],
                name=r["name"],
                description=r["description"],
                readme_summary=r["readme_summary"],
                github_url=r["github_url"],
                homepage_url=r["homepage_url"],
                primary_language=r["primary_language"],
                topics=json.loads(r["topics_json"]),
                aliases=json.loads(r["aliases_json"]),
                stars=int(r["stars"]),
                is_private=bool(r["is_private"]),
                domain=r["domain"],
                updated_at=r["updated_at"],
                linked_conversation_ids=linked_map.get(r["id"], []),
            )
            for r in rows
        ]

    def get_project_links(self) -> list[tuple[str, str, str, float]]:
        """Return all (project_id, conversation_id, match_reason, weight) tuples."""
        with self.connection() as conn:
            rows = conn.execute(
                "SELECT project_id, conversation_id, match_reason, weight FROM project_conversations"
            ).fetchall()
        return [
            (r["project_id"], r["conversation_id"], r["match_reason"], float(r["weight"]))
            for r in rows
        ]
