"""Shared enrichment pipeline orchestrating classification and graph linking."""

from pydantic import BaseModel

from app.config import Settings, settings
from app.db.database import DatabaseManager
from app.enrichment.classifier import ConversationClassifier, ProviderType
from app.enrichment.linker import GraphLinker


class EnrichmentRunResult(BaseModel):
    """Metrics emitted by run_enrichment_pipeline."""

    provider: str
    classified_count: int
    total_conversations: int
    links_created: int
    by_domain: dict[str, int]


def run_enrichment_pipeline(
    db: DatabaseManager,
    *,
    force: bool = False,
    provider: ProviderType | None = None,
    app_settings: Settings = settings,
) -> EnrichmentRunResult:
    """Classify pending (or all if force=True) conversations and rebuild graph links."""
    classifier = ConversationClassifier(app_settings=app_settings, provider=provider)
    targets = db.list_conversations(only_pending=not force, include_messages=True)

    classified_count = 0
    for conv in targets:
        payload = classifier.classify(conv)
        db.update_conversation_enrichment(
            conversation_id=conv.id,
            domain=payload.domain,
            subdomain=payload.subdomain,
            entities=payload.entities,
            tags=payload.tags,
            summary=payload.summary,
        )
        classified_count += 1

    all_conversations = db.list_conversations(only_pending=False, include_messages=True)
    linker = GraphLinker()
    links = linker.build_links(all_conversations)
    links_created = db.replace_links(links)
    stats = db.get_stats()

    return EnrichmentRunResult(
        provider=classifier.provider,
        classified_count=classified_count,
        total_conversations=stats.total_conversations,
        links_created=links_created,
        by_domain=stats.by_domain,
    )
