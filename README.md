<div align="center">

# AI Memory Graph

**Local Obsidian-style Knowledge Graph & 3D Mindspace for your AI conversations.**  
Aggregate, classify, link, and explore histories from **ChatGPT**, **Claude**, **Gemini Takeout**, and local CLI agents (`Codex`, `Antigravity`, `Claude Code`) in a unified SQLite FTS5 knowledge vault.

![Python](https://img.shields.io/badge/backend-FastAPI%20%2B%20SQLite%20FTS5-009688?style=flat-square)
![React](https://img.shields.io/badge/frontend-React%2018%20%2B%20Three.js-61dafb?style=flat-square)
![Graph](https://img.shields.io/badge/graph-react--force--graph--2d-f59e0b?style=flat-square)
![LLM](https://img.shields.io/badge/enrichment-Ollama%20%7C%20OpenAI%20%7C%20Gemini%20%7C%20Heuristic-8b5cf6?style=flat-square)

</div>

---

## Key Features

- **Multi-Source Ingestion (`backend/app/parsers/`)**
  - Supports **ChatGPT** (`conversations.json`), **Claude** (`conversations.json`), **Gemini Takeout** (`Activity.json`), Markdown vaults, ZIP archives (with path-traversal protection), and local CLI agent logs (`~/.codex/sessions`, `~/.gemini/antigravity-cli/brain`, `~/.claude/projects`).
  - Automatic content-hash deduplication and token-budget trimming for multi-thousand-line coding sessions.
- **2-Tier Taxonomy & Semantic Graph Linking (`backend/app/enrichment/`)**
  - Classifies conversations into root **Domains** and **Subdomains**, extracts canonical entities & kebab-case tags, and generates backlinks via shared entities and TF-IDF cosine similarity.
  - Supports **Ollama**, **OpenAI**, **Gemini**, and an offline zero-cost **Heuristic** classifier.
- **Interactive 2D Graph + 3D Mindspace (`frontend/src/`)**
  - Explore knowledge clusters with `react-force-graph-2d`, inspect backlinks and Markdown code blocks with syntax highlighting, and fly through a Three.js 3D Mindspace view.
- **Projects Atlas (`backend/app/projects/`)**
  - Optionally syncs your GitHub repositories (`gh` CLI or public GitHub REST API) and automatically links conversations to the projects they mention.
- **Obsidian Vault Exporter (`backend/app/exporter/`)**
  - Exports structured Markdown notes with `[[wikilinks]]`, YAML frontmatter, and `_Index.md` to `vault_export/`.

---

## Architecture

```text
ai-memory-graph/
├── backend/
│   ├── app/
│   │   ├── main.py            # FastAPI routes (/api/graph, /api/import, /api/enrich, /api/projects, /api/search)
│   │   ├── config.py          # Pydantic BaseSettings (.env configuration)
│   │   ├── db/                # SQLite + FTS5 schema & DatabaseManager
│   │   ├── parsers/           # ChatGPT, Claude, Gemini, local CLI agent parsers
│   │   ├── enrichment/        # LLM/heuristic classifier & cosine/entity linker
│   │   ├── projects/          # GitHub Projects Atlas sync & conversation matcher
│   │   └── exporter/          # Obsidian Markdown vault exporter
│   └── tests/                 # Pytest suite (parsers, enrichment, core, projects)
├── frontend/                  # Vite + React + Tailwind + react-force-graph-2d + Three.js
├── sample_data/               # Sanitized sample exports for quick testing
├── .env.example               # Environment template
└── run.sh                     # One-command dev launcher (backend :8000 + frontend :5173)
```

---

## Quick Start

### One-Command Launch

```bash
chmod +x run.sh
./run.sh
```

- **Frontend (Vite + React):** `http://127.0.0.1:5173`
- **Backend (FastAPI):** `http://127.0.0.1:8000` (Swagger docs at `/docs`)

### Environment Configuration (Optional)

Copy `.env.example` to `.env` to enable LLM enrichment or GitHub Projects sync:

```bash
cp .env.example .env
```

| Variable | Default | Description |
| :--- | :--- | :--- |
| `LLM_PROVIDER` | `heuristic` | `heuristic` \| `ollama` \| `openai` \| `gemini` |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Local Ollama endpoint |
| `OPENAI_API_KEY` | `""` | OpenAI API key (when `LLM_PROVIDER=openai`) |
| `GEMINI_API_KEY` | `""` | Gemini API key (when `LLM_PROVIDER=gemini`) |
| `GITHUB_USERNAME` | `""` | GitHub login for Projects Atlas sync (falls back to `gh api user`) |
| `LOCAL_AGENT_PATHS` | `~/.codex/sessions,...` | Comma-separated local agent session directories |

---

## CLI Pipeline & Testing

```bash
cd backend

# 1. Import sample data (and optionally local Codex/Claude/Gemini sessions)
.venv/bin/python -m app.cli_import --source auto --path ../sample_data

# 2. Classify conversations, build links, and export Obsidian vault
.venv/bin/python -m app.cli_enrich --export-vault ../vault_export --provider heuristic

# 3. Run test suite
.venv/bin/pytest -v
```
