import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const OUT_DIR = path.join(ROOT_DIR, 'benchmark-results', 'milestone1-followup');
const VIEWPORT = { width: 1920, height: 1080 };
const PROFILES = new Map([
  ['baseline', 'render=baseline'],
  ['msaa', 'render=msaa'],
  ['gtao', 'render=gtao'],
  ['msaa-gtao', 'render=msaa-gtao'],
  ['msaa2', 'render=msaa&msaa=2'],
  ['depth-resolve', 'render=msaa&resolveDepth=1'],
  ['bloom-off', 'render=msaa&bloom=0'],
  ['bloom-half', 'render=msaa&bloomScale=0.5'],
  ['floor-contact', 'render=msaa&floorContactShadows=1'],
  ['volumetric-off', 'render=msaa&volumetric=0'],
  ['m4-off', 'render=msaa&colorGrade=0&gi=0'],
  ['webgpu', 'backend=webgpu&render=msaa'],
  ['webgpu-baseline', 'backend=webgpu&render=baseline'],
]);
const args = process.argv.slice(2);
const trialArg = args.find((arg) => arg.startsWith('--trials='));
const trialCount = trialArg ? Number(trialArg.slice('--trials='.length)) : 3;
const requestedModes = args.filter((arg) => arg !== trialArg);
const modes = requestedModes.length
  ? requestedModes
  : ['msaa', 'msaa2', 'depth-resolve', 'bloom-off', 'bloom-half', 'floor-contact'];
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
            fs.createReadStream(file)
              .on('error', () => res.destroy())
              .pipe(res);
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
        const page = list.find(
          (t) => t.type === 'page' && t.url === pageUrl && t.webSocketDebuggerUrl,
        );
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
    const errors = [];
    const gpuError =
      /WGSL|Invalid (ShaderModule|RenderPipeline|CommandBuffer)|GPUValidationError|Device Lost/i;

    ws.addEventListener('open', () => {
      const send = (method, params = {}) =>
        new Promise((res, rej) => {
          const id = nextId++;
          pending.set(id, { res, rej });
          ws.send(JSON.stringify({ id, method, params }));
        });
      resolve({ ws, send, errors });
    });

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.method === 'Log.entryAdded') {
        const { level, text } = msg.params.entry;
        if (
          gpuError.test(text) ||
          (level === 'error' && !text.startsWith('Failed to load resource'))
        ) {
          errors.push(text);
        }
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        errors.push(msg.params.args.map((arg) => arg.value ?? arg.description).join(' '));
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const { exception, text } = msg.params.exceptionDetails;
        errors.push(exception?.description ?? text);
      }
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
  const tempDir = fs.realpathSync(os.tmpdir());
  const userDataDir = fs.mkdtempSync(path.join(tempDir, 'lanternhold-m1-'));
  const launchArgs = [
    '--headless=new',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--no-first-run',
  ];
  if (process.platform === 'win32') {
    launchArgs.push('--use-gl=angle', '--use-angle=d3d11');
  } else if (process.platform === 'linux') {
    launchArgs.push(
      '--use-gl=angle',
      '--use-angle=vulkan',
      '--enable-features=Vulkan',
      '--enable-unsafe-webgpu',
    );
  }
  launchArgs.push(pageUrl);

  const browser = spawn(browserPath, launchArgs, { stdio: 'ignore', windowsHide: true });
  try {
    const wsUrl = await waitForCdp(cdpPort, pageUrl);
    const { ws, send, errors } = await createCdpClient(wsUrl);
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: VIEWPORT.width,
      height: VIEWPORT.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    try {
      const result = await fn(send);
      if (errors.length) throw new Error(`Browser rendering failed: ${errors[0]}`);
      return result;
    } finally {
      ws.close();
    }
  } finally {
    browser.kill();
    await new Promise((r) => setTimeout(r, 250));
    try {
      if (path.dirname(fs.realpathSync(userDataDir)) === tempDir) {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      }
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

async function getActiveRenderer(expected) {
  const deadline = performance.now() + 15000;
  while (!window.__lanternholdBench) {
    const startupError = document.querySelector('[data-startup-error]')?.textContent;
    if (startupError) throw new Error(startupError);
    if (performance.now() >= deadline) throw new Error('Renderer startup timed out');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const { backend } = window.__lanternholdBench.getReport();
  if (backend.active !== expected) {
    throw new Error(
      `Expected ${expected} but got ${backend.active}: ${backend.fallbackReason ?? 'no reason reported'}`,
    );
  }
}

async function checkFramePixels(png, arena) {
  const image = new Image();
  image.src = `data:image/png;base64,${png}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 90;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const sample = (x, y) => (y * canvas.width + x) * 4;
  const luminance = (i) => 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];

  // Sample the world away from the HUD and weapon. A clear color has no luminance range.
  let min = 255;
  let max = 0;
  for (let y = 16; y < 72; y++) {
    for (let x = 25; x < 72; x++) {
      const i = sample(x, y);
      const luma = luminance(i);
      min = Math.min(min, luma);
      max = Math.max(max, luma);
    }
  }
  if (max - min < 12) throw new Error('World is missing from the combat frame');

  // The rifle's gold crystal occupies this area at the scripted combat camera.
  let goldPixels = 0;
  for (let y = 45; y < 78; y++) {
    for (let x = 100; x < 150; x++) {
      const i = sample(x, y);
      if (data[i] > 170 && data[i + 1] > 100 && data[i + 1] - data[i + 2] > 50) goldPixels++;
    }
  }
  if (goldPixels < 10) throw new Error('Rifle is missing from the combat frame');

  if (arena === 'hub') {
    // The scripted Hub camera puts the enemy's cast shadow left of an illuminated floor patch.
    // Sample beyond its feet to exclude the contact shadow.
    const meanFloorLuma = (left) => {
      let total = 0;
      for (let y = 65; y < 70; y++) {
        for (let x = left; x < left + 5; x++) total += luminance(sample(x, y));
      }
      return total / 25;
    };
    const contrast = meanFloorLuma(89) - meanFloorLuma(72);
    if (contrast < 12) {
      throw new Error(`Hub enemy cast shadow is missing (floor contrast ${contrast.toFixed(1)})`);
    }
  }
}

// Set up the Hub combat shot with scripted simulation steps, then resume native frames for timing.
async function prepareHubCombatFrame() {
  const deadline = performance.now() + 5000;
  while (!document.querySelector('#btn-start')) {
    if (performance.now() >= deadline)
      throw new Error('Lanternhold did not reach the title screen');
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

  const bench = window.__lanternholdBench;
  bench.pauseFrames();
  let timestamp = performance.now();

  const advance = (frames, stepMs = 1000 / 15) => {
    for (let i = 0; i < frames; i++) {
      timestamp += stepMs;
      bench.stepFrame(timestamp);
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
    let px = 0,
      pz = 0,
      ex = 0,
      ez = 0,
      playerPixels = 0,
      enemyPixels = 0;
    for (let i = 0; i < data.length; i += 4) {
      const x = (i / 4) % width;
      const z = Math.floor(i / 4 / width);
      const inHub =
        Math.abs(((x - 8) * 41) / (width - 16) - 23.5) < 8 &&
        Math.abs(((z - 8) * 55) / (height - 16) - 27.5) < 8;
      if (data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255 && data[i + 3] === 255) {
        px += x;
        pz += z;
        playerPixels++;
      } else if (
        inHub &&
        data[i] === 255 &&
        data[i + 1] === 107 &&
        data[i + 2] === 107 &&
        data[i + 3] === 255
      ) {
        ex += x;
        ez += z;
        enemyPixels++;
      }
    }
    if (!enemyPixels || !playerPixels) throw new Error('Could not locate Hub combatants');
    return {
      dx: ((ex / enemyPixels - px / playerPixels) * 41) / (width - 16),
      dz: ((ez / enemyPixels - pz / playerPixels) * 55) / (height - 16),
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
    document.dispatchEvent(
      new MouseEvent('mousemove', {
        movementX: lookX / events,
        movementY: lookY / events,
      }),
    );
  }

  key('Space', true);
  advance(1, 1000 / 30);
  key('Space', false);
  await new Promise((resolve) =>
    requestAnimationFrame(() => {
      bench.stepFrame(timestamp, true);
      resolve();
    }),
  );
}

// Measure combat on the browser's real requestAnimationFrame loop.
async function runCombatBenchmark(arena) {
  const deadline = performance.now() + 5000;
  while (!window.__lanternholdBench) {
    if (performance.now() >= deadline) throw new Error('__lanternholdBench handle not available');
    await new Promise((r) => setTimeout(r, 50));
  }

  const key = (code, down) =>
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const move = async (ms, ...keys) => {
    for (const code of keys) key(code, true);
    await sleep(ms);
    for (const code of keys) key(code, false);
  };
  const look = (movementX) => document.dispatchEvent(new MouseEvent('mousemove', { movementX }));

  if (arena === 'vault') window.__lanternholdBench.enterVaultBenchmark();
  else window.__lanternholdBench.resumeFrames();
  await sleep(500);
  window.__lanternholdBench.resetFrameTime();

  if (arena === 'hub') {
    const start = performance.now();
    let previousYaw = 0;
    await new Promise((resolve) => {
      const pan = (now) => {
        const time = Math.max(0, now - start);
        const yaw = 180 * Math.sin(time / 1600);
        look(yaw - previousYaw);
        previousYaw = yaw;
        if (time >= 7200) resolve();
        else requestAnimationFrame(pan);
      };
      requestAnimationFrame(pan);
    });
  } else {
    await move(650, 'KeyW');
    for (let cycle = 0; cycle < 2; cycle++) {
      await move(1000, 'KeyA', 'Space');
      await move(1100, 'KeyD', 'Space');
      await move(900, 'KeyA');
      await sleep(275);
    }
  }
  const report = window.__lanternholdBench.getReport();
  if (report.mode !== 'playing' || report.frameTime.sampleCount === 0) {
    throw new Error(
      `${arena} trial ended in ${report.mode} with ${report.frameTime.sampleCount} samples`,
    );
  }
  return report;
}

if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  console.error('Missing dist/index.html. Run "npm run build" first.');
  process.exit(1);
}
if (
  !Number.isInteger(trialCount) ||
  trialCount < 1 ||
  trialCount > 10 ||
  modes.some((mode) => !PROFILES.has(mode)) ||
  new Set(modes).size !== modes.length
) {
  throw new Error(
    `Usage: npm run benchmark:m1 -- [--trials=1–10] [${[...PROFILES.keys()].join(' | ')} ...]`,
  );
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const browserPath = findBrowser();
console.log(`Browser: ${browserPath}`);
const { server, port } = await startServer();

const results = [];
const reportPath = path.join(OUT_DIR, 'report.json');

try {
  let session = 0;
  for (let trial = 0; trial < trialCount; trial++) {
    // Alternate profile order to reduce bias from temperature or background load.
    const trialModes = trial % 2 ? [...modes].reverse() : modes;
    for (const mode of trialModes) {
      const pageUrl = `http://127.0.0.1:${port}/?bench=1&dpr=1&${PROFILES.get(mode)}`;
      for (const arena of ['hub', 'vault']) {
        const screenshot = trial === 0 ? path.join(OUT_DIR, `${arena}-${mode}.png`) : null;
        const report = await runInBrowserSession(
          browserPath,
          BASE_CDP_PORT + session++,
          pageUrl,
          async (send) => {
            const expectedBackend = mode.startsWith('webgpu') ? 'webgpu' : 'webgl';
            await evaluateWithRetry(
              send,
              `(${getActiveRenderer.toString()})(${JSON.stringify(expectedBackend)})`,
            );
            const checkAndCapture = async () => {
              const shot = await send('Page.captureScreenshot', { format: 'png' });
              if (expectedBackend === 'webgpu') {
                await evaluateWithRetry(
                  send,
                  `(${checkFramePixels.toString()})(${JSON.stringify(shot.data)}, ${JSON.stringify(arena)})`,
                );
              }
              if (screenshot) fs.writeFileSync(screenshot, Buffer.from(shot.data, 'base64'));
            };
            if (arena === 'hub') {
              await evaluateWithRetry(send, `(${prepareHubCombatFrame.toString()})()`);
              if (screenshot || expectedBackend === 'webgpu') await checkAndCapture();
            }
            const result = await evaluateWithRetry(
              send,
              `(${runCombatBenchmark.toString()})(${JSON.stringify(arena)})`,
            );
            if (arena === 'vault' && (screenshot || expectedBackend === 'webgpu'))
              await checkAndCapture();
            return result;
          },
        );
        results.push({
          trial: trial + 1,
          mode,
          arena,
          screenshot: screenshot ? path.relative(ROOT_DIR, screenshot) : null,
          report,
        });
        const { backend, frameTime, gpuFrameTime, shadowRefreshes, renderInfo } = report;
        const backendTag = backend?.fallbackReason
          ? `${backend.active} (fallback: ${backend.fallbackReason})`
          : (backend?.active ?? 'webgl');
        console.log(
          `Trial ${trial + 1}/${trialCount} ${mode} [${backendTag}] ${arena} | ${frameTime.sampleCount} frames | ` +
            `rAF p50/p95 ${frameTime.medianMs}/${frameTime.p95Ms} ms | GPU p50/p95 ` +
            `${gpuFrameTime ? `${gpuFrameTime.medianMs}/${gpuFrameTime.p95Ms} ms` : 'unavailable'} | ` +
            `last-frame calls ${renderInfo.calls} | shadow refreshes ${shadowRefreshes.hub}/${shadowRefreshes.vault}`,
        );
        fs.writeFileSync(
          reportPath,
          JSON.stringify(
            {
              generatedAt: new Date().toISOString(),
              viewport: VIEWPORT,
              pixelRatio: 1,
              trialCount,
              modes,
              results,
            },
            null,
            2,
          ),
        );
      }
    }
  }
  console.log(`\nFull report saved to: ${path.relative(ROOT_DIR, reportPath)}`);
} finally {
  server.close();
}
