"""Sync user's GitHub repositories & READMEs into SQLite and link them to AI conversations."""

import base64
import json
import re
import subprocess
from pathlib import Path
from typing import Any

import httpx
from pydantic import BaseModel

from app.config import settings
from app.db.database import DatabaseManager
from app.models.schemas import ProjectInfo, UnifiedConversation

HTML_TAG_RE = re.compile(r"<[^>]+>")
MD_IMAGE_LINK_RE = re.compile(r"!\[[^\]]*\]\([^)]+\)|\[!\[[^\]]*\]\([^)]+\)\]\([^)]+\)")
MD_LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]+\)")
WHITESPACE_RE = re.compile(r"\s+")

# Optional local project aliases; override or extend via data/repo_aliases.json if needed
REPO_ALIASES: dict[str, list[str]] = {}

SKIP_REPOS: set[str] = set()


class ProjectSyncResult(BaseModel):
    """Metrics returned after syncing GitHub projects and linking conversations."""

    username: str
    projects_synced: int
    project_links_created: int


def _clean_readme_summary(raw_md: str, max_chars: int = 360) -> str:
    """Extract clean readable summary sentences from a GitHub README markdown file."""
    if not raw_md.strip():
        return ""
    lines: list[str] = []
    for raw_line in raw_md.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("```"):
            continue
        if line.startswith("#") or line.startswith("---") or line.startswith("===") or line.startswith("|"):
            continue
        if "[![" in line or line.startswith("<img") or line.startswith("<div") or line.startswith("</div"):
            continue
        if line.startswith("<p") or line.startswith("</p") or line.startswith("<a "):
            continue
        cleaned = MD_IMAGE_LINK_RE.sub("", line)
        cleaned = HTML_TAG_RE.sub("", cleaned)
        cleaned = MD_LINK_RE.sub(r"\1", cleaned)
        cleaned = cleaned.replace("**", "").replace("`", "").strip(" -•>*")
        cleaned = WHITESPACE_RE.sub(" ", cleaned).strip()
        if len(cleaned) >= 24:
            lines.append(cleaned)
        if sum(len(l) for l in lines) >= max_chars:
            break

    summary = " ".join(lines)
    if len(summary) > max_chars:
        summary = summary[: max_chars - 3].rstrip() + "..."
    return summary


def _infer_project_domain(repo_name: str, description: str, lang: str | None, topics: list[str]) -> str:
    """Assign each project to one of the root domains for unified clustering."""
    blob = f"{repo_name} {description} {lang or ''} {' '.join(topics)}".lower()
    if any(k in blob for k in ("3d", "forge3d", "tiermap", "stadium", "glyph", "detailing", "pest", "portfolio", "shader")):
        return "Дизайн и 3D"
    if any(k in blob for k in ("lead", "parslead", "store", "taskhub", "bot", "trading", "polymarket", "crypto", "idea-validator")):
        return "Работа и Фриланс"
    if any(k in blob for k in ("reframe", "skill", "ai-memory")):
        return "Проекты и Идеи"
    return "Код"


def _fetch_repos_via_gh(username: str) -> list[dict[str, Any]]:
    """Fetch repository metadata and README excerpts using authenticated gh CLI."""
    cmd = [
        "gh",
        "repo",
        "list",
        username,
        "--limit",
        "50",
        "--json",
        "name,description,url,primaryLanguage,stargazerCount,isPrivate,updatedAt,repositoryTopics,homepageUrl",
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=20, check=True)
    repos = json.loads(proc.stdout)

    for repo in repos:
        name = repo["name"]
        if name in SKIP_REPOS:
            continue
        try:
            readme_proc = subprocess.run(
                ["gh", "api", f"repos/{username}/{name}/readme", "--jq", ".content"],
                capture_output=True,
                text=True,
                timeout=8,
            )
            if readme_proc.returncode == 0 and readme_proc.stdout.strip():
                decoded = base64.b64decode(readme_proc.stdout.strip()).decode("utf-8", errors="ignore")
                repo["_readme_raw"] = decoded
        except Exception:
            pass
    return repos


def _fetch_repos_via_rest(username: str) -> list[dict[str, Any]]:
    """Fallback public GitHub REST API fetch when gh CLI is unavailable."""
    with httpx.Client(timeout=15.0) as client:
        resp = client.get(
            f"https://api.github.com/users/{username}/repos",
            params={"per_page": 50, "sort": "updated"},
            headers={"Accept": "application/vnd.github+json"},
        )
        resp.raise_for_status()
        items = resp.json()

    repos: list[dict[str, Any]] = []
    for item in items:
        repos.append(
            {
                "name": item["name"],
                "description": item.get("description") or "",
                "url": item["html_url"],
                "homepageUrl": item.get("homepage") or "",
                "primaryLanguage": {"name": item["language"]} if item.get("language") else None,
                "stargazerCount": item.get("stargazers_count", 0),
                "isPrivate": item.get("private", False),
                "updatedAt": item.get("updated_at"),
                "repositoryTopics": [{"name": t} for t in (item.get("topics") or [])],
            }
        )
    return repos


def _match_project_conversations(
    projects: list[ProjectInfo],
    conversations: list[UnifiedConversation],
) -> list[tuple[str, str, str, float]]:
    """Link each project to AI conversations mentioning the project name or aliases."""
    links: list[tuple[str, str, str, float]] = []
    for proj in projects:
        terms = {proj.slug.lower(), proj.name.lower(), *(a.lower() for a in proj.aliases)}
        terms = {t for t in terms if len(t) >= 4}
        if not terms:
            continue

        for conv in conversations:
            title_lower = conv.title.lower()
            entities_lower = " ".join(conv.entities).lower()
            raw_path_lower = (conv.raw_path or "").lower()
            first_msg = next((m.content[:800].lower() for m in conv.messages if m.role == "user"), "")

            matched_reason = None
            weight = 0.0
            for term in terms:
                if term in title_lower:
                    matched_reason = "title_alias"
                    weight = 0.95
                    break
                if term in entities_lower or term in raw_path_lower:
                    matched_reason = "entity_match"
                    weight = 0.85
                elif term in first_msg and weight < 0.72:
                    matched_reason = "content_mention"
                    weight = 0.72

            if matched_reason:
                links.append((proj.id, conv.id, matched_reason, weight))
    return links


def _resolve_gh_username() -> str:
    """Resolve currently authenticated GitHub username via gh CLI when not configured."""
    try:
        proc = subprocess.run(
            ["gh", "api", "user", "--jq", ".login"],
            capture_output=True,
            text=True,
            timeout=5,
            check=True,
        )
        return proc.stdout.strip()
    except Exception:
        return ""


def sync_github_projects(
    db: DatabaseManager,
    *,
    username: str | None = None,
) -> ProjectSyncResult:
    """Fetch GitHub repos for username, store in SQLite, and link to matching conversations."""
    target_user = (username or settings.github_username or _resolve_gh_username()).strip()
    if not target_user:
        return ProjectSyncResult(username="", projects_synced=0, project_links_created=0)

    raw_repos: list[dict[str, Any]] = []
    try:
        raw_repos = _fetch_repos_via_gh(target_user)
    except Exception:
        try:
            raw_repos = _fetch_repos_via_rest(target_user)
        except Exception:
            raw_repos = []

    projects: list[ProjectInfo] = []
    for item in raw_repos:
        name = str(item.get("name") or "").strip()
        if not name or name in SKIP_REPOS or name.lower() == target_user.lower():
            continue

        key = name.lower()
        raw_desc = str(item.get("description") or "").strip()
        readme_summary = _clean_readme_summary(str(item.get("_readme_raw") or ""))
        if not raw_desc and readme_summary:
            raw_desc = readme_summary.split(". ")[0].strip()

        lang_obj = item.get("primaryLanguage")
        primary_lang = lang_obj.get("name") if isinstance(lang_obj, dict) else None
        topics = [
            str(t.get("name"))
            for t in (item.get("repositoryTopics") or [])
            if isinstance(t, dict) and t.get("name")
        ]
        aliases = REPO_ALIASES.get(key, [key])
        if key not in aliases:
            aliases = [key, *aliases]

        # Check if a local directory with README exists for private repos without README fetched
        if not readme_summary:
            try:
                home_entries = list(Path.home().iterdir())
            except OSError:
                home_entries = []
            for candidate in home_entries:
                if candidate.is_dir() and candidate.name.lower() in aliases:
                    local_readme = candidate / "README.md"
                    if local_readme.exists():
                        readme_summary = _clean_readme_summary(
                            local_readme.read_text(encoding="utf-8", errors="ignore")
                        )
                        break

        projects.append(
            ProjectInfo(
                id=f"gh:{target_user}/{name}",
                slug=name,
                name=name.rstrip("-").replace("-", " ") if name.endswith("-") else name,
                description=raw_desc or f"Проект {name} ({primary_lang or 'Software'})",
                readme_summary=readme_summary or raw_desc or f"Репозиторий {target_user}/{name}.",
                github_url=str(item.get("url") or f"https://github.com/{target_user}/{name}"),
                homepage_url=str(item.get("homepageUrl") or "") or None,
                primary_language=primary_lang,
                topics=topics,
                aliases=aliases,
                stars=int(item.get("stargazerCount") or 0),
                is_private=bool(item.get("isPrivate", False)),
                domain=_infer_project_domain(name, f"{raw_desc} {readme_summary}", primary_lang, topics),
                updated_at=item.get("updatedAt"),
            )
        )

    if projects:
        db.upsert_projects(projects)

    all_projects = db.list_projects()
    all_conversations = db.list_conversations(only_pending=False, include_messages=True)
    pairs = _match_project_conversations(all_projects, all_conversations)
    links_created = db.replace_project_links(pairs)

    return ProjectSyncResult(
        username=target_user,
        projects_synced=len(projects),
        project_links_created=links_created,
    )
