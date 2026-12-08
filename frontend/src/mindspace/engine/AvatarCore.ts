import * as THREE from 'three';
import type { AtmosphereState, AvatarState, CoreGeometryType } from '../types/world';
import { CORE_ANCHOR } from '../spatial/memoryLayout';
import { enableBloomLayerRecursive } from './disposeUtils';
import { CORE_FRAGMENT_SHADER, CORE_VERTEX_SHADER } from './shaders/coreShaders';

function createCoreGeometry(kind: CoreGeometryType): THREE.BufferGeometry {
  switch (kind) {
    case 'icosahedron':
      return new THREE.IcosahedronGeometry(1.45, 5);
    case 'octahedron':
      return new THREE.OctahedronGeometry(1.52, 4);
    case 'torus_knot':
      return new THREE.TorusKnotGeometry(1.02, 0.34, 150, 28, 2, 3);
    case 'dodecahedron':
      return new THREE.DodecahedronGeometry(1.48, 3);
    case 'crystalline_lattice':
      return new THREE.IcosahedronGeometry(1.5, 1);
  }
}

export class AvatarCore {
  public readonly group: THREE.Group;
  public readonly hitMesh: THREE.Mesh;

  private coreMesh: THREE.Mesh;
  private cageLines: THREE.LineSegments;
  private readonly coreMaterial: THREE.ShaderMaterial;
  private readonly cageMaterial: THREE.LineBasicMaterial;
  private readonly orbitalRings: Array<{
    mesh: THREE.Mesh;
    material: THREE.MeshBasicMaterial;
    speedX: number;
    speedY: number;
    speedZ: number;
    baseRadius: number;
  }> = [];
  private readonly coreLight: THREE.PointLight;

  private currentKind: CoreGeometryType = 'icosahedron';
  private avatarState: AvatarState = 'idle';

  private readonly targetPrimary = new THREE.Color('#38bdf8');
  private readonly targetSecondary = new THREE.Color('#6366f1');
  private readonly targetAccent = new THREE.Color('#22d3ee');

  private targetPulseRate = 1.0;
  private currentPulseRate = 1.0;
  private currentEnergy = 0.25;
  private speakWave = 0;
  private createBurst = 0;
  private hoverBoost = 0;
  private isHovered = false;

  constructor(scene: THREE.Scene) {
    this.group = new THREE.Group();
    this.group.position.set(CORE_ANCHOR[0], CORE_ANCHOR[1], CORE_ANCHOR[2]);
    this.group.name = 'AvatarCoreGroup';

    this.coreMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPulseRate: { value: 1.0 },
        uStateEnergy: { value: 0.25 },
        uSpeakWave: { value: 0 },
        uCreateBurst: { value: 0 },
        uHoverBoost: { value: 0 },
        uPrimaryColor: { value: this.targetPrimary.clone() },
        uSecondaryColor: { value: this.targetSecondary.clone() },
        uAccentColor: { value: this.targetAccent.clone() },
      },
      vertexShader: CORE_VERTEX_SHADER,
      fragmentShader: CORE_FRAGMENT_SHADER,
    });

    const initialGeo = createCoreGeometry(this.currentKind);
    this.coreMesh = new THREE.Mesh(initialGeo, this.coreMaterial);
    this.coreMesh.userData.isAvatarCore = true;
    this.group.add(this.coreMesh);

    const cageGeo = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.92, 1));
    this.cageMaterial = new THREE.LineBasicMaterial({
      color: this.targetAccent.clone(),
      transparent: true,
      opacity: 0.52,
    });
    this.cageLines = new THREE.LineSegments(cageGeo, this.cageMaterial);
    this.group.add(this.cageLines);

    // Invisible raycast sphere for easy aiming at the core
    const hitGeo = new THREE.SphereGeometry(2.35, 16, 12);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this.hitMesh = new THREE.Mesh(hitGeo, hitMat);
    this.hitMesh.userData.isAvatarCore = true;
    this.group.add(this.hitMesh);

    // 3 gyroscopic orbital rings on selective bloom layer
    const ringSpecs = [
      { radius: 2.38, tube: 0.018, speedX: 0.35, speedY: 0.55, speedZ: 0.12, rotX: 0.8 },
      { radius: 2.75, tube: 0.015, speedX: -0.28, speedY: 0.38, speedZ: -0.4, rotX: -0.6 },
      { radius: 3.16, tube: 0.014, speedX: 0.18, speedY: -0.48, speedZ: 0.25, rotX: 1.2 },
    ];

    for (const spec of ringSpecs) {
      const geo = new THREE.TorusGeometry(spec.radius, spec.tube, 10, 96);
      const mat = new THREE.MeshBasicMaterial({
        color: this.targetPrimary.clone(),
        transparent: true,
        opacity: 0.72,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = spec.rotX;
      mesh.layers.enable(1);
      this.group.add(mesh);
      this.orbitalRings.push({
        mesh,
        material: mat,
        speedX: spec.speedX,
        speedY: spec.speedY,
        speedZ: spec.speedZ,
        baseRadius: spec.radius,
      });
    }

    this.coreLight = new THREE.PointLight(0x38bdf8, 3.2, 42, 1.4);
    this.group.add(this.coreLight);

    enableBloomLayerRecursive(this.coreMesh);
    enableBloomLayerRecursive(this.cageLines);
    // Keep invisible hitMesh off bloom layer
    this.hitMesh.layers.disable(1);

    scene.add(this.group);
  }

  public setState(state: AvatarState): void {
    if (state === 'creating' && this.avatarState !== 'creating') {
      this.createBurst = 1.0;
    }
    this.avatarState = state;
  }

  public getState(): AvatarState {
    return this.avatarState;
  }

  public setHovered(hovered: boolean): void {
    this.isHovered = hovered;
  }

  public triggerCreateBurst(): void {
    this.createBurst = 1.0;
  }

  public applyAtmosphere(atmosphere: AtmosphereState): void {
    this.targetPrimary.set(atmosphere.primaryColor);
    this.targetSecondary.set(atmosphere.secondaryColor);
    this.targetAccent.set(atmosphere.accentColor);
    this.targetPulseRate = atmosphere.corePulseRate;

    if (atmosphere.coreGeometry !== this.currentKind) {
      this.swapGeometry(atmosphere.coreGeometry);
    }
  }

  private swapGeometry(nextKind: CoreGeometryType): void {
    const oldCoreGeo = this.coreMesh.geometry;
    const nextCoreGeo = createCoreGeometry(nextKind);
    this.coreMesh.geometry = nextCoreGeo;
    oldCoreGeo.dispose();

    const oldCageGeo = this.cageLines.geometry;
    let nextCageBase: THREE.BufferGeometry;
    switch (nextKind) {
      case 'octahedron':
        nextCageBase = new THREE.OctahedronGeometry(2.02, 1);
        break;
      case 'dodecahedron':
        nextCageBase = new THREE.DodecahedronGeometry(1.98, 0);
        break;
      case 'torus_knot':
        nextCageBase = new THREE.TorusKnotGeometry(1.22, 0.4, 48, 8, 2, 3);
        break;
      case 'crystalline_lattice':
        nextCageBase = new THREE.IcosahedronGeometry(2.04, 2);
        break;
      default:
        nextCageBase = new THREE.IcosahedronGeometry(1.92, 1);
    }
    this.cageLines.geometry = new THREE.EdgesGeometry(nextCageBase);
    nextCageBase.dispose();
    oldCageGeo.dispose();

    this.currentKind = nextKind;
    this.createBurst = Math.max(this.createBurst, 0.7);
  }

  public update(elapsed: number, dt: number): void {
    const damp = 1 - Math.exp(-4.5 * dt);

    const primaryUniform = this.coreMaterial.uniforms.uPrimaryColor.value as THREE.Color;
    const secondaryUniform = this.coreMaterial.uniforms.uSecondaryColor.value as THREE.Color;
    const accentUniform = this.coreMaterial.uniforms.uAccentColor.value as THREE.Color;

    primaryUniform.lerp(this.targetPrimary, damp);
    secondaryUniform.lerp(this.targetSecondary, damp);
    accentUniform.lerp(this.targetAccent, damp);

    this.cageMaterial.color.copy(accentUniform);
    this.coreLight.color.copy(primaryUniform);

    let desiredEnergy = 0.25;
    let desiredSpin = 0.22;
    let desiredSpeak = 0.0;

    switch (this.avatarState) {
      case 'thinking':
        desiredEnergy = 1.05;
        desiredSpin = 1.35;
        break;
      case 'speaking':
        desiredEnergy = 0.65;
        desiredSpin = 0.55;
        desiredSpeak = 0.65 + 0.35 * Math.sin(elapsed * 9.5);
        break;
      case 'creating':
        desiredEnergy = 1.25;
        desiredSpin = 0.95;
        break;
      case 'idle':
      default:
        desiredEnergy = 0.25;
        desiredSpin = 0.22;
    }

    this.currentEnergy += (desiredEnergy - this.currentEnergy) * damp;
    this.currentPulseRate += (this.targetPulseRate - this.currentPulseRate) * damp;
    this.speakWave += (desiredSpeak - this.speakWave) * damp;
    this.hoverBoost += ((this.isHovered ? 1.0 : 0.0) - this.hoverBoost) * damp;
    this.createBurst = Math.max(0, this.createBurst - dt * 0.95);

    this.coreMaterial.uniforms.uTime.value = elapsed;
    this.coreMaterial.uniforms.uPulseRate.value = this.currentPulseRate;
    this.coreMaterial.uniforms.uStateEnergy.value = this.currentEnergy;
    this.coreMaterial.uniforms.uSpeakWave.value = this.speakWave;
    this.coreMaterial.uniforms.uCreateBurst.value = this.createBurst;
    this.coreMaterial.uniforms.uHoverBoost.value = this.hoverBoost;

    // Gentle floating levitation around anchor
    this.group.position.y =
      CORE_ANCHOR[1] + Math.sin(elapsed * 1.15) * 0.18 + this.createBurst * 0.14;

    this.coreMesh.rotation.y += dt * desiredSpin * 0.65;
    this.coreMesh.rotation.x += dt * desiredSpin * 0.22;
    this.cageLines.rotation.y -= dt * desiredSpin * 0.45;
    this.cageLines.rotation.z += dt * desiredSpin * 0.2;

    const scalePulse =
      1.0 +
      Math.sin(elapsed * this.currentPulseRate * 2.2) * 0.03 +
      this.speakWave * 0.045 +
      this.createBurst * 0.15;
    this.coreMesh.scale.setScalar(scalePulse);
    this.cageLines.scale.setScalar(1.0 + this.createBurst * 0.22 + this.hoverBoost * 0.05);

    this.orbitalRings.forEach((ring, idx) => {
      const boost = 1 + this.currentEnergy * 1.8;
      ring.mesh.rotation.x += dt * ring.speedX * boost;
      ring.mesh.rotation.y += dt * ring.speedY * boost;
      ring.mesh.rotation.z += dt * ring.speedZ * boost;
      const expand = 1 + this.createBurst * 0.18 + this.hoverBoost * 0.04;
      ring.mesh.scale.setScalar(expand);
      ring.material.color.copy(idx % 2 === 0 ? primaryUniform : accentUniform);
      ring.material.opacity = 0.48 + this.currentEnergy * 0.35;
    });

    this.coreLight.intensity = 2.6 + this.currentEnergy * 1.8 + this.createBurst * 2.8;
  }

  public dispose(): void {
    this.coreMesh.geometry.dispose();
    this.coreMaterial.dispose();
    this.cageLines.geometry.dispose();
    this.cageMaterial.dispose();
    this.hitMesh.geometry.dispose();
    (this.hitMesh.material as THREE.Material).dispose();
    for (const ring of this.orbitalRings) {
      ring.mesh.geometry.dispose();
      ring.material.dispose();
    }
  }
}
