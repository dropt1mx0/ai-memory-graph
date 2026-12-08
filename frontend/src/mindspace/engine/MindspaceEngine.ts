import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type {
  AtmosphereState,
  AvatarState,
  CameraPose,
  ControlMode,
  EngineTelemetry,
  MemoryEdge,
  MemoryNode,
} from '../types/world';
import { BLOOM_LAYER } from './disposeUtils';
import { AvatarCore } from './AvatarCore';
import { ThoughtParticleField } from './ThoughtParticleField';
import { ReactiveEnvironment } from './ReactiveEnvironment';
import { MemoryGraph3D } from './MemoryGraph3D';
import { DesktopInputController } from './DesktopInputController';
import { BLOOM_COMPOSITE_SHADER } from './shaders/bloomCompositeShader';

export interface EngineCallbacks {
  onModeRequest: (mode: ControlMode) => void;
  onPointerLockChange: (locked: boolean) => void;
  onTargetChanged: (target: { node: MemoryNode | null; coreHovered: boolean }) => void;
  onRecallNode: (node: MemoryNode) => void;
  onTelemetry: (telemetry: EngineTelemetry) => void;
  onCameraPoseSave?: (pose: CameraPose) => void;
}

export class MindspaceEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  private readonly bloomComposer: EffectComposer;
  private readonly finalComposer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly mixPass: ShaderPass;
  private readonly outputPass: OutputPass;

  private readonly bloomLayer = new THREE.Layers();
  private readonly darkMeshMaterial = new THREE.MeshBasicMaterial({ color: 0x000000 });
  private readonly darkLineMaterial = new THREE.LineBasicMaterial({ color: 0x000000 });
  private readonly savedMaterials = new Map<string, THREE.Material | THREE.Material[]>();

  private readonly environment: ReactiveEnvironment;
  private readonly avatarCore: AvatarCore;
  private readonly particleField: ThoughtParticleField;
  private readonly memoryGraph: MemoryGraph3D;
  private readonly inputController: DesktopInputController;

  private readonly raycaster = new THREE.Raycaster();
  private readonly centerNdc = new THREE.Vector2(0, 0);

  private rafId: number | null = null;
  private disposed = false;
  private startTime = performance.now();
  private lastFrameTime = performance.now();
  private lastRaycastTime = 0;
  private lastTelemetryTime = 0;
  private frameCounter = 0;
  private fpsAccum = 0;
  private currentFps = 60;

  private currentTargetNode: MemoryNode | null = null;
  private currentCoreHovered = false;
  private targetBloomStrength = 0.95;

  private readonly resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    callbacks: EngineCallbacks,
    initialAtmosphere: AtmosphereState,
    initialNodes: readonly MemoryNode[],
    initialEdges: readonly MemoryEdge[],
    initialPose?: CameraPose,
  ) {
    this.container = container;
    this.callbacks = callbacks;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#03050c');
    this.scene.fog = new THREE.FogExp2('#03050c', 0.015);

    this.camera = new THREE.PerspectiveCamera(68, width / height, 0.1, 220);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.tabIndex = 0;
    container.appendChild(this.renderer.domElement);

    // Subtle ambient + fill lighting for PBR facets on memory node prefabs
    this.scene.add(new THREE.AmbientLight(0x88b4ff, 0.48));
    const rimDir = new THREE.DirectionalLight(0xc7d2fe, 0.75);
    rimDir.position.set(14, 24, 10);
    this.scene.add(rimDir);

    this.bloomLayer.set(BLOOM_LAYER);

    // Selective bloom composer (renderToScreen = false)
    const renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.85,
      0.42,
      0.16,
    );
    this.bloomComposer = new EffectComposer(this.renderer);
    this.bloomComposer.renderToScreen = false;
    this.bloomComposer.addPass(renderPass);
    this.bloomComposer.addPass(this.bloomPass);

    // Final composer: Base scene + additive selective bloom + ACESFilmic OutputPass
    const finalRenderPass = new RenderPass(this.scene, this.camera);
    this.mixPass = new ShaderPass(BLOOM_COMPOSITE_SHADER, 'baseTexture');
    this.mixPass.needsSwap = true;
    this.outputPass = new OutputPass();

    this.finalComposer = new EffectComposer(this.renderer);
    this.finalComposer.addPass(finalRenderPass);
    this.finalComposer.addPass(this.mixPass);
    this.finalComposer.addPass(this.outputPass);

    // Scene subsystems
    this.environment = new ReactiveEnvironment(this.scene);
    this.avatarCore = new AvatarCore(this.scene);
    this.particleField = new ThoughtParticleField(this.scene, 16000);
    this.memoryGraph = new MemoryGraph3D(this.scene);

    this.applyAtmosphere(initialAtmosphere);
    this.memoryGraph.syncGraph(initialNodes, initialEdges);

    this.inputController = new DesktopInputController(
      this.camera,
      this.renderer.domElement,
      {
        onModeRequest: (mode) => this.callbacks.onModeRequest(mode),
        onPointerLockChange: (locked) => this.callbacks.onPointerLockChange(locked),
        onRecallTargetedNode: () => {
          if (this.currentTargetNode) {
            this.callbacks.onRecallNode(this.currentTargetNode);
          }
        },
        onFocusTargetedNode: () => {
          if (this.currentTargetNode) {
            this.focusOnNode(this.currentTargetNode.id);
          } else if (this.currentCoreHovered) {
            this.flyToCore();
          }
        },
        onPrimaryActionClick: () => {
          if (this.currentTargetNode) {
            this.callbacks.onRecallNode(this.currentTargetNode);
          }
        },
      },
      initialPose,
    );

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    window.addEventListener('resize', this.handleResize);

    this.startLoop();
  }

  public setControlMode(mode: ControlMode): void {
    this.inputController.setMode(mode);
    if (mode === 'explore') {
      this.renderer.domElement.focus();
    }
  }

  public requestPointerLock(): void {
    this.inputController.requestExploreLock();
  }

  public setAvatarState(state: AvatarState): void {
    this.avatarCore.setState(state);
    this.particleField.setState(state);
  }

  public applyAtmosphere(atmosphere: AtmosphereState): void {
    this.avatarCore.applyAtmosphere(atmosphere);
    this.particleField.applyAtmosphere(atmosphere);
    this.environment.applyAtmosphere(atmosphere);
    this.targetBloomStrength = atmosphere.bloomIntensity;
  }

  public syncMemoryGraph(
    nodes: readonly MemoryNode[],
    edges: readonly MemoryEdge[],
    focusedNodeId?: string | null,
  ): void {
    this.memoryGraph.syncGraph(nodes, edges);
    if (focusedNodeId !== undefined) {
      this.memoryGraph.setFocusedNode(focusedNodeId);
    }
  }

  public triggerCreationEffect(): void {
    this.avatarCore.triggerCreateBurst();
    this.particleField.triggerCreationPulse();
    this.environment.triggerRipple();
  }

  public focusOnNode(nodeId: string): void {
    const pos = this.memoryGraph.getNodeWorldPosition(nodeId);
    if (!pos) return;
    this.memoryGraph.setFocusedNode(nodeId);
    this.inputController.flyToPoint(pos, 3.6);
  }

  public flyToCore(): void {
    this.inputController.flyToPoint(this.avatarCore.group.position.clone(), 8.5);
  }

  public resetCameraPose(pose?: CameraPose): void {
    if (pose) {
      this.inputController.setPose(pose);
    } else {
      this.inputController.setPose({
        position: [0, 2.8, 12.5],
        yaw: 0,
        pitch: -0.04,
      });
    }
  }

  public getCameraPose(): CameraPose {
    return this.inputController.getPose();
  }

  private readonly handleResize = () => {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    this.bloomComposer.setPixelRatio(pixelRatio);
    this.bloomComposer.setSize(width, height);
    this.finalComposer.setPixelRatio(pixelRatio);
    this.finalComposer.setSize(width, height);
    this.particleField.setPixelRatio(pixelRatio);
  };

  private startLoop(): void {
    const tick = (now: number) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);

      const dt = Math.min((now - this.lastFrameTime) / 1000, 0.1);
      this.lastFrameTime = now;
      const elapsed = (now - this.startTime) / 1000;

      this.inputController.update(dt);
      this.environment.update(elapsed, dt);
      this.avatarCore.update(elapsed, dt);
      this.particleField.update(elapsed, dt);
      this.memoryGraph.update(elapsed, dt);

      // Smoothly damp selective bloom intensity
      const mixUniform = this.mixPass.uniforms.uBloomStrength;
      mixUniform.value +=
        (this.targetBloomStrength - mixUniform.value) * (1 - Math.exp(-4.0 * dt));

      if (now - this.lastRaycastTime >= 50) {
        this.lastRaycastTime = now;
        this.performCrosshairRaycast();
      }

      this.renderSelectiveBloomFrame();

      this.frameCounter++;
      this.fpsAccum += dt;
      if (now - this.lastTelemetryTime >= 500) {
        this.currentFps = this.fpsAccum > 0 ? Math.round(this.frameCounter / this.fpsAccum) : 60;
        this.frameCounter = 0;
        this.fpsAccum = 0;
        this.lastTelemetryTime = now;

        this.callbacks.onTelemetry({
          fps: this.currentFps,
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          geometries: this.renderer.info.memory.geometries,
          textures: this.renderer.info.memory.textures,
          nodeCount: this.memoryGraph.getHitTargets().length,
          edgeCount: this.memoryGraph.getEdgeCount(),
          particleCount: this.particleField.particleCount,
          cameraPosition: this.inputController.getPose().position,
        });

        this.callbacks.onCameraPoseSave?.(this.inputController.getPose());
      }
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private performCrosshairRaycast(): void {
    this.raycaster.setFromCamera(this.centerNdc, this.camera);
    this.raycaster.far = 48;

    const targets = [...this.memoryGraph.getHitTargets(), this.avatarCore.hitMesh];
    const hits = this.raycaster.intersectObjects(targets, false);

    let nextNode: MemoryNode | null = null;
    let nextCoreHovered = false;

    if (hits.length > 0) {
      const hitObj = hits[0].object;
      const nodeId = hitObj.userData.memoryNodeId as string | undefined;
      if (nodeId) {
        nextNode = this.memoryGraph.getNodeById(nodeId);
      } else if (hitObj.userData.isAvatarCore) {
        nextCoreHovered = true;
      }
    }

    const nodeChanged = nextNode?.id !== this.currentTargetNode?.id;
    const coreChanged = nextCoreHovered !== this.currentCoreHovered;

    if (nodeChanged || coreChanged) {
      this.currentTargetNode = nextNode;
      this.currentCoreHovered = nextCoreHovered;
      this.memoryGraph.setHoveredNode(nextNode?.id ?? null);
      this.avatarCore.setHovered(nextCoreHovered);
      this.callbacks.onTargetChanged({
        node: nextNode,
        coreHovered: nextCoreHovered,
      });
    }
  }

  private readonly darkenNonBloomed = (obj: THREE.Object3D) => {
    if (this.bloomLayer.test(obj.layers)) return;

    const mesh = obj as THREE.Mesh;
    const line = obj as THREE.Line;
    if (mesh.isMesh && mesh.material) {
      this.savedMaterials.set(obj.uuid, mesh.material);
      mesh.material = this.darkMeshMaterial;
    } else if (line.isLine && line.material) {
      this.savedMaterials.set(obj.uuid, line.material);
      line.material = this.darkLineMaterial;
    }
  };

  private readonly restoreMaterial = (obj: THREE.Object3D) => {
    const saved = this.savedMaterials.get(obj.uuid);
    if (saved) {
      (obj as THREE.Mesh).material = saved;
      this.savedMaterials.delete(obj.uuid);
    }
  };

  private renderSelectiveBloomFrame(): void {
    this.renderer.info.reset();
    const savedBg = this.scene.background;
    const savedFog = this.scene.fog;
    const savedSkyVis = this.environment.skyDome.visible;
    const savedFloorVis = this.environment.floorMesh.visible;
    const savedParticlesVis = this.particleField.points.visible;

    // Step 1: Render ONLY BLOOM_LAYER elements with dark occlusion & pure black background
    this.scene.background = null;
    this.scene.fog = null;
    this.environment.skyDome.visible = false;
    this.environment.floorMesh.visible = false;
    this.particleField.points.visible = false;
    this.scene.traverse(this.darkenNonBloomed);

    this.bloomComposer.render();

    // Restore scene materials & ambient environment
    this.scene.traverse(this.restoreMaterial);
    this.scene.background = savedBg;
    this.scene.fog = savedFog;
    this.environment.skyDome.visible = savedSkyVis;
    this.environment.floorMesh.visible = savedFloorVis;
    this.particleField.points.visible = savedParticlesVis;

    // Step 2: Render full HDR scene and additively composite the selective bloom buffer
    this.mixPass.uniforms.bloomTexture.value = this.bloomComposer.readBuffer.texture;
    this.finalComposer.render();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.handleResize);

    this.inputController.dispose();
    this.memoryGraph.dispose();
    this.avatarCore.dispose();
    this.particleField.dispose();
    this.environment.dispose();

    this.darkMeshMaterial.dispose();
    this.darkLineMaterial.dispose();

    this.bloomPass.dispose();
    this.mixPass.dispose();
    this.outputPass.dispose();
    this.bloomComposer.dispose();
    this.finalComposer.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
