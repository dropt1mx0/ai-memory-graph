import {
  ArrowUpRight,
  Compass,
  FolderGit2,
  Github,
  Globe,
  Link2,
  Lock,
  Star,
} from "lucide-react";
import { SOURCE_META, getDomainColor, getLangColor } from "../constants/theme";
import type { ConversationSummary, ProjectInfo } from "../types/memory";

interface ProjectDossierPanelProps {
  project: ProjectInfo;
  conversations: ConversationSummary[];
  onSelectConversation: (id: string) => void;
  onFocusInGraph: (project: ProjectInfo) => void;
}

export function ProjectDossierPanel({
  project,
  conversations,
  onSelectConversation,
  onFocusInGraph,
}: ProjectDossierPanelProps) {
  const convMap = new Map(conversations.map((c) => [c.id, c]));
  const linkedConvs = project.linked_conversation_ids
    .map((id) => convMap.get(id))
    .filter((c): c is ConversationSummary => Boolean(c));

  return (
    <aside className="flex h-full flex-col border-l border-[#232734] bg-[#12141a] overflow-hidden">
      {/* Header */}
      <div className="border-b border-[#232734] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono-tech inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
            <FolderGit2 className="h-3 w-3" />
            Project Dossier
          </span>
          <div className="flex items-center gap-2 font-mono-tech text-[11px] text-[#8b92a5]">
            {project.is_private ? (
              <span className="inline-flex items-center gap-1">
                <Lock className="h-3 w-3" /> Private
              </span>
            ) : (
              <span>Public</span>
            )}
            {project.stars > 0 && (
              <span className="inline-flex items-center gap-0.5 text-amber-400">
                <Star className="h-3 w-3 fill-amber-400" />
                {project.stars}
              </span>
            )}
          </div>
        </div>

        <h2 className="font-display text-lg font-extrabold tracking-tight text-[#f4f1ea]">
          {project.name}
        </h2>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {project.primary_language && (
            <span className="font-mono-tech inline-flex items-center gap-1.5 rounded border border-[#232734] bg-[#0b0c10] px-2 py-0.5 text-[#f4f1ea]">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: getLangColor(project.primary_language) }}
              />
              {project.primary_language}
            </span>
          )}
          <span
            className="font-mono-tech inline-flex items-center gap-1.5 rounded border border-[#232734] bg-[#0b0c10] px-2 py-0.5"
            style={{ color: getDomainColor(project.domain) }}
          >
            {project.domain || "Код"}
          </span>
        </div>

        {/* External & Graph Links */}
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <a
            href={project.github_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-[#232734] bg-[#181b23] px-2.5 py-1.5 font-medium text-[#f4f1ea] hover:border-amber-500/50 transition"
          >
            <Github className="h-3.5 w-3.5 text-amber-400" />
            <span>GitHub Repo</span>
            <ArrowUpRight className="h-3 w-3 text-[#8b92a5]" />
          </a>

          {project.homepage_url && (
            <a
              href={project.homepage_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 font-medium text-emerald-300 hover:bg-emerald-500/20 transition"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Live Demo</span>
              <ArrowUpRight className="h-3 w-3" />
            </a>
          )}

          <button
            type="button"
            onClick={() => onFocusInGraph(project)}
            className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-2.5 py-1.5 font-semibold text-[#0b0c10] hover:bg-amber-400 transition"
          >
            <Compass className="h-3.5 w-3.5" />
            <span>На графе</span>
          </button>
        </div>
      </div>

      {/* Scrollable Description, README, Topics & Linked AI Chats */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/8 p-3.5 text-xs leading-relaxed">
          <div className="font-mono-tech mb-1 text-[10px] font-semibold uppercase tracking-wider text-amber-400">
            Описание проекта
          </div>
          <p className="text-[#f4f1ea]">{project.description}</p>
        </div>

        {project.readme_summary && (
          <div className="rounded-lg border border-[#232734] bg-[#0b0c10] p-3.5 text-xs leading-relaxed">
            <div className="font-mono-tech mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#8b92a5]">
              Архитектура и README
            </div>
            <p className="text-[#d4d2cb]">{project.readme_summary}</p>
          </div>
        )}

        {project.topics.length > 0 && (
          <div>
            <div className="font-mono-tech mb-2 text-[10px] font-semibold uppercase tracking-wider text-[#8b92a5]">
              Стек и топики
            </div>
            <div className="flex flex-wrap gap-1.5">
              {project.topics.map((topic) => (
                <span
                  key={topic}
                  className="font-mono-tech rounded border border-[#232734] bg-[#181b23] px-2 py-0.5 text-[11px] text-[#d4d2cb]"
                >
                  #{topic}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="border-t border-[#232734] pt-4">
          <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-[#f4f1ea]">
            <Link2 className="h-3.5 w-3.5 text-amber-400" />
            <span>Связанные AI-диалоги ({linkedConvs.length})</span>
          </div>

          {linkedConvs.length > 0 ? (
            <div className="space-y-2">
              {linkedConvs.map((conv) => {
                const meta = SOURCE_META[conv.source];
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => onSelectConversation(conv.id)}
                    className="w-full rounded-lg border border-[#232734] bg-[#0b0c10] p-2.5 text-left transition hover:border-amber-500/45 hover:bg-[#181b23]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-[#f4f1ea]">
                        {conv.title}
                      </span>
                      <span
                        className={`font-mono-tech shrink-0 rounded border px-1.5 py-0.5 text-[10px] ${meta.badgeClass}`}
                      >
                        {meta.short}
                      </span>
                    </div>
                    {conv.summary && (
                      <p className="mt-1 line-clamp-2 text-[11px] text-[#8b92a5]">
                        {conv.summary}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-[#8b92a5]">
              Пока нет связанных чатов для этого репозитория. Загрузи историю переписок из ChatGPT / Claude / Codex.
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}
