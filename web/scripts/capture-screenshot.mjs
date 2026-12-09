import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const OUT_PATH = path.resolve(
  process.argv[2] || path.join(ROOT_DIR, '..', 'assets', 'screenshot.png'),
);
const CDP_PORT = Number(process.env.CDP_PORT || 9335);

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
        // Missing files, unreadable paths, and malformed URLs share the 404 response.
      }
      res.writeHead(404);
      res.end('Not found');
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function waitForCdp(port, pageUrl, timeoutMs = 10000) {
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
  throw new Error('Timed out waiting for browser CDP');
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

if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  console.error('Missing dist/index.html. Run "npm run build" before capturing a screenshot.');
  process.exit(1);
}

const browserPath = findBrowser();
const hardKill = setTimeout(() => {
  console.error('Timed out after 18 seconds.');
  process.exit(1);
}, 18000);

const { server, port } = await startServer();
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanternhold-shot-'));

const launchArgs = [
  '--headless=new',
  '--no-sandbox',
  `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${userDataDir}`,
  '--window-size=1280,720',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
  '--no-first-run',
];
if (process.platform === 'win32') {
  launchArgs.push('--use-gl=angle', '--use-angle=d3d11');
}
const pageUrl = `http://127.0.0.1:${port}/`;
launchArgs.push(pageUrl);

console.log('Launching headless browser on', pageUrl);
const browser = spawn(browserPath, launchArgs, { stdio: 'ignore' });

let exitCode = 0;
try {
  const wsUrl = await waitForCdp(CDP_PORT, pageUrl);
  const { ws, send } = await createCdpClient(wsUrl);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const request = {
    awaitPromise: true,
    returnByValue: true,
    expression: `(${prepareCombatFrame.toString()})()`,
  };
  let capture;
  const deadline = Date.now() + 4000;
  while (!capture) {
    try {
      capture = await send('Runtime.evaluate', request);
    } catch (error) {
      if (!error.message.includes('Execution context was destroyed') || Date.now() >= deadline) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  if (capture.exceptionDetails) {
    throw new Error(
      capture.exceptionDetails.exception?.description ?? capture.exceptionDetails.text,
    );
  }

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, Buffer.from(shot.data, 'base64'));
  console.log('Saved screenshot to:', OUT_PATH);
  ws.close();
} catch (err) {
  exitCode = 1;
  console.error('Screenshot capture failed:', err);
} finally {
  clearTimeout(hardKill);
  browser.kill();
  server.close();
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  } catch {
    // Ignore transient Windows file lock on headless profile dir
  }
  process.exit(exitCode);
}

async function prepareCombatFrame() {
  const deadline = performance.now() + 4000;
  while (!document.querySelector('#btn-start')) {
    if (performance.now() >= deadline)
      throw new Error('Lanternhold did not reach the title screen');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  const viewport = document.querySelector('#game-canvas');
  // Supply pointer lock in the capture tab so synthetic mouse input reaches the normal controls.
  let locked = false;
  viewport.requestPointerLock = () => {
    locked = true;
    document.dispatchEvent(new Event('pointerlockchange'));
    return Promise.resolve();
  };
  Object.defineProperty(document, 'pointerLockElement', { get: () => (locked ? viewport : null) });

  // Step the real game loop on demand so browser speed cannot change the shot timing.
  let nextFrame;
  let timestamp = performance.now();
  window.requestAnimationFrame = (callback) => {
    nextFrame = callback;
    return 1;
  };
  while (!nextFrame) {
    if (performance.now() >= deadline) throw new Error('The game did not start rendering');
    await new Promise((resolve) => setTimeout(resolve, 20));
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
  walk('KeyW', 29); // East from the entrance to the center of the Hub.
  walk('KeyD', 13); // South so the Vault gate sits behind the approaching Prowler.

  // Read the live minimap markers to aim at the moving target through normal input.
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
    if (!enemyPixels || !playerPixels)
      throw new Error('Could not locate the Hub combatants on the map');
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
  walk('KeyD', 5); // Back away from the Prowler as it raises its arms.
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
  if (!document.querySelector('#crosshair-hit.active')) {
    throw new Error('The screenshot shot did not hit the Prowler');
  }
}
