import React, { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import type { ConversationSummary, GraphEdge, ProjectInfo } from "../types/memory";
import { buildMindspaceFromAtlas } from "./atlasBridge";
import { DialogueDrawer } from "./components/DialogueDrawer";
import { HudOverlay } from "./components/HudOverlay";
import { MemoryInspector } from "./components/MemoryInspector";
import { SettingsModal } from "./components/SettingsModal";
import { MindspaceEngine } from "./engine/MindspaceEngine";
import "./mindspace.css";
import { runAgentTurn } from "./protocols/geminiService";
import { applyWorldDirective } from "./spatial/worldReducer";
import {
  createSeedWorldSnapshot,
  exportWorldToJson,
  loadGeminiConfig,
  loadWorldSnapshot,
  saveGeminiConfig,
  saveWorldSnapshot,
  validateAndMigrateSnapshot,
} from "./storage/worldStorage";
import {
  DEFAULT_ATMOSPHERE,
  type AtmosphereState,
  type AvatarState,
  type CameraPose,
  type ChatMessage,
  type ControlMode,
  type EngineTelemetry,
  type GeminiConfig,
  type MemoryEdge,
  type MemoryNode,
  type WorldSnapshot,
} from "./types/world";

interface MindspaceViewProps {
  projects: ProjectInfo[];
  conversations: ConversationSummary[];
  graphLinks: GraphEdge[];
}

export const MindspaceView: React.FC<MindspaceViewProps> = ({
  projects,
  conversations,
  graphLinks,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MindspaceEngine | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const speakResetTimerRef = useRef<number | null>(null);
  const cameraPoseRef = useRef<CameraPose | undefined>(undefined);

  const [initialized, setInitialized] = useState(false);
  const [mode, setMode] = useState<ControlMode>("explore");
  const [pointerLocked, setPointerLocked] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [avatarState, setAvatarState] = useState<AvatarState>("idle");
  const [atmosphere, setAtmosphere] = useState<AtmosphereState>(DEFAULT_ATMOSPHERE);
  const [nodes, setNodes] = useState<MemoryNode[]>([]);
  const [edges, setEdges] = useState<MemoryEdge[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [config, setConfig] = useState<GeminiConfig>(() => loadGeminiConfig());

  const [targetedNode, setTargetedNode] = useState<MemoryNode | null>(null);
  const [coreHovered, setCoreHovered] = useState(false);
  const [recalledNode, setRecalledNode] = useState<MemoryNode | null>(null);
  const [inputValue, setInputValue] = useState("");
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<EngineTelemetry>({
    fps: 60,
    drawCalls: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
    nodeCount: 0,
    edgeCount: 0,
    particleCount: 16000,
    cameraPosition: [0, 2.8, 12.5],
  });

  const stateRef = useRef({
    atmosphere,
    nodes,
    edges,
    messages,
    config,
    recalledNode,
  });
  stateRef.current = { atmosphere, nodes, edges, messages, config, recalledNode };

  const atlasRef = useRef({ projects, conversations, graphLinks });
  atlasRef.current = { projects, conversations, graphLinks };

  const schedulePersistence = useCallback((snapshot: WorldSnapshot) => {
    void saveWorldSnapshot({
      ...snapshot,
      cameraPose: cameraPoseRef.current ?? snapshot.cameraPose,
    });
  }, []);

  const switchMode = useCallback((nextMode: ControlMode) => {
    setMode(nextMode);
    engineRef.current?.setControlMode(nextMode);
    if (nextMode === "explore") {
      setSettingsOpen(false);
      engineRef.current?.requestPointerLock();
    }
  }, []);

  // Load persisted world from IndexedDB on boot (auto-enrich with Memory Atlas on initial seed)
  useEffect(() => {
    let active = true;

    void (async () => {
      const snapshot = await loadWorldSnapshot();
      if (!active || !viewportRef.current) return;
      engineRef.current?.dispose();

      let initialNodes = snapshot.nodes;
      let initialEdges = snapshot.edges;
      let initialMessages = snapshot.messages;

      const { projects: projs, conversations: convs, graphLinks: links } = atlasRef.current;
      if (initialNodes.length <= 3 && (projs.length > 0 || convs.length > 0)) {
        const bridged = buildMindspaceFromAtlas(projs, convs, links);
        if (bridged.nodes.length > 0) {
          initialNodes = bridged.nodes;
          initialEdges = bridged.edges;
          initialMessages = [
            ...initialMessages,
            {
              id: `msg-atlas-sync-${Date.now()}`,
              role: "agent",
              text: `Пространство сознания синхронизировано с Memory Atlas: загружено ${bridged.nodes.length} узлов (проекты GitHub + AI-диалоги) и ${bridged.edges.length} нейронных связей.`,
              timestamp: Date.now(),
              directiveSummary: [`ATLAS SYNC: ${bridged.nodes.length} NODES`],
              source: "local-sim",
            },
          ];
        }
      }

      cameraPoseRef.current = snapshot.cameraPose;
      setAtmosphere(snapshot.atmosphere);
      setNodes(initialNodes);
      setEdges(initialEdges);
      setMessages(initialMessages);
      setAvatarState("idle");

      const engine = new MindspaceEngine(
        viewportRef.current,
        {
          onModeRequest: (requested) => {
            setSettingsOpen((isSettings) => {
              if (isSettings && requested === "explore") return false;
              return isSettings;
            });
            setMode(requested);
            engineRef.current?.setControlMode(requested);
            if (requested === "explore") {
              engineRef.current?.requestPointerLock();
            }
          },
          onPointerLockChange: (locked) => setPointerLocked(locked),
          onTargetChanged: ({ node, coreHovered: isCore }) => {
            setTargetedNode(node);
            setCoreHovered(isCore);
          },
          onRecallNode: (node) => {
            setRecalledNode(node);
            setMode("dialogue");
            engineRef.current?.setControlMode("dialogue");
          },
          onTelemetry: (nextTel) => setTelemetry(nextTel),
          onCameraPoseSave: (pose) => {
            cameraPoseRef.current = pose;
          },
        },
        snapshot.atmosphere,
        initialNodes,
        initialEdges,
        snapshot.cameraPose
      );

      engineRef.current = engine;
      setInitialized(true);
    })();

    return () => {
      active = false;
      if (speakResetTimerRef.current !== null) {
        window.clearTimeout(speakResetTimerRef.current);
      }
      abortControllerRef.current?.abort();
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!initialized) return;
    const timer = window.setTimeout(() => {
      schedulePersistence({
        version: 1,
        updatedAt: Date.now(),
        atmosphere,
        avatarState: "idle",
        nodes,
        edges,
        messages,
        cameraPose: cameraPoseRef.current,
      });
    }, 280);
    return () => window.clearTimeout(timer);
  }, [initialized, atmosphere, nodes, edges, messages, schedulePersistence]);

  const handleSyncAtlasTo3D = useCallback(() => {
    const bridged = buildMindspaceFromAtlas(projects, conversations, graphLinks);
    if (bridged.nodes.length === 0) return;

    setNodes(bridged.nodes);
    setEdges(bridged.edges);
    setTargetedNode(null);
    setRecalledNode(null);
    setAvatarState("creating");

    engineRef.current?.syncMemoryGraph(bridged.nodes, bridged.edges, bridged.nodes[0]?.id ?? null);
    engineRef.current?.setAvatarState("creating");
    engineRef.current?.triggerCreationEffect();

    setMessages((prev) => [
      ...prev,
      {
        id: `msg-atlas-resync-${Date.now()}`,
        role: "agent",
        text: `3D-граф обновлён из Memory Atlas: ${bridged.nodes.length} узлов и ${bridged.edges.length} связей.`,
        timestamp: Date.now(),
        directiveSummary: [`SYNCED ${bridged.nodes.length} NODES`],
        source: "local-sim",
      },
    ]);

    speakResetTimerRef.current = window.setTimeout(() => {
      setAvatarState("idle");
      engineRef.current?.setAvatarState("idle");
    }, 2000);
  }, [projects, conversations, graphLinks]);

  const handleSubmitPrompt = useCallback(async () => {
    const prompt = inputValue.trim();
    if (!prompt) return;

    const current = stateRef.current;
    setErrorBanner(null);
    setInputValue("");

    if (speakResetTimerRef.current !== null) {
      window.clearTimeout(speakResetTimerRef.current);
      speakResetTimerRef.current = null;
    }

    const userMsg: ChatMessage = {
      id: `msg-user-${Date.now()}`,
      role: "user",
      text: prompt,
      timestamp: Date.now(),
    };

    const nextMessages = [...current.messages, userMsg];
    setMessages(nextMessages);
    setAvatarState("thinking");
    engineRef.current?.setAvatarState("thinking");

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await runAgentTurn({
        userPrompt: prompt,
        history: nextMessages,
        existingNodes: current.nodes,
        currentAtmosphere: current.atmosphere,
        focusedNode: current.recalledNode,
        config: current.config,
        signal: controller.signal,
      });

      const applied = applyWorldDirective(current.nodes, current.edges, response.directive);

      setNodes(applied.nodes);
      setEdges(applied.edges);
      setAtmosphere(applied.atmosphere);
      setRecalledNode(null);

      const postState: AvatarState =
        applied.spawnedNodeIds.length > 0 ? "creating" : response.directive.avatarState;

      setAvatarState(postState);
      engineRef.current?.applyAtmosphere(applied.atmosphere);
      engineRef.current?.syncMemoryGraph(applied.nodes, applied.edges, applied.focusedNodeId);
      engineRef.current?.setAvatarState(postState);

      if (applied.spawnedNodeIds.length > 0) {
        engineRef.current?.triggerCreationEffect();
      }

      const agentMsg: ChatMessage = {
        id: `msg-agent-${Date.now()}`,
        role: "agent",
        text: response.reply,
        timestamp: Date.now(),
        directiveSummary: applied.summaryBadges,
        source: response.source,
      };
      setMessages((prev) => [...prev, agentMsg]);

      const settleMs =
        postState === "creating" ? 2800 : Math.min(4800, 1400 + response.reply.length * 14);
      speakResetTimerRef.current = window.setTimeout(() => {
        setAvatarState("idle");
        engineRef.current?.setAvatarState("idle");
      }, settleMs);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setAvatarState("idle");
        engineRef.current?.setAvatarState("idle");
        return;
      }

      const message =
        err instanceof Error
          ? err.message
          : "Ошибка запроса к Gemini API. Проверьте ключ или включите локальный симулятор.";
      setErrorBanner(message);
      setAvatarState("idle");
      engineRef.current?.setAvatarState("idle");
    }
  }, [inputValue]);

  const handleAbortThinking = useCallback(() => {
    abortControllerRef.current?.abort();
    setAvatarState("idle");
    engineRef.current?.setAvatarState("idle");
  }, []);

  const handleSaveConfig = useCallback((next: GeminiConfig) => {
    setConfig(next);
    saveGeminiConfig(next);
  }, []);

  const handleExportWorld = useCallback(() => {
    const snapshot: WorldSnapshot = {
      version: 1,
      updatedAt: Date.now(),
      atmosphere,
      avatarState: "idle",
      nodes,
      edges,
      messages,
      cameraPose: engineRef.current?.getCameraPose() ?? cameraPoseRef.current,
    };
    const json = exportWorldToJson(snapshot);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gemini-mindspace-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [atmosphere, nodes, edges, messages]);

  const handleImportWorldFile = useCallback(async (file: File) => {
    const text = await file.text();
    const parsed = JSON.parse(text) as unknown;
    const imported = validateAndMigrateSnapshot(parsed);

    setAtmosphere(imported.atmosphere);
    setNodes(imported.nodes);
    setEdges(imported.edges);
    setMessages(imported.messages);
    setAvatarState("idle");
    setTargetedNode(null);
    setRecalledNode(null);

    engineRef.current?.applyAtmosphere(imported.atmosphere);
    engineRef.current?.syncMemoryGraph(imported.nodes, imported.edges, null);
    engineRef.current?.setAvatarState("idle");
    engineRef.current?.resetCameraPose(imported.cameraPose);
    await saveWorldSnapshot(imported);
  }, []);

  const handleResetWorld = useCallback(() => {
    const seed = createSeedWorldSnapshot();
    setAtmosphere(seed.atmosphere);
    setNodes(seed.nodes);
    setEdges(seed.edges);
    setMessages(seed.messages);
    setAvatarState("idle");
    setTargetedNode(null);
    setRecalledNode(null);

    engineRef.current?.applyAtmosphere(seed.atmosphere);
    engineRef.current?.syncMemoryGraph(seed.nodes, seed.edges, null);
    engineRef.current?.setAvatarState("idle");
    engineRef.current?.resetCameraPose(seed.cameraPose);
    void saveWorldSnapshot(seed);
  }, []);

  return (
    <div className="mindspace-root">
      {/* Pure Three.js 3D Viewport */}
      <div
        ref={viewportRef}
        className="viewport-canvas-host"
        onMouseDown={() => {
          if (mode === "dialogue" && !settingsOpen) {
            switchMode("explore");
          }
        }}
      />

      {/* Minimalist React HUD */}
      <div className="hud-layer">
        <HudOverlay
          mode={mode}
          pointerLocked={pointerLocked}
          avatarState={avatarState}
          atmosphere={atmosphere}
          telemetry={telemetry}
          nodeCount={nodes.length}
          edgeCount={edges.length}
          targetedNode={targetedNode}
          coreHovered={coreHovered}
          config={config}
          onToggleMode={() => switchMode(mode === "explore" ? "dialogue" : "explore")}
          onOpenSettings={() => {
            setMode("dialogue");
            engineRef.current?.setControlMode("dialogue");
            setSettingsOpen(true);
          }}
          onFlyToCore={() => engineRef.current?.flyToCore()}
        />

        {/* Bridge button: sync Memory Atlas (Projects + AI Chats) directly into 3D Space */}
        <div
          style={{
            position: "absolute",
            bottom: 54,
            left: 16,
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <button
            type="button"
            onClick={handleSyncAtlasTo3D}
            className="hud-btn hud-btn--accent hud-interactive"
            title="Перенести проекты GitHub и AI-чаты в 3D пространство сознания"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            <span>Sync Atlas → 3D ({projects.length}P · {conversations.length}C)</span>
          </button>
        </div>

        {mode === "explore" && !settingsOpen && (
          <MemoryInspector
            node={targetedNode}
            coreHovered={coreHovered}
            edges={edges}
            allNodes={nodes}
            onRecallNode={(node) => {
              setRecalledNode(node);
              switchMode("dialogue");
            }}
            onFocusNode={(nodeId) => engineRef.current?.focusOnNode(nodeId)}
            onEnterDialogue={() => switchMode("dialogue")}
          />
        )}

        <DialogueDrawer
          open={mode === "dialogue" && !settingsOpen}
          messages={messages}
          inputValue={inputValue}
          onInputChange={setInputValue}
          onSubmit={() => void handleSubmitPrompt()}
          onAbortThinking={handleAbortThinking}
          onCloseToExplore={() => switchMode("explore")}
          avatarState={avatarState}
          recalledNode={recalledNode}
          onClearRecalledNode={() => setRecalledNode(null)}
          errorBanner={errorBanner}
          onDismissError={() => setErrorBanner(null)}
        />

        {settingsOpen && (
          <SettingsModal
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            config={config}
            onSaveConfig={handleSaveConfig}
            nodes={nodes}
            onFocusNode={(nodeId) => {
              switchMode("explore");
              engineRef.current?.focusOnNode(nodeId);
            }}
            onExportWorld={handleExportWorld}
            onImportWorldFile={handleImportWorldFile}
            onResetWorld={handleResetWorld}
          />
        )}
      </div>
    </div>
  );
};

export default MindspaceView;
