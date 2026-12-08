import type { SourceType } from "../types/memory";

export const SOURCE_META: Record<
  SourceType,
  { label: string; short: string; color: string; badgeClass: string }
> = {
  chatgpt: {
    label: "ChatGPT",
    short: "GPT",
    color: "#10b981",
    badgeClass: "bg-[#10b981]/12 text-[#34d399] border-[#10b981]/35",
  },
  claude: {
    label: "Claude",
    short: "CLD",
    color: "#fb923c",
    badgeClass: "bg-[#fb923c]/12 text-[#fdba74] border-[#fb923c]/35",
  },
  gemini: {
    label: "Gemini",
    short: "GEM",
    color: "#38bdf8",
    badgeClass: "bg-[#38bdf8]/12 text-[#7dd3fc] border-[#38bdf8]/35",
  },
  codex: {
    label: "Codex",
    short: "CDX",
    color: "#a78bfa",
    badgeClass: "bg-[#a78bfa]/12 text-[#c4b5fd] border-[#a78bfa]/35",
  },
  agent: {
    label: "Agents",
    short: "AGT",
    color: "#f59e0b",
    badgeClass: "bg-[#f59e0b]/15 text-[#fbbf24] border-[#f59e0b]/40",
  },
};

export const ALL_SOURCES: SourceType[] = ["chatgpt", "claude", "gemini", "codex", "agent"];

export const DOMAIN_COLORS: Record<string, string> = {
  "Код": "#38bdf8",
  "Дизайн и 3D": "#fb7185",
  "Работа и Фриланс": "#34d399",
  "Учеба": "#fbbf24",
  "Проекты и Идеи": "#f59e0b",
  "Интересы": "#c084fc",
  Unclassified: "#64748b",
};

export const LANG_COLORS: Record<string, string> = {
  Rust: "#f97316",
  TypeScript: "#38bdf8",
  Python: "#fbbf24",
  JavaScript: "#facc15",
  Markdown: "#a78bfa",
};

export function getDomainColor(domain?: string | null): string {
  if (!domain) return DOMAIN_COLORS.Unclassified;
  return DOMAIN_COLORS[domain] ?? "#818cf8";
}

export function getLangColor(lang?: string | null): string {
  if (!lang) return "#94a3b8";
  return LANG_COLORS[lang] ?? "#94a3b8";
}
