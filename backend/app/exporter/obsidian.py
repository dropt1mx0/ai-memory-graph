"""Obsidian Vault Markdown exporter with YAML frontmatter, WikiLinks, and _Index.md MOC."""

import hashlib
import re
from collections import Counter, defaultdict
from pathlib import Path

import yaml
from pydantic import BaseModel

from app.db.database import DatabaseManager
from app.models.schemas import UnifiedConversation

INVALID_FS_CHARS_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]+')
MULTI_SPACE_RE = re.compile(r"\s+")


def _safe_segment(raw: str, fallback: str = "General", max_len: int = 60) -> str:
    """Sanitize a folder or filename segment while preserving Cyrillic and Latin characters."""
    cleaned = raw.replace("/", " - ").replace("\\", " - ")
    cleaned = INVALID_FS_CHARS_RE.sub("", cleaned)
    cleaned = MULTI_SPACE_RE.sub(" ", cleaned).strip(" ._-")
    if not cleaned:
        return fallback
    return cleaned[:max_len].strip(" ._-") or fallback


def _short_id(conv_id: str) -> str:
    """Return a deterministic 8-char alphanumeric ID suffix for unique Obsidian filenames."""
    return hashlib.sha1(conv_id.encode("utf-8")).hexdigest()[:8]


class ExportResult(BaseModel):
    """Summary returned after exporting the SQLite database to an Obsidian vault."""

    vault_path: str
    exported_files: int
    domains_count: int
    index_file: str


class ObsidianVaultExporter:
    """Export enriched conversations and graph links into an Obsidian-compatible folder tree."""

    def __init__(self, vault_path: Path) -> None:
        self.vault_path = vault_path

    def export(self, db: DatabaseManager) -> ExportResult:
        """Write all conversations and _Index.md to vault_path."""
        self.vault_path.mkdir(parents=True, exist_ok=True)
        conversations = db.list_conversations(only_pending=False, include_messages=True)

        # Precompute target note stems so WikiLinks resolve cleanly across folders in Obsidian
        note_paths: dict[str, Path] = {}
        note_stems: dict[str, str] = {}
        for conv in conversations:
            domain_dir = _safe_segment(conv.domain or "Unclassified", "Unclassified")
            subdomain_dir = _safe_segment(conv.subdomain or "General", "General")
            date_prefix = conv.created_at.strftime("%Y-%m-%d")
            title_slug = _safe_segment(conv.title, "Untitled", max_len=55)
            filename = f"{date_prefix}_{title_slug}_{_short_id(conv.id)}.md"
            rel_path = Path(domain_dir) / subdomain_dir / filename
            note_paths[conv.id] = rel_path
            note_stems[conv.id] = rel_path.stem

        # Build adjacency map from persisted conversation_links
        neighbors_map: dict[str, list[dict]] = defaultdict(list)
        conv_by_id = {c.id: c for c in conversations}
        for link in db.get_all_links():
            if link.source_id not in conv_by_id or link.target_id not in conv_by_id:
                continue
            neighbors_map[link.source_id].append(
                {
                    "id": link.target_id,
                    "title": conv_by_id[link.target_id].title,
                    "source": conv_by_id[link.target_id].source,
                    "link_type": link.link_type,
                    "weight": link.weight,
                    "shared_entities": link.shared_entities,
                }
            )
            neighbors_map[link.target_id].append(
                {
                    "id": link.source_id,
                    "title": conv_by_id[link.source_id].title,
                    "source": conv_by_id[link.source_id].source,
                    "link_type": link.link_type,
                    "weight": link.weight,
                    "shared_entities": link.shared_entities,
                }
            )

        # Remove previously exported .md notes so re-classified notes do not leave stale duplicates
        for old_md in self.vault_path.rglob("*.md"):
            if ".obsidian" in old_md.parts:
                continue
            old_md.unlink()
        for folder in sorted(self.vault_path.rglob("*"), reverse=True):
            if folder.is_dir() and ".obsidian" not in folder.parts and not any(folder.iterdir()):
                folder.rmdir()

        for conv in conversations:
            rel_path = note_paths[conv.id]
            abs_path = self.vault_path / rel_path
            abs_path.parent.mkdir(parents=True, exist_ok=True)
            md_text = self._render_note(
                conv=conv,
                neighbors=neighbors_map.get(conv.id, []),
                note_stems=note_stems,
            )
            abs_path.write_text(md_text, encoding="utf-8")

        index_path = self.vault_path / "_Index.md"
        index_path.write_text(
            self._render_index(conversations, note_stems),
            encoding="utf-8",
        )

        domains = {c.domain or "Unclassified" for c in conversations}
        return ExportResult(
            vault_path=str(self.vault_path),
            exported_files=len(conversations),
            domains_count=len(domains),
            index_file=str(index_path),
        )

    @staticmethod
    def _render_note(
        *,
        conv: UnifiedConversation,
        neighbors: list[dict],
        note_stems: dict[str, str],
    ) -> str:
        """Render a single conversation into Markdown with YAML frontmatter and WikiLinks."""
        frontmatter = {
            "id": conv.id,
            "title": conv.title,
            "source": conv.source,
            "model": conv.source_model or "unknown",
            "created_at": conv.created_at.isoformat(),
            "domain": conv.domain or "Unclassified",
            "subdomain": conv.subdomain or "General",
            "tags": conv.tags,
            "entities": conv.entities,
        }
        yaml_block = yaml.safe_dump(frontmatter, allow_unicode=True, sort_keys=False).strip()

        lines: list[str] = [
            "---",
            yaml_block,
            "---",
            "",
            f"# {conv.title}",
            "",
            "> [!info] Саммари",
            f"> {conv.summary or 'Саммари ещё не сгенерировано.'}",
            "",
            "## Связанные диалоги",
        ]

        if conv.entities:
            entity_links = " · ".join(f"[[{ent}]]" for ent in conv.entities)
            lines.append(f"**Сущности:** {entity_links}")
            lines.append("")

        if neighbors:
            sorted_neighbors = sorted(neighbors, key=lambda n: n["weight"], reverse=True)
            seen_ids: set[str] = set()
            for nb in sorted_neighbors:
                if nb["id"] in seen_ids:
                    continue
                seen_ids.add(nb["id"])
                stem = note_stems.get(nb["id"], nb["id"])
                shared = f" — общие: {', '.join(nb['shared_entities'])}" if nb["shared_entities"] else ""
                lines.append(
                    f"- [[{stem}|{nb['title']}]] (`{nb['source']}`, {nb['link_type']}, вес {nb['weight']:.2f}{shared})"
                )
        else:
            lines.append("- *Пока нет связанных диалогов.*")

        lines.extend(["", "## Диалог", ""])

        for msg in conv.messages:
            if msg.role == "user":
                heading = "### 👤 User"
            elif msg.role == "assistant":
                heading = "### 🤖 Assistant"
            else:
                heading = f"### ⚙️ {msg.role.title()}"
            lines.append(heading)
            lines.append("")
            lines.append(msg.content.strip())
            lines.append("")

        return "\n".join(lines).rstrip() + "\n"

    @staticmethod
    def _render_index(
        conversations: list[UnifiedConversation],
        note_stems: dict[str, str],
    ) -> str:
        """Render root _Index.md MOC dashboard."""
        by_source = Counter(c.source for c in conversations)
        by_entity = Counter(ent for c in conversations for ent in c.entities)
        tree: dict[str, dict[str, list[UnifiedConversation]]] = defaultdict(lambda: defaultdict(list))
        for conv in conversations:
            tree[conv.domain or "Unclassified"][conv.subdomain or "General"].append(conv)

        lines: list[str] = [
            "---",
            "title: AI Memory Graph — Index",
            f"total_conversations: {len(conversations)}",
            "---",
            "",
            "# 🧠 AI Memory Graph — Map of Content",
            "",
            "> [!abstract] Статистика базы знаний",
            f"> Всего диалогов: **{len(conversations)}**",
        ]
        if by_source:
            source_summary = ", ".join(f"`{src}`: {cnt}" for src, cnt in sorted(by_source.items()))
            lines.append(f"> Источники: {source_summary}")
        lines.append("")

        if by_entity:
            lines.append("## Ключевые хабы (Entities)")
            lines.append("")
            top_entities = " · ".join(f"[[{name}]] ({cnt})" for name, cnt in by_entity.most_common(20))
            lines.append(top_entities)
            lines.append("")

        lines.append("## Карта доменов и поддоменов")
        lines.append("")
        for domain in sorted(tree):
            lines.append(f"### 📁 {domain}")
            for subdomain in sorted(tree[domain]):
                items = sorted(tree[domain][subdomain], key=lambda c: c.created_at, reverse=True)
                lines.append(f"#### 📂 {subdomain} ({len(items)})")
                for conv in items:
                    stem = note_stems[conv.id]
                    date_str = conv.created_at.strftime("%Y-%m-%d")
                    lines.append(f"- [[{stem}|{conv.title}]] — `{conv.source}` ({date_str})")
                lines.append("")

        return "\n".join(lines).rstrip() + "\n"
