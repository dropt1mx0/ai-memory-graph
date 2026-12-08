import {
  BookOpenCheck,
  Compass,
  FileUp,
  FolderGit2,
  FolderSync,
  Github,
  Orbit,
  RefreshCw,
} from "lucide-react";
import type { DatabaseStats } from "../types/memory";

export type WorkspaceView = "graph" | "atlas" | "mindspace";

interface ActionBarProps {
  stats: DatabaseStats | null;
  activeView: WorkspaceView;
  busyAction: string | null;
  onChangeView: (view: WorkspaceView) => void;
  onSyncGitHub: () => void;
  onOpenImport: () => void;
  onScanLocal: () => void;
  onRunEnrich: () => void;
  onExportObsidian: () => void;
}

export function ActionBar({
  stats,
  activeView,
  busyAction,
  onChangeView,
  onSyncGitHub,
  onOpenImport,
  onScanLocal,
  onRunEnrich,
  onExportObsidian,
}: ActionBarProps) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#232734] bg-[#12141a] px-4">
      {/* Brand & Telemetry Readout */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-400 shadow-[0_0_16px_rgba(245,158,11,0.18)]">
            <Compass className="h-4 w-4" />
          </div>
          <div className="leading-none">
            <div className="font-display text-sm font-bold tracking-wide text-[#f4f1ea]">
              DROPT1M <span className="text-amber-400">//</span> MEMORY ATLAS
            </div>
            {stats && (
              <div className="font-mono-tech mt-1 text-[10px] tracking-wider text-[#8b92a5] uppercase">
                {stats.total_conversations} CHATS · {stats.total_projects} PROJECTS · {stats.total_links} LINKS
              </div>
            )}
          </div>
        </div>

        {/* Workspace Mode Switcher */}
        <div className="ml-2 hidden sm:flex items-center rounded-lg border border-[#232734] bg-[#0b0c10] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => onChangeView("graph")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
              activeView === "graph"
                ? "bg-amber-500/15 text-amber-300 border border-amber-500/35"
                : "text-[#8b92a5] hover:text-[#f4f1ea] border border-transparent"
            }`}
          >
            <Compass className="h-3.5 w-3.5" />
            <span>Обсерватория</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeView("atlas")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
              activeView === "atlas"
                ? "bg-amber-500/15 text-amber-300 border border-amber-500/35"
                : "text-[#8b92a5] hover:text-[#f4f1ea] border border-transparent"
            }`}
          >
            <FolderGit2 className="h-3.5 w-3.5" />
            <span>Атлас проектов ({stats?.total_projects ?? 0})</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeView("mindspace")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
              activeView === "mindspace"
                ? "bg-sky-500/18 text-sky-300 border border-sky-500/45 shadow-[0_0_12px_rgba(56,189,248,0.2)]"
                : "text-[#8b92a5] hover:text-sky-300 border border-transparent"
            }`}
          >
            <Orbit className="h-3.5 w-3.5" />
            <span>3D Мир агента</span>
          </button>
        </div>
      </div>

      {/* Pipeline Controls */}
      <div className="flex items-center gap-1.5 text-xs">
        <button
          type="button"
          onClick={onSyncGitHub}
          disabled={Boolean(busyAction)}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#232734] bg-[#181b23] px-2.5 py-1.5 font-medium text-[#f4f1ea] hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-50 transition"
          title="Синхронизировать проекты с GitHub"
        >
          <Github className={`h-3.5 w-3.5 text-amber-400 ${busyAction === "github" ? "animate-pulse" : ""}`} />
          <span className="hidden xl:inline">GitHub Sync</span>
        </button>

        <button
          type="button"
          onClick={onOpenImport}
          disabled={Boolean(busyAction)}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#232734] bg-[#181b23] px-2.5 py-1.5 font-medium text-[#f4f1ea] hover:border-amber-500/50 disabled:opacity-50 transition"
        >
          <FileUp className="h-3.5 w-3.5 text-sky-400" />
          <span className="hidden lg:inline">Импорт</span>
        </button>

        <button
          type="button"
          onClick={onScanLocal}
          disabled={Boolean(busyAction)}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#232734] bg-[#181b23] px-2.5 py-1.5 font-medium text-[#f4f1ea] hover:border-sky-500/50 disabled:opacity-50 transition"
          title="Сканировать локальные логи агентов"
        >
          <FolderSync
            className={`h-3.5 w-3.5 text-emerald-400 ${busyAction === "scan" ? "animate-spin" : ""}`}
          />
          <span className="hidden xl:inline">Агенты</span>
        </button>

        <button
          type="button"
          onClick={onRunEnrich}
          disabled={Boolean(busyAction)}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#232734] bg-[#181b23] px-2.5 py-1.5 font-medium text-[#f4f1ea] hover:border-amber-500/50 disabled:opacity-50 transition"
          title="Пересчитать классификацию и связи графа"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-amber-400 ${busyAction === "enrich" ? "animate-spin" : ""}`}
          />
          <span className="hidden lg:inline">Пересчёт</span>
        </button>

        <button
          type="button"
          onClick={onExportObsidian}
          disabled={Boolean(busyAction)}
          className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 font-semibold text-[#0b0c10] hover:bg-amber-400 disabled:opacity-50 transition"
        >
          <BookOpenCheck className="h-3.5 w-3.5" />
          <span>Obsidian</span>
        </button>
      </div>
    </header>
  );
}
