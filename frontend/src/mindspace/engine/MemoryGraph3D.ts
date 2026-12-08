import * as THREE from 'three';
import type { MemoryEdge, MemoryNode, MemoryPrefabType } from '../types/world';
import { nodeBoundingRadius } from '../spatial/memoryLayout';
import { disposeObject3D, enableBloomLayerRecursive } from './disposeUtils';
import { SYNAPSE_FRAGMENT_SHADER, SYNAPSE_VERTEX_SHADER } from './shaders/environmentShaders';

interface NodeVisualRecord {
  node: MemoryNode;
  group: THREE.Group;
  innerMesh: THREE.Mesh;
  wireLines: THREE.LineSegments;
  haloRing: THREE.Mesh;
  hitSphere: THREE.Mesh;
  innerMaterial: THREE.MeshStandardMaterial;
  haloMaterial: THREE.MeshBasicMaterial;
  targetPos: THREE.Vector3;
  spawnProgress: number;
  baseRadius: number;
}

interface EdgeVisualRecord {
  edge: MemoryEdge;
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
}

function buildPrefabCoreGeometry(prefab: MemoryPrefabType, scale: number): THREE.BufferGeometry {
  switch (prefab) {
    case 'crystal': {
      const geo = new THREE.OctahedronGeometry(scale, 0);
      geo.scale(0.85, 1.45, 0.85);
      return geo;
    }
    case 'orb':
      return new THREE.IcosahedronGeometry(scale * 0.92, 1);
    case 'monolith':
      return new THREE.BoxGeometry(scale * 0.88, scale * 1.95, scale * 0.48);
    case 'prism': {
      const geo = new THREE.CylinderGeometry(scale * 0.55, scale * 0.82, scale * 1.55, 6, 1);
      return geo;
    }
    case 'tesseract':
      return new THREE.BoxGeometry(scale * 1.15, scale * 1.15, scale * 1.15);
  }
}

function buildPrefabCageGeometry(prefab: MemoryPrefabType, scale: number): THREE.BufferGeometry {
  let base: THREE.BufferGeometry;
  switch (prefab) {
    case 'crystal':
      base = new THREE.OctahedronGeometry(scale * 1.38, 0);
      base.scale(0.9, 1.5, 0.9);
      break;
    case 'orb':
      base = new THREE.IcosahedronGeometry(scale * 1.24, 1);
      break;
    case 'monolith':
      base = new THREE.BoxGeometry(scale * 1.15, scale * 2.25, scale * 0.72);
      break;
    case 'prism':
      base = new THREE.CylinderGeometry(scale * 0.8, scale * 1.05, scale * 1.82, 6, 1);
      break;
    case 'tesseract':
      base = new THREE.BoxGeometry(scale * 1.65, scale * 1.65, scale * 1.65);
      break;
  }
  const edges = new THREE.EdgesGeometry(base);
  base.dispose();
  return edges;
}

export class MemoryGraph3D {
  public readonly rootGroup: THREE.Group;
  private readonly nodesGroup: THREE.Group;
  private readonly edgesGroup: THREE.Group;

  private readonly nodeMap = new Map<string, NodeVisualRecord>();
  private readonly edgeMap = new Map<string, EdgeVisualRecord>();
  private hitTargets: THREE.Object3D[] = [];

  private hoveredNodeId: string | null = null;
  private focusedNodeId: string | null = null;

  constructor(scene: THREE.Scene) {
    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'MemoryGraphRoot';

    this.nodesGroup = new THREE.Group();
    this.nodesGroup.name = 'MemoryNodes';
    this.edgesGroup = new THREE.Group();
    this.edgesGroup.name = 'MemorySynapses';

    this.rootGroup.add(this.edgesGroup);
    this.rootGroup.add(this.nodesGroup);
    scene.add(this.rootGroup);
  }

  public syncGraph(nodes: readonly MemoryNode[], edges: readonly MemoryEdge[]): void {
    const incomingNodeIds = new Set(nodes.map((n) => n.id));

    // Dispose removed nodes first
    for (const [id, rec] of this.nodeMap.entries()) {
      if (!incomingNodeIds.has(id)) {
        this.nodesGroup.remove(rec.group);
        disposeObject3D(rec.group);
        this.nodeMap.delete(id);
      }
    }

    // Add or update nodes
    for (const node of nodes) {
      const existing = this.nodeMap.get(node.id);
      if (existing) {
        existing.node = node;
        existing.targetPos.set(node.position[0], node.position[1], node.position[2]);
        existing.innerMaterial.color.set(node.colorHex);
        existing.innerMaterial.emissive.set(node.colorHex);
        existing.haloMaterial.color.set(node.colorHex);
        continue;
      }

      const rec = this.createNodeVisual(node);
      this.nodeMap.set(node.id, rec);
      this.nodesGroup.add(rec.group);
    }

    // Rebuild hitTargets array
    this.hitTargets = Array.from(this.nodeMap.values()).map((rec) => rec.hitSphere);

    // Sync synaptic edges
    const incomingEdgeIds = new Set(edges.map((e) => e.id));
    for (const [id, rec] of this.edgeMap.entries()) {
      if (!incomingEdgeIds.has(id)) {
        this.edgesGroup.remove(rec.mesh);
        disposeObject3D(rec.mesh);
        this.edgeMap.delete(id);
      }
    }

    for (const edge of edges) {
      const fromRec = this.nodeMap.get(edge.fromId);
      const toRec = this.nodeMap.get(edge.toId);
      if (!fromRec || !toRec) continue;

      const existingEdge = this.edgeMap.get(edge.id);
      if (existingEdge) {
        const moved =
          existingEdge.fromPos.distanceToSquared(fromRec.targetPos) > 0.002 ||
          existingEdge.toPos.distanceToSquared(toRec.targetPos) > 0.002;
        if (!moved) continue;
        // Dispose stale geometry/material cleanly before rebuilding curve
        this.edgesGroup.remove(existingEdge.mesh);
        disposeObject3D(existingEdge.mesh);
        this.edgeMap.delete(edge.id);
      }

      const edgeRec = this.createEdgeVisual(edge, fromRec, toRec);
      this.edgeMap.set(edge.id, edgeRec);
      this.edgesGroup.add(edgeRec.mesh);
    }
  }

  private createNodeVisual(node: MemoryNode): NodeVisualRecord {
    const group = new THREE.Group();
    group.position.set(node.position[0], node.position[1], node.position[2]);
    group.name = `MemoryNode-${node.id}`;

    const scale = nodeBoundingRadius(node.importance) * 0.72;
    const color = new THREE.Color(node.colorHex);

    const innerGeo = buildPrefabCoreGeometry(node.prefab, scale);
    const innerMaterial = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 1.45,
      roughness: 0.2,
      metalness: 0.35,
      flatShading: true,
    });
    const innerMesh = new THREE.Mesh(innerGeo, innerMaterial);
    enableBloomLayerRecursive(innerMesh);
    group.add(innerMesh);

    const cageGeo = buildPrefabCageGeometry(node.prefab, scale);
    const cageMat = new THREE.LineBasicMaterial({
      color: color.clone().lerp(new THREE.Color('#ffffff'), 0.45),
      transparent: true,
      opacity: 0.78,
    });
    const wireLines = new THREE.LineSegments(cageGeo, cageMat);
    enableBloomLayerRecursive(wireLines);
    group.add(wireLines);

    const haloGeo = new THREE.TorusGeometry(scale * 1.75, 0.024, 8, 48);
    haloGeo.rotateX(Math.PI / 2);
    const haloMaterial = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.65,
    });
    const haloRing = new THREE.Mesh(haloGeo, haloMaterial);
    enableBloomLayerRecursive(haloRing);
    group.add(haloRing);

    // Raycast hit proxy (kept off bloom layer)
    const hitGeo = new THREE.SphereGeometry(scale * 2.15, 12, 10);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const hitSphere = new THREE.Mesh(hitGeo, hitMat);
    hitSphere.userData.memoryNodeId = node.id;
    group.add(hitSphere);

    group.scale.setScalar(0.01);

    return {
      node,
      group,
      innerMesh,
      wireLines,
      haloRing,
      hitSphere,
      innerMaterial,
      haloMaterial,
      targetPos: new THREE.Vector3(node.position[0], node.position[1], node.position[2]),
      spawnProgress: 0,
      baseRadius: scale,
    };
  }

  private createEdgeVisual(
    edge: MemoryEdge,
    fromRec: NodeVisualRecord,
    toRec: NodeVisualRecord,
  ): EdgeVisualRecord {
    const start = fromRec.targetPos.clone();
    const end = toRec.targetPos.clone();
    const mid = start.clone().lerp(end, 0.5);
    const span = start.distanceTo(end);
    mid.y += Math.min(2.8, span * 0.14);

    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    const tubeGeo = new THREE.TubeGeometry(curve, 20, 0.022, 6, false);

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSpeed: { value: 0.42 + edge.strength * 0.35 },
        uColorA: { value: new THREE.Color(fromRec.node.colorHex) },
        uColorB: { value: new THREE.Color(toRec.node.colorHex) },
        uHighlight: { value: 0 },
      },
      vertexShader: SYNAPSE_VERTEX_SHADER,
      fragmentShader: SYNAPSE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const mesh = new THREE.Mesh(tubeGeo, mat);
    enableBloomLayerRecursive(mesh);

    return {
      edge,
      mesh,
      material: mat,
      fromPos: start,
      toPos: end,
    };
  }

  public getHitTargets(): THREE.Object3D[] {
    return this.hitTargets;
  }

  public getEdgeCount(): number {
    return this.edgeMap.size;
  }

  public setHoveredNode(id: string | null): void {
    this.hoveredNodeId = id;
  }

  public setFocusedNode(id: string | null): void {
    this.focusedNodeId = id;
  }

  public getNodeWorldPosition(id: string): THREE.Vector3 | null {
    const rec = this.nodeMap.get(id);
    return rec ? rec.group.position.clone() : null;
  }

  public getNodeById(id: string): MemoryNode | null {
    return this.nodeMap.get(id)?.node ?? null;
  }

  public update(elapsed: number, dt: number): void {
    const posLerp = 1 - Math.exp(-5.0 * dt);

    let index = 0;
    for (const [id, rec] of this.nodeMap.entries()) {
      index++;
      // Smooth spring scale-in on spawn
      if (rec.spawnProgress < 1) {
        rec.spawnProgress = Math.min(1, rec.spawnProgress + dt * 2.2);
      }
      const easeOut = 1 - Math.pow(1 - rec.spawnProgress, 3);

      const isHovered = this.hoveredNodeId === id;
      const isFocused = this.focusedNodeId === id;
      const boost = isHovered ? 0.24 : isFocused ? 0.16 : 0;

      rec.group.position.x += (rec.targetPos.x - rec.group.position.x) * posLerp;
      rec.group.position.z += (rec.targetPos.z - rec.group.position.z) * posLerp;
      const bobY = Math.sin(elapsed * 1.45 + index * 1.1) * 0.14;
      rec.group.position.y += (rec.targetPos.y + bobY - rec.group.position.y) * posLerp;

      rec.group.scale.setScalar(easeOut * (1 + boost));

      rec.innerMesh.rotation.y += dt * (isHovered ? 1.55 : 0.45);
      rec.innerMesh.rotation.x += dt * 0.22;
      rec.wireLines.rotation.y -= dt * (isHovered ? 1.1 : 0.3);
      rec.wireLines.rotation.z += dt * 0.18;

      rec.haloRing.rotation.z = elapsed * 0.65 + index;
      rec.haloRing.rotation.x = Math.sin(elapsed * 0.4 + index) * 0.35;
      rec.haloMaterial.opacity = isHovered || isFocused ? 0.95 : 0.48;
      rec.innerMaterial.emissiveIntensity = isHovered ? 2.4 : isFocused ? 1.95 : 1.35;
    }

    for (const rec of this.edgeMap.values()) {
      const highlighted =
        this.hoveredNodeId === rec.edge.fromId ||
        this.hoveredNodeId === rec.edge.toId ||
        this.focusedNodeId === rec.edge.fromId ||
        this.focusedNodeId === rec.edge.toId;
      rec.material.uniforms.uTime.value = elapsed;
      const targetHighlight = highlighted ? 1.0 : 0.0;
      rec.material.uniforms.uHighlight.value +=
        (targetHighlight - rec.material.uniforms.uHighlight.value) * (1 - Math.exp(-8 * dt));
    }
  }

  public dispose(): void {
    for (const rec of this.nodeMap.values()) {
      this.nodesGroup.remove(rec.group);
      disposeObject3D(rec.group);
    }
    this.nodeMap.clear();

    for (const rec of this.edgeMap.values()) {
      this.edgesGroup.remove(rec.mesh);
      disposeObject3D(rec.mesh);
    }
    this.edgeMap.clear();
    this.hitTargets = [];
  }
}
