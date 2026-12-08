PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;

-- 1. Core conversations table (unified across ChatGPT, Claude, Gemini, Codex, CLI agents)
CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    external_id TEXT,
    source TEXT NOT NULL CHECK (source IN ('chatgpt', 'claude', 'gemini', 'codex', 'agent')),
    source_model TEXT,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT,
    content_hash TEXT NOT NULL UNIQUE,
    message_count INTEGER NOT NULL DEFAULT 0,
    summary TEXT,
    domain TEXT,
    subdomain TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]',
    embedding BLOB,
    embedding_dim INTEGER NOT NULL DEFAULT 0,
    enrichment_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (enrichment_status IN ('pending', 'processed', 'failed', 'skipped')),
    raw_path TEXT,
    imported_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_conversations_source ON conversations(source);
CREATE INDEX IF NOT EXISTS idx_conversations_domain_sub ON conversations(domain, subdomain);
CREATE INDEX IF NOT EXISTS idx_conversations_created_at ON conversations(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_enrichment ON conversations(enrichment_status);

-- 2. Ordered messages within each conversation
CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    seq_index INTEGER NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool', 'system')),
    content TEXT NOT NULL,
    code_blocks_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT,
    UNIQUE (conversation_id, seq_index)
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, seq_index);

-- 3. Extracted key entities (technologies, projects, concepts) for cross-AI linking
CREATE TABLE IF NOT EXISTS entities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    normalized_name TEXT NOT NULL UNIQUE,
    entity_type TEXT NOT NULL DEFAULT 'concept'
        CHECK (entity_type IN ('technology', 'project', 'concept', 'tool'))
);

CREATE INDEX IF NOT EXISTS idx_entities_normalized ON entities(normalized_name);

-- 4. Many-to-many conversation <-> entity relation
CREATE TABLE IF NOT EXISTS conversation_entities (
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    weight REAL NOT NULL DEFAULT 1.0,
    PRIMARY KEY (conversation_id, entity_id)
);

CREATE INDEX IF NOT EXISTS idx_conv_entities_entity ON conversation_entities(entity_id);

-- 5. Graph edges between conversations (entity overlap, semantic similarity, explicit wikilinks)
CREATE TABLE IF NOT EXISTS conversation_links (
    source_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    target_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    link_type TEXT NOT NULL CHECK (link_type IN ('entity_overlap', 'semantic', 'explicit_wikilink')),
    weight REAL NOT NULL DEFAULT 1.0,
    shared_entities_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (source_id, target_id, link_type),
    CHECK (source_id <> target_id),
    CHECK (link_type = 'explicit_wikilink' OR source_id < target_id)
);

CREATE INDEX IF NOT EXISTS idx_links_source ON conversation_links(source_id);
CREATE INDEX IF NOT EXISTS idx_links_target ON conversation_links(target_id);

-- 6. ETL import audit log
CREATE TABLE IF NOT EXISTS import_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    input_path TEXT NOT NULL,
    total_seen INTEGER NOT NULL DEFAULT 0,
    inserted INTEGER NOT NULL DEFAULT 0,
    skipped_duplicates INTEGER NOT NULL DEFAULT 0,
    skipped_empty INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    finished_at TEXT
);

-- 7. Full-text search index (supports Cyrillic + Latin via unicode61)
CREATE VIRTUAL TABLE IF NOT EXISTS conversations_fts USING fts5(
    conversation_id UNINDEXED,
    title,
    summary,
    tags_text,
    body_text,
    tokenize = 'unicode61 remove_diacritics 1'
);

-- 8. Portfolio / GitHub projects synced from user's GitHub & local repos
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    readme_summary TEXT NOT NULL DEFAULT '',
    github_url TEXT NOT NULL,
    homepage_url TEXT,
    primary_language TEXT,
    topics_json TEXT NOT NULL DEFAULT '[]',
    aliases_json TEXT NOT NULL DEFAULT '[]',
    stars INTEGER NOT NULL DEFAULT 0,
    is_private INTEGER NOT NULL DEFAULT 0,
    domain TEXT,
    updated_at TEXT
);

-- 9. Mapping between GitHub projects and related AI conversations
CREATE TABLE IF NOT EXISTS project_conversations (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    match_reason TEXT NOT NULL DEFAULT 'keyword',
    weight REAL NOT NULL DEFAULT 1.0,
    PRIMARY KEY (project_id, conversation_id)
);

CREATE INDEX IF NOT EXISTS idx_proj_conv_conv ON project_conversations(conversation_id);
