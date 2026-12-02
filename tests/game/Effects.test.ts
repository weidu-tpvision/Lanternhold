import { Mesh, Scene, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { EffectsManager } from '../../src/vfx/Effects';

describe('Projectile effects', () => {
  it('shares orb assets across spawns and releases them on game teardown', () => {
    const scene = new Scene();
    const effects = new EffectsManager(scene);
    const first = effects.spawnOrb(0, 1, 0, 0, 1);
    const second = effects.spawnOrb(1, 1, 0, 0, 1);
    const onGeometryDispose = vi.fn();
    const onMaterialDispose = vi.fn();
    first.mesh.geometry.addEventListener('dispose', onGeometryDispose);
    first.mesh.material.addEventListener('dispose', onMaterialDispose);

    expect(second.mesh.geometry).toBe(first.mesh.geometry);
    expect(second.mesh.material).toBe(first.mesh.material);
    first.remove();
    expect(scene.children).toEqual([second.mesh]);
    expect(onGeometryDispose).not.toHaveBeenCalled();
    expect(onMaterialDispose).not.toHaveBeenCalled();

    second.remove();
    effects.dispose();
    expect(scene.children).toHaveLength(0);
    expect(onGeometryDispose).toHaveBeenCalledOnce();
    expect(onMaterialDispose).toHaveBeenCalledOnce();
  });

  it('pools bolt tracer and spark meshes across shots and disposes them on teardown', () => {
    const scene = new Scene();
    const effects = new EffectsManager(scene);

    effects.spawnBoltTracer(new Vector3(0, 1, 0), new Vector3(0, 1, -5));
    effects.spawnImpactSparks(new Vector3(0, 1, -5), 0xffcc33, 4);
    const firstBatch = [...scene.children] as Mesh[];
    expect(firstBatch.length).toBeGreaterThan(0);

    const onMatDispose = vi.fn();
    for (const mesh of firstBatch) {
      (mesh.material as { addEventListener: (type: string, fn: () => void) => void }).addEventListener(
        'dispose',
        onMatDispose,
      );
    }

    // Expire all effects so they return to the pool without disposing materials
    effects.step(1.0);
    expect(scene.children).toHaveLength(0);
    expect(onMatDispose).not.toHaveBeenCalled();

    // Spawn again — pooled meshes should be reused
    effects.spawnBoltTracer(new Vector3(0, 1, 0), new Vector3(0, 1, -5));
    effects.spawnImpactSparks(new Vector3(0, 1, -5), 0x79f5ff, 4);
    const secondBatch = [...scene.children] as Mesh[];
    expect(secondBatch).toHaveLength(firstBatch.length);
    for (const mesh of secondBatch) {
      expect(firstBatch).toContain(mesh);
    }

    effects.dispose();
    expect(scene.children).toHaveLength(0);
    expect(onMatDispose).toHaveBeenCalledTimes(firstBatch.length);
  });
});
