#!/usr/bin/env node
/**
 * Deterministic end-to-end verification lever for yasin-portfolio (5-Act Max-Bleed × Slides).
 * Zero external dependencies. Uses Node built-ins and raw CDP over WebSocket.
 *
 * Usage:
 *   node scripts/verify-portfolio.mjs [--shots <dir>] [--min-sections <n>] [--skip-build]
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
};

function parseArgs(argv) {
  const opts = {
    shotsDir: path.join(REPO_ROOT, 'tmp', 'verify-shots'),
    minSections: 5,
    skipBuild: false,
    subpath: '/yasin-portfolio/',
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--shots' && argv[i + 1]) {
      opts.shotsDir = path.resolve(argv[++i]);
    } else if (arg === '--min-sections' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (!Number.isNaN(parsed) && parsed > 0) opts.minSections = parsed;
    } else if (arg === '--skip-build') {
      opts.skipBuild = true;
    } else if (arg === '--subpath' && argv[i + 1]) {
      opts.subpath = argv[++i];
    }
  }
  return opts;
}

function runNpmScript(scriptName) {
  const started = Date.now();
  const isWin = process.platform === 'win32';
  const res = isWin
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', `npm run ${scriptName}`], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        windowsHide: true,
      })
    : spawnSync('npm', ['run', scriptName], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
      });

  return {
    script: scriptName,
    ok: res.status === 0,
    exitCode: res.status ?? -1,
    durationMs: Date.now() - started,
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim(),
  };
}

function walkDir(dir) {
  const files = [];
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkDir(full));
    } else {
      files.push(full);
    }
  }
  return files;
}

function isLocalRef(ref) {
  if (!ref) return false;
  const trimmed = ref.trim();
  if (!trimmed || trimmed.startsWith('#')) return false;
  if (/^(https?:|data:|mailto:|tel:|blob:|javascript:)/i.test(trimmed)) return false;
  return true;
}

function stripQueryHash(ref) {
  return ref.split('#')[0].split('?')[0];
}

function auditDistAssets() {
  const indexPath = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexPath)) {
    return {
      ok: false,
      error: 'dist/index.html does not exist',
      missingReferences: ['dist/index.html'],
      checkedReferences: [],
      bundleAudit: { totalBytes: 0, byType: {}, files: [] },
    };
  }

  const allFiles = walkDir(DIST_DIR);
  const byType = { html: 0, js: 0, css: 0, fonts: 0, images: 0, other: 0 };
  const fileEntries = [];
  let totalBytes = 0;

  for (const filePath of allFiles) {
    const stat = fs.statSync(filePath);
    const rel = path.relative(DIST_DIR, filePath).replaceAll('\\', '/');
    const ext = path.extname(filePath).toLowerCase();
    totalBytes += stat.size;
    if (ext === '.html') byType.html += stat.size;
    else if (ext === '.js' || ext === '.mjs') byType.js += stat.size;
    else if (ext === '.css') byType.css += stat.size;
    else if (['.woff2', '.woff', '.ttf', '.otf'].includes(ext)) byType.fonts += stat.size;
    else if (['.png', '.jpg', '.jpeg', '.webp', '.svg', '.avif', '.gif', '.ico'].includes(ext)) {
      byType.images += stat.size;
    } else {
      byType.other += stat.size;
    }
    fileEntries.push({ path: rel, bytes: stat.size });
  }

  const refs = [];
  const html = fs.readFileSync(indexPath, 'utf8');
  const attrRegex = /<(?:img|script|source)\b[^>]*\bsrc=["']([^"']+)["']|<link\b[^>]*\bhref=["']([^"']+)["']/gi;
  let match;
  while ((match = attrRegex.exec(html)) !== null) {
    const raw = match[1] || match[2];
    if (isLocalRef(raw)) {
      refs.push({ source: 'index.html', raw });
    }
  }

  for (const filePath of allFiles) {
    if (path.extname(filePath).toLowerCase() !== '.css') continue;
    const css = fs.readFileSync(filePath, 'utf8');
    const relCss = path.relative(DIST_DIR, filePath).replaceAll('\\', '/');
    const urlRegex = /url\(\s*['"]?([^'")]+)['"]?\s*\)/gi;
    let m;
    while ((m = urlRegex.exec(css)) !== null) {
      if (isLocalRef(m[1])) {
        refs.push({ source: relCss, raw: m[1] });
      }
    }
  }

  const checkedReferences = [];
  const missingReferences = [];

  for (const ref of refs) {
    const cleanRef = stripQueryHash(ref.raw);
    const sourceDir = path.dirname(path.join(DIST_DIR, ref.source));
    const targetPath = cleanRef.startsWith('/')
      ? path.join(DIST_DIR, cleanRef.slice(1))
      : path.resolve(sourceDir, cleanRef);
    const exists = fs.existsSync(targetPath) && fs.statSync(targetPath).size > 0;
    const relTarget = path.relative(DIST_DIR, targetPath).replaceAll('\\', '/');
    checkedReferences.push({
      source: ref.source,
      ref: ref.raw,
      resolved: relTarget,
      exists,
    });
    if (!exists) {
      missingReferences.push(`${ref.source} -> ${ref.raw}`);
    }
  }

  return {
    ok: missingReferences.length === 0 && fileEntries.length > 0,
    checkedReferences,
    missingReferences,
    bundleAudit: {
      totalBytes,
      byType,
      fileCount: fileEntries.length,
      files: fileEntries.sort((a, b) => b.bytes - a.bytes),
    },
  };
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function startStaticServer(subpathPrefix) {
  const normalizedPrefix = subpathPrefix.endsWith('/') ? subpathPrefix : `${subpathPrefix}/`;

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      let pathname = decodeURIComponent(reqUrl.pathname);

      if (pathname.startsWith(normalizedPrefix)) {
        pathname = '/' + pathname.slice(normalizedPrefix.length);
      } else if (pathname === normalizedPrefix.slice(0, -1)) {
        res.writeHead(302, { Location: normalizedPrefix });
        res.end();
        return;
      }

      if (pathname === '/' || pathname.endsWith('/')) {
        pathname = `${pathname}index.html`;
      }

      const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
      const fullPath = path.join(DIST_DIR, safePath);

      if (!fullPath.startsWith(DIST_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }

      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      fs.createReadStream(fullPath).pipe(res);
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        server,
        port,
        baseUrl: `http://127.0.0.1:${port}${normalizedPrefix}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

function findBrowserExecutable() {
  const candidates = [];

  if (process.env.VERIFY_BROWSER_PATH) {
    candidates.push({ path: process.env.VERIFY_BROWSER_PATH, kind: 'env' });
  }

  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || '';

    candidates.push(
      { path: path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'), kind: 'chrome' },
      { path: path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'), kind: 'chrome' },
      { path: path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'), kind: 'chrome' },
      { path: path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), kind: 'edge' },
      { path: path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), kind: 'edge' },
    );

    const pwDir = path.join(local, 'ms-playwright');
    if (fs.existsSync(pwDir)) {
      const entries = fs.readdirSync(pwDir).sort().reverse();
      for (const entry of entries) {
        if (entry.startsWith('chromium-')) {
          candidates.push({
            path: path.join(pwDir, entry, 'chrome-win', 'chrome.exe'),
            kind: 'playwright-chromium',
          });
          candidates.push({
            path: path.join(pwDir, entry, 'chrome-win64', 'chrome.exe'),
            kind: 'playwright-chromium',
          });
        } else if (entry.startsWith('chromium_headless_shell-')) {
          candidates.push({
            path: path.join(pwDir, entry, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
            kind: 'playwright-headless-shell',
          });
          candidates.push({
            path: path.join(pwDir, entry, 'chrome-win', 'headless_shell.exe'),
            kind: 'playwright-headless-shell',
          });
        }
      }
    }
  } else {
    candidates.push(
      { path: '/usr/bin/google-chrome', kind: 'chrome' },
      { path: '/usr/bin/chromium', kind: 'chromium' },
      { path: '/usr/bin/chromium-browser', kind: 'chromium' },
      { path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', kind: 'chrome' },
      { path: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', kind: 'edge' },
    );
  }

  for (const candidate of candidates) {
    if (candidate.path && fs.existsSync(candidate.path)) {
      return candidate;
    }
  }
  return null;
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', (err) => reject(err));
      ws.addEventListener('message', (event) => {
        const msg = JSON.parse(String(event.data));
        if (msg.id) {
          const entry = this.pending.get(msg.id);
          if (entry) {
            this.pending.delete(msg.id);
            if (msg.error) {
              entry.reject(new Error(`${msg.error.message} (${msg.error.code})`));
            } else {
              entry.resolve(msg.result);
            }
          }
        } else if (msg.method) {
          const handlers = this.listeners.get(msg.method);
          if (handlers) {
            for (const fn of handlers) fn(msg.params);
          }
        }
      });
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalValue(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || 'Runtime.evaluate exception');
    }
    return res.result?.value;
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function waitForPageTarget(debugPort, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {
      // browser still booting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for CDP target on port ${debugPort}`);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function analyzePngPixels(pngBuffer) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (pngBuffer.length < 24 || !pngBuffer.subarray(0, 8).equals(sig)) {
    throw new Error('Invalid PNG signature');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  while (offset + 8 <= pngBuffer.length) {
    const length = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (type === 'IHDR') {
      width = pngBuffer.readUInt32BE(dataStart);
      height = pngBuffer.readUInt32BE(dataStart + 4);
      bitDepth = pngBuffer[dataStart + 8];
      colorType = pngBuffer[dataStart + 9];
    } else if (type === 'IDAT') {
      idatChunks.push(pngBuffer.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth} colorType=${colorType}`);
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const raw = Buffer.alloc(height * stride);

  let inPos = 0;
  for (let y = 0; y < height; y++) {
    const filter = inflated[inPos++];
    const rowStart = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = inflated[inPos++];
      const a = x >= bpp ? raw[rowStart + x - bpp] : 0;
      const b = y > 0 ? raw[rowStart - stride + x] : 0;
      const c = x >= bpp && y > 0 ? raw[rowStart - stride + x - bpp] : 0;
      let recon = val;
      if (filter === 1) recon = (val + a) & 255;
      else if (filter === 2) recon = (val + b) & 255;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 255;
      else if (filter === 4) recon = (val + paethPredictor(a, b, c)) & 255;
      raw[rowStart + x] = recon;
    }
  }

  const stepX = Math.max(1, Math.floor(width / 64));
  const stepY = Math.max(1, Math.floor(height / 48));
  const buckets = new Set();
  const lumas = [];
  let minLuma = 255;
  let maxLuma = 0;

  for (let y = 0; y < height; y += stepY) {
    const rowStart = y * stride;
    for (let x = 0; x < width; x += stepX) {
      const idx = rowStart + x * bpp;
      const r = raw[idx];
      const g = raw[idx + 1];
      const b = raw[idx + 2];
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      lumas.push(luma);
      if (luma < minLuma) minLuma = luma;
      if (luma > maxLuma) maxLuma = luma;
      buckets.add(`${r >> 3},${g >> 3},${b >> 3}`);
    }
  }

  const mean = lumas.reduce((sum, v) => sum + v, 0) / Math.max(lumas.length, 1);
  const variance =
    lumas.reduce((sum, v) => sum + (v - mean) * (v - mean), 0) / Math.max(lumas.length, 1);

  return {
    width,
    height,
    sampledPixels: lumas.length,
    uniqueColorBuckets: buckets.size,
    lumaMean: Number(mean.toFixed(2)),
    lumaStdDev: Number(Math.sqrt(variance).toFixed(2)),
    minLuma: Number(minLuma.toFixed(2)),
    maxLuma: Number(maxLuma.toFixed(2)),
    nonUniform: buckets.size > 3 && Math.sqrt(variance) > 1.0,
  };
}

async function waitForSettle(cdp, ms = 250) {
  await cdp.evalValue(`new Promise((resolve) => setTimeout(resolve, ${ms}))`);
}

async function navigateAndWait(cdp, url) {
  const loaded = new Promise((resolve) => {
    const handler = () => resolve();
    cdp.on('Page.loadEventFired', handler);
  });
  await cdp.send('Page.navigate', { url });
  await Promise.race([loaded, new Promise((r) => setTimeout(r, 10000))]);
  await waitForSettle(cdp, 400);
}

async function saveShot(cdp, shotsDir, filename, captureBeyondViewport = false) {
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport,
    fromSurface: true,
  });
  const filePath = path.join(shotsDir, filename);
  fs.writeFileSync(filePath, Buffer.from(data, 'base64'));
  return filePath;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(opts.shotsDir, { recursive: true });

  const report = {
    status: 'FAIL',
    timestamp: new Date().toISOString(),
    config: opts,
    steps: {},
    checks: {},
    screenshots: [],
    errors: {
      consoleErrors: [],
      pageErrors: [],
      networkErrors: [],
    },
  };

  // Step 1: typecheck + build
  if (!opts.skipBuild) {
    report.steps.typecheck = runNpmScript('typecheck');
    if (!report.steps.typecheck.ok) {
      finish(report, opts.shotsDir);
      return;
    }

    report.steps.build = runNpmScript('build');
    if (!report.steps.build.ok) {
      finish(report, opts.shotsDir);
      return;
    }
  } else {
    report.steps.typecheck = { skipped: true, ok: true };
    report.steps.build = { skipped: true, ok: true };
  }

  // Step 2: dist/ asset integrity & bundle audit
  report.steps.distAssets = auditDistAssets();
  if (!report.steps.distAssets.ok) {
    finish(report, opts.shotsDir);
    return;
  }

  // Step 3: Find browser & start local HTTP server
  const browser = findBrowserExecutable();
  if (!browser) {
    report.steps.browser = {
      ok: false,
      error: 'No Chromium/Chrome/Edge executable detected. Set VERIFY_BROWSER_PATH to override.',
    };
    finish(report, opts.shotsDir);
    return;
  }
  report.steps.browser = { ok: true, executable: browser.path, kind: browser.kind };

  const httpServer = await startStaticServer(opts.subpath);
  const debugPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yasin-verify-profile-'));

  const isHeadlessShell = browser.kind === 'playwright-headless-shell';
  const browserArgs = [
    isHeadlessShell ? '--headless' : '--headless=new',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-popup-blocking',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--hide-scrollbars',
    '--window-size=1440,900',
    'about:blank',
  ];

  const proc = spawn(browser.path, browserArgs, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let cdp = null;
  try {
    const wsUrl = await waitForPageTarget(debugPort);
    cdp = new CdpClient(wsUrl);
    await cdp.connect();

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.enable');

    // Instrument requestAnimationFrame inside verification harness only to prove 0 rAF/sec offscreen
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const origRaf = window.requestAnimationFrame.bind(window);
        window.__verifyRafCalls = 0;
        window.requestAnimationFrame = function(cb) {
          window.__verifyRafCalls += 1;
          return origRaf(cb);
        };
      })();`,
    });

    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        const text = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        report.errors.consoleErrors.push(text);
      }
    });

    cdp.on('Runtime.exceptionThrown', (params) => {
      const desc =
        params.exceptionDetails?.exception?.description ||
        params.exceptionDetails?.text ||
        'Unknown uncaught exception';
      report.errors.pageErrors.push(desc);
    });

    cdp.on('Log.entryAdded', (params) => {
      if (params.entry?.level === 'error') {
        report.errors.consoleErrors.push(`[Log] ${params.entry.text}`);
      }
    });

    cdp.on('Network.responseReceived', (params) => {
      const status = params.response?.status ?? 0;
      const url = params.response?.url ?? '';
      if (url.startsWith(`http://127.0.0.1:${httpServer.port}`) && status >= 400) {
        report.errors.networkErrors.push(`${status} ${url}`);
      }
    });

    cdp.on('Network.loadingFailed', (params) => {
      if (!params.canceled) {
        report.errors.networkErrors.push(`loadingFailed: ${params.errorText || 'unknown'}`);
      }
    });

    // Desktop 1440x900 dark baseline
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await navigateAndWait(cdp, httpServer.baseUrl);
    await cdp.evalValue(`localStorage.setItem('yasin-theme', 'dark')`);
    await navigateAndWait(cdp, httpServer.baseUrl);
    await cdp.evalValue(`document.fonts && document.fonts.ready`);
    await waitForSettle(cdp, 350);

    // Screenshot 1: Desktop 1440 Dark Hero + top peek
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '01-desktop-1440-dark-hero.png'));

    // Check 1: All 18 triptych images + 1 studio portrait loaded cleanly
    const imageAudit = await cdp.evalValue(`(async () => {
      const imgs = Array.from(document.querySelectorAll('img'));
      await Promise.all(imgs.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise((r) => { img.onload = r; img.onerror = r; setTimeout(r, 4000); });
      }));
      const triptychImgs = Array.from(document.querySelectorAll('.film-triptych__img'));
      const portraitImg = document.querySelector('.portrait-frame__img');
      const broken = imgs
        .filter((img) => !img.complete || img.naturalWidth === 0)
        .map((img) => img.getAttribute('src'));
      return {
        totalImages: imgs.length,
        triptychCount: triptychImgs.length,
        portraitOk: Boolean(portraitImg && portraitImg.complete && portraitImg.naturalWidth > 0),
        portraitSize: portraitImg ? [portraitImg.naturalWidth, portraitImg.naturalHeight] : null,
        brokenCount: broken.length,
        broken,
      };
    })()`);

    report.checks.imagesLoaded = {
      ok:
        imageAudit.triptychCount === 18 &&
        imageAudit.portraitOk &&
        imageAudit.brokenCount === 0,
      ...imageAudit,
    };

    // Check 2: Responsive zero horizontal overflow across 1440 (dark & light), 1024, 390 (dark & light), 320
    const overflowResults = {};
    const viewports = [
      { key: '1440x900-dark', width: 1440, height: 900, mobile: false, theme: 'dark', shot: null },
      { key: '1440x900-light', width: 1440, height: 900, mobile: false, theme: 'light', shot: null },
      { key: '1024x768-dark', width: 1024, height: 768, mobile: false, theme: 'dark', shot: null },
      { key: '390x844-dark', width: 390, height: 844, mobile: true, theme: 'dark', shot: '08-mobile-390-dark.png' },
      { key: '390x844-light', width: 390, height: 844, mobile: true, theme: 'light', shot: null },
      { key: '320x568-dark', width: 320, height: 568, mobile: true, theme: 'dark', shot: null },
    ];

    for (const vp of viewports) {
      await cdp.evalValue(`(() => {
        const cur = document.documentElement.dataset.theme;
        if (cur !== '${vp.theme}') {
          document.querySelector('[data-theme-toggle]')?.click();
        }
      })()`);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: 1,
        mobile: vp.mobile,
      });
      await waitForSettle(cdp, 220);
      const metrics = await cdp.evalValue(`(() => {
        const culprits = [];
        for (const el of document.querySelectorAll('*')) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.right > window.innerWidth + 0.5) {
            culprits.push({ tag: el.tagName, cls: el.className?.toString?.() || '', right: Math.round(r.right) });
          }
        }
        return {
          theme: document.documentElement.dataset.theme,
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          bodyScrollWidth: document.body.scrollWidth,
          scrollHeight: document.documentElement.scrollHeight,
          topbarHeight: Math.round(document.querySelector('.topbar')?.getBoundingClientRect().height || 0),
          culprits: culprits.slice(0, 5),
        };
      })()`);
      overflowResults[vp.key] = {
        ...metrics,
        ok: metrics.scrollWidth <= metrics.innerWidth && metrics.bodyScrollWidth <= metrics.innerWidth,
      };
      if (vp.shot) {
        report.screenshots.push(await saveShot(cdp, opts.shotsDir, vp.shot));
        if (vp.key === '390x844-dark') {
          await cdp.evalValue(`document.getElementById('works')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
          await waitForSettle(cdp, 220);
          report.screenshots.push(await saveShot(cdp, opts.shotsDir, '09-mobile-390-dark-works.png'));
          await cdp.evalValue(`window.scrollTo(0, 0)`);
          await waitForSettle(cdp, 120);
        }
      }
    }

    report.checks.responsiveOverflow = {
      ok: Object.values(overflowResults).every((r) => r.ok),
      viewports: overflowResults,
    };

    // Restore Desktop 1440x900 dark
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.evalValue(`(() => {
      if (document.documentElement.dataset.theme !== 'dark') {
        document.querySelector('[data-theme-toggle]')?.click();
      }
      window.scrollTo(0, 0);
    })()`);
    await waitForSettle(cdp, 260);

    // Check 3: WebGL2 Hero + Grade Lab canvases active & non-uniform pixels
    const canvasInfo = await cdp.evalValue(`(() => {
      const hero = document.querySelector('[data-hero-canvas]');
      const grade = document.querySelector('[data-grade-canvas]');
      if (!hero || !grade) return { found: false };
      hero.setAttribute('data-verify-canvas-target', '1');
      const rect = hero.getBoundingClientRect();
      return {
        found: true,
        heroSize: [hero.width, hero.height],
        gradeSize: [grade.width, grade.height],
        rect: {
          x: Math.max(0, Math.floor(rect.left)),
          y: Math.max(0, Math.floor(rect.top)),
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        },
      };
    })()`);

    let heroPixelAudit = { nonUniform: false, isolated: true };
    if (canvasInfo.found && canvasInfo.rect.width > 0 && canvasInfo.rect.height > 0) {
      await cdp.evalValue(`(() => {
        const s = document.createElement('style');
        s.id = '__verify-canvas-only';
        s.textContent = '* { visibility: hidden !important; } [data-verify-canvas-target] { visibility: visible !important; }';
        document.head.appendChild(s);
      })()`);
      await waitForSettle(cdp, 80);
      try {
        const clipShot = await cdp.send('Page.captureScreenshot', {
          format: 'png',
          clip: {
            x: canvasInfo.rect.x,
            y: canvasInfo.rect.y,
            width: canvasInfo.rect.width,
            height: canvasInfo.rect.height,
            scale: 1,
          },
        });
        heroPixelAudit = {
          ...analyzePngPixels(Buffer.from(clipShot.data, 'base64')),
          isolated: true,
        };
      } finally {
        await cdp.evalValue(`(() => {
          document.getElementById('__verify-canvas-only')?.remove();
          document.querySelector('[data-verify-canvas-target]')?.removeAttribute('data-verify-canvas-target');
        })()`);
      }
    }

    report.checks.webglCanvases = {
      ok:
        Boolean(canvasInfo.found) &&
        canvasInfo.heroSize[0] > 0 &&
        canvasInfo.heroSize[1] > 0 &&
        canvasInfo.gradeSize[0] > 0 &&
        canvasInfo.gradeSize[1] > 0 &&
        Boolean(heroPixelAudit.nonUniform),
      canvasInfo,
      heroPixels: heroPixelAudit,
    };

    // Check 4b: 1-word browser tab title ('Yasin') & favicon SVG integrity
    const tabMeta = await cdp.evalValue(`(async () => {
      const link = document.querySelector('link[rel="icon"]');
      const href = link?.getAttribute('href') || null;
      let favOk = false;
      let favSvg = '';
      if (href) {
        const res = await fetch(new URL(href, location.href));
        favOk = res.ok;
        favSvg = await res.text();
      }
      return {
        title: document.title,
        oneWord: document.title === 'Yasin' && !/\\s/.test(document.title),
        favHref: href,
        favOk,
        hasYMonogram: favSvg.includes('#f4f3ef') && favSvg.includes('#e12631'),
      };
    })()`);

    report.checks.tabTitleAndFavicon = {
      ok: Boolean(tabMeta.oneWord && tabMeta.favOk && tabMeta.hasYMonogram),
      ...tabMeta,
    };

    // Check 4: Section landmarks (5 Acts) + exact 7 experience roles
    const sectionAudit = await cdp.evalValue(`(() => {
      const sections = Array.from(document.querySelectorAll('section'));
      const worksCount = document.querySelectorAll('.film-plate').length;
      const expCount = document.querySelectorAll('.exp-row').length;
      return {
        sections: sections.map((s, idx) => ({
          index: idx,
          id: s.id || null,
          heading: s.querySelector('h1,h2')?.textContent?.trim() || null,
          height: Math.round(s.getBoundingClientRect().height),
        })),
        worksCount,
        expCount,
      };
    })()`);

    report.checks.sectionLandmarks = {
      ok:
        sectionAudit.sections.length === opts.minSections &&
        sectionAudit.sections.every((s) => s.height > 0) &&
        sectionAudit.worksCount === 6 &&
        sectionAudit.expCount === 7,
      ...sectionAudit,
    };

    // Capture Section Screenshots (Works, Grade Lab, About+Experience)
    await cdp.evalValue(`document.getElementById('works')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await waitForSettle(cdp, 250);
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '03-desktop-1440-dark-works.png'));

    await cdp.evalValue(`document.getElementById('grade')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await waitForSettle(cdp, 350);

    // Check 5: Interactive Grade Lab — cycle all 6 brand word tabs + keyboard split slider
    const brandSwitch = await cdp.evalValue(`(async () => {
      const tabs = Array.from(document.querySelectorAll('[data-brand-world]'));
      const panel = document.querySelector('[data-brand-world-panel]');
      const splitEl = document.querySelector('[data-grade-split]');
      if (tabs.length !== 6 || !panel || !splitEl) {
        return { ok: false, reason: 'Expected 6 brand tabs, panel, and split slider' };
      }

      const visited = [];
      for (const tab of tabs) {
        tab.click();
        await new Promise((r) => setTimeout(r, 120));
        visited.push({
          id: tab.dataset.brandWorld,
          active: tab.getAttribute('aria-selected') === 'true',
          panelBrand: panel.dataset.activeBrand,
          text: panel.textContent.trim().slice(0, 72),
        });
      }

      // Return to Breville (rich warm kitchen plate) for Grade Lab screenshot
      const brevilleTab = tabs.find((t) => t.dataset.brandWorld === 'breville');
      brevilleTab?.click();
      await new Promise((r) => setTimeout(r, 280));

      const beforeSplit = Number(splitEl.getAttribute('aria-valuenow'));
      splitEl.focus();
      splitEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await new Promise((r) => setTimeout(r, 140));
      const afterSplit = Number(splitEl.getAttribute('aria-valuenow'));

      return {
        ok:
          visited.length === 6 &&
          visited.every((v) => v.active && v.panelBrand === v.id) &&
          afterSplit > beforeSplit,
        visited,
        beforeSplit,
        afterSplit,
      };
    })()`);
    report.checks.gradeLabInteractive = brandSwitch;
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '04-desktop-1440-dark-grade.png'));

    // Scroll to About + Experience + Closing and capture closing too
    await cdp.evalValue(`document.getElementById('about')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await waitForSettle(cdp, 250);
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '05-desktop-1440-dark-about.png'));

    // Full-page desktop dark proof
    await cdp.evalValue(`window.scrollTo(0, 0)`);
    await waitForSettle(cdp, 220);
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '07-desktop-1440-dark-full.png', true));

    // Check 6: Offscreen 0 rAF/sec proof (scroll all the way to footer where both WebGL2 canvases are offscreen)
    await cdp.evalValue(`window.scrollTo(0, document.documentElement.scrollHeight)`);
    await waitForSettle(cdp, 400);
    const offscreenRafDelta = await cdp.evalValue(`(async () => {
      const start = window.__verifyRafCalls || 0;
      await new Promise((r) => setTimeout(r, 750));
      const end = window.__verifyRafCalls || 0;
      return { start, end, delta: end - start };
    })()`);
    report.checks.offscreenZeroRaf = {
      ok: offscreenRafDelta.delta === 0,
      ...offscreenRafDelta,
    };

    // Check 7: Theme toggle (dark #0a0a0b -> light #f6f5f2 -> reload persistence -> dark)
    await cdp.evalValue(`window.scrollTo(0, 0)`);
    await waitForSettle(cdp, 220);

    const beforeTheme = await cdp.evalValue(`(() => ({
      theme: document.documentElement.dataset.theme,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      stored: localStorage.getItem('yasin-theme'),
    }))()`);

    await cdp.evalValue(`document.querySelector('[data-theme-toggle]')?.click()`);
    await waitForSettle(cdp, 280);

    const afterLight = await cdp.evalValue(`(() => ({
      theme: document.documentElement.dataset.theme,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      stored: localStorage.getItem('yasin-theme'),
    }))()`);

    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '02-desktop-1440-light-hero.png'));

    await navigateAndWait(cdp, httpServer.baseUrl);
    const persistedLight = await cdp.evalValue(`({
      theme: document.documentElement.dataset.theme,
      stored: localStorage.getItem('yasin-theme'),
    })`);

    await cdp.evalValue(`document.querySelector('[data-theme-toggle]')?.click()`);
    await waitForSettle(cdp, 240);

    const backToDark = await cdp.evalValue(`({
      theme: document.documentElement.dataset.theme,
      stored: localStorage.getItem('yasin-theme'),
    })`);

    report.checks.themeToggle = {
      ok:
        beforeTheme.theme === 'dark' &&
        afterLight.theme === 'light' &&
        afterLight.bodyBg !== beforeTheme.bodyBg &&
        afterLight.stored === 'light' &&
        persistedLight.theme === 'light' &&
        backToDark.theme === 'dark' &&
        backToDark.stored === 'dark',
      beforeTheme,
      afterLight,
      persistedLight,
      backToDark,
    };

    // Check 8: Click-to-play Bose (mWx6C7vl9OE) cinema modal + focus retention on [data-modal-close] + Escape close
    await cdp.evalValue(`document.getElementById('works')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await waitForSettle(cdp, 180);

    const boseModalOpen = await cdp.evalValue(`(() => {
      const trigger = document.querySelector('.film-triptych__btn[data-project-open="work-bose"]');
      if (!trigger) return { ok: false, reason: 'Missing Bose triptych trigger' };
      trigger.dataset.verifyFocusMarker = 'bose-triptych-origin';
      trigger.focus();
      trigger.click();

      const dialog = document.querySelector('[data-case-modal][role="dialog"]');
      const playBtn = dialog?.querySelector('[data-modal-play]');
      const preIframeCount = document.querySelectorAll('iframe').length;
      return {
        ok: Boolean(dialog && playBtn) && preIframeCount === 0,
        preIframeCount,
      };
    })()`);

    await waitForSettle(cdp, 200);
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '06-desktop-1440-dark-bose-modal.png'));

    const boseModalPlay = await cdp.evalValue(`(() => {
      const playBtn = document.querySelector('[data-case-modal] [data-modal-play]');
      if (!playBtn) return { ok: false, reason: 'Missing [data-modal-play]' };
      playBtn.click();

      const iframe = document.querySelector('[data-case-modal] iframe.cinema-modal__iframe');
      if (!iframe) return { ok: false, reason: 'YouTube iframe did not mount' };
      const rect = iframe.getBoundingClientRect();
      const focusOnClose = document.activeElement?.hasAttribute('data-modal-close') || false;
      return {
        ok:
          iframe.src.startsWith('https://www.youtube-nocookie.com/embed/mWx6C7vl9OE') &&
          rect.width > 0 &&
          rect.height > 0 &&
          focusOnClose,
        iframeSrc: iframe.src,
        iframeSize: [Math.round(rect.width), Math.round(rect.height)],
        focusOnClose,
      };
    })()`);

    if (boseModalPlay.ok) {
      await waitForSettle(cdp, 200);
      await cdp.send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'Escape',
        code: 'Escape',
        windowsVirtualKeyCode: 27,
        nativeVirtualKeyCode: 27,
      });
      await cdp.send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Escape',
        code: 'Escape',
        windowsVirtualKeyCode: 27,
        nativeVirtualKeyCode: 27,
      });
      await waitForSettle(cdp, 180);
    }

    const boseModalClose = await cdp.evalValue(`(() => {
      const dialog = document.querySelector('[data-case-modal][role="dialog"]');
      const rect = dialog ? dialog.getBoundingClientRect() : { width: 0, height: 0 };
      const closed = !dialog || rect.height === 0 || Boolean(dialog.closest('[hidden]'));
      const remainingIframes = document.querySelectorAll('iframe').length;
      const focusReturned = document.activeElement?.dataset?.verifyFocusMarker === 'bose-triptych-origin';
      return { closed, remainingIframes, focusReturned };
    })()`);

    report.checks.boseCinemaModal = {
      ok:
        Boolean(boseModalOpen.ok) &&
        Boolean(boseModalPlay.ok) &&
        boseModalClose.closed &&
        boseModalClose.remainingIframes === 0 &&
        boseModalClose.focusReturned,
      open: boseModalOpen,
      play: boseModalPlay,
      close: boseModalClose,
    };

    // Check 9: prefers-reduced-motion: reduce
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    await navigateAndWait(cdp, httpServer.baseUrl);
    const reducedMotionInfo = await cdp.evalValue(`(() => ({
      matches: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }))()`);
    report.checks.reducedMotion = {
      ok: reducedMotionInfo.matches && reducedMotionInfo.scrollWidth <= reducedMotionInfo.innerWidth,
      ...reducedMotionInfo,
    };

    // Check 10: Zero runtime/network errors
    report.checks.zeroRuntimeErrors = {
      ok:
        report.errors.consoleErrors.length === 0 &&
        report.errors.pageErrors.length === 0 &&
        report.errors.networkErrors.length === 0,
      consoleErrorCount: report.errors.consoleErrors.length,
      pageErrorCount: report.errors.pageErrors.length,
      networkErrorCount: report.errors.networkErrors.length,
    };

    const allChecksPass = Object.values(report.checks).every((c) => Boolean(c.ok));
    report.status = allChecksPass ? 'PASS' : 'FAIL';
  } catch (err) {
    report.status = 'FAIL';
    report.fatalError = err instanceof Error ? err.message : String(err);
  } finally {
    if (cdp) {
      try {
        await cdp.send('Browser.close');
      } catch {
        // ignore
      }
      cdp.close();
    }
    await new Promise((r) => setTimeout(r, 150));
    try {
      if (proc.exitCode === null) proc.kill();
    } catch {
      // ignore
    }
    await httpServer.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }

  finish(report, opts.shotsDir);
}

function finish(report, shotsDir) {
  try {
    fs.mkdirSync(shotsDir, { recursive: true });
    fs.writeFileSync(
      path.join(shotsDir, 'verify-report.json'),
      JSON.stringify(report, null, 2),
      'utf8',
    );
  } catch {
    // ignore
  }
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.status === 'PASS' ? 0 : 1);
}

main();
