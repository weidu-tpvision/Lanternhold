import * as THREE from 'three';

export interface BrickTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/** Deterministic PRNG so procedural patterns stay consistent across runs */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureRepeatTexture(canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a grayscale heightmap canvas into a seamless tangent-space RGB Normal Map
 * using a Sobel gradient filter so surface edges catch real 3D light.
 */
function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength = 3.2,
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const [outCanvas, outCtx] = createCanvas(w, h);
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return configureRepeatTexture(outCanvas, false);
}

/**
 * Generates warm storybook timber grain albedo + normal + roughness set.
 */
export function createWoodTextures(seed = 303): BrickTextureSet {
  const W = 256;
  const H = 256;
  const [albedoCanvas, ctx] = createCanvas(W, H);
  const [heightCanvas, hctx] = createCanvas(W, H);
  const [roughCanvas, rctx] = createCanvas(W, H);
  const rand = mulberry32(seed);

  ctx.fillStyle = '#9c6638';
  ctx.fillRect(0, 0, W, H);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, W, H);
  rctx.fillStyle = '#c8c8c8';
  rctx.fillRect(0, 0, W, H);

  for (let i = 0; i < 42; i++) {
    const y = rand() * H;
    const h = 2 + rand() * 7;
    const dark = rand() > 0.45;
    ctx.fillStyle = dark ? 'rgba(56, 30, 14, 0.24)' : 'rgba(224, 166, 102, 0.16)';
    ctx.fillRect(0, y, W, h);

    hctx.fillStyle = dark ? 'rgba(40, 40, 40, 0.4)' : 'rgba(215, 215, 215, 0.3)';
    hctx.fillRect(0, y, W, h);
  }

  return {
    map: configureRepeatTexture(albedoCanvas, true),
    normalMap: heightCanvasToNormalTexture(heightCanvas, 1.8),
    roughnessMap: configureRepeatTexture(roughCanvas, false),
  };
}

/**
 * Generates vertical plank / reinforced fortress gate albedo + normal + roughness set.
 */
export function createDoorTextures(): BrickTextureSet {
  const W = 256;
  const H = 256;
  const [albedoCanvas, ctx] = createCanvas(W, H);
  const [heightCanvas, hctx] = createCanvas(W, H);
  const [roughCanvas, rctx] = createCanvas(W, H);

  ctx.fillStyle = '#c8ccd8';
  ctx.fillRect(0, 0, W, H);
  hctx.fillStyle = '#b0b0b0';
  hctx.fillRect(0, 0, W, H);
  rctx.fillStyle = '#b4b4b4';
  rctx.fillRect(0, 0, W, H);

  const planks = 6;
  const pw = W / planks;
  for (let i = 0; i < planks; i++) {
    const x = i * pw;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.09)';
    ctx.fillRect(x, 0, pw, H);

    ctx.fillStyle = 'rgba(15, 18, 28, 0.5)';
    ctx.fillRect(x, 0, 4, H);
    hctx.fillStyle = '#181818';
    hctx.fillRect(x, 0, 5, H);
  }

  for (const y of [44, 196]) {
    ctx.fillStyle = 'rgba(25, 28, 42, 0.35)';
    ctx.fillRect(0, y, W, 18);
    hctx.fillStyle = '#f5f5f5';
    hctx.fillRect(0, y, W, 18);
    rctx.fillStyle = '#707070'; // Metallic iron bands slightly shinier
    rctx.fillRect(0, y, W, 18);
  }

  return {
    map: configureRepeatTexture(albedoCanvas, true),
    normalMap: heightCanvasToNormalTexture(heightCanvas, 2.8),
    roughnessMap: configureRepeatTexture(roughCanvas, false),
  };
}

/**
 * Soft radial contact shadow texture for grounding pillars, enemies, and pedestals.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = createCanvas(size, size);
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.08,
    size * 0.5,
    size * 0.5,
    size * 0.5,
  );
  grad.addColorStop(0, 'rgba(6, 8, 16, 0.68)');
  grad.addColorStop(0.55, 'rgba(6, 8, 16, 0.32)');
  grad.addColorStop(1, 'rgba(6, 8, 16, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Linear ambient-occlusion fade texture for darkening wall-floor and wall-ceiling seams.
 */
export function createEdgeAOTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(16, 128);
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(5, 7, 15, 0.58)');
  grad.addColorStop(0.45, 'rgba(5, 7, 15, 0.22)');
  grad.addColorStop(1, 'rgba(5, 7, 15, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}
