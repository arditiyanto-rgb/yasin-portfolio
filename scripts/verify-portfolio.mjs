#!/usr/bin/env node
/**
 * End-to-end verification lever for True Maximum Bleed yasin-portfolio.
 * Zero external dependencies. Uses Node built-ins and raw CDP over WebSocket.
 *
 * Usage:
 *   node scripts/verify-portfolio.mjs [--shots <dir>] [--skip-build]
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
    skipBuild: false,
    subpath: '/yasin-portfolio/',
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--shots' && argv[i + 1]) {
      opts.shotsDir = path.resolve(argv[++i]);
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

  const hasMonoFontFile = fileEntries.some((f) => /jetbrains|mono/i.test(f.path));

  const TEXT_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.txt', '.json', '.webmanifest', '.svg']);
  const monoTextHits = [];
  for (const filePath of allFiles) {
    const ext = path.extname(filePath).toLowerCase();
    if (!TEXT_EXTS.has(ext)) continue;
    const text = fs.readFileSync(filePath, 'utf8');
    const rel = path.relative(DIST_DIR, filePath).replaceAll('\\', '/');
    if (/jetbrains|monospace/i.test(text)) {
      monoTextHits.push(rel);
    }
  }

  const refs = [];
  const html = fs.readFileSync(indexPath, 'utf8');
  const attrRegex =
    /<(?:img|script|source)\b[^>]*\bsrc=["']([^"']+)["']|<link\b[^>]*\bhref=["']([^"']+)["']/gi;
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

  for (const filePath of allFiles) {
    if (path.extname(filePath).toLowerCase() !== '.js') continue;
    const js = fs.readFileSync(filePath, 'utf8');
    const relJs = path.relative(DIST_DIR, filePath).replaceAll('\\', '/');
    const jsAssetRegex = /["'](\.\/(?:logos|plates|fonts)\/[^"']+\.[a-z0-9]+)["']/gi;
    let jm;
    while ((jm = jsAssetRegex.exec(js)) !== null) {
      refs.push({ source: 'index.html', raw: jm[1], fromJs: relJs });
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
    ok:
      missingReferences.length === 0 &&
      fileEntries.length > 0 &&
      !hasMonoFontFile &&
      monoTextHits.length === 0,
    hasMonoFontFile,
    monoTextHits,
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

function analyzePngPixels(pngBuffer, crop = null) {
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

  const x0 = crop ? Math.max(0, Math.min(width - 1, Math.floor(crop.x))) : 0;
  const y0 = crop ? Math.max(0, Math.min(height - 1, Math.floor(crop.y))) : 0;
  const x1 = crop ? Math.max(x0 + 1, Math.min(width, Math.floor(crop.x + crop.width))) : width;
  const y1 = crop ? Math.max(y0 + 1, Math.min(height, Math.floor(crop.y + crop.height))) : height;
  const cropW = x1 - x0;
  const cropH = y1 - y0;

  const stepX = Math.max(1, Math.floor(cropW / 64));
  const stepY = Math.max(1, Math.floor(cropH / 48));
  const buckets = new Set();
  const lumas = [];
  let minLuma = 255;
  let maxLuma = 0;

  for (let y = y0; y < y1; y += stepY) {
    const rowStart = y * stride;
    for (let x = x0; x < x1; x += stepX) {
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
    width: cropW,
    height: cropH,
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

async function waitForHeroGpu(cdp, timeoutMs = 6000) {
  return cdp.evalValue(`new Promise((resolve) => {
    const deadline = performance.now() + ${timeoutMs};
    const check = () => {
      const stage = document.querySelector('[data-hero-stage]');
      if (stage && stage.classList.contains('is-gpu-active')) {
        setTimeout(() => resolve(true), 240);
        return;
      }
      if (performance.now() >= deadline) {
        resolve(false);
        return;
      }
      setTimeout(check, 60);
    };
    check();
  })`);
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

async function auditCanvasPixels(cdp, selector) {
  const info = await cdp.evalValue(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return { found: false };
    el.scrollIntoView({ behavior: 'instant', block: 'center' });
    return { found: true };
  })()`);
  if (!info.found) return { found: false, nonUniform: false };
  await waitForSettle(cdp, 380);

  const rect = await cdp.evalValue(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const left = Math.max(0, Math.floor(r.left));
    const top = Math.max(0, Math.floor(r.top));
    const right = Math.min(window.innerWidth, Math.floor(r.right));
    const bottom = Math.min(window.innerHeight, Math.floor(r.bottom));
    return {
      x: left,
      y: top,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top),
      canvasW: el.width,
      canvasH: el.height,
    };
  })()`);

  if (!rect || rect.width < 10 || rect.height < 10) {
    return { found: true, nonUniform: false, rect };
  }

  const viewportShot = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
  });
  return {
    found: true,
    canvasSize: [rect.canvasW, rect.canvasH],
    ...analyzePngPixels(Buffer.from(viewportShot.data, 'base64'), rect),
  };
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

  report.steps.distAssets = auditDistAssets();
  if (!report.steps.distAssets.ok) {
    finish(report, opts.shotsDir);
    return;
  }

  const browser = findBrowserExecutable();
  if (!browser) {
    report.steps.browser = {
      ok: false,
      error: 'No Chromium/Chrome/Edge executable detected.',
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

    // Desktop 1440x900 Dark Baseline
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
    const heroGpuMounted = await waitForHeroGpu(cdp, 6500);

    // Shot 1: Hero Dark
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '01-hero-dark.png'));

    // Check 1: Tab Title ('Yasin'), Minimalist White Rounded-Square Favicon & Manifest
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
      const manRes = await fetch(new URL('./site.webmanifest', location.href));
      const man = manRes.ok ? await manRes.json() : null;

      return {
        title: document.title,
        oneWord: document.title === 'Yasin',
        favHref: href,
        favOk,
        favWhiteSquare: favSvg.includes('rx="7.5"') && favSvg.includes('fill="#ffffff"') && !favSvg.includes('<path'),
        manifestOk: Boolean(man && man.name === 'Yasin' && man.short_name === 'Yasin'),
      };
    })()`);

    report.checks.titleAndFavicon = {
      ok: Boolean(tabMeta.oneWord && tabMeta.favOk && tabMeta.favWhiteSquare && tabMeta.manifestOk),
      ...tabMeta,
    };

    // Check 2: ZERO Monospace Computed Font-Family & ZERO <header> Top Navbar
    const chromeAndFonts = await cdp.evalValue(`(() => {
      const monoHits = [];
      for (const el of document.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const ff = getComputedStyle(el).fontFamily || '';
        if (/mono|jetbrains|consolas|menlo|courier/i.test(ff)) {
          monoHits.push({ tag: el.tagName, cls: el.className?.toString?.() || '', ff });
        }
      }
      const headerCount = document.querySelectorAll('header').length;
      const themeBtn = document.querySelector('button.bl-theme[data-act="theme"]');
      const themeRect = themeBtn ? themeBtn.getBoundingClientRect() : null;
      const bodyText = document.body.innerText || '';
      const hasEmEnDash = /[—–]/.test(bodyText);

      return {
        monoCount: monoHits.length,
        monoSample: monoHits.slice(0, 5),
        headerCount,
        floatingThemeOk: Boolean(themeRect && Math.round(themeRect.width) === 40 && Math.round(themeRect.height) === 40),
        hasEmEnDash,
      };
    })()`);

    report.checks.zeroMonoAndZeroNavbar = {
      ok:
        chromeAndFonts.monoCount === 0 &&
        chromeAndFonts.headerCount === 0 &&
        chromeAndFonts.floatingThemeOk &&
        !chromeAndFonts.hasEmEnDash,
      ...chromeAndFonts,
    };

    // Check 3: All 6 Brand Logos + 18 Triptych Stills + Portrait Loaded
    const imageAudit = await cdp.evalValue(`(async () => {
      const imgs = Array.from(document.querySelectorAll('img'));
      await Promise.all(imgs.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise((r) => { img.onload = r; img.onerror = r; setTimeout(r, 4000); });
      }));
      const triptychImgs = Array.from(document.querySelectorAll('.bl-triptych__img'));
      const portraitImg = document.querySelector('.bl-plate__img');
      const logoSrcs = new Set(
        Array.from(document.querySelectorAll('img.bl-logo'))
          .filter((img) => img.complete && img.naturalWidth > 0)
          .map((img) => img.getAttribute('src')),
      );
      const broken = imgs
        .filter((img) => !img.complete || img.naturalWidth === 0)
        .map((img) => img.getAttribute('src'));

      return {
        totalImages: imgs.length,
        triptychCount: triptychImgs.length,
        uniqueLogosLoaded: Array.from(logoSrcs).sort(),
        uniqueLogoCount: logoSrcs.size,
        portraitOk: Boolean(portraitImg && portraitImg.complete && portraitImg.naturalWidth > 0),
        brokenCount: broken.length,
        broken,
      };
    })()`);

    report.checks.mediaAndLogos = {
      ok:
        imageAudit.triptychCount === 18 &&
        imageAudit.uniqueLogoCount === 6 &&
        imageAudit.portraitOk &&
        imageAudit.brokenCount === 0,
      ...imageAudit,
    };

    // Check 4: Section Landmarks & Experience Grid
    const structureAudit = await cdp.evalValue(`(() => {
      const sections = Array.from(document.querySelectorAll('main > section')).map((s) => ({
        id: s.id,
        height: Math.round(s.getBoundingClientRect().height),
      }));
      const worksCount = document.querySelectorAll('.bl-work').length;
      const expCount = document.querySelectorAll('.bl-os-cell').length;
      const brandWallCount = document.querySelectorAll('.bl-brand-cell').length;
      const footerExists = Boolean(document.querySelector('footer.bl-foot'));

      return { sections, worksCount, expCount, brandWallCount, footerExists };
    })()`);

    report.checks.sectionStructure = {
      ok:
        structureAudit.sections.length === 5 &&
        structureAudit.sections.every((s) => s.height > 0) &&
        structureAudit.worksCount === 6 &&
        structureAudit.expCount === 6 &&
        structureAudit.brandWallCount === 6 &&
        structureAudit.footerExists,
      ...structureAudit,
    };

    // Shot 3: Selected Works (Dark)
    await cdp.evalValue(`document.getElementById('works')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await waitForSettle(cdp, 250);
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '03-works-dark.png'));

    // Check 5: Bleed Darkroom (6 brand plates + 7 stackable FX + curve drag + split drag)
    await cdp.evalValue(`document.getElementById('darkroom')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await waitForSettle(cdp, 450);

    const darkroomAudit = await cdp.evalValue(`(async () => {
      const tabs = Array.from(document.querySelectorAll('[data-darkroom-brand]'));
      const stage = document.querySelector('[data-darkroom-stage]');
      const splitEl = document.querySelector('[data-darkroom-split]');
      const fxBtns = Array.from(document.querySelectorAll('[data-darkroom-fx]'));
      const knots = Array.from(document.querySelectorAll('.bd-curve-knot'));

      if (tabs.length !== 6 || fxBtns.length !== 7 || !stage || !splitEl || knots.length !== 2) {
        return { ok: false, reason: 'Missing darkroom controls' };
      }

      const defaultActiveFx = fxBtns
        .filter((b) => b.getAttribute('aria-pressed') === 'true')
        .map((b) => b.dataset.darkroomFx);

      const visitedBrands = [];
      for (const tab of tabs) {
        tab.click();
        await new Promise((r) => setTimeout(r, 220));
        visitedBrands.push({
          id: tab.dataset.darkroomBrand,
          selected: tab.getAttribute('aria-selected') === 'true',
          stageBrand: stage.dataset.activeBrand,
        });
      }

      // Select Breville (rich warm highlights & contrast) for Darkroom showcase
      const brevilleTab = tabs.find((t) => t.dataset.darkroomBrand === 'breville');
      brevilleTab?.click();
      await new Promise((r) => setTimeout(r, 320));

      // Stack Fluted Glass + Grain on top of Curves + Halation
      const flutedBtn = fxBtns.find((b) => b.dataset.darkroomFx === 'fluted');
      const grainBtn = fxBtns.find((b) => b.dataset.darkroomFx === 'grain');
      flutedBtn?.click();
      grainBtn?.click();
      await new Promise((r) => setTimeout(r, 220));
      const stackedActiveFx = fxBtns
        .filter((b) => b.getAttribute('aria-pressed') === 'true')
        .map((b) => b.dataset.darkroomFx);

      // Drag / nudge curve knot 1 upward via keyboard + verify aria-valuenow changes
      const knot0 = knots[0];
      const beforeKnotVal = Number(knot0.getAttribute('aria-valuenow'));
      knot0.focus();
      knot0.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', shiftKey: true, bubbles: true }));
      await new Promise((r) => setTimeout(r, 120));
      const afterKnotVal = Number(knot0.getAttribute('aria-valuenow'));

      // Nudge split slider via ArrowRight
      const beforeSplit = Number(splitEl.getAttribute('aria-valuenow'));
      splitEl.focus();
      splitEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await new Promise((r) => setTimeout(r, 160));
      const afterSplit = Number(splitEl.getAttribute('aria-valuenow'));

      // Verify histogram path rendered non-empty
      const histPaths = Array.from(document.querySelectorAll('.bd-curve-svg path'));
      const histFilled = histPaths.some((p) => (p.getAttribute('d') || '').length > 40 && p.getAttribute('fill') !== 'none');

      // Re-align darkroom top cleanly so full stage + 7 switches + curve/histogram frame cleanly
      document.getElementById('darkroom')?.scrollIntoView({ behavior: 'instant', block: 'start' });
      window.scrollBy(0, -14);

      return {
        ok:
          visitedBrands.length === 6 &&
          visitedBrands.every((v) => v.selected && v.stageBrand === v.id) &&
          defaultActiveFx.includes('curves') &&
          defaultActiveFx.includes('halation') &&
          stackedActiveFx.includes('curves') &&
          stackedActiveFx.includes('halation') &&
          stackedActiveFx.includes('fluted') &&
          stackedActiveFx.includes('grain') &&
          afterKnotVal > beforeKnotVal &&
          afterSplit > beforeSplit &&
          histFilled,
        defaultActiveFx,
        stackedActiveFx,
        beforeKnotVal,
        afterKnotVal,
        beforeSplit,
        afterSplit,
        histFilled,
      };
    })()`);

    report.checks.darkroomInteractive = darkroomAudit;

    // Shot 4: Darkroom (Dark, showing stacked Curves + Halation + Fluted Glass + Grain + live curve/histogram)
    await waitForSettle(cdp, 350);
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '04-darkroom-dark.png'));

    // Check 6: Optical Shader Workbench (Chromatic Glass -> Liquid Metal + 3 synced dials)
    await cdp.evalValue(`document.getElementById('optics')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await waitForSettle(cdp, 450);

    // Shot 5: Bench Chromatic Glass (Dark)
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '05-bench-chromatic-dark.png'));

    const benchAudit = await cdp.evalValue(`(async () => {
      const radios = Array.from(document.querySelectorAll('[data-bench-shader]'));
      const readLabels = () => Array.from(document.querySelectorAll('.bl-dial label')).map((l) => l.textContent.trim());
      const initialLabels = readLabels();

      const liquidBtn = radios.find((r) => r.dataset.benchShader === 'liquid-metal');
      if (!liquidBtn) return { ok: false, reason: 'Missing liquid-metal radio' };
      liquidBtn.click();
      await new Promise((r) => setTimeout(r, 320));

      const liquidLabels = readLabels();
      const firstSlider = document.querySelector('[data-bench-param="0"]');
      const firstOut = document.querySelector('[data-bench-output="0"]');
      const beforeVal = firstOut?.textContent?.trim();
      if (firstSlider) {
        firstSlider.value = '3.6';
        firstSlider.dispatchEvent(new Event('input', { bubbles: true }));
      }
      await new Promise((r) => setTimeout(r, 150));
      const afterVal = firstOut?.textContent?.trim();

      return {
        ok:
          radios.length === 5 &&
          initialLabels.join(',') === 'Flutes,Dispersion,Frost' &&
          liquidBtn.getAttribute('aria-checked') === 'true' &&
          liquidLabels.join(',') === 'Scale,Contrast,Dispersion' &&
          afterVal === '3.6' &&
          afterVal !== beforeVal,
        initialLabels,
        liquidLabels,
        beforeVal,
        afterVal,
      };
    })()`);

    report.checks.benchInteractive = benchAudit;

    // Shot 6: Bench Liquid Metal (Dark)
    await waitForSettle(cdp, 250);
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '06-bench-liquid-dark.png'));

    // Return bench to Chromatic Glass
    await cdp.evalValue(`document.querySelector('[data-bench-shader="chromatic-glass"]')?.click()`);

    // Shot 7: About & Experience (Dark)
    await cdp.evalValue(`document.getElementById('about')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await waitForSettle(cdp, 250);
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '07-about-dark.png'));

    // Check 7: 0 rAF/sec Offscreen at Footer (all 3 WebGL2 engines asleep!)
    await cdp.evalValue(`window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })`);
    await waitForSettle(cdp, 550);
    const offscreenRaf = await cdp.evalValue(`(async () => {
      const start = window.__verifyRafCalls || 0;
      await new Promise((r) => setTimeout(r, 850));
      const end = window.__verifyRafCalls || 0;

      return { start, end, delta: end - start };
    })()`);

    report.checks.offscreenZeroRaf = {
      ok: offscreenRaf.delta === 0,
      ...offscreenRaf,
    };

    // Check 8: All 3 WebGL2 Engines Non-Uniform Pixels
    const heroPixels = await auditCanvasPixels(cdp, '[data-hero-canvas]');
    const darkroomPixels = await auditCanvasPixels(cdp, '[data-darkroom-canvas]');
    const benchPixels = await auditCanvasPixels(cdp, '[data-bench-canvas]');
    report.checks.threeWebglEngines = {
      ok:
        heroGpuMounted &&
        Boolean(heroPixels.nonUniform) &&
        Boolean(darkroomPixels.nonUniform) &&
        Boolean(benchPixels.nonUniform),
      heroGpuMounted,
      heroPixels,
      darkroomPixels,
      benchPixels,
    };

    // Check 9: Theme Toggle (Dark -> Light -> Reload -> Dark) + Light Screenshots
    await cdp.evalValue(`window.scrollTo({ top: 0, left: 0, behavior: 'instant' })`);
    await waitForSettle(cdp, 220);

    const beforeTheme = await cdp.evalValue(`({
      theme: document.documentElement.dataset.theme,
      bodyBg: getComputedStyle(document.body).backgroundColor,
    })`);

    await cdp.evalValue(`document.querySelector('[data-act="theme"]')?.click()`);
    await waitForSettle(cdp, 380);

    const afterLight = await cdp.evalValue(`({
      theme: document.documentElement.dataset.theme,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      stored: localStorage.getItem('yasin-theme'),
    })`);

    // Shot 2: Hero Light
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '02-hero-light.png'));

    // Shot 8: About Light + Footer Light
    await cdp.evalValue(`document.getElementById('about')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await waitForSettle(cdp, 250);
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '08-about-light.png'));

    await cdp.evalValue(`window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })`);
    await waitForSettle(cdp, 200);
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '08b-footer-light.png'));

    await navigateAndWait(cdp, httpServer.baseUrl);
    await waitForHeroGpu(cdp, 6500);
    const persistedLight = await cdp.evalValue(`({
      theme: document.documentElement.dataset.theme,
      stored: localStorage.getItem('yasin-theme'),
    })`);

    await cdp.evalValue(`document.querySelector('[data-act="theme"]')?.click()`);
    await waitForSettle(cdp, 260);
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

    // Check 10: Bose Modal Click-to-Play + Focus Retention + Escape Teardown
    await cdp.evalValue(`document.getElementById('works')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await waitForSettle(cdp, 200);

    const boseOpen = await cdp.evalValue(`(() => {
      const trigger = document.querySelector('.bl-triptych__btn[data-project-open="work-bose"]');
      if (!trigger) return { ok: false, reason: 'Missing Bose triptych button' };
      trigger.dataset.verifyOrigin = 'bose-origin';
      trigger.focus();
      trigger.click();
      const dialog = document.querySelector('[data-case-modal][role="dialog"]');
      const playBtn = dialog?.querySelector('[data-modal-play]');

      return {
        ok: Boolean(dialog && playBtn) && document.querySelectorAll('iframe').length === 0,
        preIframes: document.querySelectorAll('iframe').length,
      };
    })()`);

    await waitForSettle(cdp, 200);
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '09-bose-modal-dark.png'));

    const bosePlay = await cdp.evalValue(`(() => {
      const playBtn = document.querySelector('[data-case-modal] [data-modal-play]');
      if (!playBtn) return { ok: false };
      playBtn.click();
      const iframe = document.querySelector('[data-case-modal] iframe.cinema-modal__iframe');
      if (!iframe) return { ok: false, reason: 'iframe missing' };
      const r = iframe.getBoundingClientRect();
      const focusOnClose = document.activeElement?.hasAttribute('data-modal-close') || false;

      return {
        ok:
          iframe.src.startsWith('https://www.youtube-nocookie.com/embed/mWx6C7vl9OE') &&
          r.width > 0 &&
          r.height > 0 &&
          focusOnClose,
        iframeSrc: iframe.src,
        focusOnClose,
      };
    })()`);

    if (bosePlay.ok) {
      await waitForSettle(cdp, 180);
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

    const boseClose = await cdp.evalValue(`(() => {
      const dialog = document.querySelector('[data-case-modal][role="dialog"]');
      const closed = !dialog || Boolean(dialog.closest('[hidden]'));

      return {
        closed,
        remainingIframes: document.querySelectorAll('iframe').length,
        focusReturned: document.activeElement?.dataset?.verifyOrigin === 'bose-origin',
      };
    })()`);

    report.checks.boseModal = {
      ok:
        Boolean(boseOpen.ok) &&
        Boolean(bosePlay.ok) &&
        boseClose.closed &&
        boseClose.remainingIframes === 0 &&
        boseClose.focusReturned,
      boseOpen,
      bosePlay,
      boseClose,
    };

    // Check 11: Responsive 0 Overflow Across 1440, 1024, 390, 320 (Dark & Light) + Mobile Screenshots
    const overflowResults = {};
    const viewports = [
      { key: '1440x900-dark', width: 1440, height: 900, mobile: false, theme: 'dark' },
      { key: '1440x900-light', width: 1440, height: 900, mobile: false, theme: 'light' },
      { key: '1024x768-dark', width: 1024, height: 768, mobile: false, theme: 'dark' },
      { key: '1024x768-light', width: 1024, height: 768, mobile: false, theme: 'light' },
      { key: '390x844-dark', width: 390, height: 844, mobile: true, theme: 'dark' },
      { key: '390x844-light', width: 390, height: 844, mobile: true, theme: 'light' },
      { key: '320x568-dark', width: 320, height: 568, mobile: true, theme: 'dark' },
      { key: '320x568-light', width: 320, height: 568, mobile: true, theme: 'light' },
    ];

    for (const vp of viewports) {
      await cdp.evalValue(`(() => {
        if (document.documentElement.dataset.theme !== '${vp.theme}') {
          document.querySelector('[data-act="theme"]')?.click();
        }
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      })()`);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: 1,
        mobile: vp.mobile,
      });
      await waitForSettle(cdp, 300);

      const m = await cdp.evalValue(`(() => ({
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
      }))()`);

      overflowResults[vp.key] = {
        ...m,
        ok: m.scrollWidth <= m.innerWidth && m.bodyScrollWidth <= m.innerWidth,
      };

      if (vp.key === '390x844-dark') {
        report.screenshots.push(await saveShot(cdp, opts.shotsDir, '10-mobile-390-hero-dark.png'));
        await cdp.evalValue(`document.getElementById('about')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
        await waitForSettle(cdp, 220);
        report.screenshots.push(await saveShot(cdp, opts.shotsDir, '11-mobile-390-about-dark.png'));
      }
    }

    report.checks.responsiveOverflow = {
      ok: Object.values(overflowResults).every((r) => r.ok),
      viewports: overflowResults,
    };

    // Check 11b: Ultra-narrow 320x568 Regression Suite (Hero Light clearance, Darkroom Buds gutter, Modal single-line Play & Eyebrow)
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 320,
      height: 568,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await cdp.evalValue(`(() => {
      if (document.documentElement.dataset.theme !== 'light') {
        document.querySelector('[data-act="theme"]')?.click();
      }
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    })()`);
    await waitForSettle(cdp, 420);
    const mobile320Hero = await cdp.evalValue(`(() => {
      const themeSvg = document.querySelector('button.bl-theme svg');
      const themeRect = themeSvg ? themeSvg.getBoundingClientRect() : null;
      const yasSpan = document.querySelector('.bl-word span');
      let sTop = null;
      if (yasSpan && yasSpan.firstChild) {
        const range = document.createRange();
        range.setStart(yasSpan.firstChild, 2);
        range.setEnd(yasSpan.firstChild, 3);
        const sRect = range.getBoundingClientRect();
        // Lowercase 's' ink top sits ~34% down from the font em-box top in Inter Variable
        sTop = sRect.top + sRect.height * 0.34;
      }
      return {
        scrollY: Math.round(window.scrollY),
        themeBottom: themeRect ? Number(themeRect.bottom.toFixed(1)) : null,
        sInkTopEst: sTop !== null ? Number(sTop.toFixed(1)) : null,
        ok:
          Math.round(window.scrollY) === 0 &&
          themeRect !== null &&
          sTop !== null &&
          themeRect.bottom < sTop,
      };
    })()`);
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '13-mobile-320-hero-light.png'));

    const mobile320Darkroom = await cdp.evalValue(`(async () => {
      const darkroom = document.getElementById('darkroom');
      darkroom?.scrollIntoView({ behavior: 'instant', block: 'start' });
      const budsTab = document.querySelector('[data-darkroom-brand="buds"]');
      budsTab?.click();
      await new Promise((r) => setTimeout(r, 360));
      const maxAllowedRight = window.innerWidth - 16;
      const clipped = [];
      for (const el of darkroom ? darkroom.querySelectorAll('*') : []) {
        if (el.classList.contains('bl-crop') || el.classList.contains('sr-only')) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.right > maxAllowedRight + 0.5) {
          clipped.push({ tag: el.tagName, cls: el.className?.toString?.() || '', right: Number(r.right.toFixed(1)) });
        }
      }
      const metaRect = document.querySelector('[data-darkroom-meta]')?.getBoundingClientRect();
      return {
        ok: clipped.length === 0,
        maxAllowedRight,
        metaRight: metaRect ? Number(metaRect.right.toFixed(1)) : null,
        clipped: clipped.slice(0, 5),
      };
    })()`);

    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '14-mobile-320-darkroom-buds.png'));

    const mobile320Modal = await cdp.evalValue(`(async () => {
      const trigger = document.querySelector('.bl-triptych__btn[data-project-open="work-bose"]');
      trigger?.click();
      await new Promise((r) => setTimeout(r, 220));
      const playBtn = document.querySelector('[data-case-modal] [data-modal-play]');
      const playRect = playBtn?.getBoundingClientRect();
      const playSpan = playBtn?.querySelector('span');
      const playRange = document.createRange();
      let playLines = 0;
      if (playSpan && playSpan.firstChild) {
        playRange.selectNodeContents(playSpan);
        playLines = playRange.getClientRects().length;
      }
      const eyebrow = document.querySelector('.cinema-modal__eyebrow');
      const eyebrowRect = eyebrow?.getBoundingClientRect();
      const eyebrowChildTops = eyebrow
        ? Array.from(eyebrow.children).map((c) => Math.round(c.getBoundingClientRect().top + c.getBoundingClientRect().height * 0.5))
        : [];
      const maxCenterSpread = eyebrowChildTops.length >= 2
        ? Math.max(...eyebrowChildTops) - Math.min(...eyebrowChildTops)
        : 0;
      return {
        ok:
          Boolean(playRect && playRect.height <= 56 && playLines === 1) &&
          Boolean(eyebrowRect && eyebrowRect.height <= 28 && maxCenterSpread <= 6),
        playHeight: playRect ? Math.round(playRect.height) : null,
        playLines,
        eyebrowHeight: eyebrowRect ? Math.round(eyebrowRect.height) : null,
        maxCenterSpread,
      };
    })()`);

    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '15-mobile-320-modal-light.png'));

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
    await waitForSettle(cdp, 160);

    report.checks.mobile320Regressions = {
      ok: Boolean(mobile320Hero.ok && mobile320Darkroom.ok && mobile320Modal.ok),
      hero: mobile320Hero,
      darkroom: mobile320Darkroom,
      modal: mobile320Modal,
    };

    // Check 12: prefers-reduced-motion: reduce (layout + 0 onscreen rAF/sec)
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    await navigateAndWait(cdp, httpServer.baseUrl);
    await waitForHeroGpu(cdp, 6500);
    await waitForSettle(cdp, 250);
    const reducedMotionInfo = await cdp.evalValue(`(async () => {
      const start = window.__verifyRafCalls || 0;
      await new Promise((r) => setTimeout(r, 600));
      const end = window.__verifyRafCalls || 0;
      return {
        matches: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        onscreenRafDelta: end - start,
      };
    })()`);
    report.checks.reducedMotion = {
      ok:
        reducedMotionInfo.matches &&
        reducedMotionInfo.scrollWidth <= reducedMotionInfo.innerWidth &&
        reducedMotionInfo.onscreenRafDelta === 0,
      ...reducedMotionInfo,
    };

    // Check 13: WebGL2 context-loss 2D fallback (Darkroom & Bench swap to working 2D canvas)
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
    });
    await navigateAndWait(cdp, httpServer.baseUrl);
    await waitForHeroGpu(cdp, 6500);
    await cdp.evalValue(`document.getElementById('darkroom')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await waitForSettle(cdp, 350);
    const darkLoss = await cdp.evalValue(`(() => {
      const before = document.querySelector('[data-darkroom-canvas]');
      const gl = before?.getContext('webgl2');
      const ext = gl?.getExtension('WEBGL_lose_context');
      if (!before || !ext) return { skipped: true, ok: false };
      ext.loseContext();
      return { triggered: true };
    })()`);
    await waitForSettle(cdp, 220);
    const darkAfterLoss = await cdp.evalValue(`(() => {
      const after = document.querySelector('[data-darkroom-canvas]');
      const ctx = after?.getContext('2d');
      return { hasCanvas: Boolean(after), has2dCtx: Boolean(ctx), w: after?.width || 0, h: after?.height || 0 };
    })()`);
    const darkFallbackPixels = await auditCanvasPixels(cdp, '[data-darkroom-canvas]');

    await cdp.evalValue(`document.getElementById('optics')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await waitForSettle(cdp, 350);
    const benchLoss = await cdp.evalValue(`(() => {
      const before = document.querySelector('[data-bench-canvas]');
      const gl = before?.getContext('webgl2');
      const ext = gl?.getExtension('WEBGL_lose_context');
      if (!before || !ext) return { skipped: true, ok: false };
      ext.loseContext();
      return { triggered: true };
    })()`);
    await waitForSettle(cdp, 220);
    const benchAfterLoss = await cdp.evalValue(`(() => {
      const after = document.querySelector('[data-bench-canvas]');
      const ctx = after?.getContext('2d');
      return { hasCanvas: Boolean(after), has2dCtx: Boolean(ctx), w: after?.width || 0, h: after?.height || 0 };
    })()`);
    const benchFallbackPixels = await auditCanvasPixels(cdp, '[data-bench-canvas]');

    report.checks.webglContextLossFallback = {
      ok:
        Boolean(darkLoss.triggered) &&
        darkAfterLoss.has2dCtx &&
        Boolean(darkFallbackPixels.nonUniform) &&
        Boolean(benchLoss.triggered) &&
        benchAfterLoss.has2dCtx &&
        Boolean(benchFallbackPixels.nonUniform),
      darkAfterLoss,
      darkFallbackPixels,
      benchAfterLoss,
      benchFallbackPixels,
    };

    // Shot 12: Favicon Visual Preview (16px, 32px, 64px on dark & light browser tabs)
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 640,
      height: 260,
      deviceScaleFactor: 2,
      mobile: false,
    });
    const favUrl = new URL('./favicon.svg', httpServer.baseUrl).href;
    await cdp.evalValue(`(() => {
      document.documentElement.innerHTML = \`
        <head><link rel="icon" type="image/svg+xml" href="${favUrl}" /><style>
          body { margin: 0; font-family: system-ui, sans-serif; display: grid; grid-template-columns: 1fr 1fr; height: 260px; }
          .pane { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 20px; }
          .dark { background: #1f2023; color: #f3efe6; }
          .light { background: #dee1e6; color: #121213; }
          .tab { display: inline-flex; align-items: center; gap: 8px; padding: 8px 18px 8px 12px; border-radius: 8px 8px 0 0; font-size: 13px; font-weight: 500; }
          .dark .tab { background: #323639; }
          .light .tab { background: #ffffff; box-shadow: 0 1px 3px rgba(0,0,0,0.08); }
          .sizes { display: flex; align-items: center; gap: 18px; }
        </style></head>
        <body>
          <div class="pane dark">
            <div class="tab"><img src="${favUrl}" width="16" height="16" /><span>Yasin</span></div>
            <div class="sizes">
              <img src="${favUrl}" width="16" height="16" />
              <img src="${favUrl}" width="32" height="32" />
              <img src="${favUrl}" width="64" height="64" />
            </div>
          </div>
          <div class="pane light">
            <div class="tab"><img src="${favUrl}" width="16" height="16" /><span>Yasin</span></div>
            <div class="sizes">
              <img src="${favUrl}" width="16" height="16" />
              <img src="${favUrl}" width="32" height="32" />
              <img src="${favUrl}" width="64" height="64" />
            </div>
          </div>
        </body>
      \`;
    })()`);
    await waitForSettle(cdp, 250);
    report.screenshots.push(await saveShot(cdp, opts.shotsDir, '12-favicon-preview.png'));

    // Check 12: Zero Runtime / Console / Network Errors
    report.checks.zeroRuntimeErrors = {
      ok:
        report.errors.consoleErrors.length === 0 &&
        report.errors.pageErrors.length === 0 &&
        report.errors.networkErrors.length === 0,
      consoleErrorCount: report.errors.consoleErrors.length,
      pageErrorCount: report.errors.pageErrors.length,
      networkErrorCount: report.errors.networkErrors.length,
    };

    report.status = Object.values(report.checks).every((c) => Boolean(c.ok)) ? 'PASS' : 'FAIL';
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
