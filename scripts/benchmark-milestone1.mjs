import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const OUT_DIR = path.join(ROOT_DIR, 'benchmark-results', 'milestone1');
const VIEWPORT = { width: 1920, height: 1080 };
const MODES = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ['baseline', 'msaa', 'gtao'];
const BASE_CDP_PORT = Number(process.env.CDP_PORT || 9340);

const BROWSER_CANDIDATES = [
  process.env.BROWSER_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

function findBrowser() {
  for (const candidate of BROWSER_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(
    'Could not find Chrome or Edge. Set the BROWSER_PATH environment variable to your browser executable.',
  );
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.map': 'application/json',
};

function startServer() {
  const root = fs.realpathSync(DIST_DIR);
  const isInsideRoot = (file) => {
    const relative = path.relative(root, file);
    return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  };
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      try {
        const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
        const relative = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
        const candidate = path.resolve(root, relative);
        if (isInsideRoot(candidate)) {
          const file = await fs.promises.realpath(candidate);
          if (isInsideRoot(file) && (await fs.promises.stat(file)).isFile()) {
            const ext = path.extname(file);
            res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
            fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
            return;
          }
        }
      } catch {
        // Fall through to 404
      }
      res.writeHead(404);
      res.end('Not found');
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function waitForCdp(port, pageUrl, timeoutMs = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.url === pageUrl && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {
      // Retry until browser CDP is ready
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for browser CDP on ${pageUrl}`);
}

function createCdpClient(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();

    ws.addEventListener('open', () => {
      const send = (method, params = {}) =>
        new Promise((res, rej) => {
          const id = nextId++;
          pending.set(id, { res, rej });
          ws.send(JSON.stringify({ id, method, params }));
        });
      resolve({ ws, send });
    });

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });

    ws.addEventListener('error', (err) => reject(err));
  });
}

async function runInBrowserSession(browserPath, cdpPort, pageUrl, fn) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanternhold-m1-'));
  const launchArgs = [
    '--headless=new',
    '--no-sandbox',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--no-first-run',
  ];
  if (process.platform === 'win32') {
    launchArgs.push('--use-gl=angle', '--use-angle=d3d11');
  }
  launchArgs.push(pageUrl);

  const browser = spawn(browserPath, launchArgs, { stdio: 'ignore' });
  try {
    const wsUrl = await waitForCdp(cdpPort, pageUrl);
    const { ws, send } = await createCdpClient(wsUrl);
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: VIEWPORT.width,
      height: VIEWPORT.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const result = await fn(send);
    ws.close();
    return result;
  } finally {
    browser.kill();
    await new Promise((r) => setTimeout(r, 250));
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // Ignore transient Windows file lock
    }
  }
}

async function evaluateWithRetry(send, expression, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    try {
      const res = await send('Runtime.evaluate', {
        awaitPromise: true,
        returnByValue: true,
        expression,
      });
      if (res.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
      }
      return res.result?.value;
    } catch (error) {
      if (!error.message.includes('Execution context was destroyed') || Date.now() >= deadline) {
        throw error;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}

// Deterministic Hub combat frame matching scripts/capture-screenshot.mjs for pixel-aligned A/B shots
async function prepareHubCombatFrame() {
  const deadline = performance.now() + 5000;
  while (!document.querySelector('#btn-start')) {
    if (performance.now() >= deadline) throw new Error('Lanternhold did not reach the title screen');
    await new Promise((r) => setTimeout(r, 50));
  }

  const viewport = document.querySelector('#game-canvas');
  let locked = false;
  viewport.requestPointerLock = () => {
    locked = true;
    document.dispatchEvent(new Event('pointerlockchange'));
    return Promise.resolve();
  };
  Object.defineProperty(document, 'pointerLockElement', { get: () => (locked ? viewport : null) });

  let nextFrame;
  let timestamp = performance.now();
  window.requestAnimationFrame = (callback) => {
    nextFrame = callback;
    return 1;
  };
  while (!nextFrame) {
    if (performance.now() >= deadline) throw new Error('The game did not start rendering');
    await new Promise((r) => setTimeout(r, 20));
  }
  timestamp = performance.now();

  const advance = (frames, stepMs = 1000 / 15) => {
    for (let i = 0; i < frames; i++) {
      timestamp += stepMs;
      nextFrame(timestamp);
    }
  };
  const key = (code, down) =>
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
  const walk = (code, frames) => {
    key(code, true);
    advance(frames);
    key(code, false);
    advance(2);
  };

  document.querySelector('#btn-start').click();
  walk('KeyW', 29);
  walk('KeyD', 13);

  const map = document.querySelector('.minimap-wrap canvas');
  const ctx = map.getContext('2d');
  const readMarkers = () => {
    const { width, height } = map;
    const { data } = ctx.getImageData(0, 0, width, height);
    let px = 0, pz = 0, ex = 0, ez = 0, playerPixels = 0, enemyPixels = 0;
    for (let i = 0; i < data.length; i += 4) {
      const x = (i / 4) % width;
      const z = Math.floor(i / 4 / width);
      const inHub = Math.abs((x - 8) * 41 / (width - 16) - 23.5) < 8 &&
        Math.abs((z - 8) * 55 / (height - 16) - 27.5) < 8;
      if (data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255 && data[i + 3] === 255) {
        px += x; pz += z; playerPixels++;
      } else if (inHub && data[i] === 255 && data[i + 1] === 107 && data[i + 2] === 107 && data[i + 3] === 255) {
        ex += x; ez += z; enemyPixels++;
      }
    }
    if (!enemyPixels || !playerPixels) throw new Error('Could not locate Hub combatants');
    return {
      dx: (ex / enemyPixels - px / playerPixels) * 41 / (width - 16),
      dz: (ez / enemyPixels - pz / playerPixels) * 55 / (height - 16),
    };
  };

  let target = readMarkers();
  for (let frame = 0; frame < 30; frame++) {
    if (Math.hypot(target.dx, target.dz) <= 2.2) break;
    advance(1);
    target = readMarkers();
  }
  walk('KeyD', 5);
  target = readMarkers();

  const sensitivity = 0.0022;
  const yawChange = Math.atan2(-target.dx, -target.dz) + Math.PI / 2;
  const wrappedYaw = Math.atan2(Math.sin(yawChange), Math.cos(yawChange));
  const lookX = -wrappedYaw / sensitivity;
  const lookY = Math.atan2(0.52, Math.hypot(target.dx, target.dz)) / sensitivity;
  const events = Math.ceil(Math.max(Math.abs(lookX), Math.abs(lookY)) / 180);
  for (let i = 0; i < events; i++) {
    document.dispatchEvent(new MouseEvent('mousemove', {
      movementX: lookX / events,
      movementY: lookY / events,
    }));
  }

  key('Space', true);
  advance(1, 1000 / 30);
  key('Space', false);
  return window.__lanternholdBench?.getReport?.() ?? null;
}

// Real requestAnimationFrame benchmark in the Vault combat arena (repeatable route)
async function runVaultCombatBenchmark() {
  const deadline = performance.now() + 5000;
  while (!window.__lanternholdBench) {
    if (performance.now() >= deadline) throw new Error('__lanternholdBench handle not available');
    await new Promise((r) => setTimeout(r, 50));
  }

  window.__lanternholdBench.enterVaultBenchmark();
  window.__lanternholdBench.resetFrameTime();

  const key = (code, down) =>
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Repeatable 3.6s Vault combat route running on the real browser rAF loop
  key('KeyW', true);
  await sleep(650);
  key('KeyW', false);

  key('KeyA', true);
  key('Space', true);
  await sleep(800);
  key('KeyA', false);
  key('Space', false);

  key('KeyD', true);
  key('Space', true);
  await sleep(1100);
  key('KeyD', false);
  key('Space', false);

  key('KeyA', true);
  await sleep(800);
  key('KeyA', false);
  await sleep(250);

  return window.__lanternholdBench.getReport();
}

if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  console.error('Missing dist/index.html. Run "npm run build" first.');
  process.exit(1);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const browserPath = findBrowser();
const { server, port } = await startServer();

const results = [];
let portOffset = 0;

try {
  for (const mode of MODES) {
    const query = `?render=${encodeURIComponent(mode)}&dpr=1`;
    const pageUrl = `http://127.0.0.1:${port}/${query}`;
    console.log(`\n=== Milestone 1 [${mode}] (${VIEWPORT.width}x${VIEWPORT.height} @ 1x) ===`);

    // 1. Same-camera Hub combat screenshot
    const hubShotPath = path.join(OUT_DIR, `hub-${mode}.png`);
    const hubReport = await runInBrowserSession(
      browserPath,
      BASE_CDP_PORT + portOffset++,
      pageUrl,
      async (send) => {
        const rep = await evaluateWithRetry(send, `(${prepareHubCombatFrame.toString()})()`);
        const shot = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(hubShotPath, Buffer.from(shot.data, 'base64'));
        return rep;
      },
    );
    console.log(`  Saved Hub A/B shot:   ${path.relative(ROOT_DIR, hubShotPath)}`);

    // 2. Real-rAF Vault combat frame-time benchmark + screenshot
    const vaultShotPath = path.join(OUT_DIR, `vault-${mode}.png`);
    const vaultReport = await runInBrowserSession(
      browserPath,
      BASE_CDP_PORT + portOffset++,
      pageUrl,
      async (send) => {
        const rep = await evaluateWithRetry(send, `(${runVaultCombatBenchmark.toString()})()`, 12000);
        const shot = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(vaultShotPath, Buffer.from(shot.data, 'base64'));
        return rep;
      },
    );
    console.log(`  Saved Vault A/B shot: ${path.relative(ROOT_DIR, vaultShotPath)}`);
    console.log(
      `  Vault rAF: median=${vaultReport.frameTime.medianMs}ms, p95=${vaultReport.frameTime.p95Ms}ms, ` +
        `fps=${vaultReport.frameTime.fps}, over16.7ms=${vaultReport.frameTime.overBudgetPct}%, ` +
        `calls=${vaultReport.renderInfo.calls}, tris=${vaultReport.renderInfo.triangles}`,
    );

    results.push({
      mode,
      hubScreenshot: path.relative(ROOT_DIR, hubShotPath),
      vaultScreenshot: path.relative(ROOT_DIR, vaultShotPath),
      hubRenderInfo: hubReport?.renderInfo ?? null,
      vaultReport,
    });
  }

  const reportPath = path.join(OUT_DIR, 'report.json');
  fs.writeFileSync(
    reportPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        viewport: VIEWPORT,
        pixelRatio: 1,
        results,
      },
      null,
      2,
    ),
  );

  const baselineMedian = results.find((r) => r.mode === 'baseline')?.vaultReport?.frameTime?.medianMs ?? null;
  console.log('\n=== Milestone 1 Summary (Vault Combat, 1920x1080 @ 1x) ===');
  if (results[0]?.vaultReport?.gpu) {
    console.log(`GPU: ${results[0].vaultReport.gpu.renderer} (${results[0].vaultReport.gpu.vendor})`);
  }
  console.log('| Mode | Samples | Median (ms) | p95 (ms) | FPS | >16.7ms | Draw Calls | Triangles | Delta vs Baseline |');
  console.log('| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const r of results) {
    const ft = r.vaultReport.frameTime;
    const ri = r.vaultReport.renderInfo;
    const delta =
      baselineMedian !== null && r.mode !== 'baseline'
        ? `${ft.medianMs - baselineMedian >= 0 ? '+' : ''}${(ft.medianMs - baselineMedian).toFixed(2)} ms`
        : '—';
    console.log(
      `| ${r.mode} | ${ft.sampleCount} | ${ft.medianMs.toFixed(2)} | ${ft.p95Ms.toFixed(2)} | ${ft.fps.toFixed(1)} | ${ft.overBudgetPct.toFixed(1)}% | ${ri.calls} | ${ri.triangles} | ${delta} |`,
    );
  }
  console.log(`\nFull report saved to: ${path.relative(ROOT_DIR, reportPath)}`);
} finally {
  server.close();
}
