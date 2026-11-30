import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const OUT_PATH = path.resolve(process.argv[2] || path.join(ROOT_DIR, 'assets', 'screenshot.png'));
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
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const fullPath = path.join(DIST_DIR, rel);
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        const ext = path.extname(fullPath);
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        fs.createReadStream(fullPath).pipe(res);
      } else {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function waitForCdp(port, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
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
launchArgs.push(`http://127.0.0.1:${port}/`);

console.log('Launching headless browser on http://127.0.0.1:' + port);
const browser = spawn(browserPath, launchArgs, { stdio: 'ignore' });

let exitCode = 0;
try {
  const wsUrl = await waitForCdp(CDP_PORT);
  const { ws, send } = await createCdpClient(wsUrl);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await new Promise((r) => setTimeout(r, 1200));

  // Click "Enter Lanternhold" and walk forward into the Hub
  await send('Runtime.evaluate', {
    expression: `
      (() => {
        const btn = document.getElementById('btn-start');
        if (btn) btn.click();
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
      })()
    `,
  });

  await new Promise((r) => setTimeout(r, 900));

  // Stop walking and fire a shot so the bolt beam & starburst impact are captured mid-frame
  await send('Runtime.evaluate', {
    expression: `
      (() => {
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
      })()
    `,
  });

  await new Promise((r) => setTimeout(r, 60));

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
