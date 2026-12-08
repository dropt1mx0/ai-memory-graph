import type { MemoryEdge, MemoryNode, Vec3Tuple } from '../types/world';

export const CORE_ANCHOR: Vec3Tuple = [0, 2.5, 0];
export const CORE_KEEP_OUT_RADIUS = 5.6;
export const MIN_NODE_CLEARANCE = 2.6;
export const FLOOR_MIN_Y = 1.6;
export const CEILING_MAX_Y = 17.5;
export const MAX_ARENA_RADIUS = 32.0;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function nodeBoundingRadius(importance: number): number {
  const clamped = Math.min(5, Math.max(1, importance));
  return 0.48 + clamped * 0.1;
}

export function requiredNodeSeparation(a: MemoryNode, b: MemoryNode): number {
  return MIN_NODE_CLEARANCE + nodeBoundingRadius(a.importance) + nodeBoundingRadius(b.importance);
}

/**
 * Deterministic 3D Fibonacci golden-angle spherical/helical slot generator.
 * Guarantees unique non-degenerate initial positions without random noise.
 */
export function computeFibonacciPosition(
  index: number,
  importance: number,
  anchorHint?: Vec3Tuple,
): Vec3Tuple {
  const idx = Math.max(0, index);
  const theta = idx * GOLDEN_ANGLE;
  // Distribute across multiple radial shells around the central consciousness core
  const shell = Math.floor(idx / 12);
  const radialBase = 7.4 + Math.sqrt(idx + 0.6) * 2.15 + shell * 0.65;
  const radius = Math.min(MAX_ARENA_RADIUS - 2.0, radialBase);

  // Smooth elevation wave inside reachable airspace
  const phiBand = ((idx * 0.61803398875) % 1) * 2 - 1; // [-1, 1] deterministic quasi-random
  let x = Math.cos(theta) * radius * Math.sqrt(1 - phiBand * phiBand * 0.45);
  let z = Math.sin(theta) * radius * Math.sqrt(1 - phiBand * phiBand * 0.45);
  let y = CORE_ANCHOR[1] + 2.4 + phiBand * 4.8 + (shell % 3) * 0.9;

  // Gentle deterministic bias toward a linked parent node's quadrant if provided
  if (anchorHint) {
    const blend = 0.22;
    x = x * (1 - blend) + (anchorHint[0] + Math.cos(theta) * 3.5) * blend;
    z = z * (1 - blend) + (anchorHint[2] + Math.sin(theta) * 3.5) * blend;
    y = y * (1 - blend) + Math.max(FLOOR_MIN_Y + 0.5, anchorHint[1] + 0.6) * blend;
  }

  return clampToArena([x, y, z], importance);
}

function clampToArena(pos: Vec3Tuple, importance: number): Vec3Tuple {
  let [x, y, z] = pos;
  y = Math.min(CEILING_MAX_Y, Math.max(FLOOR_MIN_Y, y));

  // Enforce radial keep-out around the central avatar core
  const dxCore = x - CORE_ANCHOR[0];
  const dyCore = y - CORE_ANCHOR[1];
  const dzCore = z - CORE_ANCHOR[2];
  const distCore = Math.hypot(dxCore, dyCore, dzCore);
  const minCore = CORE_KEEP_OUT_RADIUS + nodeBoundingRadius(importance);

  if (distCore < minCore) {
    if (distCore < 1e-4) {
      x = CORE_ANCHOR[0] + minCore;
      z = CORE_ANCHOR[2];
    } else {
      const scale = minCore / distCore;
      x = CORE_ANCHOR[0] + dxCore * scale;
      y = Math.max(FLOOR_MIN_Y, CORE_ANCHOR[1] + dyCore * scale);
      z = CORE_ANCHOR[2] + dzCore * scale;
    }
  }

  // Enforce outer arena horizon boundary
  const horiz = Math.hypot(x, z);
  if (horiz > MAX_ARENA_RADIUS) {
    const s = MAX_ARENA_RADIUS / horiz;
    x *= s;
    z *= s;
  }

  return [
    Number(x.toFixed(4)),
    Number(y.toFixed(4)),
    Number(z.toFixed(4)),
  ];
}

/**
 * Deterministic force-directed + hard collision-resolution solver.
 * Existing anchored nodes resist drifting unless pushed by direct overlap;
 * new nodes settle cleanly near connected edges while strictly guaranteeing
 * zero overlaps between any two nodes or the central core.
 */
export function relaxMemoryGraphLayout(
  nodes: MemoryNode[],
  edges: MemoryEdge[],
  pinnedIds: ReadonlySet<string> = new Set(),
  iterations = 64,
): MemoryNode[] {
  if (nodes.length === 0) return [];

  const positions: Vec3Tuple[] = nodes.map((n) => [...n.position] as Vec3Tuple);
  const anchors: Vec3Tuple[] = nodes.map((n) => [...n.position] as Vec3Tuple);
  const idToIndex = new Map<string, number>();
  nodes.forEach((n, idx) => idToIndex.set(n.id, idx));

  const edgePairs: Array<[number, number]> = [];
  for (const edge of edges) {
    const a = idToIndex.get(edge.fromId);
    const b = idToIndex.get(edge.toId);
    if (a !== undefined && b !== undefined && a !== b) {
      edgePairs.push([a, b]);
    }
  }

  const idealEdgeDistance = 5.4;

  for (let iter = 0; iter < iterations; iter++) {
    const forces: Vec3Tuple[] = nodes.map(() => [0, 0, 0]);

    // 1. Synaptic spring attraction along edges (stronger early, tapers off)
    const springStrength = iter < iterations * 0.6 ? 0.045 : 0.01;
    for (const [ia, ib] of edgePairs) {
      const pa = positions[ia];
      const pb = positions[ib];
      const dx = pb[0] - pa[0];
      const dy = pb[1] - pa[1];
      const dz = pb[2] - pa[2];
      const dist = Math.hypot(dx, dy, dz) || 1e-4;
      const diff = dist - idealEdgeDistance;
      if (diff > 0) {
        const pull = (diff / dist) * springStrength;
        if (!pinnedIds.has(nodes[ia].id)) {
          forces[ia][0] += dx * pull;
          forces[ia][1] += dy * pull;
          forces[ia][2] += dz * pull;
        }
        if (!pinnedIds.has(nodes[ib].id)) {
          forces[ib][0] -= dx * pull;
          forces[ib][1] -= dy * pull;
          forces[ib][2] -= dz * pull;
        }
      }
    }

    // 2. Mild tether back to Fibonacci anchor for unpinned nodes so constellation stays balanced
    for (let i = 0; i < nodes.length; i++) {
      if (pinnedIds.has(nodes[i].id)) continue;
      forces[i][0] += (anchors[i][0] - positions[i][0]) * 0.035;
      forces[i][1] += (anchors[i][1] - positions[i][1]) * 0.035;
      forces[i][2] += (anchors[i][2] - positions[i][2]) * 0.035;
    }

    // Apply soft forces
    for (let i = 0; i < nodes.length; i++) {
      positions[i][0] += forces[i][0];
      positions[i][1] += forces[i][1];
      positions[i][2] += forces[i][2];
    }

    // 3. Hard pairwise collision separation (applied every iteration so overlaps resolve deterministically)
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const pa = positions[i];
        const pb = positions[j];
        let dx = pb[0] - pa[0];
        let dy = pb[1] - pa[1];
        let dz = pb[2] - pa[2];
        let dist = Math.hypot(dx, dy, dz);
        const minSep = requiredNodeSeparation(nodes[i], nodes[j]);

        if (dist < minSep) {
          if (dist < 1e-4) {
            // Deterministic fallback direction from indices
            const angle = (i * 1.7 + j * 2.3) % (Math.PI * 2);
            dx = Math.cos(angle);
            dy = 0.25;
            dz = Math.sin(angle);
            dist = Math.hypot(dx, dy, dz);
          }
          const push = (minSep - dist) * 0.55;
          const nx = dx / dist;
          const ny = dy / dist;
          const nz = dz / dist;

          const pinA = pinnedIds.has(nodes[i].id);
          const pinB = pinnedIds.has(nodes[j].id);
          if (pinA && !pinB) {
            pb[0] += nx * push * 2;
            pb[1] += ny * push * 2;
            pb[2] += nz * push * 2;
          } else if (!pinA && pinB) {
            pa[0] -= nx * push * 2;
            pa[1] -= ny * push * 2;
            pa[2] -= nz * push * 2;
          } else {
            pa[0] -= nx * push;
            pa[1] -= ny * push;
            pa[2] -= nz * push;
            pb[0] += nx * push;
            pb[1] += ny * push;
            pb[2] += nz * push;
          }
        }
      }
    }

    // 4. Enforce core keep-out & arena bounds after collision resolution
    for (let i = 0; i < nodes.length; i++) {
      positions[i] = clampToArena(positions[i], nodes[i].importance);
    }
  }

  // 5. Final hard collision-projection passes (no springs/tethers) to guarantee zero overlaps
  for (let sweep = 0; sweep < 48; sweep++) {
    let anyOverlap = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const pa = positions[i];
        const pb = positions[j];
        let dx = pb[0] - pa[0];
        let dy = pb[1] - pa[1];
        let dz = pb[2] - pa[2];
        let dist = Math.hypot(dx, dy, dz);
        const minSep = requiredNodeSeparation(nodes[i], nodes[j]) + 0.02;

        if (dist < minSep) {
          anyOverlap = true;
          if (dist < 1e-4) {
            const angle = (i * 1.7 + j * 2.3) % (Math.PI * 2);
            dx = Math.cos(angle);
            dy = 0.2;
            dz = Math.sin(angle);
            dist = Math.hypot(dx, dy, dz);
          }

          // If both nodes sit near floor/ceiling, bias separation outward horizontally
          if ((pa[1] <= FLOOR_MIN_Y + 0.05 && pb[1] <= FLOOR_MIN_Y + 0.05) ||
              (pa[1] >= CEILING_MAX_Y - 0.05 && pb[1] >= CEILING_MAX_Y - 0.05)) {
            dy = 0;
            const hDist = Math.hypot(dx, dz);
            if (hDist < 1e-4) {
              const angle = (i * 2.1 + j * 1.3) % (Math.PI * 2);
              dx = Math.cos(angle);
              dz = Math.sin(angle);
            }
            dist = Math.hypot(dx, dz);
          }

          const push = (minSep - dist) * 0.55;
          const nx = dx / dist;
          const ny = dy / dist;
          const nz = dz / dist;

          const pinA = pinnedIds.has(nodes[i].id);
          const pinB = pinnedIds.has(nodes[j].id);
          if (pinA && !pinB) {
            pb[0] += nx * push * 2;
            pb[1] += ny * push * 2;
            pb[2] += nz * push * 2;
          } else if (!pinA && pinB) {
            pa[0] -= nx * push * 2;
            pa[1] -= ny * push * 2;
            pa[2] -= nz * push * 2;
          } else {
            pa[0] -= nx * push;
            pa[1] -= ny * push;
            pa[2] -= nz * push;
            pb[0] += nx * push;
            pb[1] += ny * push;
            pb[2] += nz * push;
          }
        }
      }
    }

    for (let i = 0; i < nodes.length; i++) {
      positions[i] = clampToArena(positions[i], nodes[i].importance);
    }

    if (!anyOverlap) break;
  }

  return nodes.map((node, i) => ({
    ...node,
    position: positions[i],
  }));
}

export interface LayoutCollisionReport {
  valid: boolean;
  overlappingPairs: number;
  coreViolations: number;
  minPairwiseClearance: number;
}

export function verifyNoCollisions(nodes: readonly MemoryNode[]): LayoutCollisionReport {
  let overlappingPairs = 0;
  let coreViolations = 0;
  let minPairwiseClearance = Infinity;

  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    const distCore = Math.hypot(
      a.position[0] - CORE_ANCHOR[0],
      a.position[1] - CORE_ANCHOR[1],
      a.position[2] - CORE_ANCHOR[2],
    );
    if (distCore + 1e-3 < CORE_KEEP_OUT_RADIUS + nodeBoundingRadius(a.importance)) {
      coreViolations++;
    }

    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      const dist = Math.hypot(
        a.position[0] - b.position[0],
        a.position[1] - b.position[1],
        a.position[2] - b.position[2],
      );
      const minSep = requiredNodeSeparation(a, b);
      const clearance = dist - minSep;
      if (clearance < minPairwiseClearance) {
        minPairwiseClearance = clearance;
      }
      if (dist + 1e-3 < minSep) {
        overlappingPairs++;
      }
    }
  }

  return {
    valid: overlappingPairs === 0 && coreViolations === 0,
    overlappingPairs,
    coreViolations,
    minPairwiseClearance: nodes.length < 2 ? Infinity : minPairwiseClearance,
  };
}
