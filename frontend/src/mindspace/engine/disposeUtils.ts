import * as THREE from 'three';

export const BLOOM_LAYER = 1;

function disposeMaterialResources(material: THREE.Material): void {
  const matRecord = material as unknown as Record<string, unknown>;
  for (const key of Object.keys(matRecord)) {
    const val = matRecord[key];
    if (val && typeof val === 'object' && 'isTexture' in val && (val as THREE.Texture).isTexture) {
      (val as THREE.Texture).dispose();
    }
  }
  material.dispose();
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const renderable = obj as THREE.Object3D & {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
    };

    if (renderable.geometry && typeof renderable.geometry.dispose === 'function') {
      renderable.geometry.dispose();
    }

    if (renderable.material) {
      if (Array.isArray(renderable.material)) {
        for (const m of renderable.material) {
          disposeMaterialResources(m);
        }
      } else {
        disposeMaterialResources(renderable.material);
      }
    }
  });
}

export function enableBloomLayerRecursive(root: THREE.Object3D): void {
  root.layers.enable(BLOOM_LAYER);
  root.traverse((child) => {
    child.layers.enable(BLOOM_LAYER);
  });
}
