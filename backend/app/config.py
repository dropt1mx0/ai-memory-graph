"""Application configuration loaded from environment variables and defaults."""

from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


PROJECT_ROOT = Path(__file__).resolve().parents[2]

DEFAULT_DOMAINS: tuple[str, ...] = (
    "Код",
    "Дизайн и 3D",
    "Работа и Фриланс",
    "Учеба",
    "Проекты и Идеи",
    "Интересы",
)


class Settings(BaseSettings):
    """Central settings for AI Memory Graph backend."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "AI Memory Graph"
    app_env: Literal["development", "production", "test"] = "development"
    database_path: Path = PROJECT_ROOT / "backend" / "data" / "memory_graph.db"
    vault_export_path: Path = PROJECT_ROOT / "vault_export"

    llm_provider: Literal["ollama", "openai", "gemini", "heuristic"] = "heuristic"
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "qwen2.5:7b-instruct"
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"

    max_trim_chars_per_message: int = 1200
    trim_head_user_messages: int = 2

    allowed_domains: list[str] = Field(default_factory=lambda: list(DEFAULT_DOMAINS))
    github_username: str = ""
    local_agent_paths: str = "~/.codex/sessions,~/.gemini/antigravity-cli/brain,~/.claude/projects"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    def parsed_cors_origins(self) -> list[str]:
        """Return non-empty CORS origin URLs."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    def parsed_agent_paths(self) -> list[Path]:
        """Expand user home directories for configured local agent log paths."""
        return [
            Path(raw.strip()).expanduser()
            for raw in self.local_agent_paths.split(",")
            if raw.strip()
        ]


settings = Settings()
