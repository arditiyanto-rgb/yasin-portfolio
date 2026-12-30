#!/usr/bin/env node
/**
 * Deterministic end-to-end verification lever for yasin-portfolio.
 * Zero external dependencies. Uses Node 26 built-ins and raw CDP over WebSocket.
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
    minSections: 8,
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

/**
 * Minimal pure-Node PNG pixel variance analyzer (supports 8-bit RGB/RGBA PNGs from CDP screenshots).
 */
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
  await cdp.evalValue(
    `new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, ${ms}))))`,
  );
}

async function navigateAndWait(cdp, url) {
  const loaded = new Promise((resolve) => {
    const handler = () => resolve();
    cdp.on('Page.loadEventFired', handler);
  });
  await cdp.send('Page.navigate', { url });
  await Promise.race([loaded, new Promise((r) => setTimeout(r, 10000))]);
  await waitForSettle(cdp, 350);
}

async function saveShot(cdp, shotsDir, filename) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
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

    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '01-desktop-1440-dark.png'));

    // Check 1: Overflow across 3 viewports + deterministic viewport screenshots
    const overflowResults = {};
    const viewports = [
      { key: '1440x900', width: 1440, height: 900, mobile: false, shot: null },
      { key: '1024x768', width: 1024, height: 768, mobile: false, shot: '03-tablet-1024-dark.png' },
      { key: '390x844', width: 390, height: 844, mobile: true, shot: '04-mobile-390-dark.png' },
    ];

    for (const vp of viewports) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: 1,
        mobile: vp.mobile,
      });
      await waitForSettle(cdp, 220);
      const metrics = await cdp.evalValue(`(() => ({
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight
      }))()`);
      overflowResults[vp.key] = {
        ...metrics,
        ok: metrics.scrollWidth <= metrics.innerWidth,
      };
      if (vp.shot) {
        report.screenshots.push(await saveShot(cdp, opts.shotsDir, vp.shot));
      }
    }
    report.checks.responsiveOverflow = {
      ok: Object.values(overflowResults).every((r) => r.ok),
      viewports: overflowResults,
    };

    // Restore 1440x900 for functional & visual checks
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await waitForSettle(cdp, 220);

    // Check 2: WebGL / Canvas backing dimensions + isolated non-uniform rendered pixels
    const canvasInfo = await cdp.evalValue(`(() => {
      const canvases = Array.from(document.querySelectorAll('canvas'));
      const primary = document.querySelector('[data-hero-canvas]') || canvases[0];
      if (!primary) return { found: false, count: 0 };
      primary.setAttribute('data-verify-canvas-target', '1');
      const rect = primary.getBoundingClientRect();
      return {
        found: true,
        count: canvases.length,
        width: primary.width,
        height: primary.height,
        rect: {
          x: Math.max(0, Math.floor(rect.left)),
          y: Math.max(0, Math.floor(rect.top)),
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        },
        allHaveDimensions: canvases.every((c) => c.width > 0 && c.height > 0),
      };
    })()`);

    let canvasPixelAudit = { nonUniform: false, isolated: true };
    if (canvasInfo.found && canvasInfo.rect.width > 0 && canvasInfo.rect.height > 0) {
      await cdp.evalValue(`(() => {
        const s = document.createElement('style');
        s.id = '__verify-canvas-only';
        s.textContent = '* { visibility: hidden !important; } [data-verify-canvas-target] { visibility: visible !important; }';
        document.head.appendChild(s);
      })()`);
      await waitForSettle(cdp, 60);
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
        canvasPixelAudit = {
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

    report.checks.webglCanvas = {
      ok:
        Boolean(canvasInfo.found) &&
        canvasInfo.width > 0 &&
        canvasInfo.height > 0 &&
        Boolean(canvasInfo.allHaveDimensions) &&
        Boolean(canvasPixelAudit.nonUniform),
      canvasInfo,
      pixels: canvasPixelAudit,
    };

    // Check 3: Section landmarks count (>= minSections)
    const sectionAudit = await cdp.evalValue(`(() => {
      const sections = Array.from(document.querySelectorAll('section'));
      return sections.map((s, idx) => ({
        index: idx,
        id: s.id || null,
        heading: s.querySelector('h1,h2,h3')?.textContent?.trim() || null,
        height: Math.round(s.getBoundingClientRect().height),
      }));
    })()`);
    report.checks.sectionLandmarks = {
      ok:
        sectionAudit.length >= opts.minSections &&
        sectionAudit.every((s) => s.height > 0),
      requiredMin: opts.minSections,
      foundCount: sectionAudit.length,
      sections: sectionAudit,
    };

    // Check 4: Theme toggle (dark -> light -> reload persistence -> dark)
    const beforeTheme = await cdp.evalValue(`(() => {
      const cs = getComputedStyle(document.documentElement);
      const bodyCs = getComputedStyle(document.body);
      return {
        theme: document.documentElement.dataset.theme,
        bgVar: cs.getPropertyValue('--bg-canvas').trim() || cs.getPropertyValue('--bg').trim(),
        bodyBg: bodyCs.backgroundColor,
        stored: localStorage.getItem('yasin-theme'),
      };
    })()`);

    const clickedLight = await cdp.evalValue(`(() => {
      const btn = document.querySelector('[data-theme-toggle]') || document.querySelector('button[aria-label*="theme" i]');
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    await waitForSettle(cdp, 250);

    const afterLight = await cdp.evalValue(`(() => {
      const cs = getComputedStyle(document.documentElement);
      const bodyCs = getComputedStyle(document.body);
      return {
        theme: document.documentElement.dataset.theme,
        bgVar: cs.getPropertyValue('--bg-canvas').trim() || cs.getPropertyValue('--bg').trim(),
        bodyBg: bodyCs.backgroundColor,
        stored: localStorage.getItem('yasin-theme'),
      };
    })()`);

    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '02-desktop-1440-light.png'));

    await navigateAndWait(cdp, httpServer.baseUrl);
    const persistedLight = await cdp.evalValue(`({
      theme: document.documentElement.dataset.theme,
      stored: localStorage.getItem('yasin-theme'),
    })`);

    await cdp.evalValue(`(() => {
      const btn = document.querySelector('[data-theme-toggle]') || document.querySelector('button[aria-label*="theme" i]');
      if (btn) btn.click();
    })()`);
    await waitForSettle(cdp, 220);

    const backToDark = await cdp.evalValue(`({
      theme: document.documentElement.dataset.theme,
      stored: localStorage.getItem('yasin-theme'),
    })`);

    const cssVarChanged =
      !beforeTheme.bgVar || !afterLight.bgVar || beforeTheme.bgVar !== afterLight.bgVar;

    report.checks.themeToggle = {
      ok:
        clickedLight &&
        beforeTheme.theme === 'dark' &&
        afterLight.theme === 'light' &&
        afterLight.bodyBg !== beforeTheme.bodyBg &&
        cssVarChanged &&
        afterLight.stored === 'light' &&
        persistedLight.theme === 'light' &&
        backToDark.theme === 'dark' &&
        backToDark.stored === 'dark',
      beforeTheme,
      afterLight,
      persistedLight,
      backToDark,
    };

    // Check 5: Interactive Work View toggle (visual <-> index)
    const workToggle = await cdp.evalValue(`(() => {
      const idxBtn = document.querySelector('[data-work-view="index"]');
      const visBtn = document.querySelector('[data-work-view="visual"]');
      const container = document.querySelector('[data-works-container]');
      if (!idxBtn || !visBtn || !container) return { ok: false, reason: 'Missing work view elements' };

      const initialView = container.dataset.view;
      idxBtn.click();
      const indexView = container.dataset.view;
      const indexPressed = idxBtn.getAttribute('aria-pressed') === 'true' || idxBtn.dataset.active === 'true';

      visBtn.click();
      const visualView = container.dataset.view;
      const visualPressed = visBtn.getAttribute('aria-pressed') === 'true' || visBtn.dataset.active === 'true';

      return {
        ok: indexView === 'index' && indexPressed && visualView === 'visual' && visualPressed,
        initialView,
        indexView,
        visualView,
      };
    })()`);
    report.checks.workViewToggle = workToggle;

    // Check 6: Interactive Brand World switcher
    const brandSwitch = await cdp.evalValue(`(() => {
      const tabs = Array.from(document.querySelectorAll('[data-brand-world]'));
      const panel = document.querySelector('[data-brand-world-panel]');
      if (tabs.length < 2 || !panel) return { ok: false, reason: 'Need >=2 [data-brand-world] tabs and [data-brand-world-panel]' };

      const beforeActive = tabs.find((t) => t.getAttribute('aria-selected') === 'true' || t.dataset.active === 'true')?.dataset.brandWorld || null;
      const beforeText = panel.textContent.trim().slice(0, 120);
      const targetTab = tabs.find((t) => t.dataset.brandWorld !== beforeActive) || tabs[1];
      targetTab.click();

      const afterActive = targetTab.getAttribute('aria-selected') === 'true' || targetTab.dataset.active === 'true';
      const afterBrand = panel.dataset.activeBrand || targetTab.dataset.brandWorld;
      const afterText = panel.textContent.trim().slice(0, 120);

      return {
        ok: afterActive && afterBrand !== beforeActive && afterText !== beforeText,
        tabCount: tabs.length,
        beforeActive,
        afterBrand,
      };
    })()`);
    report.checks.brandWorldSwitcher = brandSwitch;

    // Check 7: Case-study modal open + Escape close + focus restoration
    const modalOpenInfo = await cdp.evalValue(`(() => {
      const triggers = Array.from(document.querySelectorAll('[data-project-open]')).filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      const trigger = triggers[0];
      if (!trigger) return { ok: false, reason: 'No visible [data-project-open] button found' };
      trigger.dataset.verifyFocusMarker = 'trigger-origin';
      trigger.focus();
      trigger.click();

      const dialog = document.querySelector('[data-case-modal][role="dialog"]') || document.querySelector('[role="dialog"]');
      if (!dialog) return { ok: false, reason: 'Dialog element missing after click' };
      const rect = dialog.getBoundingClientRect();
      const visible = rect.width > 0 && rect.height > 0 && !dialog.closest('[hidden]');
      return {
        ok: visible,
        projectId: trigger.dataset.projectOpen,
        dialogHeight: Math.round(rect.height),
      };
    })()`);

    if (modalOpenInfo.ok) {
      await waitForSettle(cdp, 180);
      report.screenshots.push(await saveShot(cdp, opts.shotsDir, '05-modal-open-dark.png'));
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

    const modalCloseInfo = await cdp.evalValue(`(() => {
      const dialog = document.querySelector('[data-case-modal][role="dialog"]') || document.querySelector('[role="dialog"]');
      const rect = dialog ? dialog.getBoundingClientRect() : { width: 0, height: 0 };
      const closed = !dialog || rect.height === 0 || Boolean(dialog.closest('[hidden]'));
      const focusReturned = document.activeElement?.dataset?.verifyFocusMarker === 'trigger-origin';
      return { closed, focusReturned, activeTag: document.activeElement?.tagName || null };
    })()`);

    report.checks.caseStudyModal = {
      ok: Boolean(modalOpenInfo.ok) && modalCloseInfo.closed && modalCloseInfo.focusReturned,
      open: modalOpenInfo,
      close: modalCloseInfo,
    };

    // Check 7b: Published count (6 published), compact #works, Bose YouTube modal embed + Escape close
    const boseRailInfo = await cdp.evalValue(`(() => {
      const worksSec = document.querySelector('#works');
      const rail = document.querySelector('.work-stage-rail');
      const railHead = document.querySelector('.work-rail-head')?.textContent?.trim() || '';
      const selectBtn = document.querySelector('[data-project-select="work-bose"]');
      if (!worksSec || !rail || !selectBtn) {
        return { ok: false, reason: 'Missing #works, .work-stage-rail, or work-bose selector' };
      }
      const worksHeight = Math.round(worksSec.getBoundingClientRect().height);
      selectBtn.click();
      const preview = document.querySelector('[data-work-stage-preview]');
      const activeProject = preview?.dataset?.activeProject || null;
      const posterImg = preview?.querySelector('img');
      return {
        ok: railHead.includes('6 published') && worksHeight <= 900 && activeProject === 'work-bose',
        railHead,
        worksHeight,
        activeProject,
        posterSrc: posterImg?.getAttribute('src') || null,
      };
    })()`);

    await waitForSettle(cdp, 250);

    const bosePosterLoaded = await cdp.evalValue(`(() => {
      const img = document.querySelector('[data-work-stage-preview] img');
      if (!img) return { ok: false, reason: 'Missing poster image' };
      return {
        ok: img.complete && img.naturalWidth === 1280 && img.naturalHeight === 720,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
      };
    })()`);

    const boseModalPlayInfo = await cdp.evalValue(`(() => {
      const trigger = document.querySelector('[data-work-stage-preview] [data-project-open="work-bose"]');
      if (!trigger) return { ok: false, reason: 'Missing work-bose stage open trigger' };
      trigger.dataset.verifyFocusMarker = 'bose-trigger-origin';
      trigger.focus();
      trigger.click();

      const playBtn = document.querySelector('[data-case-modal] [data-modal-play]');
      if (!playBtn) return { ok: false, reason: 'Missing [data-modal-play] inside work-bose modal' };
      playBtn.click();

      const iframe = document.querySelector('[data-case-modal] iframe.case-modal__iframe');
      if (!iframe) return { ok: false, reason: 'YouTube iframe did not mount after play click' };
      const rect = iframe.getBoundingClientRect();
      const focusOnClose = document.activeElement?.hasAttribute('data-modal-close') || false;
      return {
        ok:
          iframe.src.startsWith('https://www.youtube-nocookie.com/embed/mWx6C7vl9OE') &&
          rect.width > 0 &&
          rect.height > 0 &&
          focusOnClose,
        iframeSrc: iframe.src,
        iframeWidth: Math.round(rect.width),
        iframeHeight: Math.round(rect.height),
        focusOnClose,
        activeTag: document.activeElement?.tagName || null,
      };
    })()`);

    if (boseModalPlayInfo.ok) {
      await waitForSettle(cdp, 250);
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
      await waitForSettle(cdp, 200);
    }

    const boseModalCloseInfo = await cdp.evalValue(`(() => {
      const dialog = document.querySelector('[data-case-modal][role="dialog"]');
      const rect = dialog ? dialog.getBoundingClientRect() : { width: 0, height: 0 };
      const closed = !dialog || rect.height === 0 || Boolean(dialog.closest('[hidden]'));
      const remainingIframes = document.querySelectorAll('iframe').length;
      const focusReturned = document.activeElement?.dataset?.verifyFocusMarker === 'bose-trigger-origin';
      return { closed, remainingIframes, focusReturned };
    })()`);

    report.checks.boseCommercialModal = {
      ok:
        Boolean(boseRailInfo.ok) &&
        Boolean(bosePosterLoaded.ok) &&
        Boolean(boseModalPlayInfo.ok) &&
        boseModalCloseInfo.closed &&
        boseModalCloseInfo.remainingIframes === 0 &&
        boseModalCloseInfo.focusReturned,
      rail: boseRailInfo,
      poster: bosePosterLoaded,
      play: boseModalPlayInfo,
      close: boseModalCloseInfo,
    };

    // Check 8: prefers-reduced-motion: reduce
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    await navigateAndWait(cdp, httpServer.baseUrl);

    const reducedMotionInfo = await cdp.evalValue(`(() => ({
      matches: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }))()`);
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '06-reduced-motion-dark.png'));
    report.checks.reducedMotion = {
      ok: reducedMotionInfo.matches && reducedMotionInfo.scrollWidth <= reducedMotionInfo.innerWidth,
      ...reducedMotionInfo,
    };

    // Check 9: Zero runtime/network errors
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
        // ignore if already closing
      }
      cdp.close();
    }
    await new Promise((r) => setTimeout(r, 150));
    try {
      if (proc.exitCode === null) proc.kill();
    } catch {
      // already exited
    }
    await httpServer.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore locked file cleanup races on Windows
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
    // ignore report write failure
  }
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.status === 'PASS' ? 0 : 1);
}

main();
