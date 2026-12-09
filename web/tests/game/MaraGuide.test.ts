import { MeshBasicMaterial, MeshStandardMaterial, PointLight } from 'three';
import { describe, expect, it } from 'vitest';
import { MaraCellAndGuide, type ServiceLantern } from '../../src/entities/Interactables';

describe('Mara’s escape route', () => {
  it('reveals faint arrows on rescue and brightens the lanterns in route order', () => {
    const route = [
      { x: 2, z: 0 },
      { x: 4, z: 0 },
      { x: 6, z: 0 },
    ];
    const lanterns: ServiceLantern[] = route.map((_, routeIndex) => ({
      routeIndex,
      light: new PointLight(0xffc270, 0),
      bulbMat: new MeshStandardMaterial(),
      arrowMat: new MeshBasicMaterial({ opacity: 0 }),
      glow: 0,
    }));
    const mara = new MaraCellAndGuide(0, 0, route, lanterns);
    const [first, second, third] = lanterns;
    mara.step(0.1);
    expect(first.arrowMat.opacity).toBe(0);

    mara.setFreed();
    expect(third.arrowMat.opacity).toBeGreaterThan(0);
    for (let frame = 0; frame < 5; frame++) mara.step(0.05);
    expect(first.light?.intensity).toBeGreaterThan(0);
    expect(first.arrowMat.opacity).toBeGreaterThan(second.arrowMat.opacity);
    expect(second.glow).toBe(0);
    expect(third.glow).toBe(0);

    for (let frame = 0; frame < 8; frame++) mara.step(0.05);
    expect(first.glow).toBe(1);
    expect(second.light?.intensity).toBeGreaterThan(0);
    expect(second.arrowMat.opacity).toBeGreaterThan(third.arrowMat.opacity);
    expect(third.glow).toBe(0);

    for (let frame = 0; frame < 25; frame++) mara.step(0.05);
    expect(lanterns.map((lantern) => lantern.glow)).toEqual([1, 1, 1]);
  });
});
