import * as THREE from 'three';

export interface BrickTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/** Deterministic PRNG so stone patterns stay consistent across runs */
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
 * using a Sobel gradient filter so brick bevels and stone edges catch real 3D light.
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
 * Generates a chunky, stylized low-poly storybook stone-brick albedo + normal + roughness set.
 */
export function createStoneBrickTextures(seed = 101): BrickTextureSet {
  const W = 512;
  const H = 512;
  const [albedoCanvas, ctx] = createCanvas(W, H);
  const [heightCanvas, hctx] = createCanvas(W, H);
  const [roughCanvas, rctx] = createCanvas(W, H);
  const rand = mulberry32(seed);

  // Deep recessed mortar background
  ctx.fillStyle = '#3a3f50';
  ctx.fillRect(0, 0, W, H);
  hctx.fillStyle = '#101010';
  hctx.fillRect(0, 0, W, H);
  rctx.fillStyle = '#f2f2f2'; // Mortar is completely matte
  rctx.fillRect(0, 0, W, H);

  const rows = 6;
  const rowH = H / rows;
  const mortar = 8;

  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const cols = 4;
    const offset = r % 2 === 0 ? 0 : W / (cols * 2);

    const weights: number[] = [];
    let sum = 0;
    for (let c = 0; c < cols; c++) {
      const w = 0.78 + rand() * 0.44;
      weights.push(w);
      sum += w;
    }

    let curX = -offset;
    for (let i = 0; i <= cols; i++) {
      const idx = i % cols;
      const bw = (weights[idx] / sum) * W;
      const drawBrick = (bx: number) => {
        const x0 = bx + mortar * 0.5;
        const y0 = y + mortar * 0.5;
        const w0 = bw - mortar;
        const h0 = rowH - mortar;
        if (w0 <= 4 || h0 <= 4) return;

        const shade = Math.round(196 + (rand() - 0.5) * 44);
        const rCh = Math.min(255, shade + Math.round((rand() - 0.5) * 14));
        const gCh = Math.min(255, shade + Math.round((rand() - 0.5) * 10));
        const bCh = Math.min(255, shade + Math.round((rand() - 0.35) * 16));

        // Albedo face with subtle hand-painted gradient
        ctx.fillStyle = `rgb(${rCh}, ${gCh}, ${bCh})`;
        ctx.fillRect(x0, y0, w0, h0);

        const grad = ctx.createLinearGradient(x0, y0, x0, y0 + h0);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.12)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
        ctx.fillStyle = grad;
        ctx.fillRect(x0, y0, w0, h0);

        // Multi-step beveled heightmap so Sobel produces crisp 3D brick edges
        const peak = Math.round(195 + (rand() - 0.5) * 40);
        const mid = Math.round(peak * 0.62);
        const low = Math.round(peak * 0.32);

        hctx.fillStyle = `rgb(${low}, ${low}, ${low})`;
        hctx.fillRect(x0, y0, w0, h0);
        hctx.fillStyle = `rgb(${mid}, ${mid}, ${mid})`;
        hctx.fillRect(x0 + 3, y0 + 3, Math.max(0, w0 - 6), Math.max(0, h0 - 6));
        hctx.fillStyle = `rgb(${peak}, ${peak}, ${peak})`;
        hctx.fillRect(x0 + 7, y0 + 7, Math.max(0, w0 - 14), Math.max(0, h0 - 14));

        // Roughness variation per stone (smoother beveled edges catch lantern sheen)
        const rough = Math.round(165 + (rand() - 0.5) * 40);
        rctx.fillStyle = `rgb(${rough}, ${rough}, ${rough})`;
        rctx.fillRect(x0 + 2, y0 + 2, Math.max(0, w0 - 4), Math.max(0, h0 - 4));
      };

      drawBrick(curX);
      if (curX < 0) drawBrick(curX + W);
      if (curX + bw > W) drawBrick(curX - W);
      curX += bw;
    }
  }

  return {
    map: configureRepeatTexture(albedoCanvas, true),
    normalMap: heightCanvasToNormalTexture(heightCanvas, 3.6),
    roughnessMap: configureRepeatTexture(roughCanvas, false),
  };
}

/**
 * Generates a stylized stone flagstone floor albedo + normal + roughness set.
 */
export function createFlagstoneTextures(seed = 202): BrickTextureSet {
  const W = 512;
  const H = 512;
  const [albedoCanvas, ctx] = createCanvas(W, H);
  const [heightCanvas, hctx] = createCanvas(W, H);
  const [roughCanvas, rctx] = createCanvas(W, H);
  const rand = mulberry32(seed);

  ctx.fillStyle = '#323747';
  ctx.fillRect(0, 0, W, H);
  hctx.fillStyle = '#181818';
  hctx.fillRect(0, 0, W, H);
  rctx.fillStyle = '#ebebeb';
  rctx.fillRect(0, 0, W, H);

  const grid = 4;
  const cell = W / grid;
  const gap = 7;

  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const x0 = c * cell + gap * 0.5;
      const y0 = r * cell + gap * 0.5;
      const w0 = cell - gap;
      const h0 = cell - gap;

      const v = Math.round(188 + (rand() - 0.5) * 32);
      ctx.fillStyle = `rgb(${v - 4}, ${v}, ${v + 12})`;
      ctx.fillRect(x0, y0, w0, h0);

      // Subtle bevel in heightmap
      const hv = Math.round(205 + (rand() - 0.5) * 24);
      hctx.fillStyle = `rgb(${Math.round(hv * 0.55)}, ${Math.round(hv * 0.55)}, ${Math.round(hv * 0.55)})`;
      hctx.fillRect(x0, y0, w0, h0);
      hctx.fillStyle = `rgb(${hv}, ${hv}, ${hv})`;
      hctx.fillRect(x0 + 5, y0 + 5, w0 - 10, h0 - 10);

      // Slightly polished stone slab roughness (catches subtle golden floor reflection)
      const rv = Math.round(150 + (rand() - 0.5) * 36);
      rctx.fillStyle = `rgb(${rv}, ${rv}, ${rv})`;
      rctx.fillRect(x0 + 2, y0 + 2, w0 - 4, h0 - 4);

      if (rand() > 0.65) {
        ctx.strokeStyle = 'rgba(24, 28, 40, 0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x0 + 18 + rand() * 30, y0 + 10);
        ctx.lineTo(x0 + w0 * 0.5 + (rand() - 0.5) * 20, y0 + h0 * 0.5);
        ctx.lineTo(x0 + w0 - 20, y0 + h0 - 15 - rand() * 25);
        ctx.stroke();
      }
    }
  }

  return {
    map: configureRepeatTexture(albedoCanvas, true),
    normalMap: heightCanvasToNormalTexture(heightCanvas, 2.4),
    roughnessMap: configureRepeatTexture(roughCanvas, false),
  };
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
