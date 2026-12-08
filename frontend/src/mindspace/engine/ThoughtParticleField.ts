import * as THREE from 'three';
import type { AtmosphereState, AvatarState } from '../types/world';
import { PARTICLE_FRAGMENT_SHADER, PARTICLE_VERTEX_SHADER } from './shaders/particleShaders';

export class ThoughtParticleField {
  public readonly points: THREE.Points;
  public readonly particleCount: number;

  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;

  private readonly targetPrimary = new THREE.Color('#38bdf8');
  private readonly targetSecondary = new THREE.Color('#6366f1');
  private readonly targetAccent = new THREE.Color('#22d3ee');

  private targetFlowSpeed = 0.9;
  private targetTurbulence = 0.55;
  private targetThinkingFactor = 0.0;
  private creationPulse = 0.0;

  constructor(scene: THREE.Scene, count = 16000) {
    this.particleCount = count;
    this.geometry = new THREE.BufferGeometry();

    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    const radii = new Float32Array(count);
    const speedScales = new Float32Array(count);
    const sizes = new Float32Array(count);

    // Deterministic seeded PRNG (Mulberry32) so particle distribution is reproducible
    let rngState = 0x51a9d3f7;
    const nextRand = () => {
      rngState |= 0;
      rngState = (rngState + 0x6d2b79f5) | 0;
      let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    for (let i = 0; i < count; i++) {
      const angle = nextRand() * Math.PI * 2;
      const radius = 3.2 + Math.pow(nextRand(), 0.72) * 31.0;
      const heightNorm = (nextRand() - 0.32) * 2.0; // spreads slightly above and below core
      const phase = nextRand();

      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = 2.6 + heightNorm * 5.2;
      positions[i * 3 + 2] = Math.sin(angle) * radius;

      seeds[i * 3] = angle;
      seeds[i * 3 + 1] = heightNorm;
      seeds[i * 3 + 2] = phase;

      radii[i] = radius;
      speedScales[i] = 0.45 + nextRand() * 1.1;
      sizes[i] = 0.9 + Math.pow(nextRand(), 2.0) * 2.5;
    }

    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    this.geometry.setAttribute('aRadius', new THREE.BufferAttribute(radii, 1));
    this.geometry.setAttribute('aSpeedScale', new THREE.BufferAttribute(speedScales, 1));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uFlowSpeed: { value: this.targetFlowSpeed },
        uTurbulence: { value: this.targetTurbulence },
        uThinkingFactor: { value: 0 },
        uCreationPulse: { value: 0 },
        uPrimaryColor: { value: this.targetPrimary.clone() },
        uSecondaryColor: { value: this.targetSecondary.clone() },
        uAccentColor: { value: this.targetAccent.clone() },
      },
      vertexShader: PARTICLE_VERTEX_SHADER,
      fragmentShader: PARTICLE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.name = 'ThoughtParticleField';
    scene.add(this.points);
  }

  public setPixelRatio(pixelRatio: number): void {
    this.material.uniforms.uPixelRatio.value = pixelRatio;
  }

  public applyAtmosphere(atmosphere: AtmosphereState): void {
    this.targetPrimary.set(atmosphere.primaryColor);
    this.targetSecondary.set(atmosphere.secondaryColor);
    this.targetAccent.set(atmosphere.accentColor);
    this.targetFlowSpeed = atmosphere.particleSpeed;
    this.targetTurbulence = atmosphere.particleTurbulence;
  }

  public setState(state: AvatarState): void {
    this.targetThinkingFactor = state === 'thinking' ? 1.0 : state === 'speaking' ? 0.35 : 0.0;
    if (state === 'creating') {
      this.triggerCreationPulse();
    }
  }

  public triggerCreationPulse(): void {
    this.creationPulse = 0.01;
  }

  public update(elapsed: number, dt: number): void {
    const damp = 1 - Math.exp(-3.8 * dt);

    const pCol = this.material.uniforms.uPrimaryColor.value as THREE.Color;
    const sCol = this.material.uniforms.uSecondaryColor.value as THREE.Color;
    const aCol = this.material.uniforms.uAccentColor.value as THREE.Color;
    pCol.lerp(this.targetPrimary, damp);
    sCol.lerp(this.targetSecondary, damp);
    aCol.lerp(this.targetAccent, damp);

    this.material.uniforms.uTime.value = elapsed;
    this.material.uniforms.uFlowSpeed.value +=
      (this.targetFlowSpeed - this.material.uniforms.uFlowSpeed.value) * damp;
    this.material.uniforms.uTurbulence.value +=
      (this.targetTurbulence - this.material.uniforms.uTurbulence.value) * damp;
    this.material.uniforms.uThinkingFactor.value +=
      (this.targetThinkingFactor - this.material.uniforms.uThinkingFactor.value) * damp;

    if (this.creationPulse > 0) {
      this.creationPulse += dt * 0.72;
      if (this.creationPulse >= 1.0) {
        this.creationPulse = 0;
      }
    }
    this.material.uniforms.uCreationPulse.value = this.creationPulse;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
