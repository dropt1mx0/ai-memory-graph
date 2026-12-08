"""CLI entrypoint for classifying conversations, building graph links, and exporting Obsidian Vault."""

import argparse
import json
from pathlib import Path

from app.config import settings
from app.db.database import DatabaseManager
from app.enrichment.service import run_enrichment_pipeline
from app.exporter.obsidian import ObsidianVaultExporter


def build_arg_parser() -> argparse.ArgumentParser:
    """Build CLI argument parser for enrichment and vault export."""
    parser = argparse.ArgumentParser(description="Classify conversations and export Obsidian Vault.")
    parser.add_argument(
        "--db-path",
        type=Path,
        default=settings.database_path,
        help="Path to SQLite database.",
    )
    parser.add_argument(
        "--export-vault",
        type=Path,
        default=None,
        help="Output directory for Obsidian Markdown vault (optional).",
    )
    parser.add_argument(
        "--provider",
        choices=["ollama", "openai", "gemini", "heuristic"],
        default=None,
        help="Override LLM provider from settings.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Re-classify already processed conversations.",
    )
    return parser


def main() -> int:
    """Execute enrichment pipeline and optional Obsidian vault export."""
    args = build_arg_parser().parse_args()
    db = DatabaseManager(args.db_path.expanduser())
    db.init_schema()

    enrich_result = run_enrichment_pipeline(
        db,
        force=args.force,
        provider=args.provider,
    )
    output: dict[str, object] = {"enrichment": enrich_result.model_dump()}

    if args.export_vault is not None:
        exporter = ObsidianVaultExporter(args.export_vault.expanduser())
        export_result = exporter.export(db)
        output["export"] = export_result.model_dump()

    print(json.dumps(output, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
