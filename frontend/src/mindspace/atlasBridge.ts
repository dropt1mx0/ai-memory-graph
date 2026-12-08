import type { ConversationSummary, GraphEdge, GraphNode, ProjectInfo } from "../types/memory";
import { categoryToColor } from "./protocols/worldDirectiveSchema";
import { computeFibonacciPosition, relaxMemoryGraphLayout } from "./spatial/memoryLayout";
import type { MemoryCategory, MemoryEdge, MemoryNode, MemoryPrefabType } from "./types/world";

function mapDomainToCategory(domain?: string | null): {
  category: MemoryCategory;
  prefab: MemoryPrefabType;
} {
  switch (domain) {
    case "Дизайн и 3D":
      return { category: "insight", prefab: "prism" };
    case "Работа и Фриланс":
      return { category: "goal", prefab: "monolith" };
    case "Проекты и Идеи":
      return { category: "project", prefab: "tesseract" };
    case "Учеба":
      return { category: "fact", prefab: "orb" };
    default:
      return { category: "concept", prefab: "crystal" };
  }
}

function resolveId(endpoint: string | GraphNode): string {
  return typeof endpoint === "string" ? endpoint : endpoint.id;
}

export function buildMindspaceFromAtlas(
  projects: ProjectInfo[],
  conversations: ConversationSummary[],
  graphLinks: GraphEdge[],
  maxProjects = 14,
  maxConversations = 24
): { nodes: MemoryNode[]; edges: MemoryEdge[] } {
  const now = Date.now();
  const rawNodes: MemoryNode[] = [];
  const includedIds = new Set<string>();

  // 1. Add top GitHub Projects as high-importance tesseracts / monoliths
  const sortedProjects = [...projects].sort(
    (a, b) =>
      b.linked_conversation_ids.length - a.linked_conversation_ids.length ||
      b.stars - a.stars
  );

  for (const proj of sortedProjects.slice(0, maxProjects)) {
    const idx = rawNodes.length;
    const importance = proj.linked_conversation_ids.length > 0 || proj.stars >= 2 ? 5 : 4;
    const summaryParts = [
      proj.description,
      proj.primary_language ? `Стек: ${proj.primary_language}` : "",
      proj.linked_conversation_ids.length > 0
        ? `Связано чатов: ${proj.linked_conversation_ids.length}`
        : "",
    ].filter(Boolean);

    rawNodes.push({
      id: proj.id,
      title: proj.name,
      summary: summaryParts.join(" · "),
      category: "project",
      importance,
      prefab: idx % 2 === 0 ? "tesseract" : "monolith",
      position: computeFibonacciPosition(idx, importance),
      createdAt: now - idx * 500,
      lastFocusedAt: now,
      colorHex: "#f59e0b",
    });
    includedIds.add(proj.id);
  }

  // 2. Prioritize conversations linked to projects or diverse AI sources
  const projectLinkedSet = new Set(
    sortedProjects.flatMap((p) => p.linked_conversation_ids)
  );
  const prioritizedConvs = [...conversations].sort((a, b) => {
    const aWeb = a.source !== "codex" && a.source !== "agent" ? 2 : 0;
    const bWeb = b.source !== "codex" && b.source !== "agent" ? 2 : 0;
    const aProj = projectLinkedSet.has(a.id) ? 1 : 0;
    const bProj = projectLinkedSet.has(b.id) ? 1 : 0;
    return bWeb + bProj - (aWeb + aProj);
  });

  for (const conv of prioritizedConvs.slice(0, maxConversations)) {
    const idx = rawNodes.length;
    const { category, prefab } = mapDomainToCategory(conv.domain);
    const importance = projectLinkedSet.has(conv.id) ? 4 : 3;
    rawNodes.push({
      id: conv.id,
      title: conv.title.slice(0, 42),
      summary:
        conv.summary ||
        `${conv.source.toUpperCase()} · ${conv.domain} / ${conv.subdomain}`,
      category,
      importance,
      prefab,
      position: computeFibonacciPosition(idx, importance),
      createdAt: new Date(conv.created_at).getTime() || now - idx * 1000,
      lastFocusedAt: now,
      colorHex: categoryToColor(category),
    });
    includedIds.add(conv.id);
  }

  // 3. Map real graph edges between included nodes
  const edges: MemoryEdge[] = [];
  const seenPairs = new Set<string>();
  for (const link of graphLinks) {
    if (link.edge_type === "hierarchy") continue;
    const s = resolveId(link.source);
    const t = resolveId(link.target);
    if (!includedIds.has(s) || !includedIds.has(t) || s === t) continue;
    const key = s < t ? `${s}::${t}` : `${t}::${s}`;
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);

    edges.push({
      id: `atlas-edge-${edges.length}`,
      fromId: s,
      toId: t,
      relation: link.edge_type === "project_link" ? "implements" : link.label || link.edge_type,
      strength: Math.max(0.35, Math.min(1, link.weight)),
      createdAt: now,
    });
  }

  const relaxedNodes = relaxMemoryGraphLayout(rawNodes, edges, new Set(), 72);
  return { nodes: relaxedNodes, edges };
}
