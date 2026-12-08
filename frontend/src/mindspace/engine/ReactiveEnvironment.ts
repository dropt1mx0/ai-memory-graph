import * as THREE from 'three';
import type { AtmosphereState } from '../types/world';
import {
  FLOOR_GRID_FRAGMENT_SHADER,
  FLOOR_GRID_VERTEX_SHADER,
  SKYDOME_FRAGMENT_SHADER,
  SKYDOME_VERTEX_SHADER,
} from './shaders/environmentShaders';

export class ReactiveEnvironment {
  public readonly skyDome: THREE.Mesh;
  public readonly floorMesh: THREE.Mesh;

  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly floorMaterial: THREE.ShaderMaterial;

  private readonly targetPrimary = new THREE.Color('#38bdf8');
  private readonly targetSecondary = new THREE.Color('#6366f1');
  private readonly targetAccent = new THREE.Color('#22d3ee');
  private rippleAge = 99.0;

  constructor(scene: THREE.Scene) {
    const skyGeo = new THREE.SphereGeometry(95, 32, 24);
    this.skyMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPrimaryColor: { value: this.targetPrimary.clone() },
        uSecondaryColor: { value: this.targetSecondary.clone() },
      },
      vertexShader: SKYDOME_VERTEX_SHADER,
      fragmentShader: SKYDOME_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.skyDome = new THREE.Mesh(skyGeo, this.skyMaterial);
    this.skyDome.name = 'ConsciousnessSkyDome';
    scene.add(this.skyDome);

    const floorGeo = new THREE.CircleGeometry(46, 64);
    floorGeo.rotateX(-Math.PI / 2);
    this.floorMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uRippleAge: { value: 99.0 },
        uPrimaryColor: { value: this.targetPrimary.clone() },
        uAccentColor: { value: this.targetAccent.clone() },
      },
      vertexShader: FLOOR_GRID_VERTEX_SHADER,
      fragmentShader: FLOOR_GRID_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
    });
    this.floorMesh = new THREE.Mesh(floorGeo, this.floorMaterial);
    this.floorMesh.position.y = 0;
    this.floorMesh.name = 'ResonanceFloor';
    scene.add(this.floorMesh);
  }

  public applyAtmosphere(atmosphere: AtmosphereState): void {
    this.targetPrimary.set(atmosphere.primaryColor);
    this.targetSecondary.set(atmosphere.secondaryColor);
    this.targetAccent.set(atmosphere.accentColor);
    this.triggerRipple();
  }

  public triggerRipple(): void {
    this.rippleAge = 0.0;
  }

  public update(elapsed: number, dt: number): void {
    const damp = 1 - Math.exp(-3.5 * dt);

    (this.skyMaterial.uniforms.uPrimaryColor.value as THREE.Color).lerp(
      this.targetPrimary,
      damp,
    );
    (this.skyMaterial.uniforms.uSecondaryColor.value as THREE.Color).lerp(
      this.targetSecondary,
      damp,
    );
    (this.floorMaterial.uniforms.uPrimaryColor.value as THREE.Color).lerp(
      this.targetPrimary,
      damp,
    );
    (this.floorMaterial.uniforms.uAccentColor.value as THREE.Color).lerp(
      this.targetAccent,
      damp,
    );

    this.skyMaterial.uniforms.uTime.value = elapsed;
    this.floorMaterial.uniforms.uTime.value = elapsed;

    this.rippleAge = Math.min(99.0, this.rippleAge + dt);
    this.floorMaterial.uniforms.uRippleAge.value = this.rippleAge;
  }

  public dispose(): void {
    this.skyDome.geometry.dispose();
    this.skyMaterial.dispose();
    this.floorMesh.geometry.dispose();
    this.floorMaterial.dispose();
  }
}
