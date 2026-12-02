import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const OUT_DIR = path.join(ROOT_DIR, 'benchmark-results', 'pathtracer');
const VIEWPORT = { width: 1280, height: 720 };
const TARGET_SAMPLES = Number(process.argv[2] ?? 48);
const CDP_PORT = Number(process.env.CDP_PORT || 9360);

const BROWSER_CANDIDATES = [
  process.env.BROWSER_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

function findBrowser() {
  for (const c of BROWSER_CANDIDATES) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Could not find Chrome or Edge.');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.map': 'application/json',
};

function startServer() {
  const root = fs.realpathSync(DIST_DIR);
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      try {
        const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
        const relative = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
        const file = path.resolve(root, relative);
        if (file.startsWith(root) && fs.existsSync(file) && fs.statSync(file).isFile()) {
          const ext = path.extname(file);
          res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
          fs.createReadStream(file).pipe(res);
          return;
        }
      } catch {
        // 404
      }
      res.writeHead(404);
      res.end('Not found');
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function waitForCdp(port, pageUrl, timeoutMs = 15000) {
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
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for CDP on ${pageUrl}`);
}

function createCdpClient(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    ws.addEventListener('open', () => {
      const send = (method, params = {}, timeoutMs = 15000) => {
        let id;
        let timer;
        return new Promise((res, rej) => {
          id = nextId++;
          pending.set(id, { res, rej });
          timer = setTimeout(
            () => rej(new Error(`Timed out waiting for CDP ${method}`)),
            timeoutMs,
          );
          ws.send(JSON.stringify({ id, method, params }));
        }).finally(() => {
          clearTimeout(timer);
          pending.delete(id);
        });
      };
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

async function captureShot(browserPath, port, view, mode, cdpPort) {
  const pageUrl = `http://127.0.0.1:${port}/pathtracer.html?view=${view}&mode=${mode}&samples=${TARGET_SAMPLES}`;
  const tempDir = fs.realpathSync(os.tmpdir());
  const userDataDir = fs.mkdtempSync(path.join(tempDir, 'lanternhold-pt-'));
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
  }
  launchArgs.push('about:blank');

  const browser = spawn(browserPath, launchArgs, { stdio: 'ignore', windowsHide: true });
  let ws;
  try {
    const wsUrl = await waitForCdp(cdpPort, 'about:blank');
    const client = await createCdpClient(wsUrl);
    ws = client.ws;
    const { send } = client;
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: VIEWPORT.width,
      height: VIEWPORT.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send('Page.navigate', { url: pageUrl });

    const deadline = Date.now() + 90000;
    let status = null;
    let completed = false;
    while (Date.now() < deadline) {
      const res = await send(
        'Runtime.evaluate',
        {
          returnByValue: true,
          expression: 'window.__pathtracerStatus || null',
        },
        Math.max(1, deadline - Date.now()),
      );
      status = res.result?.value ?? null;
      if (
        status?.ready &&
        status.view === view &&
        status.mode === mode &&
        (mode === 'raster' || status.samples >= TARGET_SAMPLES)
      ) {
        completed = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    if (!completed) {
      throw new Error(
        `Timed out capturing ${view}-${mode} (target: ${TARGET_SAMPLES} samples). ` +
          `Last status: ${JSON.stringify(status)}`,
      );
    }

    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const outPath = path.join(OUT_DIR, `${view}-${mode}.png`);
    fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
    console.log(
      `${view}-${mode}: ${status.samples}/${TARGET_SAMPLES} samples | ${status.elapsedMs} ms | ${status.width}x${status.height} | ${status.gpuRenderer}`,
    );
    return { view, mode, ...status };
  } finally {
    ws?.close();
    browser.kill();
    await new Promise((r) => setTimeout(r, 250));
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

async function main() {
  if (!Number.isSafeInteger(TARGET_SAMPLES) || TARGET_SAMPLES < 1) {
    throw new Error('Sample count must be a positive integer.');
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browserPath = findBrowser();
  const { server, port } = await startServer();
  const results = [];
  try {
    let idx = 0;
    for (const view of ['hub', 'cistern']) {
      for (const mode of ['raster', 'pathtrace']) {
        results.push(await captureShot(browserPath, port, view, mode, CDP_PORT + idx++));
      }
    }
    fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(results, null, 2));
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
