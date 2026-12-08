"""Conversation classifier supporting Ollama, OpenAI, Gemini, and smart heuristic fallback."""

import json
import re
from collections import Counter
from pathlib import Path
from typing import Any, Literal

import httpx

from app.config import DEFAULT_DOMAINS, Settings, settings
from app.models.schemas import ClassificationPayload, UnifiedConversation
from app.parsers.base import build_classification_excerpt

ProviderType = Literal["ollama", "openai", "gemini", "heuristic"]

CANONICAL_ENTITIES: dict[str, str] = {
    "react": "React",
    "reactjs": "React",
    "react-force-graph-2d": "react-force-graph-2d",
    "three.js": "Three.js",
    "threejs": "Three.js",
    "react three fiber": "React Three Fiber",
    "r3f": "React Three Fiber",
    "webgl": "WebGL",
    "glsl": "GLSL",
    "wgsl": "WGSL",
    "shader": "Shaders",
    "shaders": "Shaders",
    "blender": "Blender",
    "gltf": "glTF",
    "3d": "3D Graphics",
    "fastapi": "FastAPI",
    "python": "Python",
    "pydantic": "Pydantic",
    "sqlite": "SQLite",
    "fts5": "SQLite FTS5",
    "postgres": "PostgreSQL",
    "postgresql": "PostgreSQL",
    "rust": "Rust",
    "cargo": "Rust",
    "c++": "C++",
    "cpp": "C++",
    "typescript": "TypeScript",
    "javascript": "JavaScript",
    "next.js": "Next.js",
    "nextjs": "Next.js",
    "vite": "Vite",
    "tailwind": "Tailwind CSS",
    "tailwindcss": "Tailwind CSS",
    "playwright": "Playwright",
    "puppeteer": "Puppeteer",
    "docker": "Docker",
    "kubernetes": "Kubernetes",
    "nginx": "Nginx",
    "git": "Git",
    "github": "GitHub",
    "obsidian": "Obsidian",
    "ollama": "Ollama",
    "openai": "OpenAI",
    "claude": "Claude",
    "gemini": "Gemini",
    "codex": "Codex",
    "llm": "LLM",
    "rag": "RAG",
    "tiktoken": "TikTok",
    "tiktok": "TikTok",
    "telegram": "Telegram",
    "stripe": "Stripe",
    "shopify": "Shopify",
    "supabase": "Supabase",
    "redis": "Redis",
    "pandas": "Pandas",
    "numpy": "NumPy",
    "scikit-learn": "scikit-learn",
    "pytorch": "PyTorch",
    "figma": "Figma",
    "ui/ux": "UI/UX",
    "seo": "SEO",
    "scraping": "Web Scraping",
    "scraper": "Web Scraping",
    "binary": "Binary Analysis",
    "decompiler": "Decompilation",
    "ghidra": "Ghidra",
    "ida": "IDA Pro",
}

ENTITY_STOPWORDS: set[str] = {
    "code",
    "file",
    "files",
    "test",
    "tests",
    "error",
    "errors",
    "bug",
    "bugs",
    "fix",
    "help",
    "data",
    "app",
    "project",
    "script",
    "json",
    "text",
    "user",
    "assistant",
    "model",
    "system",
    "api",
    "код",
    "файл",
    "ошибка",
    "тест",
    "данные",
    "проект",
}

# Ordered (domain, subdomain, keywords) rules for heuristic classification
HEURISTIC_RULES: list[tuple[str, str, tuple[str, ...]]] = [
    (
        "Дизайн и 3D",
        "3D / Шейдеры и Three.js",
        ("three.js", "threejs", "r3f", "react three fiber", "glsl", "wgsl", "shader", "blender", "gltf", "mesh", "3d", "blender", "forge3d", "stadium-seat"),
    ),
    (
        "Дизайн и 3D",
        "UI/UX и Веб-дизайн",
        ("figma", "ui/ux", "дизайн", "типографика", "лендинг", "animation", "framer", "css", "bento", "svg"),
    ),
    (
        "Работа и Фриланс",
        "Парсинг, Лиды и Автоматизация",
        ("scraper", "scraping", "2gis", "google maps", "lead", "лид", "парсер", "парсинг", "client", "заказчик", "фриланс", "кп", "коммерческое", "playwright", "tiktok"),
    ),
    (
        "Работа и Фриланс",
        "Продукт, Магазины и Боты",
        ("store", "ecommerce", "shopify", "stripe", "payment", "telegram", "bot", "бот", "tma", "crm", "маркетинг", "seo"),
    ),
    (
        "Проекты и Идеи",
        "Графы знаний и AI-память",
        ("obsidian", "knowledge graph", "граф знаний", "memory graph", "wikilink", "second brain", "pkm", "концепт", "идея", "архитектура проекта"),
    ),
    (
        "Учеба",
        "Алгоритмы, Математика и Теория",
        ("алгоритм", "математи", "теорем", "доказатель", "лекци", "конспект", "курс", "обучен", "экзамен", "explain", "how does", "deep dive", "ownership", "pin<box"),
    ),
    (
        "Код",
        "Системное / Rust, C++ и Реверс",
        ("rust", "cargo", "c++", "cpp", "llvm", "binary", "decomp", "ghidra", "disasm", "elf", "rlib", "asm", "pointer"),
    ),
    (
        "Код",
        "Frontend / React & TypeScript",
        ("react", "typescript", "vite", "tailwind", "next.js", "nextjs", "tsx", "jsx", "zustand", "force-graph"),
    ),
    (
        "Код",
        "AI Агенты и Промпты",
        ("llm", "ollama", "agent", "агент", "prompt", "промпт", "rag", "embedding", "mcp", "langchain", "langgraph"),
    ),
    (
        "Код",
        "Backend / Python, API и БД",
        ("python", "fastapi", "sqlite", "fts5", "postgres", "sql", "uvicorn", "pytest", "pydantic", "docker", "nginx", "bash"),
    ),
]

BRACKET_PROJECT_RE = re.compile(r"^\[([^\]]{2,40})\]")
KEBAB_CLEAN_RE = re.compile(r"[^a-zа-яё0-9]+", re.IGNORECASE)
TECH_TOKEN_RE = re.compile(r"\b[A-Za-z][A-Za-z0-9.+#_-]{1,28}\b")


def canonicalize_entity(raw: str) -> str:
    """Normalize an entity string to canonical casing while stripping noise."""
    cleaned = " ".join(raw.strip().strip("[]`\"'").split())
    if not cleaned:
        return ""
    lowered = cleaned.lower()
    if lowered in ENTITY_STOPWORDS or len(lowered) < 2:
        return ""
    if lowered in CANONICAL_ENTITIES:
        return CANONICAL_ENTITIES[lowered]
    if cleaned.islower() and len(cleaned) > 2:
        return cleaned.title()
    return cleaned


def to_kebab_tag(raw: str) -> str:
    """Convert an arbitrary tag/entity phrase into kebab-case."""
    slug = KEBAB_CLEAN_RE.sub("-", raw.strip().lower()).strip("-")
    return slug[:32]


def _normalize_payload(
    payload: ClassificationPayload,
    allowed_domains: list[str],
) -> ClassificationPayload:
    """Enforce allowed domains, canonical entities, and kebab-case tags."""
    domain = payload.domain.strip()
    if domain not in allowed_domains:
        lower_map = {d.lower(): d for d in allowed_domains}
        domain = lower_map.get(domain.lower(), allowed_domains[0])

    seen_norm: set[str] = set()
    clean_entities: list[str] = []
    for ent in payload.entities:
        canon = canonicalize_entity(ent)
        if not canon:
            continue
        key = canon.lower()
        if key not in seen_norm:
            seen_norm.add(key)
            clean_entities.append(canon)
        if len(clean_entities) >= 7:
            break

    if not clean_entities:
        clean_entities = ["General"]

    clean_tags: list[str] = []
    seen_tags: set[str] = set()
    for tag in payload.tags:
        kebab = to_kebab_tag(tag)
        if kebab and kebab not in seen_tags:
            seen_tags.add(kebab)
            clean_tags.append(kebab)
        if len(clean_tags) >= 5:
            break

    if len(clean_tags) < 2:
        for ent in clean_entities:
            kebab = to_kebab_tag(ent)
            if kebab and kebab not in seen_tags:
                seen_tags.add(kebab)
                clean_tags.append(kebab)
            if len(clean_tags) >= 3:
                break

    return ClassificationPayload(
        domain=domain,
        subdomain=payload.subdomain.strip() or "Общее",
        entities=clean_entities,
        summary=payload.summary.strip() or "Диалог без краткого описания.",
        tags=clean_tags,
    )


class ConversationClassifier:
    """Classify conversations into Root Domain, Subdomain, Entities, Tags, and Summary."""

    def __init__(
        self,
        app_settings: Settings = settings,
        provider: ProviderType | None = None,
        fallback_to_heuristic: bool = True,
    ) -> None:
        self.settings = app_settings
        self.provider: ProviderType = provider or app_settings.llm_provider
        self.fallback_to_heuristic = fallback_to_heuristic

    def classify(self, conversation: UnifiedConversation) -> ClassificationPayload:
        """Classify a conversation using the configured provider with optional heuristic fallback."""
        excerpt = build_classification_excerpt(
            conversation,
            head_user_messages=self.settings.trim_head_user_messages,
            max_chars_per_message=self.settings.max_trim_chars_per_message,
        )

        raw_payload: ClassificationPayload | None = None
        if self.provider != "heuristic":
            try:
                if self.provider == "ollama":
                    raw_payload = self._classify_ollama(excerpt)
                elif self.provider == "openai":
                    raw_payload = self._classify_openai(excerpt)
                elif self.provider == "gemini":
                    raw_payload = self._classify_gemini(excerpt)
            except Exception:
                if not self.fallback_to_heuristic:
                    raise

        if raw_payload is None:
            raw_payload = self._classify_heuristic(conversation, excerpt)

        return _normalize_payload(raw_payload, self.settings.allowed_domains or list(DEFAULT_DOMAINS))

    def _build_system_prompt(self) -> str:
        domains_str = ", ".join(f'"{d}"' for d in self.settings.allowed_domains)
        return (
            "Ты — ИИ-архитектор базы знаний. Проанализируй диалог и верни ТОЛЬКО валидный JSON "
            "без markdown-обёрток со следующими полями:\n"
            f'- "domain": строго одно из значений [{domains_str}]\n'
            '- "subdomain": краткая подкатегория (например "Frontend / React", "Python / Парсеры")\n'
            '- "entities": массив из 3-7 ключевых технологий, библиотек, проектов или концептов\n'
            '- "tags": массив из 2-5 тегов в формате kebab-case\n'
            '- "summary": 1-2 лаконичных предложения о сути диалога на русском языке.'
        )

    def _classify_ollama(self, excerpt: str) -> ClassificationPayload:
        url = f"{self.settings.ollama_base_url.rstrip('/')}/api/chat"
        body = {
            "model": self.settings.ollama_model,
            "format": "json",
            "stream": False,
            "messages": [
                {"role": "system", "content": self._build_system_prompt()},
                {"role": "user", "content": excerpt},
            ],
        }
        with httpx.Client(timeout=30.0) as client:
            resp = client.post(url, json=body)
            resp.raise_for_status()
            data = resp.json()
        content = data["message"]["content"]
        return ClassificationPayload.model_validate_json(content)

    def _classify_openai(self, excerpt: str) -> ClassificationPayload:
        if not self.settings.openai_api_key:
            raise ValueError("OPENAI_API_KEY is not configured")
        url = "https://api.openai.com/v1/chat/completions"
        headers = {"Authorization": f"Bearer {self.settings.openai_api_key}"}
        body = {
            "model": self.settings.openai_model,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": self._build_system_prompt()},
                {"role": "user", "content": excerpt},
            ],
        }
        with httpx.Client(timeout=30.0) as client:
            resp = client.post(url, headers=headers, json=body)
            resp.raise_for_status()
            data = resp.json()
        content = data["choices"][0]["message"]["content"]
        return ClassificationPayload.model_validate_json(content)

    def _classify_gemini(self, excerpt: str) -> ClassificationPayload:
        if not self.settings.gemini_api_key:
            raise ValueError("GEMINI_API_KEY is not configured")
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.settings.gemini_model}:generateContent?key={self.settings.gemini_api_key}"
        )
        body: dict[str, Any] = {
            "systemInstruction": {"parts": [{"text": self._build_system_prompt()}]},
            "contents": [{"role": "user", "parts": [{"text": excerpt}]}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "responseSchema": {
                    "type": "OBJECT",
                    "properties": {
                        "domain": {"type": "STRING"},
                        "subdomain": {"type": "STRING"},
                        "entities": {"type": "ARRAY", "items": {"type": "STRING"}},
                        "tags": {"type": "ARRAY", "items": {"type": "STRING"}},
                        "summary": {"type": "STRING"},
                    },
                    "required": ["domain", "subdomain", "entities", "tags", "summary"],
                },
            },
        }
        with httpx.Client(timeout=30.0) as client:
            resp = client.post(url, json=body)
            resp.raise_for_status()
            data = resp.json()
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        return ClassificationPayload.model_validate_json(text)

    def _classify_heuristic(
        self,
        conversation: UnifiedConversation,
        excerpt: str,
    ) -> ClassificationPayload:
        """Fast offline heuristic classifier using stack keywords, code languages, and project names."""
        # Exclude synthetic "Source: ..." header line so source name doesn't skew topic scoring
        excerpt_body = "\n".join(
            line for line in excerpt.splitlines() if not line.startswith("Source: ")
        )
        full_text = f"{conversation.title}\n{excerpt_body}"
        lower_text = full_text.lower()

        # 1. Domain & Subdomain scoring
        best_domain = "Код"
        best_subdomain = "Разработка и Инструменты"
        best_score = 0
        for domain, subdomain, keywords in HEURISTIC_RULES:
            score = sum(lower_text.count(kw) for kw in keywords)
            # Title matches carry extra weight
            title_lower = conversation.title.lower()
            score += sum(3 for kw in keywords if kw in title_lower)
            if score > best_score:
                best_score = score
                best_domain = domain
                best_subdomain = subdomain

        if best_score == 0:
            best_domain = "Интересы" if conversation.source in ("chatgpt", "gemini", "claude") else "Код"
            best_subdomain = "Общие заметки" if best_domain == "Интересы" else "CLI и Автоматизация"

        # 2. Extract entities: bracketed project name + known tech + code block languages
        entity_counts: Counter[str] = Counter()
        proj_match = BRACKET_PROJECT_RE.match(conversation.title.strip())
        if proj_match:
            proj_name = proj_match.group(1).strip()
            if proj_name and proj_name.lower() not in (Path.home().name.lower(), "tmp", "home"):
                entity_counts[proj_name] += 5

        for key, canon in CANONICAL_ENTITIES.items():
            # Word-boundary check for short ASCII tokens to avoid false positives
            if len(key) <= 3 and key.isascii():
                if re.search(rf"\b{re.escape(key)}\b", lower_text):
                    entity_counts[canon] += 2
            elif key in lower_text:
                entity_counts[canon] += lower_text.count(key)

        for msg in conversation.messages:
            for blk in msg.code_blocks:
                if blk.language and blk.language not in ("text", "txt", "output"):
                    canon = canonicalize_entity(blk.language)
                    if canon:
                        entity_counts[canon] += 2

        entities = [name for name, _ in entity_counts.most_common(6)]
        if len(entities) < 3:
            for token in TECH_TOKEN_RE.findall(conversation.title):
                canon = canonicalize_entity(token)
                if canon and canon not in entities:
                    entities.append(canon)
                if len(entities) >= 3:
                    break
        if len(entities) < 3:
            source_label = canonicalize_entity(conversation.source)
            if source_label and source_label not in entities:
                entities.append(source_label)

        # 3. Tags in kebab-case
        tags: list[str] = [to_kebab_tag(conversation.source)]
        for ent in entities[:4]:
            tag = to_kebab_tag(ent)
            if tag and tag not in tags:
                tags.append(tag)

        # 4. Concise Russian summary
        first_user = next(
            (m.content for m in conversation.messages if m.role == "user" and m.content.strip()),
            conversation.title,
        )
        first_line = " ".join(first_user.splitlines()[0].split())
        if len(first_line) > 140:
            first_line = first_line[:137].rstrip() + "..."
        entities_preview = ", ".join(entities[:3])
        summary = (
            f"Сессия ({conversation.source}) по теме «{conversation.title[:60]}». "
            f"Ключевые технологии и объекты: {entities_preview}. Запрос: {first_line}"
        )
        if len(summary) > 320:
            summary = summary[:317].rstrip() + "..."

        return ClassificationPayload(
            domain=best_domain,
            subdomain=best_subdomain,
            entities=entities or ["General"],
            tags=tags[:5],
            summary=summary,
        )
