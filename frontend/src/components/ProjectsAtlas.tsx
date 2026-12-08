import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  FolderGit2,
  GitBranch,
  Github,
  Globe,
  Lock,
  MessageSquare,
  Star,
} from "lucide-react";
import { getDomainColor, getLangColor } from "../constants/theme";
import type { ProjectInfo } from "../types/memory";

interface ProjectsAtlasProps {
  projects: ProjectInfo[];
  selectedProjectId: string | null;
  onSelectProject: (project: ProjectInfo) => void;
  onFocusProjectInGraph: (project: ProjectInfo) => void;
}

export function ProjectsAtlas({
  projects,
  selectedProjectId,
  onSelectProject,
  onFocusProjectInGraph,
}: ProjectsAtlasProps) {
  const [langFilter, setLangFilter] = useState<string>("ALL");
  const [onlyLinked, setOnlyLinked] = useState(false);

  const languages = useMemo(() => {
    const set = new Set<string>();
    for (const p of projects) {
      if (p.primary_language) set.add(p.primary_language);
    }
    return ["ALL", ...Array.from(set).sort()];
  }, [projects]);

  const filtered = useMemo(() => {
    return projects.filter((p) => {
      if (langFilter !== "ALL" && p.primary_language !== langFilter) return false;
      if (onlyLinked && p.linked_conversation_ids.length === 0) return false;
      return true;
    });
  }, [projects, langFilter, onlyLinked]);

  const totalStars = useMemo(() => projects.reduce((s, p) => s + p.stars, 0), [projects]);
  const totalLinked = useMemo(
    () => projects.filter((p) => p.linked_conversation_ids.length > 0).length,
    [projects]
  );

  return (
    <section className="atlas-grid-bg flex h-full flex-col overflow-y-auto p-6">
      {/* Editorial Hero Strip */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[#232734] pb-5">
        <div>
          <div className="font-mono-tech text-[11px] uppercase tracking-[0.2em] text-amber-400">
            GITHUB.COM/DROPT1MX0 // ENGINEERING CATALOG
          </div>
          <h1 className="font-display mt-1.5 text-2xl font-extrabold tracking-tight text-[#f4f1ea]">
            Атлас проектов и архитектуры
          </h1>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#8b92a5]">
            Репозитории синхронизированы напрямую с GitHub и связаны с историей переписок в Codex,
            ChatGPT, Claude и Gemini. Кликни по карточке для полного досье или открой узел в обсерватории.
          </p>
        </div>

        <div className="flex items-center gap-3 font-mono-tech text-xs">
          <div className="rounded-lg border border-[#232734] bg-[#12141a]/90 px-3 py-2">
            <div className="text-[10px] text-[#8b92a5]">REPOS</div>
            <div className="text-base font-semibold text-[#f4f1ea]">{projects.length}</div>
          </div>
          <div className="rounded-lg border border-[#232734] bg-[#12141a]/90 px-3 py-2">
            <div className="text-[10px] text-[#8b92a5]">AI LINKED</div>
            <div className="text-base font-semibold text-amber-400">{totalLinked}</div>
          </div>
          <div className="rounded-lg border border-[#232734] bg-[#12141a]/90 px-3 py-2">
            <div className="text-[10px] text-[#8b92a5]">STARS</div>
            <div className="text-base font-semibold text-[#f4f1ea]">★ {totalStars}</div>
          </div>
        </div>
      </div>

      {/* Filter Strip */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {languages.map((lang) => {
            const active = langFilter === lang;
            return (
              <button
                key={lang}
                type="button"
                onClick={() => setLangFilter(lang)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono-tech text-[11px] transition ${
                  active
                    ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                    : "border-[#232734] bg-[#12141a] text-[#8b92a5] hover:border-[#343a4d] hover:text-[#f4f1ea]"
                }`}
              >
                {lang !== "ALL" && (
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: getLangColor(lang) }}
                  />
                )}
                <span>{lang}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setOnlyLinked((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono-tech text-[11px] transition ${
            onlyLinked
              ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
              : "border-[#232734] bg-[#12141a] text-[#8b92a5] hover:text-[#f4f1ea]"
          }`}
        >
          <MessageSquare className="h-3 w-3" />
          <span>Только со связями в чатах</span>
        </button>
      </div>

      {/* Bento Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {filtered.map((proj, index) => {
          const isSelected = proj.id === selectedProjectId;
          const isFeatured = index < 2 && langFilter === "ALL" && !onlyLinked;
          const chatCount = proj.linked_conversation_ids.length;

          return (
            <article
              key={proj.id}
              onClick={() => onSelectProject(proj)}
              className={`group relative flex cursor-pointer flex-col justify-between rounded-xl border p-4 transition-all ${
                isFeatured ? "md:col-span-2 xl:col-span-1" : ""
              } ${
                isSelected
                  ? "border-amber-500/70 bg-[#181b23] shadow-[0_0_24px_rgba(245,158,11,0.14)]"
                  : "border-[#232734] bg-[#12141a]/95 hover:border-amber-500/40 hover:bg-[#181b23]"
              }`}
            >
              <div>
                {/* Top Meta Row */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FolderGit2 className="h-4 w-4 shrink-0 text-amber-400" />
                    <span className="font-display truncate text-sm font-bold text-[#f4f1ea] group-hover:text-amber-300 transition">
                      {proj.name}
                    </span>
                    {proj.is_private && (
                      <span title="Private Repo" className="inline-flex shrink-0">
                        <Lock className="h-3 w-3 text-[#8b92a5]" />
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 font-mono-tech text-[11px] text-[#8b92a5]">
                    {proj.stars > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-amber-400">
                        <Star className="h-3 w-3 fill-amber-400" />
                        {proj.stars}
                      </span>
                    )}
                    {proj.primary_language && (
                      <span className="inline-flex items-center gap-1 rounded border border-[#232734] bg-[#0b0c10] px-1.5 py-0.5 text-[10px] text-[#f4f1ea]">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: getLangColor(proj.primary_language) }}
                        />
                        {proj.primary_language}
                      </span>
                    )}
                  </div>
                </div>

                {/* Description */}
                <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-[#d4d2cb]">
                  {proj.description}
                </p>

                {proj.readme_summary && proj.readme_summary !== proj.description && (
                  <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-[#8b92a5]">
                    {proj.readme_summary}
                  </p>
                )}

                {/* Topics */}
                {proj.topics.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1">
                    {proj.topics.slice(0, 5).map((t) => (
                      <span
                        key={t}
                        className="font-mono-tech rounded border border-[#232734] bg-[#0b0c10] px-1.5 py-0.5 text-[10px] text-[#8b92a5]"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <div className="mt-4 flex items-center justify-between border-t border-[#232734] pt-3 text-[11px]">
                <div className="flex items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1 font-mono-tech text-[10px]"
                    style={{ color: getDomainColor(proj.domain) }}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-sm"
                      style={{ backgroundColor: getDomainColor(proj.domain) }}
                    />
                    {proj.domain || "Код"}
                  </span>
                  {chatCount > 0 && (
                    <span className="font-mono-tech rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300 border border-amber-500/30">
                      {chatCount} AI чатов
                    </span>
                  )}
                </div>

                <div
                  className="flex items-center gap-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onFocusProjectInGraph(proj)}
                    className="inline-flex items-center gap-1 rounded border border-[#232734] bg-[#0b0c10] px-2 py-1 text-[10px] text-[#d4d2cb] hover:border-amber-500/50 hover:text-amber-300 transition"
                    title="Показать проект на графе"
                  >
                    <GitBranch className="h-3 w-3" />
                    <span>Граф</span>
                  </button>
                  {proj.homepage_url && (
                    <a
                      href={proj.homepage_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 rounded border border-[#232734] bg-[#0b0c10] px-2 py-1 text-[10px] text-emerald-300 hover:border-emerald-500/50 transition"
                    >
                      <Globe className="h-3 w-3" />
                      <span>Demo</span>
                      <ArrowUpRight className="h-2.5 w-2.5" />
                    </a>
                  )}
                  <a
                    href={proj.github_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded border border-[#232734] bg-[#0b0c10] px-2 py-1 text-[10px] text-[#f4f1ea] hover:border-amber-500/50 transition"
                  >
                    <Github className="h-3 w-3" />
                  </a>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
