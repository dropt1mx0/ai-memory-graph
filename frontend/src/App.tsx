import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActionBar, type WorkspaceView } from "./components/ActionBar";
import { ExplorerSidebar } from "./components/ExplorerSidebar";
import { ImportModal } from "./components/ImportModal";
import { KnowledgeGraph, type KnowledgeGraphHandle } from "./components/KnowledgeGraph";
import { ProjectDossierPanel } from "./components/ProjectDossierPanel";
import { ProjectsAtlas } from "./components/ProjectsAtlas";
import { ReaderPanel } from "./components/ReaderPanel";
import { ALL_SOURCES } from "./constants/theme";
import { MindspaceView } from "./mindspace/MindspaceView";
import type {
  BacklinkItem,
  ConversationSummary,
  DatabaseStats,
  EnrichmentRunResult,
  ExportResult,
  GraphResponse,
  ImportRunResult,
  ProjectInfo,
  ProjectSyncResult,
  SearchHit,
  SourceType,
  UnifiedConversation,
} from "./types/memory";

export function App() {
  const graphRef = useRef<KnowledgeGraphHandle | null>(null);

  const [activeView, setActiveView] = useState<WorkspaceView>("graph");
  const [stats, setStats] = useState<DatabaseStats | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [graph, setGraph] = useState<GraphResponse>({ nodes: [], links: [] });

  const [enabledSources, setEnabledSources] = useState<Set<SourceType>>(
    () => new Set(ALL_SOURCES)
  );
  const [clusterFilter, setClusterFilter] = useState<{
    domain?: string;
    subdomain?: string;
  } | null>(null);
  const [highlightedEntity, setHighlightedEntity] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedConv, setSelectedConv] = useState<UnifiedConversation | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [backlinks, setBacklinks] = useState<BacklinkItem[]>([]);
  const [isLoadingReader, setIsLoadingReader] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const [isImportOpen, setIsImportOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: "info" | "error"; text: string } | null>(null);

  const showToast = useCallback((text: string, kind: "info" | "error" = "info") => {
    setToast({ text, kind });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const loadWorkspaceData = useCallback(async () => {
    const [statsRes, convsRes, projectsRes, graphRes] = await Promise.all([
      fetch("/api/stats"),
      fetch("/api/conversations"),
      fetch("/api/projects"),
      fetch("/api/graph"),
    ]);
    if (statsRes.ok) setStats((await statsRes.json()) as DatabaseStats);
    if (convsRes.ok) setConversations((await convsRes.json()) as ConversationSummary[]);
    if (projectsRes.ok) setProjects((await projectsRes.json()) as ProjectInfo[]);
    if (graphRes.ok) setGraph((await graphRes.json()) as GraphResponse);
  }, []);

  useEffect(() => {
    void loadWorkspaceData().catch(() => {
      showToast("Не удалось подключиться к FastAPI на :8000", "error");
    });
  }, [loadWorkspaceData, showToast]);

  // Debounced live FTS5 search
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const resp = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}&limit=50`);
        if (!cancelled && resp.ok) {
          const hits = (await resp.json()) as SearchHit[];
          setSearchResults(hits.filter((h) => enabledSources.has(h.source)));
        }
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, enabledSources]);

  const handleSelectConversation = useCallback(
    async (id: string) => {
      setSelectedProjectId(null);
      setSelectedId(id);
      setIsLoadingReader(true);
      if (activeView === "graph") {
        graphRef.current?.focusNode(id);
      }

      try {
        const [convRes, linksRes] = await Promise.all([
          fetch(`/api/conversations/${encodeURIComponent(id)}`),
          fetch(`/api/conversations/${encodeURIComponent(id)}/backlinks`),
        ]);
        if (convRes.ok) {
          setSelectedConv((await convRes.json()) as UnifiedConversation);
        }
        if (linksRes.ok) {
          setBacklinks((await linksRes.json()) as BacklinkItem[]);
        }
      } catch {
        showToast("Ошибка загрузки диалога", "error");
      } finally {
        setIsLoadingReader(false);
      }
    },
    [activeView, showToast]
  );

  const handleSelectProject = useCallback((project: ProjectInfo) => {
    setSelectedId(null);
    setSelectedConv(null);
    setSelectedProjectId(project.id);
    if (activeView === "graph") {
      graphRef.current?.focusNode(project.id);
    }
  }, [activeView]);

  const handleSelectProjectById = useCallback(
    (projectId: string) => {
      const found = projects.find((p) => p.id === projectId);
      if (found) handleSelectProject(found);
    },
    [projects, handleSelectProject]
  );

  const handleFocusProjectInGraph = useCallback((project: ProjectInfo) => {
    setSelectedId(null);
    setSelectedConv(null);
    setSelectedProjectId(project.id);
    setActiveView("graph");
    setTimeout(() => {
      graphRef.current?.focusNode(project.id);
    }, 120);
  }, []);

  const handleToggleSource = useCallback((source: SourceType) => {
    setEnabledSources((prev) => {
      const next = new Set(prev);
      if (next.has(source)) next.delete(source);
      else next.add(source);
      return next;
    });
  }, []);

  const highlightedConversationIds = useMemo(() => {
    if (!highlightedEntity) return new Set<string>();
    const target = highlightedEntity.toLowerCase();
    return new Set(
      conversations
        .filter((c) => c.entities.some((e) => e.toLowerCase() === target))
        .map((c) => c.id)
    );
  }, [conversations, highlightedEntity]);

  const handleToggleEntityHighlight = useCallback((entity: string) => {
    setHighlightedEntity((prev) => (prev === entity ? null : entity));
  }, []);

  const handleSyncGitHub = async () => {
    setBusyAction("github");
    try {
      const resp = await fetch("/api/projects/sync", { method: "POST" });
      if (!resp.ok) throw new Error("GitHub sync failed");
      const res = (await resp.json()) as ProjectSyncResult;
      await loadWorkspaceData();
      showToast(
        `GitHub (${res.username}): синхронизировано ${res.projects_synced} проектов, связей с чатами: ${res.project_links_created}`
      );
    } catch {
      showToast("Ошибка синхронизации с GitHub", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleScanLocal = async () => {
    setBusyAction("scan");
    try {
      const resp = await fetch("/api/import/scan-local", { method: "POST" });
      if (!resp.ok) throw new Error("Scan failed");
      const data = (await resp.json()) as { runs: ImportRunResult[] };
      const inserted = data.runs.reduce((s, r) => s + r.inserted, 0);
      const seen = data.runs.reduce((s, r) => s + r.total_seen, 0);
      await loadWorkspaceData();
      showToast(`Локальное сканирование: просмотрено ${seen}, добавлено ${inserted}`);
    } catch {
      showToast("Ошибка сканирования локальных агентов", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunEnrich = async () => {
    setBusyAction("enrich");
    try {
      const resp = await fetch("/api/enrich/run", { method: "POST" });
      if (!resp.ok) throw new Error("Enrich failed");
      const res = (await resp.json()) as EnrichmentRunResult;
      await loadWorkspaceData();
      if (selectedId) {
        void handleSelectConversation(selectedId);
      }
      showToast(
        `Граф пересчитан (${res.provider}): классифицировано ${res.classified_count}, связей ${res.links_created}`
      );
    } catch {
      showToast("Ошибка пересчёта графа", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportObsidian = async () => {
    setBusyAction("export");
    try {
      const resp = await fetch("/api/export/obsidian", { method: "POST" });
      if (!resp.ok) throw new Error("Export failed");
      const res = (await resp.json()) as ExportResult;
      showToast(`Экспорт в Obsidian завершён: ${res.exported_files} файлов → ${res.vault_path}`);
    } catch {
      showToast("Ошибка экспорта в Obsidian", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0b0c10] text-[#f4f1ea]">
      <ActionBar
        stats={stats}
        activeView={activeView}
        busyAction={busyAction}
        onChangeView={setActiveView}
        onSyncGitHub={handleSyncGitHub}
        onOpenImport={() => setIsImportOpen(true)}
        onScanLocal={handleScanLocal}
        onRunEnrich={handleRunEnrich}
        onExportObsidian={handleExportObsidian}
      />

      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 rounded-lg border px-4 py-2.5 text-xs shadow-2xl backdrop-blur ${
            toast.kind === "error"
              ? "border-rose-500/45 bg-rose-950/90 text-rose-200"
              : "border-amber-500/45 bg-[#12141a]/95 text-[#f4f1ea]"
          }`}
        >
          {toast.text}
        </div>
      )}

      {activeView === "mindspace" ? (
        <main className="flex-1 overflow-hidden">
          <MindspaceView
            projects={projects}
            conversations={conversations}
            graphLinks={graph.links}
          />
        </main>
      ) : (
        <main className="grid flex-1 grid-cols-12 overflow-hidden">
          <div className="col-span-3 h-full overflow-hidden">
            <ExplorerSidebar
              conversations={conversations}
              projects={projects}
              selectedId={selectedId}
              selectedProjectId={selectedProjectId}
              enabledSources={enabledSources}
              clusterFilter={clusterFilter}
              searchQuery={searchQuery}
              searchResults={searchResults}
              isSearching={isSearching}
              onSearchChange={setSearchQuery}
              onToggleSource={handleToggleSource}
              onSelectConversation={handleSelectConversation}
              onSelectProject={handleSelectProject}
              onSelectCluster={setClusterFilter}
            />
          </div>

          <div className="col-span-5 lg:col-span-6 h-full overflow-hidden">
            {activeView === "graph" ? (
              <KnowledgeGraph
                ref={graphRef}
                nodes={graph.nodes}
                links={graph.links}
                enabledSources={enabledSources}
                selectedId={selectedId}
                selectedProjectId={selectedProjectId}
                highlightedEntity={highlightedEntity}
                highlightedConversationIds={highlightedConversationIds}
                clusterFilter={clusterFilter}
                onSelectConversation={handleSelectConversation}
                onSelectProjectNode={handleSelectProjectById}
                onSelectCluster={setClusterFilter}
                onClearEntityHighlight={() => setHighlightedEntity(null)}
              />
            ) : (
              <ProjectsAtlas
                projects={projects}
                selectedProjectId={selectedProjectId}
                onSelectProject={handleSelectProject}
                onFocusProjectInGraph={handleFocusProjectInGraph}
              />
            )}
          </div>

          <div className="col-span-4 lg:col-span-3 h-full overflow-hidden">
            {selectedProject ? (
              <ProjectDossierPanel
                project={selectedProject}
                conversations={conversations}
                onSelectConversation={handleSelectConversation}
                onFocusInGraph={handleFocusProjectInGraph}
              />
            ) : (
              <ReaderPanel
                conversation={selectedConv}
                backlinks={backlinks}
                isLoading={isLoadingReader}
                highlightedEntity={highlightedEntity}
                onSelectConversation={handleSelectConversation}
                onToggleEntityHighlight={handleToggleEntityHighlight}
              />
            )}
          </div>
        </main>
      )}

      <ImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onUploaded={async (result) => {
          await loadWorkspaceData();
          showToast(
            `Импортировано ${result.inserted} из ${result.total_seen} (дублей пропущено: ${result.skipped_duplicates})`
          );
        }}
      />
    </div>
  );
}

export default App;
