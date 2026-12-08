import type {
  AtmosphereState,
  MemoryEdge,
  MemoryNode,
  Vec3Tuple,
  WorldDirective,
} from '../types/world';
import { categoryToColor } from '../protocols/worldDirectiveSchema';
import { computeFibonacciPosition, relaxMemoryGraphLayout } from './memoryLayout';

export interface DirectiveApplyResult {
  nodes: MemoryNode[];
  edges: MemoryEdge[];
  atmosphere: AtmosphereState;
  spawnedNodeIds: string[];
  createdEdgeIds: string[];
  focusedNodeId: string | null;
  summaryBadges: string[];
}

function slugifyId(text: string): string {
  const base = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return base || 'node';
}

export function applyWorldDirective(
  existingNodes: readonly MemoryNode[],
  existingEdges: readonly MemoryEdge[],
  directive: WorldDirective,
  now: number = Date.now(),
): DirectiveApplyResult {
  const nodes: MemoryNode[] = existingNodes.map((n) => ({
    ...n,
    position: [...n.position] as Vec3Tuple,
  }));
  const edges: MemoryEdge[] = existingEdges.map((e) => ({ ...e }));

  const pinnedIds = new Set<string>(nodes.map((n) => n.id));
  const titleMap = new Map<string, MemoryNode>();
  nodes.forEach((n) => titleMap.set(n.title.toLowerCase(), n));

  const spawnedNodeIds: string[] = [];
  const createdEdgeIds: string[] = [];
  const summaryBadges: string[] = [
    `STATE → ${directive.avatarState.toUpperCase()}`,
    `CORE → ${directive.atmosphere.coreGeometry.toUpperCase()}`,
  ];

  // Track pending links from spawn directives so co-spawned nodes can link to each other
  const pendingLinks: Array<{ fromId: string; toTitle: string; relation: string }> = [];

  for (const spawn of directive.spawnMemories) {
    const key = spawn.title.toLowerCase();
    const existing = titleMap.get(key);
    if (existing) {
      existing.summary = spawn.summary;
      existing.importance = Math.max(existing.importance, spawn.importance);
      existing.lastFocusedAt = now;
      pinnedIds.delete(existing.id); // allow gentle re-relax if importance grew
      summaryBadges.push(`REINFORCE "${existing.title}"`);
      for (const targetTitle of spawn.linkToTitles) {
        pendingLinks.push({
          fromId: existing.id,
          toTitle: targetTitle,
          relation: 'associates',
        });
      }
      continue;
    }

    // Use first linked existing node as optional Fibonacci sector anchor
    let anchorHint: Vec3Tuple | undefined;
    for (const candidateTitle of spawn.linkToTitles) {
      const target = titleMap.get(candidateTitle.toLowerCase());
      if (target) {
        anchorHint = target.position;
        break;
      }
    }

    const slotIndex = nodes.length;
    const position = computeFibonacciPosition(slotIndex, spawn.importance, anchorHint);
    const id = `mem-${slugifyId(spawn.title)}-${now.toString(36)}-${slotIndex}`;

    const newNode: MemoryNode = {
      id,
      title: spawn.title,
      summary: spawn.summary,
      category: spawn.category,
      importance: spawn.importance,
      prefab: spawn.prefab,
      position,
      createdAt: now,
      lastFocusedAt: now,
      colorHex: categoryToColor(spawn.category),
    };

    nodes.push(newNode);
    titleMap.set(key, newNode);
    spawnedNodeIds.push(id);
    summaryBadges.push(`+NODE "${newNode.title}"`);

    if (spawn.linkToTitles.length > 0) {
      for (const targetTitle of spawn.linkToTitles) {
        pendingLinks.push({
          fromId: newNode.id,
          toTitle: targetTitle,
          relation: 'connects',
        });
      }
    } else if (nodes.length > 1) {
      // Connect newly spawned isolated memory to most recent existing node for graph cohesion
      const fallbackAnchor = nodes[nodes.length - 2];
      pendingLinks.push({
        fromId: newNode.id,
        toTitle: fallbackAnchor.title,
        relation: 'emerges_from',
      });
    }
  }

  const edgeKeys = new Set<string>(
    edges.map((e) => [e.fromId, e.toId].sort().join('::')),
  );

  const addEdge = (fromId: string, toId: string, relation: string) => {
    if (fromId === toId) return;
    const pairKey = [fromId, toId].sort().join('::');
    if (edgeKeys.has(pairKey)) return;
    edgeKeys.add(pairKey);
    const edgeId = `edge-${now.toString(36)}-${edges.length}`;
    edges.push({
      id: edgeId,
      fromId,
      toId,
      relation,
      strength: 0.85,
      createdAt: now,
    });
    createdEdgeIds.push(edgeId);
  };

  for (const link of pendingLinks) {
    const target = titleMap.get(link.toTitle.toLowerCase());
    if (target) {
      addEdge(link.fromId, target.id, link.relation);
    }
  }

  for (const link of directive.linkMemories) {
    const fromNode = titleMap.get(link.fromTitle.toLowerCase());
    const toNode = titleMap.get(link.toTitle.toLowerCase());
    if (fromNode && toNode) {
      addEdge(fromNode.id, toNode.id, link.relation);
    }
  }

  if (createdEdgeIds.length > 0) {
    summaryBadges.push(`+${createdEdgeIds.length} SYNAPSE`);
  }

  let focusedNodeId: string | null = null;
  if (directive.focusMemoryTitle) {
    const found = titleMap.get(directive.focusMemoryTitle.toLowerCase());
    if (found) {
      found.lastFocusedAt = now;
      focusedNodeId = found.id;
    }
  } else if (spawnedNodeIds.length > 0) {
    focusedNodeId = spawnedNodeIds[spawnedNodeIds.length - 1];
  }

  // Run deterministic collision-free force relaxation whenever nodes/edges change
  const relaxedNodes =
    spawnedNodeIds.length > 0 || createdEdgeIds.length > 0
      ? relaxMemoryGraphLayout(nodes, edges, pinnedIds, 64)
      : nodes;

  return {
    nodes: relaxedNodes,
    edges,
    atmosphere: directive.atmosphere,
    spawnedNodeIds,
    createdEdgeIds,
    focusedNodeId,
    summaryBadges,
  };
}
