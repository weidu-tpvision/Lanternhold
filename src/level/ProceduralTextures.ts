import * as THREE from 'three';

export interface BrickTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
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
 * Generates a chunky, stylized low-poly storybook stone-brick albedo + bump texture pair.
 * Designed to be tinted by MeshStandardMaterial.color so one base texture serves every wing cleanly.
 */
export function createStoneBrickTextures(seed = 101): BrickTextureSet {
  const W = 512;
  const H = 512;
  const [albedoCanvas, ctx] = createCanvas(W, H);
  const [bumpCanvas, bctx] = createCanvas(W, H);
  const rand = mulberry32(seed);

  // Deep recessed mortar background
  ctx.fillStyle = '#484d5e';
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = '#181818';
  bctx.fillRect(0, 0, W, H);

  const rows = 6;
  const rowH = H / rows;
  const mortar = 7;

  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const cols = r % 2 === 0 ? 4 : 4;
    const offset = r % 2 === 0 ? 0 : W / (cols * 2);

    // Variable brick widths per row that sum cleanly to W
    const weights: number[] = [];
    let sum = 0;
    for (let c = 0; c < cols; c++) {
      const w = 0.78 + rand() * 0.44;
      weights.push(w);
      sum += w;
    }

    let curX = -offset;
    // Draw one extra wrapped brick on the right to ensure seamless horizontal tiling
    for (let i = 0; i <= cols; i++) {
      const idx = i % cols;
      const bw = (weights[idx] / sum) * W;
      const drawBrick = (bx: number) => {
        const x0 = bx + mortar * 0.5;
        const y0 = y + mortar * 0.5;
        const w0 = bw - mortar;
        const h0 = rowH - mortar;
        if (w0 <= 4 || h0 <= 4) return;

        // Subtle per-stone shade & slight warm/cool shift (keeps near-white so material color tints richly)
        const shade = Math.round(196 + (rand() - 0.5) * 42);
        const rCh = Math.min(255, shade + Math.round((rand() - 0.5) * 12));
        const gCh = Math.min(255, shade + Math.round((rand() - 0.5) * 10));
        const bCh = Math.min(255, shade + Math.round((rand() - 0.35) * 14));

        // Base stone face
        ctx.fillStyle = `rgb(${rCh}, ${gCh}, ${bCh})`;
        ctx.fillRect(x0, y0, w0, h0);

        // Top-left bevel highlight (storybook chunky stone edge)
        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.fillRect(x0, y0, w0, 5);
        ctx.fillRect(x0, y0, 5, h0);

        // Bottom-right bevel shadow
        ctx.fillStyle = 'rgba(18, 22, 34, 0.26)';
        ctx.fillRect(x0, y0 + h0 - 6, w0, 6);
        ctx.fillRect(x0 + w0 - 6, y0, 6, h0);

        // Subtle inner facet gradient for hand-painted feel
        const grad = ctx.createLinearGradient(x0, y0, x0, y0 + h0);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
        ctx.fillStyle = grad;
        ctx.fillRect(x0 + 5, y0 + 5, Math.max(0, w0 - 10), Math.max(0, h0 - 11));

        // Bump map: raised stone block with beveled edges
        const bumpVal = Math.round(185 + (rand() - 0.5) * 40);
        bctx.fillStyle = `rgb(${bumpVal}, ${bumpVal}, ${bumpVal})`;
        bctx.fillRect(x0 + 3, y0 + 3, Math.max(0, w0 - 6), Math.max(0, h0 - 6));

        bctx.strokeStyle = 'rgb(125, 125, 125)';
        bctx.lineWidth = 4;
        bctx.strokeRect(x0 + 1, y0 + 1, Math.max(0, w0 - 2), Math.max(0, h0 - 2));
      };

      drawBrick(curX);
      if (curX < 0) drawBrick(curX + W);
      if (curX + bw > W) drawBrick(curX - W);
      curX += bw;
    }
  }

  return {
    map: configureRepeatTexture(albedoCanvas, true),
    bumpMap: configureRepeatTexture(bumpCanvas, false),
  };
}

/**
 * Generates a stylized stone flagstone floor texture + bump map.
 */
export function createFlagstoneTextures(seed = 202): BrickTextureSet {
  const W = 512;
  const H = 512;
  const [albedoCanvas, ctx] = createCanvas(W, H);
  const [bumpCanvas, bctx] = createCanvas(W, H);
  const rand = mulberry32(seed);

  ctx.fillStyle = '#3c4252';
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = '#222222';
  bctx.fillRect(0, 0, W, H);

  const grid = 4;
  const cell = W / grid;
  const gap = 6;

  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const x0 = c * cell + gap * 0.5;
      const y0 = r * cell + gap * 0.5;
      const w0 = cell - gap;
      const h0 = cell - gap;

      const v = Math.round(190 + (rand() - 0.5) * 32);
      ctx.fillStyle = `rgb(${v - 4}, ${v}, ${v + 10})`;
      ctx.fillRect(x0, y0, w0, h0);

      // Subtle bevel
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.fillRect(x0, y0, w0, 4);
      ctx.fillRect(x0, y0, 4, h0);
      ctx.fillStyle = 'rgba(15, 18, 28, 0.2)';
      ctx.fillRect(x0, y0 + h0 - 4, w0, 4);
      ctx.fillRect(x0 + w0 - 4, y0, 4, h0);

      // Occasional subtle stylized crack
      if (rand() > 0.65) {
        ctx.strokeStyle = 'rgba(30, 35, 48, 0.32)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x0 + 18 + rand() * 30, y0 + 10);
        ctx.lineTo(x0 + w0 * 0.5 + (rand() - 0.5) * 20, y0 + h0 * 0.5);
        ctx.lineTo(x0 + w0 - 20, y0 + h0 - 15 - rand() * 25);
        ctx.stroke();
      }

      const bv = Math.round(195 + (rand() - 0.5) * 24);
      bctx.fillStyle = `rgb(${bv}, ${bv}, ${bv})`;
      bctx.fillRect(x0 + 2, y0 + 2, w0 - 4, h0 - 4);
    }
  }

  return {
    map: configureRepeatTexture(albedoCanvas, true),
    bumpMap: configureRepeatTexture(bumpCanvas, false),
  };
}

/**
 * Generates warm storybook timber grain for ceiling rafters and diagonal braces.
 */
export function createWoodTextures(seed = 303): BrickTextureSet {
  const W = 256;
  const H = 256;
  const [albedoCanvas, ctx] = createCanvas(W, H);
  const [bumpCanvas, bctx] = createCanvas(W, H);
  const rand = mulberry32(seed);

  ctx.fillStyle = '#9c6638';
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, W, H);

  for (let i = 0; i < 42; i++) {
    const y = rand() * H;
    const h = 2 + rand() * 7;
    const dark = rand() > 0.45;
    ctx.fillStyle = dark ? 'rgba(56, 30, 14, 0.22)' : 'rgba(224, 166, 102, 0.16)';
    ctx.fillRect(0, y, W, h);

    bctx.fillStyle = dark ? 'rgba(40, 40, 40, 0.35)' : 'rgba(215, 215, 215, 0.25)';
    bctx.fillRect(0, y, W, h);
  }

  return {
    map: configureRepeatTexture(albedoCanvas, true),
    bumpMap: configureRepeatTexture(bumpCanvas, false),
  };
}

/**
 * Generates vertical plank / reinforced fortress gate texture for doors.
 */
export function createDoorTextures(): BrickTextureSet {
  const W = 256;
  const H = 256;
  const [albedoCanvas, ctx] = createCanvas(W, H);
  const [bumpCanvas, bctx] = createCanvas(W, H);

  ctx.fillStyle = '#c8ccd8';
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = '#b0b0b0';
  bctx.fillRect(0, 0, W, H);

  const planks = 6;
  const pw = W / planks;
  for (let i = 0; i < planks; i++) {
    const x = i * pw;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, 0, pw, H);

    // Plank seam
    ctx.fillStyle = 'rgba(15, 18, 28, 0.45)';
    ctx.fillRect(x, 0, 4, H);
    bctx.fillStyle = '#202020';
    bctx.fillRect(x, 0, 4, H);
  }

  // Horizontal iron reinforcement bands
  for (const y of [44, 196]) {
    ctx.fillStyle = 'rgba(25, 28, 42, 0.35)';
    ctx.fillRect(0, y, W, 18);
    bctx.fillStyle = '#f0f0f0';
    bctx.fillRect(0, y, W, 18);
  }

  return {
    map: configureRepeatTexture(albedoCanvas, true),
    bumpMap: configureRepeatTexture(bumpCanvas, false),
  };
}
