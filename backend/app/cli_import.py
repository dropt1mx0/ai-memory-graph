"""CLI importer for AI Memory Graph exports and local agent sessions."""

import argparse
import json
from pathlib import Path

from app.config import settings
from app.db.database import DatabaseManager
from app.parsers.registry import ImportRunResult, SourceHint, ingest_path


def build_arg_parser() -> argparse.ArgumentParser:
    """Create CLI argument parser."""
    parser = argparse.ArgumentParser(description="Import AI chat exports and local CLI agent logs.")
    parser.add_argument(
        "--source",
        choices=["auto", "chatgpt", "claude", "gemini", "codex", "agent"],
        default="auto",
        help="Explicit source parser or 'auto' detection (default: auto).",
    )
    parser.add_argument(
        "--path",
        type=Path,
        default=None,
        help="File or directory to import.",
    )
    parser.add_argument(
        "--codex-local",
        action="store_true",
        help="Import sessions directly from ~/.codex/sessions.",
    )
    parser.add_argument(
        "--scan-local",
        action="store_true",
        help="Scan all directories configured in LOCAL_AGENT_PATHS.",
    )
    parser.add_argument(
        "--db-path",
        type=Path,
        default=settings.database_path,
        help="Override SQLite database path.",
    )
    return parser


def main() -> int:
    """Run CLI import and print JSON summary."""
    args = build_arg_parser().parse_args()
    db = DatabaseManager(args.db_path)
    db.init_schema()

    runs: list[ImportRunResult] = []
    if args.codex_local:
        codex_dir = Path("~/.codex/sessions").expanduser()
        runs.append(ingest_path(db, codex_dir, source="codex"))
    if args.scan_local:
        for agent_dir in settings.parsed_agent_paths():
            if agent_dir.exists():
                runs.append(ingest_path(db, agent_dir, source="auto"))
    if args.path is not None:
        source_hint: SourceHint = args.source
        runs.append(ingest_path(db, args.path.expanduser(), source=source_hint))

    if not runs:
        print("Specify --path <file_or_dir>, --codex-local, or --scan-local.")
        return 1

    output = {
        "runs": [r.model_dump() for r in runs],
        "stats": db.get_stats().model_dump(),
    }
    print(json.dumps(output, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
