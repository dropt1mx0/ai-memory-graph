import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import ForceGraph2D, { type ForceGraphMethods } from "react-force-graph-2d";
import { FolderGit2, Layers, Maximize2, Palette, SlidersHorizontal } from "lucide-react";
import { ALL_SOURCES, DOMAIN_COLORS, SOURCE_META, getDomainColor } from "../constants/theme";
import type { GraphEdge, GraphNode, SourceType } from "../types/memory";

export type ColorMode = "source" | "domain";

export interface KnowledgeGraphHandle {
  focusNode: (nodeId: string) => void;
  zoomToFit: () => void;
}

interface KnowledgeGraphProps {
  nodes: GraphNode[];
  links: GraphEdge[];
  enabledSources: Set<SourceType>;
  selectedId: string | null;
  selectedProjectId: string | null;
  highlightedEntity: string | null;
  highlightedConversationIds: Set<string>;
  clusterFilter: { domain?: string; subdomain?: string } | null;
  onSelectConversation: (id: string) => void;
  onSelectProjectNode: (projectId: string) => void;
  onSelectCluster: (cluster: { domain?: string; subdomain?: string } | null) => void;
  onClearEntityHighlight: () => void;
}

function resolveEndpointId(endpoint: string | GraphNode): string {
  return typeof endpoint === "string" ? endpoint : endpoint.id;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return `rgba(148, 163, 184, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  rotation = 0
) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const angle = rotation + (i * 2 * Math.PI) / sides;
    const x = cx + radius * Math.cos(angle);
    const y = cy + radius * Math.sin(angle);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

export const KnowledgeGraph = forwardRef<KnowledgeGraphHandle, KnowledgeGraphProps>(
  function KnowledgeGraph(
    {
      nodes,
      links,
      enabledSources,
      selectedId,
      selectedProjectId,
      highlightedEntity,
      highlightedConversationIds,
      clusterFilter,
      onSelectConversation,
      onSelectProjectNode,
      onSelectCluster,
      onClearEntityHighlight,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const fgRef = useRef<ForceGraphMethods<GraphNode, GraphEdge> | undefined>(undefined);
    const [dimensions, setDimensions] = useState({ width: 800, height: 600 });

    const [showHubs, setShowHubs] = useState(true);
    const [showProjects, setShowProjects] = useState(true);
    const [colorMode, setColorMode] = useState<ColorMode>("source");
    const [showEntityLinks, setShowEntityLinks] = useState(true);
    const [showSemanticLinks, setShowSemanticLinks] = useState(true);
    const [minWeight, setMinWeight] = useState(0.0);
    const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const update = () => {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          setDimensions({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
        }
      };
      update();
      const observer = new ResizeObserver(update);
      observer.observe(el);
      return () => observer.disconnect();
    }, []);

    const graphData = useMemo(() => {
      const visibleConvIds = new Set<string>();
      const activeSubdomains = new Set<string>();
      const activeDomains = new Set<string>();

      for (const n of nodes) {
        if (n.node_type === "conversation" && n.source && enabledSources.has(n.source)) {
          visibleConvIds.add(n.id);
          if (n.domain) activeDomains.add(`domain:${n.domain}`);
          if (n.domain && n.subdomain) {
            activeSubdomains.add(`subdomain:${n.domain}::${n.subdomain}`);
          }
        }
        if (n.node_type === "project" && showProjects && n.domain) {
          activeDomains.add(`domain:${n.domain}`);
        }
      }

      const filteredNodes = nodes
        .filter((n) => {
          if (n.node_type === "conversation") return visibleConvIds.has(n.id);
          if (n.node_type === "project") return showProjects;
          if (!showHubs) return false;
          if (n.node_type === "domain") return activeDomains.has(n.id);
          if (n.node_type === "subdomain") return activeSubdomains.has(n.id);
          return false;
        })
        .map((n) => ({ ...n }));

      const nodeIds = new Set(filteredNodes.map((n) => n.id));
      const filteredLinks = links
        .filter((l) => {
          const s = resolveEndpointId(l.source);
          const t = resolveEndpointId(l.target);
          if (!nodeIds.has(s) || !nodeIds.has(t)) return false;
          if (l.edge_type === "hierarchy") return showHubs;
          if (l.edge_type === "project_link") return showProjects;
          if (l.edge_type === "entity_overlap" && !showEntityLinks) return false;
          if (l.edge_type === "semantic" && !showSemanticLinks) return false;
          return l.weight >= minWeight;
        })
        .map((l) => ({
          ...l,
          source: resolveEndpointId(l.source),
          target: resolveEndpointId(l.target),
        }));

      return { nodes: filteredNodes, links: filteredLinks };
    }, [
      nodes,
      links,
      enabledSources,
      showHubs,
      showProjects,
      showEntityLinks,
      showSemanticLinks,
      minWeight,
    ]);

    const { degreeMap, neighborMap } = useMemo(() => {
      const deg = new Map<string, number>();
      const adj = new Map<string, Set<string>>();
      for (const l of graphData.links) {
        const s = resolveEndpointId(l.source);
        const t = resolveEndpointId(l.target);
        deg.set(s, (deg.get(s) || 0) + 1);
        deg.set(t, (deg.get(t) || 0) + 1);
        if (!adj.has(s)) adj.set(s, new Set());
        if (!adj.has(t)) adj.set(t, new Set());
        adj.get(s)!.add(t);
        adj.get(t)!.add(s);
      }
      return { degreeMap: deg, neighborMap: adj };
    }, [graphData.links]);

    useEffect(() => {
      const fg = fgRef.current;
      if (!fg) return;
      const charge = fg.d3Force("charge") as
        | { strength?: (fn: (n: GraphNode) => number) => void }
        | undefined;
      if (charge?.strength) {
        charge.strength((n: GraphNode) =>
          n.node_type === "domain"
            ? -300
            : n.node_type === "project"
              ? -210
              : n.node_type === "subdomain"
                ? -135
                : -75
        );
      }
      const linkForce = fg.d3Force("link") as
        | { distance?: (fn: (l: GraphEdge) => number) => void }
        | undefined;
      if (linkForce?.distance) {
        linkForce.distance((l: GraphEdge) =>
          l.edge_type === "hierarchy" ? 50 : l.edge_type === "project_link" ? 65 : 88
        );
      }
      fg.d3ReheatSimulation();
    }, [graphData]);

    useImperativeHandle(
      ref,
      () => ({
        focusNode: (nodeId: string) => {
          const target = graphData.nodes.find((n) => n.id === nodeId);
          if (target && typeof target.x === "number" && typeof target.y === "number") {
            fgRef.current?.centerAt(target.x, target.y, 450);
            fgRef.current?.zoom(2.3, 450);
          }
        },
        zoomToFit: () => {
          fgRef.current?.zoomToFit(450, 48);
        },
      }),
      [graphData.nodes]
    );

    const activeFocusId = hoveredNodeId ?? selectedProjectId ?? selectedId;
    const hasClusterHighlight = Boolean(clusterFilter?.domain);
    const hasEntityHighlight = Boolean(highlightedEntity && highlightedConversationIds.size > 0);

    const isNodeHighlighted = useCallback(
      (node: GraphNode): boolean => {
        if (activeFocusId) {
          if (node.id === activeFocusId) return true;
          return neighborMap.get(activeFocusId)?.has(node.id) ?? false;
        }
        if (hasEntityHighlight) {
          return highlightedConversationIds.has(node.id);
        }
        if (hasClusterHighlight && clusterFilter) {
          if (clusterFilter.subdomain) {
            return (
              node.domain === clusterFilter.domain &&
              (node.subdomain === clusterFilter.subdomain ||
                node.id === `domain:${clusterFilter.domain}`)
            );
          }
          return node.domain === clusterFilter.domain;
        }
        return true;
      },
      [
        activeFocusId,
        neighborMap,
        hasEntityHighlight,
        highlightedConversationIds,
        hasClusterHighlight,
        clusterFilter,
      ]
    );

    const getNodeBaseColor = useCallback(
      (node: GraphNode): string => {
        if (node.node_type === "project") return "#f59e0b";
        if (node.node_type === "domain" || node.node_type === "subdomain") {
          return getDomainColor(node.domain);
        }
        if (colorMode === "domain") return getDomainColor(node.domain);
        return node.source ? SOURCE_META[node.source].color : "#94a3b8";
      },
      [colorMode]
    );

    const paintNode = useCallback(
      (node: GraphNode, ctx: CanvasRenderingContext2D, globalScale: number) => {
        if (typeof node.x !== "number" || typeof node.y !== "number") return;

        const highlighted = isNodeHighlighted(node);
        const isDimmed =
          Boolean(activeFocusId || hasEntityHighlight || hasClusterHighlight) && !highlighted;
        const alpha = isDimmed ? 0.14 : 1.0;

        const deg = degreeMap.get(node.id) || 0;
        const isSelectedOrHovered =
          node.id === selectedId || node.id === selectedProjectId || node.id === hoveredNodeId;
        const color = getNodeBaseColor(node);

        if (node.node_type === "project") {
          const r = 8.5 + Math.min(3.5, deg * 0.4);
          // Outer telemetry reticle ring
          if (!isDimmed) {
            drawPolygon(ctx, node.x, node.y, r + (isSelectedOrHovered ? 4.5 : 3), 6, Math.PI / 6);
            ctx.strokeStyle = hexToRgba("#f59e0b", isSelectedOrHovered ? 0.8 : 0.32);
            ctx.lineWidth = (isSelectedOrHovered ? 1.8 : 1.0) / globalScale;
            ctx.stroke();
          }
          drawPolygon(ctx, node.x, node.y, r, 6, Math.PI / 6);
          ctx.fillStyle = hexToRgba("#f59e0b", alpha * 0.92);
          ctx.fill();
          ctx.lineWidth = 1.2 / globalScale;
          ctx.strokeStyle = hexToRgba("#fffbeb", isDimmed ? 0.15 : 0.75);
          ctx.stroke();

          if (!isDimmed && (globalScale > 0.7 || isSelectedOrHovered || deg > 1)) {
            const label = node.label.toUpperCase();
            const fontSize = Math.max(3.5, 9.5 / Math.pow(globalScale, 0.72));
            ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
            ctx.textAlign = "center";
            ctx.textBaseline = "top";
            const textY = node.y + r + 3.5 / Math.sqrt(globalScale);
            const metrics = ctx.measureText(label);
            const padX = 3.5 / Math.sqrt(globalScale);
            ctx.fillStyle = hexToRgba("#0b0c10", 0.88);
            ctx.fillRect(
              node.x - metrics.width / 2 - padX,
              textY - 1,
              metrics.width + padX * 2,
              fontSize + 2
            );
            ctx.fillStyle = "#fcd34d";
            ctx.fillText(label, node.x, textY);
          }
          return;
        }

        const radius =
          node.node_type === "domain"
            ? 10.5
            : node.node_type === "subdomain"
              ? 5.8
              : 3.4 + Math.min(4.8, Math.sqrt(deg) * 1.15);

        if ((isSelectedOrHovered || node.node_type === "domain") && !isDimmed) {
          ctx.beginPath();
          ctx.arc(node.x, node.y, radius + (isSelectedOrHovered ? 3.5 : 2.5), 0, 2 * Math.PI);
          ctx.fillStyle = hexToRgba(color, isSelectedOrHovered ? 0.35 : 0.16);
          ctx.fill();
        }

        if (node.node_type === "subdomain") {
          drawPolygon(ctx, node.x, node.y, radius, 4, 0);
        } else {
          ctx.beginPath();
          ctx.arc(node.x, node.y, radius, 0, 2 * Math.PI);
        }
        ctx.fillStyle = hexToRgba(color, node.node_type === "subdomain" ? alpha * 0.85 : alpha);
        ctx.fill();

        if (node.node_type !== "conversation" || isSelectedOrHovered) {
          ctx.lineWidth = (isSelectedOrHovered ? 1.8 : 1.0) / globalScale;
          ctx.strokeStyle = isSelectedOrHovered
            ? "#f4f1ea"
            : hexToRgba("#f4f1ea", isDimmed ? 0.1 : 0.45);
          ctx.stroke();
        }

        const shouldDrawLabel =
          !isDimmed &&
          (node.node_type === "domain" ||
            isSelectedOrHovered ||
            (hasEntityHighlight && highlighted) ||
            (node.node_type === "subdomain" && globalScale > 0.95) ||
            globalScale > 1.2);

        if (shouldDrawLabel) {
          const maxLen = node.node_type === "domain" ? 36 : 30;
          const label =
            node.label.length > maxLen ? `${node.label.slice(0, maxLen - 1)}…` : node.label;
          const fontSize = Math.max(
            3.5,
            (node.node_type === "domain" ? 13 : node.node_type === "subdomain" ? 10.5 : 10) /
              Math.pow(globalScale, 0.72)
          );
          ctx.font = `${node.node_type === "domain" ? "700" : "500"} ${fontSize}px ${
            node.node_type === "domain" ? '"Syne", sans-serif' : '"Plus Jakarta Sans", sans-serif'
          }`;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";

          const textY = node.y + radius + 2.5 / Math.sqrt(globalScale);
          const metrics = ctx.measureText(label);
          const padX = 3 / Math.sqrt(globalScale);
          const padY = 1.5 / Math.sqrt(globalScale);

          ctx.fillStyle = hexToRgba("#0b0c10", 0.82);
          ctx.fillRect(
            node.x - metrics.width / 2 - padX,
            textY - padY,
            metrics.width + padX * 2,
            fontSize + padY * 2
          );

          ctx.fillStyle =
            node.node_type === "domain"
              ? "#f4f1ea"
              : isSelectedOrHovered
                ? "#ffffff"
                : "#d4d2cb";
          ctx.fillText(label, node.x, textY);
        }
      },
      [
        activeFocusId,
        degreeMap,
        getNodeBaseColor,
        hasClusterHighlight,
        hasEntityHighlight,
        hoveredNodeId,
        isNodeHighlighted,
        selectedId,
        selectedProjectId,
      ]
    );

    const getLinkColor = useCallback(
      (link: GraphEdge): string => {
        const s = resolveEndpointId(link.source);
        const t = resolveEndpointId(link.target);
        const activeFilter = Boolean(activeFocusId || hasEntityHighlight || hasClusterHighlight);

        let emphasized = true;
        if (activeFocusId) {
          emphasized = s === activeFocusId || t === activeFocusId;
        } else if (hasEntityHighlight) {
          emphasized =
            highlightedConversationIds.has(s) && highlightedConversationIds.has(t);
        } else if (hasClusterHighlight) {
          const sNode = graphData.nodes.find((n) => n.id === s);
          const tNode = graphData.nodes.find((n) => n.id === t);
          emphasized = Boolean(
            sNode && tNode && isNodeHighlighted(sNode) && isNodeHighlighted(tNode)
          );
        }

        if (activeFilter && !emphasized) {
          return "rgba(113, 113, 122, 0.05)";
        }
        if (link.edge_type === "project_link") {
          return emphasized ? "rgba(245, 158, 11, 0.72)" : "rgba(245, 158, 11, 0.32)";
        }
        if (link.edge_type === "hierarchy") {
          return emphasized && activeFocusId
            ? "rgba(245, 158, 11, 0.45)"
            : "rgba(100, 116, 139, 0.22)";
        }
        if (link.edge_type === "semantic") {
          return emphasized ? "rgba(56, 189, 248, 0.48)" : "rgba(56, 189, 248, 0.2)";
        }
        return emphasized ? "rgba(167, 139, 250, 0.58)" : "rgba(167, 139, 250, 0.22)";
      },
      [
        activeFocusId,
        graphData.nodes,
        hasClusterHighlight,
        hasEntityHighlight,
        highlightedConversationIds,
        isNodeHighlighted,
      ]
    );

    const handleNodeClick = useCallback(
      (node: GraphNode) => {
        if (node.node_type === "project") {
          onSelectProjectNode(node.id);
          if (typeof node.x === "number" && typeof node.y === "number") {
            fgRef.current?.centerAt(node.x, node.y, 400);
          }
          return;
        }
        if (node.node_type === "conversation") {
          onSelectConversation(node.id);
          if (typeof node.x === "number" && typeof node.y === "number") {
            fgRef.current?.centerAt(node.x, node.y, 400);
          }
          return;
        }
        if (node.node_type === "domain" && node.domain) {
          const same = clusterFilter?.domain === node.domain && !clusterFilter.subdomain;
          onSelectCluster(same ? null : { domain: node.domain });
          return;
        }
        if (node.node_type === "subdomain" && node.domain && node.subdomain) {
          const same =
            clusterFilter?.domain === node.domain &&
            clusterFilter.subdomain === node.subdomain;
          onSelectCluster(same ? null : { domain: node.domain, subdomain: node.subdomain });
        }
      },
      [clusterFilter, onSelectCluster, onSelectConversation, onSelectProjectNode]
    );

    const convCount = graphData.nodes.filter((n) => n.node_type === "conversation").length;
    const projCount = graphData.nodes.filter((n) => n.node_type === "project").length;

    return (
      <section
        ref={containerRef}
        className="atlas-grid-bg relative flex-1 h-full w-full overflow-hidden"
      >
        {/* Top Graph Toolbar */}
        <div className="absolute left-3 right-3 top-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-lg border border-[#232734] bg-[#12141a]/90 px-2.5 py-1.5 backdrop-blur-md text-[11px]">
            <button
              type="button"
              onClick={() => setShowProjects((v) => !v)}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition ${
                showProjects
                  ? "bg-amber-500/18 text-amber-300 border border-amber-500/40"
                  : "bg-[#181b23] text-[#8b92a5] border border-transparent hover:text-[#f4f1ea]"
              }`}
            >
              <FolderGit2 className="h-3.5 w-3.5" />
              <span>Projects: {showProjects ? "ON" : "OFF"}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowHubs((v) => !v)}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition ${
                showHubs
                  ? "bg-[#232734] text-[#f4f1ea] border border-[#363d52]"
                  : "bg-[#181b23] text-[#8b92a5] border border-transparent hover:text-[#f4f1ea]"
              }`}
            >
              <Layers className="h-3.5 w-3.5 text-sky-400" />
              <span>Hubs: {showHubs ? "ON" : "OFF"}</span>
            </button>

            <button
              type="button"
              onClick={() => setColorMode((m) => (m === "source" ? "domain" : "source"))}
              className="inline-flex items-center gap-1 rounded border border-[#232734] bg-[#181b23] px-2 py-1 font-medium text-[#f4f1ea] hover:border-amber-500/40"
            >
              <Palette className="h-3.5 w-3.5 text-amber-400" />
              <span>Color: {colorMode === "source" ? "AI Source" : "Domain"}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowEntityLinks((v) => !v)}
              className={`rounded border px-2 py-1 font-medium transition ${
                showEntityLinks
                  ? "border-violet-500/40 bg-violet-500/15 text-violet-300"
                  : "border-[#232734] bg-[#0b0c10] text-[#6b7280]"
              }`}
            >
              Entity
            </button>

            <button
              type="button"
              onClick={() => setShowSemanticLinks((v) => !v)}
              className={`rounded border px-2 py-1 font-medium transition ${
                showSemanticLinks
                  ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                  : "border-[#232734] bg-[#0b0c10] text-[#6b7280]"
              }`}
            >
              Semantic
            </button>

            <label className="ml-1 inline-flex items-center gap-1.5 font-mono-tech text-[10px] text-[#8b92a5]">
              <SlidersHorizontal className="h-3 w-3" />
              <span>W≥{minWeight.toFixed(2)}</span>
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.05}
                value={minWeight}
                onChange={(e) => setMinWeight(parseFloat(e.target.value))}
                className="h-1 w-16 accent-amber-500"
              />
            </label>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            {highlightedEntity && (
              <button
                type="button"
                onClick={onClearEntityHighlight}
                className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25"
              >
                Entity: {highlightedEntity} ×
              </button>
            )}
            <button
              type="button"
              onClick={() => fgRef.current?.zoomToFit(450, 48)}
              className="font-mono-tech inline-flex items-center gap-1 rounded-lg border border-[#232734] bg-[#12141a]/90 px-2.5 py-1.5 text-[11px] font-medium text-[#f4f1ea] hover:border-amber-500/40"
              title="Поместить граф в экран"
            >
              <Maximize2 className="h-3.5 w-3.5 text-amber-400" />
              <span>FIT ({convCount}C · {projCount}P)</span>
            </button>
          </div>
        </div>

        {/* Force-Directed Graph Canvas (transparent over cartographic dot-grid) */}
        <ForceGraph2D
          ref={fgRef}
          width={dimensions.width}
          height={dimensions.height}
          graphData={graphData}
          backgroundColor="rgba(0,0,0,0)"
          nodeId="id"
          nodeVal={(n) => (n as GraphNode).val}
          nodeLabel={(n) => {
            const node = n as GraphNode;
            if (node.node_type === "project") {
              return `⬡ ${node.label} (${node.primary_language ?? "Project"}) — ${node.description ?? ""}`;
            }
            return node.node_type === "conversation"
              ? `${node.label} (${node.source ?? ""})`
              : node.label;
          }}
          nodeCanvasObject={(node, ctx, globalScale) =>
            paintNode(node as GraphNode, ctx, globalScale)
          }
          nodePointerAreaPaint={(node, color, ctx) => {
            const gn = node as GraphNode;
            if (typeof gn.x !== "number" || typeof gn.y !== "number") return;
            const r =
              gn.node_type === "project" || gn.node_type === "domain"
                ? 14
                : gn.node_type === "subdomain"
                  ? 9
                  : 7;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(gn.x, gn.y, r, 0, 2 * Math.PI);
            ctx.fill();
          }}
          linkColor={(link) => getLinkColor(link as GraphEdge)}
          linkWidth={(link) => {
            const edge = link as GraphEdge;
            if (activeFocusId) {
              const s = resolveEndpointId(edge.source);
              const t = resolveEndpointId(edge.target);
              if (s === activeFocusId || t === activeFocusId) return 1.9;
            }
            if (edge.edge_type === "project_link") return 1.6;
            return edge.edge_type === "hierarchy" ? 0.65 : Math.max(0.6, edge.weight * 2.1);
          }}
          linkDirectionalParticles={(link) => {
            const edge = link as GraphEdge;
            if (edge.edge_type === "project_link" && activeFocusId) {
              const s = resolveEndpointId(edge.source);
              const t = resolveEndpointId(edge.target);
              if (s === activeFocusId || t === activeFocusId) return 3;
            }
            if (!activeFocusId || edge.edge_type === "hierarchy") return 0;
            const s = resolveEndpointId(edge.source);
            const t = resolveEndpointId(edge.target);
            return s === activeFocusId || t === activeFocusId ? 2 : 0;
          }}
          linkDirectionalParticleWidth={2.2}
          onNodeHover={(node) => setHoveredNodeId(node ? (node as GraphNode).id : null)}
          onNodeClick={(node) => handleNodeClick(node as GraphNode)}
          onBackgroundClick={() => {
            onSelectCluster(null);
            onClearEntityHighlight();
          }}
          cooldownTicks={130}
          d3VelocityDecay={0.3}
        />

        {/* Cartographic Legend & Telemetry Corner */}
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-[#232734] bg-[#12141a]/90 px-3 py-1.5 text-[11px] text-[#8b92a5] backdrop-blur">
            <span className="inline-flex items-center gap-1.5 text-amber-300 font-medium">
              <span className="text-xs leading-none">⬡</span>
              <span>GitHub Project</span>
            </span>
            <span className="text-[#232734]">|</span>
            {colorMode === "source"
              ? ALL_SOURCES.map((src) => (
                  <span key={src} className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: SOURCE_META[src].color }}
                    />
                    <span>{SOURCE_META[src].label}</span>
                  </span>
                ))
              : Object.entries(DOMAIN_COLORS)
                  .filter(([dom]) => dom !== "Unclassified")
                  .map(([dom, col]) => (
                    <span key={dom} className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: col }} />
                      <span>{dom}</span>
                    </span>
                  ))}
          </div>

          <div className="font-mono-tech hidden md:block rounded-lg border border-[#232734] bg-[#12141a]/90 px-2.5 py-1.5 text-[10px] text-[#8b92a5] backdrop-blur">
            NODES {graphData.nodes.length} · EDGES {graphData.links.length}
          </div>
        </div>
      </section>
    );
  }
);
