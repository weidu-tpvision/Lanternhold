import { Group, Mesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { makeBoxFromCenter } from '../physics/collision';

export const CISTERN_ARCH_POSITION = { x: -5.85, z: 17.1 };
const CISTERN_ARCH_TIMEOUT_MS = 3000;

export async function loadCisternArch(): Promise<Group | undefined> {
  const url = new URL('../../assets/cistern-arch.glb', import.meta.url);
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(CISTERN_ARCH_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Cistern arch request failed with HTTP ${response.status}`);
    const data = await response.arrayBuffer();
    return (await new GLTFLoader().parseAsync(data, new URL('.', url).href)).scene;
  } catch (error) {
    console.warn('Could not load the Cistern arch.', error);
    return undefined;
  }
}

export function createCisternArch(template: Group): Group {
  const arch = template.clone();
  arch.name = 'Cistern stone arch';
  arch.position.set(CISTERN_ARCH_POSITION.x, 0, CISTERN_ARCH_POSITION.z);
  arch.traverse((object) => {
    if (!(object instanceof Mesh)) return;

    // Run cleanup disposes each level, so instances own their render resources.
    object.geometry = object.geometry.clone();
    object.material = Array.isArray(object.material)
      ? object.material.map((material) => material.clone())
      : object.material.clone();
    object.castShadow = true;
    object.receiveShadow = true;
  });
  return arch;
}

export function createCisternArchColliders() {
  const { x, z } = CISTERN_ARCH_POSITION;
  // Match the footprint of the two Blender plinths and leave the opening clear.
  return [
    makeBoxFromCenter(x - 1.49, z, 0.64, 0.86, 'cistern-arch-west', 1.83),
    makeBoxFromCenter(x + 1.49, z, 0.64, 0.86, 'cistern-arch-east', 1.83),
  ];
}
