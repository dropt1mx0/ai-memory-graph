import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderGit2,
  FolderOpen,
  MessageSquare,
  Search,
  Star,
  X,
} from "lucide-react";
import { ALL_SOURCES, SOURCE_META, getDomainColor } from "../constants/theme";
import type { ConversationSummary, ProjectInfo, SearchHit, SourceType } from "../types/memory";

interface ExplorerSidebarProps {
  conversations: ConversationSummary[];
  projects: ProjectInfo[];
  selectedId: string | null;
  selectedProjectId: string | null;
  enabledSources: Set<SourceType>;
  clusterFilter: { domain?: string; subdomain?: string } | null;
  searchQuery: string;
  searchResults: SearchHit[];
  isSearching: boolean;
  onSearchChange: (q: string) => void;
  onToggleSource: (source: SourceType) => void;
  onSelectConversation: (id: string) => void;
  onSelectProject: (project: ProjectInfo) => void;
  onSelectCluster: (cluster: { domain?: string; subdomain?: string } | null) => void;
}

function HighlightMatch({ text, query }: { text: string; query: string }) {
  const trimmed = query.trim();
  if (!trimmed) return <>{text}</>;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  return (
    <>
      {parts.map((part, idx) =>
        part.toLowerCase() === trimmed.toLowerCase() ? (
          <mark key={idx} className="rounded bg-amber-500/30 px-0.5 text-amber-200">
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        )
      )}
    </>
  );
}

export function ExplorerSidebar({
  conversations,
  projects,
  selectedId,
  selectedProjectId,
  enabledSources,
  clusterFilter,
  searchQuery,
  searchResults,
  isSearching,
  onSearchChange,
  onToggleSource,
  onSelectConversation,
  onSelectProject,
  onSelectCluster,
}: ExplorerSidebarProps) {
  const [projectsExpanded, setProjectsExpanded] = useState(true);
  const [expandedDomains, setExpandedDomains] = useState<Set<string>>(
    () => new Set(["Код", "Дизайн и 3D", "Работа и Фриланс", "Проекты и Идеи"])
  );
  const [expandedSubdomains, setExpandedSubdomains] = useState<Set<string>>(() => new Set());

  const sourceCounts = useMemo(() => {
    const counts: Record<SourceType, number> = {
      chatgpt: 0,
      claude: 0,
      gemini: 0,
      codex: 0,
      agent: 0,
    };
    for (const c of conversations) {
      counts[c.source] = (counts[c.source] || 0) + 1;
    }
    return counts;
  }, [conversations]);

  const filteredConversations = useMemo(
    () => conversations.filter((c) => enabledSources.has(c.source)),
    [conversations, enabledSources]
  );

  const tree = useMemo(() => {
    const domains = new Map<string, Map<string, ConversationSummary[]>>();
    for (const conv of filteredConversations) {
      const dom = conv.domain || "Unclassified";
      const sub = conv.subdomain || "General";
      if (!domains.has(dom)) domains.set(dom, new Map());
      const subMap = domains.get(dom)!;
      if (!subMap.has(sub)) subMap.set(sub, []);
      subMap.get(sub)!.push(conv);
    }
    return Array.from(domains.entries()).sort((a, b) => a[0].localeCompare(b[0], "ru"));
  }, [filteredConversations]);

  const toggleDomainExpand = (domain: string) => {
    setExpandedDomains((prev) => {
      const next = new Set(prev);
      if (next.has(domain)) next.delete(domain);
      else next.add(domain);
      return next;
    });
  };

  const toggleSubdomainExpand = (key: string) => {
    setExpandedSubdomains((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const showSearchMode = searchQuery.trim().length > 0;

  return (
    <aside className="flex h-full flex-col border-r border-[#232734] bg-[#12141a] select-none">
      {/* Live FTS5 Search & Source Filters */}
      <div className="border-b border-[#232734] p-3 space-y-2.5">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#8b92a5]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Поиск по чатам (FTS5)..."
            className="w-full rounded-md border border-[#232734] bg-[#0b0c10] py-1.5 pl-8 pr-7 text-xs text-[#f4f1ea] placeholder-[#6b7280] outline-none focus:border-amber-500/70"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="absolute right-2 text-[#8b92a5] hover:text-[#f4f1ea]"
              aria-label="Очистить поиск"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* AI Source Filter Chips */}
        <div className="flex flex-wrap gap-1.5">
          {ALL_SOURCES.map((src) => {
            const meta = SOURCE_META[src];
            const active = enabledSources.has(src);
            const count = sourceCounts[src];
            return (
              <button
                key={src}
                type="button"
                onClick={() => onToggleSource(src)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                  active
                    ? meta.badgeClass
                    : "border-[#232734] bg-[#0b0c10] text-[#6b7280] opacity-55 hover:opacity-85"
                }`}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: meta.color }}
                />
                <span>{meta.label}</span>
                <span className="font-mono-tech text-[10px] opacity-80">{count}</span>
              </button>
            );
          })}
        </div>

        {clusterFilter && (
          <div className="flex items-center justify-between rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200">
            <span className="truncate">
              Кластер: {clusterFilter.domain}
              {clusterFilter.subdomain ? ` / ${clusterFilter.subdomain}` : ""}
            </span>
            <button
              type="button"
              onClick={() => onSelectCluster(null)}
              className="ml-1 text-amber-300 hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      {/* Scrollable Projects + Tree or Search Results */}
      <div className="flex-1 overflow-y-auto p-2 text-xs">
        {showSearchMode ? (
          <div className="space-y-1">
            <div className="font-mono-tech px-1.5 py-1 text-[10px] uppercase tracking-wider text-[#8b92a5]">
              {isSearching ? "Поиск..." : `Найдено: ${searchResults.length}`}
            </div>
            {searchResults.map((hit) => {
              const meta = SOURCE_META[hit.source];
              const isSelected = hit.id === selectedId;
              return (
                <button
                  key={hit.id}
                  type="button"
                  onClick={() => onSelectConversation(hit.id)}
                  className={`w-full rounded-md border px-2.5 py-2 text-left transition ${
                    isSelected
                      ? "border-amber-500/50 bg-amber-500/12"
                      : "border-transparent hover:border-[#232734] hover:bg-[#181b23]"
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span className="truncate font-medium text-[#f4f1ea]">
                      <HighlightMatch text={hit.title} query={searchQuery} />
                    </span>
                  </div>
                  {hit.summary && (
                    <p className="mt-1 line-clamp-2 text-[11px] text-[#8b92a5]">
                      <HighlightMatch text={hit.summary} query={searchQuery} />
                    </p>
                  )}
                </button>
              );
            })}
            {!isSearching && searchResults.length === 0 && (
              <p className="px-2 py-4 text-center text-[#6b7280]">Совпадений не найдено</p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {/* GitHub Projects Section */}
            {projects.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setProjectsExpanded((v) => !v)}
                  className="flex w-full items-center justify-between rounded px-1.5 py-1 text-left hover:bg-[#181b23]"
                >
                  <span className="font-mono-tech flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-400">
                    {projectsExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    <FolderGit2 className="h-3.5 w-3.5" />
                    <span>GitHub Проекты</span>
                  </span>
                  <span className="font-mono-tech rounded bg-[#181b23] px-1.5 py-0.5 text-[10px] text-[#8b92a5]">
                    {projects.length}
                  </span>
                </button>

                {projectsExpanded && (
                  <div className="mt-1 ml-2 max-h-48 overflow-y-auto space-y-0.5 border-l border-amber-500/25 pl-2">
                    {projects.map((proj) => {
                      const active = proj.id === selectedProjectId;
                      return (
                        <button
                          key={proj.id}
                          type="button"
                          onClick={() => onSelectProject(proj)}
                          className={`flex w-full items-center justify-between gap-1.5 rounded px-2 py-1 text-left transition ${
                            active
                              ? "bg-amber-500/18 text-amber-200 font-medium"
                              : "text-[#c4c8d4] hover:bg-[#181b23] hover:text-[#f4f1ea]"
                          }`}
                          title={proj.description}
                        >
                          <span className="truncate">{proj.name}</span>
                          <span className="font-mono-tech flex shrink-0 items-center gap-1.5 text-[10px] text-[#8b92a5]">
                            {proj.linked_conversation_ids.length > 0 && (
                              <span className="rounded bg-amber-500/15 px-1 text-amber-300">
                                {proj.linked_conversation_ids.length}
                              </span>
                            )}
                            {proj.stars > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-amber-400">
                                <Star className="h-2.5 w-2.5 fill-amber-400" />
                                {proj.stars}
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Domain -> Subdomain -> Chats Vault Tree */}
            <div className="space-y-1">
              <div className="font-mono-tech px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#8b92a5]">
                Vault Дерево
              </div>
              {tree.map(([domain, subMap]) => {
                const isDomExpanded = expandedDomains.has(domain);
                const domCount = Array.from(subMap.values()).reduce(
                  (sum, arr) => sum + arr.length,
                  0
                );
                const isDomActive =
                  clusterFilter?.domain === domain && !clusterFilter?.subdomain;

                return (
                  <div key={domain}>
                    <div
                      className={`flex items-center gap-1 rounded px-1.5 py-1 transition ${
                        isDomActive ? "bg-amber-500/15 text-amber-200" : "hover:bg-[#181b23]"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleDomainExpand(domain)}
                        className="p-0.5 text-[#8b92a5] hover:text-[#f4f1ea]"
                        aria-label={`Развернуть ${domain}`}
                      >
                        {isDomExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSelectCluster(isDomActive ? null : { domain })
                        }
                        className="flex flex-1 items-center justify-between gap-1.5 text-left"
                      >
                        <span className="flex items-center gap-1.5 truncate font-medium text-[#f4f1ea]">
                          <span
                            className="h-2 w-2 shrink-0 rounded-sm"
                            style={{ backgroundColor: getDomainColor(domain) }}
                          />
                          <span className="truncate">{domain}</span>
                        </span>
                        <span className="font-mono-tech rounded bg-[#181b23] px-1.5 py-0.5 text-[10px] text-[#8b92a5]">
                          {domCount}
                        </span>
                      </button>
                    </div>

                    {isDomExpanded && (
                      <div className="ml-3 border-l border-[#232734] pl-2 mt-0.5 space-y-0.5">
                        {Array.from(subMap.entries())
                          .sort((a, b) => b[1].length - a[1].length)
                          .map(([subdomain, items]) => {
                            const subKey = `${domain}::${subdomain}`;
                            const isSubExpanded = expandedSubdomains.has(subKey);
                            const isSubActive =
                              clusterFilter?.domain === domain &&
                              clusterFilter?.subdomain === subdomain;

                            return (
                              <div key={subKey}>
                                <div
                                  className={`flex items-center gap-1 rounded px-1.5 py-1 transition ${
                                    isSubActive
                                      ? "bg-amber-500/15 text-amber-200"
                                      : "hover:bg-[#181b23]"
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => toggleSubdomainExpand(subKey)}
                                    className="p-0.5 text-[#8b92a5] hover:text-[#f4f1ea]"
                                    aria-label={`Развернуть ${subdomain}`}
                                  >
                                    {isSubExpanded ? (
                                      <ChevronDown className="h-3 w-3" />
                                    ) : (
                                      <ChevronRight className="h-3 w-3" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSelectCluster(
                                        isSubActive ? null : { domain, subdomain }
                                      )
                                    }
                                    className="flex flex-1 items-center justify-between gap-1.5 text-left"
                                  >
                                    <span className="flex items-center gap-1.5 truncate text-[#c4c8d4]">
                                      {isSubExpanded ? (
                                        <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#8b92a5]" />
                                      ) : (
                                        <Folder className="h-3.5 w-3.5 shrink-0 text-[#8b92a5]" />
                                      )}
                                      <span className="truncate">{subdomain}</span>
                                    </span>
                                    <span className="font-mono-tech text-[10px] text-[#6b7280]">
                                      {items.length}
                                    </span>
                                  </button>
                                </div>

                                {isSubExpanded && (
                                  <div className="ml-3 border-l border-[#232734] pl-2 mt-0.5 space-y-0.5">
                                    {items.map((conv) => {
                                      const meta = SOURCE_META[conv.source];
                                      const isSelected = conv.id === selectedId;
                                      return (
                                        <button
                                          key={conv.id}
                                          type="button"
                                          onClick={() => onSelectConversation(conv.id)}
                                          className={`flex w-full items-center gap-1.5 rounded px-2 py-1 text-left transition ${
                                            isSelected
                                              ? "bg-amber-500/18 text-[#f4f1ea] font-medium"
                                              : "text-[#8b92a5] hover:bg-[#181b23] hover:text-[#f4f1ea]"
                                          }`}
                                          title={conv.title}
                                        >
                                          <span
                                            className="h-2 w-2 shrink-0 rounded-full"
                                            style={{ backgroundColor: meta.color }}
                                            title={meta.label}
                                          />
                                          <MessageSquare className="h-3 w-3 shrink-0 opacity-60" />
                                          <span className="truncate">{conv.title}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>
                );
              })}
              {tree.length === 0 && (
                <p className="px-2 py-6 text-center text-[#6b7280]">
                  Нет диалогов по выбранным фильтрам
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
