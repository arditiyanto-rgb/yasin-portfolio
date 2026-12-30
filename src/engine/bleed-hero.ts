// =============================================================================
// Bleed-Grade Hero Optical Glass & Capillary Ink-Bleed WebGL2 Engine
//
// Physics pipeline:
//   1. Sculpted Cinema Aperture Drop analytical SDF (C1-smooth uneven capsule
//      lens prism + concentric circular optical aperture cutout)
//   2. 2D Poisson membrane PDE (120 SOR iterations, omega = 1.93, cut-cell
//      Shortley-Weller boundary weights) + smooth rim-skin factorization
//   3. 4-ray-per-cell stratified spectral photon-mapped caustics & soft shadow
//   4. Pixel-for-pixel DOM wordmark rasterization via Range.getBoundingClientRect()
//      + exact O(W*H) Felzenszwalb-Huttenlocher 2D Euclidean distance transform
//   5. Two-pass real-time WebGL2 shaders:
//      - PAPER: 16-slot decaying Gaussian capillary crimson ink bleed + caustics
//      - DROP: 4-tap B-spline bicubic rim-skin normal, 4x3=12 stratified spectral
//        Snell refraction rays, Beer-Lambert crimson dye, Schlick Fresnel,
//        procedural 3-softbox studio reflections, internal gel glow, filmic
//        soft-shoulder compression, and interleaved gradient dithering
//   6. Strict power & a11y discipline: 0 rAF/sec offscreen / hidden tab,
//      prefers-reduced-motion single settled static frame, DPR pixel budget cap,
//      and live RGBA16F linear-filter probe with safe RGBA8 encoded fallback.
// =============================================================================

export interface BleedHeroOptions {
  stage: HTMLElement;
  wordEl: HTMLElement;
  canvas: HTMLCanvasElement;
  gripBtn: HTMLButtonElement;
  isDark: () => boolean;
}

export interface BleedHeroHandle {
  refreshTheme: () => void;
  destroy: () => void;
}

// -----------------------------------------------------------------------------
// Optical Grid, Geometry & Physics Constants
// -----------------------------------------------------------------------------

const FIELD = { x: -13, y: -19, w: 26, h: 32, cells: 9 } as const;
const LIGHT = { x: -18, y: -22, w: 44, h: 48, cells: 7 } as const;
const GLASS = {
  height: 3.7,
  base: 0.2,
  gap: 1.6,
  ior: 1.46,
  spread: 0.045,
  float: 3.4,
} as const;

// Sculpted Cinema Aperture Drop in logo units (+y down):
//   Bottom optical lens bulb: center (0, 1.2), R1 = 11.0  -> y <= +12.2, |x| <= 11.0
//   Upper sculpted optical crown: center (0, -13.0), R2 = 3.2 -> y >= -16.2
//   Concentric circular optical aperture cutout: center (0, 1.2), Rhole = 3.6
//   Bounding box: width 22.0, height 28.4, vertical center y = -2.0
const DROP_GEOM = {
  y1: 1.2,
  y2: -13.0,
  h: 14.2,
  r1: 11.0,
  r2: 3.2,
  rHole: 3.6,
  midY: -2.0,
  boxW: 24.0,
  boxH: 30.0,
} as const;

const RISE = 1.0;
const SOR_ITERS = 120;
const SOR_OMEGA = 1.93;
const WET_COUNT = 16;
const PIXEL_BUDGET = 5_600_000;
const EDT_MAX_WIDTH = 900;

// RGBA8 fallback quantization scales (verified against PDE/caustic extrema;
// used only if runtime RGBA16F linear-filtering probe fails)
const PACK_SKIN_VAL_SCALE = 1.2;
const PACK_SKIN_GRAD_RANGE = 0.5; // maps [-0.5, +0.5] -> [0, 1]
const PACK_LIGHT_RGB_MAX = 16.0; // sqrt-gamma packed: sqrt(val / 16.0)
const PACK_AWAY_MAX_CSS_PX = 64.0;

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

interface BakedOpticsData {
  readonly fieldW: number;
  readonly fieldH: number;
  readonly skinFloat: Float32Array;
  readonly lightW: number;
  readonly lightH: number;
  readonly lightFloat: Float32Array;
}

interface EdtResult {
  readonly w: number;
  readonly h: number;
  readonly distFloat: Float32Array;
}

interface WetSpot {
  x: number;
  y: number;
  r: number;
  age: number;
  wet: number;
  active: boolean;
}

interface ThemeColors {
  bg: [number, number, number];
  ink: [number, number, number];
  red: [number, number, number];
  caustic: number;
  lift: number;
  light: number;
  dye: number;
  sky: number;
  gel: number;
  clear: number;
}

interface ProgramHandle {
  readonly program: WebGLProgram;
  loc(name: string): WebGLUniformLocation | null;
}

// -----------------------------------------------------------------------------
// Math, Color & Float-Packing Helpers
// -----------------------------------------------------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function ease(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? `${clean[0] ?? '0'}${clean[0] ?? '0'}${clean[1] ?? '0'}${clean[1] ?? '0'}${clean[2] ?? '0'}${clean[2] ?? '0'}`
      : clean.slice(0, 6);
  const n = Number.parseInt(full, 16);
  if (Number.isNaN(n)) return [0.047, 0.047, 0.051];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function parseCssRgb(raw: string, fallback: [number, number, number]): [number, number, number] {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'transparent') return fallback;
  if (trimmed.startsWith('#')) return hexToRgb(trimmed);
  const match = trimmed.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)/i);
  if (!match) return fallback;
  const alpha = match[4] !== undefined ? Number.parseFloat(match[4]) : 1;
  if (!Number.isFinite(alpha) || alpha <= 0.01) return fallback;
  const r = Number.parseFloat(match[1] ?? '0');
  const g = Number.parseFloat(match[2] ?? '0');
  const b = Number.parseFloat(match[3] ?? '0');
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return fallback;
  return [clamp(r / 255, 0, 1), clamp(g / 255, 0, 1), clamp(b / 255, 0, 1)];
}

function readThemePalette(stage: HTMLElement, dark: boolean): ThemeColors {
  const rootStyle = getComputedStyle(document.documentElement);
  const bodyStyle = getComputedStyle(document.body);
  const stageStyle = getComputedStyle(stage);

  const defaultBg: [number, number, number] = dark ? hexToRgb('#0c0c0d') : hexToRgb('#f6f5f2');
  const defaultInk: [number, number, number] = dark ? hexToRgb('#f3efe6') : hexToRgb('#121213');
  const defaultRed: [number, number, number] = dark ? hexToRgb('#e12631') : hexToRgb('#d31b29');

  const bgToken =
    stageStyle.getPropertyValue('--page') ||
    rootStyle.getPropertyValue('--page') ||
    rootStyle.getPropertyValue('--bg') ||
    bodyStyle.backgroundColor;
  const inkToken =
    stageStyle.getPropertyValue('--ink') ||
    rootStyle.getPropertyValue('--ink');
  const redToken =
    stageStyle.getPropertyValue('--bd-brand') ||
    rootStyle.getPropertyValue('--bd-brand') ||
    rootStyle.getPropertyValue('--accent');

  return {
    bg: parseCssRgb(bgToken, parseCssRgb(bodyStyle.backgroundColor, defaultBg)),
    ink: parseCssRgb(inkToken, defaultInk),
    red: parseCssRgb(redToken, defaultRed),
    caustic: dark ? 1.25 : 0.8,
    lift: dark ? 0.05 : 0.0,
    light: dark ? 1.0 : 0.86,
    dye: dark ? 0.7 : 0.62,
    sky: dark ? 0.5 : 1.05,
    gel: dark ? 0.5 : 0.3,
    clear: 1.0,
  };
}

function toHalfFloatArray(arr: Float32Array): Uint16Array {
  const f = new Float32Array(1);
  const u = new Uint32Array(f.buffer);
  const out = new Uint16Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    f[0] = arr[i] ?? 0;
    const b = u[0] ?? 0;
    const sign = (b >> 16) & 0x8000;
    const exp = ((b >> 23) & 255) - 112;
    out[i] =
      exp <= 0
        ? sign
        : exp > 30
          ? sign | 0x7bff
          : sign | (exp << 10) | ((b >> 13) & 0x3ff);
  }
  return out;
}

function packSkinToRgba8(skinFloat: Float32Array): Uint8Array {
  const out = new Uint8Array(skinFloat.length);
  for (let i = 0; i < skinFloat.length; i += 4) {
    const sx = (skinFloat[i] ?? 0) / PACK_SKIN_VAL_SCALE;
    const gx = (skinFloat[i + 1] ?? 0) / (2 * PACK_SKIN_GRAD_RANGE) + 0.5;
    const gy = (skinFloat[i + 2] ?? 0) / (2 * PACK_SKIN_GRAD_RANGE) + 0.5;
    const sw = skinFloat[i + 3] ?? 0;
    out[i] = Math.round(clamp(sx, 0, 1) * 255);
    out[i + 1] = Math.round(clamp(gx, 0, 1) * 255);
    out[i + 2] = Math.round(clamp(gy, 0, 1) * 255);
    out[i + 3] = Math.round(clamp(sw, 0, 1) * 255);
  }
  return out;
}

function packLightToRgba8(lightFloat: Float32Array): Uint8Array {
  const out = new Uint8Array(lightFloat.length);
  for (let i = 0; i < lightFloat.length; i += 4) {
    out[i] = Math.round(Math.sqrt(clamp((lightFloat[i] ?? 0) / PACK_LIGHT_RGB_MAX, 0, 1)) * 255);
    out[i + 1] = Math.round(Math.sqrt(clamp((lightFloat[i + 1] ?? 0) / PACK_LIGHT_RGB_MAX, 0, 1)) * 255);
    out[i + 2] = Math.round(Math.sqrt(clamp((lightFloat[i + 2] ?? 0) / PACK_LIGHT_RGB_MAX, 0, 1)) * 255);
    out[i + 3] = Math.round(clamp(lightFloat[i + 3] ?? 0, 0, 1) * 255);
  }
  return out;
}

function packAwayToRgba8(distFloat: Float32Array): Uint8Array {
  const out = new Uint8Array(distFloat.length);
  for (let i = 0; i < distFloat.length; i += 4) {
    const v = Math.round(clamp((distFloat[i] ?? PACK_AWAY_MAX_CSS_PX) / PACK_AWAY_MAX_CSS_PX, 0, 1) * 255);
    out[i] = v;
    out[i + 1] = v;
    out[i + 2] = v;
    out[i + 3] = 255;
  }
  return out;
}

// -----------------------------------------------------------------------------
// Analytical Cinema Aperture Drop SDF (Exact Euclidean Signed Distance)
// -----------------------------------------------------------------------------

function apertureDropDistance(px: number, py: number): number {
  const u = Math.abs(px);
  const v = DROP_GEOM.y1 - py;
  const h = DROP_GEOM.h;
  const r1 = DROP_GEOM.r1;
  const r2 = DROP_GEOM.r2;
  const b = (r1 - r2) / h;
  const a = Math.sqrt(1 - b * b);
  const k = u * -b + v * a;

  let outer: number;
  if (k < 0) {
    outer = Math.hypot(u, v) - r1;
  } else if (k > a * h) {
    outer = Math.hypot(u, v - h) - r2;
  } else {
    outer = u * a + v * b - r1;
  }

  const aperture = Math.hypot(px, py - DROP_GEOM.y1) - DROP_GEOM.rHole;
  return Math.max(outer, -aperture);
}

// -----------------------------------------------------------------------------
// Synchronous PDE / Caustics / EDT Fallbacks (Exact Match to Blob Worker)
// -----------------------------------------------------------------------------

function refract3(
  i: readonly [number, number, number],
  n: readonly [number, number, number],
  eta: number,
): [number, number, number] | null {
  const c = -(i[0] * n[0] + i[1] * n[1] + i[2] * n[2]);
  const k = 1 - eta * eta * (1 - c * c);
  if (k < 0) return null;
  const s = eta * c - Math.sqrt(k);
  return [eta * i[0] + s * n[0], eta * i[1] + s * n[1], eta * i[2] + s * n[2]];
}

function solveFieldSync(): { W: number; H: number; out: Float32Array; skinFloat: Float32Array } {
  const { x, y, w, h, cells } = FIELD;
  const W = w * cells;
  const H = h * cells;
  const N = W * H;
  const sides = [-1, 1, -W, W] as const;

  const u = new Float32Array(N);
  const d = new Float32Array(N);
  const share = new Float32Array(N);
  const rise = (v: number): number => 1 - Math.pow(1 - Math.min(1, v / RISE), 3);

  for (let k = 0; k < N; k++) {
    const px = x + ((k % W) + 0.5) / cells;
    const py = y + (Math.floor(k / W) + 0.5) / cells;
    d[k] = -apertureDropDistance(px, py);
  }

  for (let k = W; k < N - W; k++) {
    const dk = d[k] ?? 0;
    if (dk > 0) {
      u[k] = dk * (8 - Math.min(dk, 4)) * 0.4;
      let ssum = 0;
      for (let sIdx = 0; sIdx < sides.length; sIdx++) {
        const dn = d[k + (sides[sIdx] ?? 0)] ?? 0;
        ssum += Math.min(0, dn) / dk;
      }
      share[k] = 0.25 / (1 - 0.25 * ssum);
    }
  }

  const step = 1 / (cells * cells);
  for (let it = 0; it < SOR_ITERS; it++) {
    for (let k = W; k < N - W; k++) {
      if ((d[k] ?? 0) > 0) {
        const uk = u[k] ?? 0;
        const nbrs =
          (u[k - 1] ?? 0) + (u[k + 1] ?? 0) + (u[k - W] ?? 0) + (u[k + W] ?? 0) + step;
        u[k] = uk + SOR_OMEGA * (nbrs * (share[k] ?? 0) - uk);
      }
    }
  }

  let top = 1e-6;
  for (let k = 0; k < N; k++) {
    const uk = u[k] ?? 0;
    if (uk > top) top = uk;
  }

  const past = (k: number, n: number): number => {
    const dn = d[n] ?? 0;
    if (dn > 0) return u[n] ?? 0;
    const dk = d[k] ?? 1;
    return ((u[k] ?? 0) * dn) / dk;
  };

  const out = new Float32Array(N * 4);
  const skinFloat = new Float32Array(N * 4);
  const g = new Float32Array(N);

  for (let k = W; k < N - W; k++) {
    const dk = d[k] ?? 0;
    if (dk > 0) {
      const uk = u[k] ?? 0;
      const rk = rise(dk);
      g[k] = rk > 1e-6 ? uk / top / rk : 0;
      const gx = ((past(k, k + 1) - past(k, k - 1)) * cells * 0.5) / top;
      const gy = ((past(k, k + W) - past(k, k - W)) * cells * 0.5) / top;
      out[k * 4] = uk / top;
      out[k * 4 + 1] = gx;
      out[k * 4 + 2] = gy;
      out[k * 4 + 3] = 1;
    }
  }

  const dilateOffsets = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1] as const;
  for (let pass = 0; pass < 3; pass++) {
    const was = g.slice();
    for (let k = W + 1; k < N - W - 1; k++) {
      if (!(was[k] ?? 0)) {
        let sum = 0;
        let cnt = 0;
        for (let o = 0; o < dilateOffsets.length; o++) {
          const val = was[k + (dilateOffsets[o] ?? 0)] ?? 0;
          if (val) {
            sum += val;
            cnt++;
          }
        }
        if (cnt > 0) g[k] = sum / cnt;
      }
    }
  }

  for (let k = W + 1; k < N - W - 1; k++) {
    const gk = g[k] ?? 0;
    if (gk) {
      const gp1 = g[k + 1] ?? 0;
      const gm1 = g[k - 1] ?? 0;
      const gpW = g[k + W] ?? 0;
      const gmW = g[k - W] ?? 0;
      skinFloat[k * 4] = gk;
      skinFloat[k * 4 + 1] = gp1 && gm1 ? (gp1 - gm1) * cells * 0.5 : 0;
      skinFloat[k * 4 + 2] = gpW && gmW ? (gpW - gmW) * cells * 0.5 : 0;
      skinFloat[k * 4 + 3] = 1;
    }
  }

  return { W, H, out, skinFloat };
}

function castLightSync(
  W: number,
  H: number,
  out: Float32Array,
): { lightW: number; lightH: number; lightFloat: Float32Array } {
  const lw = LIGHT.w * LIGHT.cells;
  const lh = LIGHT.h * LIGHT.cells;
  const map = new Float32Array(lw * lh * 4);
  const clear: readonly [number, number, number] = [0.92, 0.14, 0.17];
  const sn = Math.hypot(0.42, 0.62, 1);
  const sun: readonly [number, number, number] = [0.42 / sn, 0.62 / sn, -1 / sn];
  const down: readonly [number, number, number] = [0, 0, 1];
  const wt = Math.pow(LIGHT.cells / FIELD.cells, 2) / 4;

  const land = (px: number, py: number, c: number, energy: number): void => {
    const gx = (px - LIGHT.x) * LIGHT.cells - 0.5;
    const gy = (py - LIGHT.y) * LIGHT.cells - 0.5;
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    if (i < 0 || j < 0 || i >= lw - 1 || j >= lh - 1) return;
    const fx = gx - i;
    const fy = gy - j;
    const k = (j * lw + i) * 4 + c;
    map[k] = (map[k] ?? 0) + energy * (1 - fx) * (1 - fy);
    map[k + 4] = (map[k + 4] ?? 0) + energy * fx * (1 - fy);
    map[k + lw * 4] = (map[k + lw * 4] ?? 0) + energy * (1 - fx) * fy;
    map[k + lw * 4 + 4] = (map[k + lw * 4 + 4] ?? 0) + energy * fx * fy;
  };

  for (let j = 0; j < H * 2 - 2; j++) {
    for (let i = 0; i < W * 2 - 2; i++) {
      const k = ((j >> 1) * W + (i >> 1)) * 4;
      if (!(out[k + 3] ?? 0)) continue;
      const a = i & 1 ? 0.75 : 0.25;
      const b = j & 1 ? 0.75 : 0.25;
      const at = (c: number): number =>
        ((out[k + c] ?? 0) * (1 - a) + (out[k + 4 + c] ?? 0) * a) * (1 - b) +
        ((out[k + W * 4 + c] ?? 0) * (1 - a) + (out[k + W * 4 + 4 + c] ?? 0) * a) * b;

      const s = Math.sqrt(Math.max(at(0), 1e-3));
      const h = GLASS.height * s;
      const gradScale = GLASS.height / (2 * s);
      const sx = -at(1) * gradScale;
      const sy = -at(2) * gradScale;
      const nl = Math.hypot(sx, sy, 1);
      const up: readonly [number, number, number] = [sx / nl, sy / nl, 1 / nl];
      const px = FIELD.x + ((i >> 1) + 0.5 + a) / FIELD.cells;
      const py = FIELD.y + ((j >> 1) + 0.5 + b) / FIELD.cells;
      const drop = h * 0.5 + GLASS.base + GLASS.float;

      land(px - (sun[0] / sun[2]) * drop, py - (sun[1] / sun[2]) * drop, 3, wt);

      for (let c = 0; c < 3; c++) {
        const ior = GLASS.ior + (c - 1) * 0.022;
        const r = refract3(sun, up, 1 / ior);
        if (!r) continue;
        const run = (h + GLASS.base) / Math.max(-r[2], 0.08);
        const q = refract3(r, down, ior);
        if (!q || q[2] >= -0.001) continue;
        land(
          px + r[0] * run - (q[0] / q[2]) * GLASS.float,
          py + r[1] * run - (q[1] / q[2]) * GLASS.float,
          c,
          wt * Math.pow(clear[c] ?? 0.5, run * 0.42),
        );
      }
    }
  }

  const boxBlur = (channel: number, rad: number): void => {
    const line = new Float32Array(Math.max(lw, lh));
    const passes: readonly (readonly [number, number, number, number])[] = [
      [lh, lw, lw * 4, 4],
      [lw, lh, 4, lw * 4],
    ];
    for (let p = 0; p < passes.length; p++) {
      const spec = passes[p];
      if (!spec) continue;
      const [count, len, major, minor] = spec;
      for (let a = 0; a < count; a++) {
        let sum = 0;
        for (let b = 0; b < len; b++) {
          line[b] = map[a * major + b * minor + channel] ?? 0;
        }
        for (let b = 0; b < rad && b < len; b++) {
          sum += line[b] ?? 0;
        }
        for (let b = 0; b < len; b++) {
          const addVal = b + rad < len ? (line[b + rad] ?? 0) : 0;
          const subVal = b > rad ? (line[b - rad - 1] ?? 0) : 0;
          sum += addVal - subVal;
          map[a * major + b * minor + channel] = sum / (rad * 2 + 1);
        }
      }
    }
  };

  const blurPlan: readonly (readonly [number, number])[] = [
    [0, 1],
    [1, 1],
    [2, 1],
    [0, 1],
    [1, 1],
    [2, 1],
    [3, 5],
    [3, 5],
  ];
  for (let i = 0; i < blurPlan.length; i++) {
    const spec = blurPlan[i];
    if (spec) boxBlur(spec[0], spec[1]);
  }

  return { lightW: lw, lightH: lh, lightFloat: map };
}

function bakeOpticsSync(): BakedOpticsData {
  const { W, H, out, skinFloat } = solveFieldSync();
  const { lightW, lightH, lightFloat } = castLightSync(W, H, out);
  return { fieldW: W, fieldH: H, skinFloat, lightW, lightH, lightFloat };
}

function computeEdtSync(
  pixels: Uint8ClampedArray,
  w: number,
  h: number,
  scaleToCssPx: number,
): EdtResult {
  const INF = 1e9;
  const g = new Float32Array(w * h);
  const maxDim = Math.max(w, h);
  const f = new Float64Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float64Array(maxDim + 1);

  for (let i = 0; i < g.length; i++) {
    const a = (pixels[i * 4] ?? 0) / 255;
    g[i] = a > 0.96 ? 0 : a > 0.02 ? (1 - a) * (1 - a) : INF;
  }

  const pass1D = (start: number, stride: number, len: number): void => {
    for (let q = 0; q < len; q++) {
      f[q] = g[start + q * stride] ?? INF;
    }
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = 0;
      const fq = f[q] ?? INF;
      do {
        const r = v[k] ?? 0;
        const fr = f[r] ?? INF;
        s = (fq - fr + q * q - r * r) / (2 * (q - r));
      } while (s <= (z[k] ?? -INF) && --k > -1);
      v[++k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    let idx = 0;
    for (let q = 0; q < len; q++) {
      while ((z[idx + 1] ?? INF) < q) idx++;
      const vi = v[idx] ?? 0;
      g[start + q * stride] = (f[vi] ?? INF) + (q - vi) * (q - vi);
    }
  };

  for (let x = 0; x < w; x++) pass1D(x, w, h);
  for (let y = 0; y < h; y++) pass1D(y * w, 1, w);

  const distFloat = new Float32Array(w * h * 4);
  for (let i = 0; i < g.length; i++) {
    const dist = Math.min(200, Math.sqrt(Math.max(0, g[i] ?? INF)) * scaleToCssPx);
    distFloat[i * 4] = dist;
    distFloat[i * 4 + 3] = 1;
  }
  return { w, h, distFloat };
}

// -----------------------------------------------------------------------------
// Inline Blob Web Worker (Off-Thread PDE, Photon Caustics & Felzenszwalb EDT)
// -----------------------------------------------------------------------------

const WORKER_SOURCE = `
'use strict';
const FIELD = { x: ${FIELD.x}, y: ${FIELD.y}, w: ${FIELD.w}, h: ${FIELD.h}, cells: ${FIELD.cells} };
const LIGHT = { x: ${LIGHT.x}, y: ${LIGHT.y}, w: ${LIGHT.w}, h: ${LIGHT.h}, cells: ${LIGHT.cells} };
const GLASS = { height: ${GLASS.height}, base: ${GLASS.base}, gap: ${GLASS.gap}, ior: ${GLASS.ior}, float: ${GLASS.float} };
const DROP = { y1: ${DROP_GEOM.y1}, h: ${DROP_GEOM.h}, r1: ${DROP_GEOM.r1}, r2: ${DROP_GEOM.r2}, rHole: ${DROP_GEOM.rHole} };
const RISE = ${RISE};
const SOR_ITERS = ${SOR_ITERS};
const SOR_OMEGA = ${SOR_OMEGA};

function apertureDrop(px, py) {
  const u = Math.abs(px);
  const v = DROP.y1 - py;
  const b = (DROP.r1 - DROP.r2) / DROP.h;
  const a = Math.sqrt(1 - b * b);
  const k = u * -b + v * a;
  let outer;
  if (k < 0) outer = Math.hypot(u, v) - DROP.r1;
  else if (k > a * DROP.h) outer = Math.hypot(u, v - DROP.h) - DROP.r2;
  else outer = u * a + v * b - DROP.r1;
  const aperture = Math.hypot(px, py - DROP.y1) - DROP.rHole;
  return Math.max(outer, -aperture);
}

function refract3(i, n, eta) {
  const c = -(i[0] * n[0] + i[1] * n[1] + i[2] * n[2]);
  const k = 1 - eta * eta * (1 - c * c);
  if (k < 0) return null;
  const s = eta * c - Math.sqrt(k);
  return [eta * i[0] + s * n[0], eta * i[1] + s * n[1], eta * i[2] + s * n[2]];
}

function solveField() {
  const { x, y, w, h, cells } = FIELD;
  const W = w * cells;
  const H = h * cells;
  const N = W * H;
  const sides = [-1, 1, -W, W];
  const u = new Float32Array(N);
  const d = new Float32Array(N);
  const share = new Float32Array(N);
  const rise = (v) => 1 - Math.pow(1 - Math.min(1, v / RISE), 3);

  for (let k = 0; k < N; k++) {
    const px = x + ((k % W) + 0.5) / cells;
    const py = y + (Math.floor(k / W) + 0.5) / cells;
    d[k] = -apertureDrop(px, py);
  }
  for (let k = W; k < N - W; k++) {
    const dk = d[k];
    if (dk > 0) {
      u[k] = dk * (8 - Math.min(dk, 4)) * 0.4;
      let ssum = 0;
      for (let s = 0; s < 4; s++) ssum += Math.min(0, d[k + sides[s]]) / dk;
      share[k] = 0.25 / (1 - 0.25 * ssum);
    }
  }
  const step = 1 / (cells * cells);
  for (let it = 0; it < SOR_ITERS; it++) {
    for (let k = W; k < N - W; k++) {
      if (d[k] > 0) {
        u[k] += SOR_OMEGA * ((u[k - 1] + u[k + 1] + u[k - W] + u[k + W] + step) * share[k] - u[k]);
      }
    }
  }
  let top = 1e-6;
  for (let k = 0; k < N; k++) if (u[k] > top) top = u[k];
  const past = (k, n) => (d[n] > 0 ? u[n] : (u[k] * d[n]) / d[k]);

  const out = new Float32Array(N * 4);
  const skinFloat = new Float32Array(N * 4);
  const g = new Float32Array(N);

  for (let k = W; k < N - W; k++) {
    const dk = d[k];
    if (dk > 0) {
      const rk = rise(dk);
      g[k] = rk > 1e-6 ? u[k] / top / rk : 0;
      out[k * 4] = u[k] / top;
      out[k * 4 + 1] = ((past(k, k + 1) - past(k, k - 1)) * cells * 0.5) / top;
      out[k * 4 + 2] = ((past(k, k + W) - past(k, k - W)) * cells * 0.5) / top;
      out[k * 4 + 3] = 1;
    }
  }

  const offsets = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1];
  for (let pass = 0; pass < 3; pass++) {
    const was = g.slice();
    for (let k = W + 1; k < N - W - 1; k++) {
      if (!was[k]) {
        let sum = 0, cnt = 0;
        for (let o = 0; o < 8; o++) {
          const val = was[k + offsets[o]];
          if (val) { sum += val; cnt++; }
        }
        if (cnt > 0) g[k] = sum / cnt;
      }
    }
  }
  for (let k = W + 1; k < N - W - 1; k++) {
    if (g[k]) {
      skinFloat[k * 4] = g[k];
      skinFloat[k * 4 + 1] = g[k + 1] && g[k - 1] ? (g[k + 1] - g[k - 1]) * cells * 0.5 : 0;
      skinFloat[k * 4 + 2] = g[k + W] && g[k - W] ? (g[k + W] - g[k - W]) * cells * 0.5 : 0;
      skinFloat[k * 4 + 3] = 1;
    }
  }
  return { W, H, out, skinFloat };
}

function castLight(W, H, out) {
  const lw = LIGHT.w * LIGHT.cells;
  const lh = LIGHT.h * LIGHT.cells;
  const map = new Float32Array(lw * lh * 4);
  const clear = [0.92, 0.14, 0.17];
  const sn = Math.hypot(0.42, 0.62, 1);
  const sun = [0.42 / sn, 0.62 / sn, -1 / sn];
  const down = [0, 0, 1];
  const wt = Math.pow(LIGHT.cells / FIELD.cells, 2) / 4;

  function land(px, py, c, energy) {
    const gx = (px - LIGHT.x) * LIGHT.cells - 0.5;
    const gy = (py - LIGHT.y) * LIGHT.cells - 0.5;
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    if (i < 0 || j < 0 || i >= lw - 1 || j >= lh - 1) return;
    const fx = gx - i, fy = gy - j;
    const k = (j * lw + i) * 4 + c;
    map[k] += energy * (1 - fx) * (1 - fy);
    map[k + 4] += energy * fx * (1 - fy);
    map[k + lw * 4] += energy * (1 - fx) * fy;
    map[k + lw * 4 + 4] += energy * fx * fy;
  }

  for (let j = 0; j < H * 2 - 2; j++) {
    for (let i = 0; i < W * 2 - 2; i++) {
      const k = ((j >> 1) * W + (i >> 1)) * 4;
      if (!out[k + 3]) continue;
      const a = i & 1 ? 0.75 : 0.25;
      const b = j & 1 ? 0.75 : 0.25;
      const at = (c) =>
        (out[k + c] * (1 - a) + out[k + 4 + c] * a) * (1 - b) +
        (out[k + W * 4 + c] * (1 - a) + out[k + W * 4 + 4 + c] * a) * b;

      const s = Math.sqrt(Math.max(at(0), 1e-3));
      const h = GLASS.height * s;
      const gradScale = GLASS.height / (2 * s);
      const sx = -at(1) * gradScale;
      const sy = -at(2) * gradScale;
      const nl = Math.hypot(sx, sy, 1);
      const up = [sx / nl, sy / nl, 1 / nl];
      const px = FIELD.x + ((i >> 1) + 0.5 + a) / FIELD.cells;
      const py = FIELD.y + ((j >> 1) + 0.5 + b) / FIELD.cells;
      const drop = h * 0.5 + GLASS.base + GLASS.float;

      land(px - (sun[0] / sun[2]) * drop, py - (sun[1] / sun[2]) * drop, 3, wt);

      for (let c = 0; c < 3; c++) {
        const ior = GLASS.ior + (c - 1) * 0.022;
        const r = refract3(sun, up, 1 / ior);
        if (!r) continue;
        const run = (h + GLASS.base) / Math.max(-r[2], 0.08);
        const q = refract3(r, down, ior);
        if (!q || q[2] >= -0.001) continue;
        land(
          px + r[0] * run - (q[0] / q[2]) * GLASS.float,
          py + r[1] * run - (q[1] / q[2]) * GLASS.float,
          c,
          wt * Math.pow(clear[c], run * 0.42)
        );
      }
    }
  }

  function boxBlur(channel, rad) {
    const line = new Float32Array(Math.max(lw, lh));
    const passes = [
      [lh, lw, lw * 4, 4],
      [lw, lh, 4, lw * 4],
    ];
    for (let p = 0; p < 2; p++) {
      const [count, len, major, minor] = passes[p];
      for (let a = 0; a < count; a++) {
        let sum = 0;
        for (let b = 0; b < len; b++) line[b] = map[a * major + b * minor + channel];
        for (let b = 0; b < rad && b < len; b++) sum += line[b];
        for (let b = 0; b < len; b++) {
          sum += (b + rad < len ? line[b + rad] : 0) - (b > rad ? line[b - rad - 1] : 0);
          map[a * major + b * minor + channel] = sum / (rad * 2 + 1);
        }
      }
    }
  }

  boxBlur(0, 1); boxBlur(1, 1); boxBlur(2, 1);
  boxBlur(0, 1); boxBlur(1, 1); boxBlur(2, 1);
  boxBlur(3, 5); boxBlur(3, 5);
  return { lightW: lw, lightH: lh, lightFloat: map };
}

function computeEdt(pixels, w, h, scaleToCssPx) {
  const INF = 1e9;
  const g = new Float32Array(w * h);
  const maxDim = Math.max(w, h);
  const f = new Float64Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float64Array(maxDim + 1);
  for (let i = 0; i < g.length; i++) {
    const a = pixels[i * 4] / 255;
    g[i] = a > 0.96 ? 0 : a > 0.02 ? (1 - a) * (1 - a) : INF;
  }
  function pass1D(start, stride, len) {
    for (let q = 0; q < len; q++) f[q] = g[start + q * stride];
    let k = 0;
    v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = 0;
      const fq = f[q];
      do {
        const r = v[k];
        s = (fq - f[r] + q * q - r * r) / (2 * (q - r));
      } while (s <= z[k] && --k > -1);
      v[++k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    let idx = 0;
    for (let q = 0; q < len; q++) {
      while (z[idx + 1] < q) idx++;
      const vi = v[idx];
      g[start + q * stride] = f[vi] + (q - vi) * (q - vi);
    }
  }
  for (let x = 0; x < w; x++) pass1D(x, w, h);
  for (let y = 0; y < h; y++) pass1D(y * w, 1, w);
  const distFloat = new Float32Array(w * h * 4);
  for (let i = 0; i < g.length; i++) {
    distFloat[i * 4] = Math.min(200, Math.sqrt(Math.max(0, g[i])) * scaleToCssPx);
    distFloat[i * 4 + 3] = 1;
  }
  return distFloat;
}

self.onmessage = function (ev) {
  const msg = ev.data;
  if (msg.type === 'bake') {
    const field = solveField();
    const light = castLight(field.W, field.H, field.out);
    self.postMessage(
      {
        type: 'baked',
        fieldW: field.W,
        fieldH: field.H,
        skinFloat: field.skinFloat,
        lightW: light.lightW,
        lightH: light.lightH,
        lightFloat: light.lightFloat,
      },
      [field.skinFloat.buffer, light.lightFloat.buffer]
    );
  } else if (msg.type === 'edt') {
    const pixels = new Uint8ClampedArray(msg.pixels);
    const distFloat = computeEdt(pixels, msg.w, msg.h, msg.scale);
    self.postMessage(
      { type: 'edt', id: msg.id, w: msg.w, h: msg.h, distFloat },
      [distFloat.buffer]
    );
  }
};
`;

interface OffThreadRunner {
  bake(): Promise<BakedOpticsData>;
  edt(pixels: Uint8ClampedArray, w: number, h: number, scale: number): Promise<EdtResult>;
  dispose(): void;
}

let cachedBake: BakedOpticsData | null = null;

function createOffThreadRunner(): OffThreadRunner {
  let worker: Worker | null = null;
  let blobUrl: string | null = null;
  let failed = false;
  let nextEdtId = 1;
  let bakePending: { resolve: (d: BakedOpticsData) => void; reject: (e: unknown) => void } | null = null;
  const edtPending = new Map<number, { resolve: (r: EdtResult) => void; reject: (e: unknown) => void }>();

  const failWorker = (): void => {
    failed = true;
    if (worker) {
      worker.terminate();
      worker = null;
    }
    if (blobUrl) {
      URL.revokeObjectURL(blobUrl);
      blobUrl = null;
    }
    if (bakePending) {
      const p = bakePending;
      bakePending = null;
      p.resolve(bakeOpticsSync());
    }
    edtPending.forEach((p) => p.reject(new Error('worker-fallback')));
    edtPending.clear();
  };

  try {
    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
      const blob = new Blob([WORKER_SOURCE], { type: 'text/javascript' });
      blobUrl = URL.createObjectURL(blob);
      worker = new Worker(blobUrl);
      worker.onmessage = (ev: MessageEvent): void => {
        const data = ev.data as
          | {
              type: 'baked';
              fieldW: number;
              fieldH: number;
              skinFloat: Float32Array;
              lightW: number;
              lightH: number;
              lightFloat: Float32Array;
            }
          | {
              type: 'edt';
              id: number;
              w: number;
              h: number;
              distFloat: Float32Array;
            };
        if (data.type === 'baked') {
          const result: BakedOpticsData = {
            fieldW: data.fieldW,
            fieldH: data.fieldH,
            skinFloat: data.skinFloat,
            lightW: data.lightW,
            lightH: data.lightH,
            lightFloat: data.lightFloat,
          };
          cachedBake = result;
          if (bakePending) {
            const p = bakePending;
            bakePending = null;
            p.resolve(result);
          }
        } else if (data.type === 'edt') {
          const p = edtPending.get(data.id);
          if (p) {
            edtPending.delete(data.id);
            p.resolve({ w: data.w, h: data.h, distFloat: data.distFloat });
          }
        }
      };
      worker.onerror = (): void => {
        failWorker();
      };
    } else {
      failed = true;
    }
  } catch {
    failWorker();
  }

  return {
    bake(): Promise<BakedOpticsData> {
      if (cachedBake) return Promise.resolve(cachedBake);
      if (failed || !worker) {
        return new Promise((resolve) => {
          window.setTimeout(() => {
            cachedBake = cachedBake ?? bakeOpticsSync();
            resolve(cachedBake);
          }, 0);
        });
      }
      return new Promise<BakedOpticsData>((resolve, reject) => {
        bakePending = { resolve, reject };
        try {
          worker?.postMessage({ type: 'bake' });
        } catch {
          bakePending = null;
          failWorker();
          cachedBake = cachedBake ?? bakeOpticsSync();
          resolve(cachedBake);
        }
      });
    },

    edt(pixels: Uint8ClampedArray, w: number, h: number, scale: number): Promise<EdtResult> {
      if (failed || !worker) {
        return Promise.resolve(computeEdtSync(pixels, w, h, scale));
      }
      const id = nextEdtId++;
      // Copy pixel buffer so transferring never detaches caller-owned ImageData
      const copy = new Uint8ClampedArray(pixels);
      return new Promise<EdtResult>((resolve, reject) => {
        edtPending.set(id, { resolve, reject });
        try {
          worker?.postMessage(
            { type: 'edt', id, pixels: copy.buffer, w, h, scale },
            [copy.buffer],
          );
        } catch {
          edtPending.delete(id);
          failWorker();
          resolve(computeEdtSync(pixels, w, h, scale));
        }
      }).catch(() => computeEdtSync(pixels, w, h, scale));
    },

    dispose(): void {
      if (worker) {
        worker.terminate();
        worker = null;
      }
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
        blobUrl = null;
      }
      bakePending = null;
      edtPending.clear();
    },
  };
}

// -----------------------------------------------------------------------------
// Verbatim Bleed Shader Library + PAPER + DROP (GLSL ES 3.00)
// -----------------------------------------------------------------------------

const FULLSCREEN_VERT = `#version 300 es
precision highp float;
void main() {
  float x = float(gl_VertexID % 2) * 4.0 - 1.0;
  float y = 1.0 - float(gl_VertexID / 2) * 4.0;
  gl_Position = vec4(x, y, 0.0, 1.0);
}
`;

const BLEED_LIB_GLSL = `
const float TAU = 6.2831853;
vec2 rot2(vec2 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}
float hash21(vec2 p) {
  vec3 q = fract(vec3(p.x, p.y, p.x) * 0.1031);
  q += vec3(dot(q, q.yzx + vec3(33.33)));
  return fract((q.x + q.y) * q.z);
}
vec2 hash22(vec2 p) {
  vec3 q = fract(vec3(p.x, p.y, p.x) * vec3(0.1031, 0.1030, 0.0973));
  q += vec3(dot(q, q.yzx + vec3(33.33)));
  return fract((q.xx + q.yz) * q.zy);
}
float gnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 s = f * f * f * (f * (f * 6.0 - vec2(15.0)) + vec2(10.0));
  vec2 a = hash22(i) * 2.0 - vec2(1.0);
  vec2 b = hash22(i + vec2(1.0, 0.0)) * 2.0 - vec2(1.0);
  vec2 c = hash22(i + vec2(0.0, 1.0)) * 2.0 - vec2(1.0);
  vec2 d = hash22(i + vec2(1.0, 1.0)) * 2.0 - vec2(1.0);
  return mix(
    mix(dot(a, f), dot(b, f - vec2(1.0, 0.0)), s.x),
    mix(dot(c, f - vec2(0.0, 1.0)), dot(d, f - vec2(1.0, 1.0)), s.x),
    s.y
  ) * 1.4142;
}
float fbm(vec2 q, int n) {
  vec2 p = q;
  float v = 0.0;
  float a = 0.5;
  float norm = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i >= n) break;
    v += a * (gnoise(p) * 0.5 + 0.5);
    norm += a;
    p = vec2(p.x * 1.6 - p.y * 1.2, p.x * 1.2 + p.y * 1.6) + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v / norm;
}
vec3 toLin(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }
vec3 toSrgb(vec3 c) { return pow(max(c, vec3(0.0)), vec3(0.4545454)); }
float dither(vec2 p) {
  return (fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}
`;

const DROP_SDF_GLSL = `
float apertureDrop(vec2 p) {
  float u = abs(p.x);
  float v = ${DROP_GEOM.y1.toFixed(4)} - p.y;
  float h = ${DROP_GEOM.h.toFixed(4)};
  float r1 = ${DROP_GEOM.r1.toFixed(4)};
  float r2 = ${DROP_GEOM.r2.toFixed(4)};
  float b = (r1 - r2) / h;
  float a = sqrt(1.0 - b * b);
  float k = dot(vec2(u, v), vec2(-b, a));
  float outer;
  if (k < 0.0) {
    outer = length(vec2(u, v)) - r1;
  } else if (k > a * h) {
    outer = length(vec2(u, v - h)) - r2;
  } else {
    outer = dot(vec2(u, v), vec2(a, b)) - r1;
  }
  float aperture = length(p - vec2(0.0, ${DROP_GEOM.y1.toFixed(4)})) - ${DROP_GEOM.rHole.toFixed(4)};
  return max(outer, -aperture);
}
`;

function buildPaperFrag(packedRgba8: boolean): string {
  return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

#define PACKED_RGBA8 ${packedRgba8 ? 1 : 0}

out vec4 outColor;
${BLEED_LIB_GLSL}

uniform vec2 uRes;
uniform vec2 uAt;
uniform float uSize;
uniform float uTurn;
uniform float uDpr;
uniform float uGlass;
uniform vec3 uBg;
uniform vec3 uInk;
uniform vec3 uRed;
uniform float uCaustic;
uniform float uLift;
uniform float uLight;
uniform vec4 uWet[${WET_COUNT}];
uniform sampler2D tType;
uniform sampler2D tAway;
uniform sampler2D tLight;

void main() {
  vec2 xy = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = xy / uRes;
  float glyph = texture(tType, uv).r;
#if PACKED_RGBA8
  float away = texture(tAway, uv).r * ${PACK_AWAY_MAX_CSS_PX.toFixed(1)} * uDpr;
#else
  float away = texture(tAway, uv).r * uDpr;
#endif

  float wet = 0.0;
  if (glyph < 0.999 && away < uDpr * 52.0) {
    for (int i = 0; i < ${WET_COUNT}; i++) {
      vec4 s = uWet[i];
      vec2 q = (xy - s.xy) / max(s.z, 1.0);
      wet = max(wet, s.w * exp(-dot(q, q) * 1.7));
    }
  }

  vec3 paper = toLin(uBg);
  vec3 col = mix(paper, toLin(uInk), glyph);

  if (wet > 0.01) {
    vec2 p = xy / max(uDpr, 0.5);
    vec2 bend = vec2(fbm(p * 0.045, 2), fbm(p * 0.045 + vec2(9.0, 3.0), 2)) - vec2(0.5);
    float vein = 1.0 - abs(gnoise(p * 0.085 + bend * 2.6)) * 1.5;
    float hair = 1.0 - abs(gnoise(p * 0.23 + bend * 5.0)) * 1.35;
    float reach = wet * uDpr * (5.0 + 34.0 * pow(clamp(vein, 0.0, 1.0), 4.0) + 13.0 * pow(clamp(hair, 0.0, 1.0), 3.0));
    float run = away / max(reach, 0.001);
    float front = (1.0 - smoothstep(0.8, 1.0, run)) * step(0.0001, reach);
    float body = front * mix(0.98, 0.6, clamp(run, 0.0, 1.0)) * smoothstep(0.0, 0.25, wet);
    col = mix(col, toLin(uRed), body * (1.0 - glyph));
  }

  vec2 q = rot2(xy - uAt, -uTurn) / max(uSize, 0.001);
  vec2 m = (q - vec2(${LIGHT.x}.0, ${LIGHT.y}.0)) / vec2(${LIGHT.w}.0, ${LIGHT.h}.0);
  if (m.x > 0.0 && m.y > 0.0 && m.x < 1.0 && m.y < 1.0) {
    vec4 l = texture(tLight, m);
#if PACKED_RGBA8
    l.rgb = l.rgb * l.rgb * ${PACK_LIGHT_RGB_MAX.toFixed(1)};
#endif
    float edge = smoothstep(0.0, 0.06, m.x) * (1.0 - smoothstep(0.94, 1.0, m.x))
      * smoothstep(0.0, 0.06, m.y) * (1.0 - smoothstep(0.94, 1.0, m.y))
      * (1.0 - smoothstep(0.9, 1.0, uv.y));
    float shade = clamp(l.a, 0.0, 1.0);
    vec3 lit = vec3(1.0 - shade) + l.rgb * uCaustic;
    col = mix(col, (col + vec3(uLift)) * lit - vec3(uLift * (1.0 - shade)), uGlass * uLight * edge);
  }

  outColor = vec4(toSrgb(col) + vec3(dither(xy)), 1.0);
}
`;
}

function buildDropFrag(packedRgba8: boolean): string {
  const fieldW = FIELD.w * FIELD.cells;
  const fieldH = FIELD.h * FIELD.cells;
  return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

#define PACKED_RGBA8 ${packedRgba8 ? 1 : 0}

out vec4 outColor;
${BLEED_LIB_GLSL}
${DROP_SDF_GLSL}

uniform vec2 uRes;
uniform vec2 uAt;
uniform vec2 uLean;
uniform float uSize;
uniform float uTurn;
uniform float uGlass;
uniform float uHigh;
uniform float uBase;
uniform float uGap;
uniform float uIor;
uniform float uSpread;
uniform float uDye;
uniform float uSky;
uniform float uGel;
uniform float uClear;
uniform vec3 uRed;
uniform sampler2D tArt;
uniform sampler2D tField;

float box(vec2 p, vec2 c, vec2 h, float a, float soft) {
  vec2 q = abs(rot2(p - c, a)) - h;
  return 1.0 - smoothstep(-soft, soft, max(q.x, q.y));
}

vec3 studio(vec3 r) {
  vec2 p = r.xy / max(1.0 + r.z, 0.05) + uLean * 0.12;
  float far = length(p);
  float win = box(p, vec2(-0.36, -0.40), vec2(0.17, 0.115), 0.5, 0.012);
  win *= 1.0 - box(p, vec2(-0.36, -0.40), vec2(0.0045, 0.2), 0.5, 0.004);
  float strip = box(p, vec2(0.66, 0.10), vec2(0.022, 0.42), -0.16, 0.02);
  float low = box(p, vec2(0.10, 0.74), vec2(0.30, 0.035), 0.14, 0.05);
  float sky = smoothstep(0.35, 1.05, far) * (0.55 - 0.45 * clamp(p.y, -1.0, 1.0));
  return vec3(win * 25.0 + strip * 8.0 + low * 1.6) + vec3(1.0, 0.98, 0.96) * sky * uSky;
}

vec4 decodeField(vec4 raw) {
#if PACKED_RGBA8
  return vec4(
    raw.x * ${PACK_SKIN_VAL_SCALE.toFixed(1)},
    (raw.y - 0.5) * ${(2 * PACK_SKIN_GRAD_RANGE).toFixed(1)},
    (raw.z - 0.5) * ${(2 * PACK_SKIN_GRAD_RANGE).toFixed(1)},
    raw.w
  );
#else
  return raw;
#endif
}

vec3 skin(vec2 q) {
  float k = 1.0 - clamp(-apertureDrop(q) / ${RISE.toFixed(1)}, 0.0, 1.0);
  float rise = 1.0 - k * k * k;
  vec2 way = vec2(
    apertureDrop(q - vec2(0.02, 0.0)) - apertureDrop(q + vec2(0.02, 0.0)),
    apertureDrop(q - vec2(0.0, 0.02)) - apertureDrop(q + vec2(0.0, 0.02))
  ) * 25.0;
  vec2 c = (q - vec2(${FIELD.x}.0, ${FIELD.y}.0)) * ${FIELD.cells}.0 - vec2(0.5);
  vec2 i = floor(c);
  vec2 t = c - i;
  vec2 w3 = t * t * t / 6.0;
  vec2 w0 = vec2(1.0 / 6.0) - t * 0.5 + t * t * 0.5 - w3;
  vec2 far = vec2(1.0 / 6.0) + t * 0.5 + t * t * 0.5 - t * t * t / 3.0;
  vec2 near = vec2(1.0) - far;
  vec2 fSize = vec2(${fieldW}.0, ${fieldH}.0);
  vec2 a = clamp((i + vec2(0.5) - w0 / near) / fSize, vec2(0.002), vec2(0.998));
  vec2 b = clamp((i + vec2(1.5) + w3 / far) / fSize, vec2(0.002), vec2(0.998));
  vec4 f = (decodeField(texture(tField, a)) * near.x + decodeField(texture(tField, vec2(b.x, a.y))) * far.x) * near.y
         + (decodeField(texture(tField, vec2(a.x, b.y))) * near.x + decodeField(texture(tField, b)) * far.x) * far.y;
  float s = sqrt(max(f.x * rise, 0.0012));
  return vec3((f.yz * rise + way * f.x * 3.0 * k * k / ${RISE.toFixed(1)}) / (2.0 * s), s);
}

vec2 artUv(vec2 p) {
  return clamp(vec2(p.x / uRes.x, 1.0 - p.y / uRes.y), vec2(0.001), vec2(0.999));
}

void main() {
  vec2 xy = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 q = rot2(xy - uAt, -uTurn) / max(uSize, 0.001);
  float d = apertureDrop(q);
  float cover = clamp(0.5 - d * uSize, 0.0, 1.0);
  vec4 under = texture(tArt, artUv(xy));
  if (cover <= 0.0) {
    outColor = under;
    return;
  }

  float high = uHigh * uGlass;
  vec3 eye = normalize(vec3(uLean * 0.10, -1.0));
  vec3 sum = vec3(0.0);
  vec3 wsum = vec3(0.0);
  vec3 shine = vec3(0.0);
  vec3 n = vec3(0.0);
  float s = 0.0;

  for (int j = 0; j < 4; j++) {
    vec2 spot = vec2(float(j % 2) - 0.5, float(j / 2) - 0.5) * 0.5
              + vec2(float(j / 2) - 0.5, 0.5 - float(j % 2)) * 0.25;
    vec3 f = skin(q + spot / max(uSize, 0.001));
    float h = high * f.z;
    vec3 m = normalize(vec3(-rot2(f.xy * high, uTurn), 1.0));
    float fres = 0.035 + 0.965 * pow(1.0 - clamp(m.z, 0.0, 1.0), 4.6);
    n += m;
    s += f.z * 0.25;

    for (int i = 0; i < 3; i++) {
      float l = (float(i * 4 + j) + 0.5) / 6.0 - 1.0;
      float ior = uIor + l * uSpread;
      vec3 a = refract(eye, m, 1.0 / ior);
      float run = (h + uBase) / max(-a.z, 0.12);
      vec3 b = refract(a, vec3(0.0, 0.0, 1.0), ior);
      vec2 out2 = (b.z < -0.0001) ? (b.xy / max(-b.z, 0.22)) : (a.xy * 2.2);
      vec2 hit = (a.xy * run + out2 * uGap) * uSize;
      vec3 w = max(vec3(1.0) - abs(vec3(l + 0.62, l, l - 0.62)) * vec3(1.5, 1.9, 1.5), vec3(0.0));
      vec3 c = toLin(texture(tArt, artUv(xy + hit)).rgb);
      sum += c * w * pow(vec3(0.95, 0.20, 0.23), vec3(run * uDye)) * (1.0 - fres);
      wsum += w;
    }

    vec3 r = reflect(vec3(0.0, 0.0, -1.0), m);
    vec3 inner = studio(normalize(vec3(-r.xy * 0.82, abs(r.z) + 0.25))) * vec3(0.9, 0.10, 0.12) * 0.05;
    shine += (inner + studio(r) * fres) * 0.25;
  }

  n = normalize(n);
  vec3 through = sum / max(wsum, vec3(0.001));
  float wrap = clamp(dot(n.xy, vec2(0.55, 0.62)) * 0.5 + 0.5, 0.0, 1.0);
  float thin = 1.0 - s;
  vec3 gel = vec3(0.60, 0.012, 0.022) * (0.20 + 0.95 * wrap * wrap) * (0.55 + 0.75 * s)
           + vec3(0.72, 0.06, 0.045) * pow(wrap, 5.0) * (0.35 + thin);

  vec3 col = through * uClear + gel * uGel + shine;
  col = mix(toLin(uRed), col, smoothstep(0.0, 0.55, uGlass));
  col = col / (vec3(1.0) + max(col - vec3(0.75), vec3(0.0)) * 0.55);
  outColor = vec4(mix(under.rgb, toSrgb(col), cover) + vec3(dither(xy)), 1.0);
}
`;
}

// -----------------------------------------------------------------------------
// WebGL2 Helpers & Runtime RGBA16F Linear Filtering Probe
// -----------------------------------------------------------------------------

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function buildProgram(gl: WebGL2RenderingContext, fragSrc: string): ProgramHandle | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, FULLSCREEN_VERT);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const cache = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    loc(name: string): WebGLUniformLocation | null {
      if (!cache.has(name)) {
        cache.set(name, gl.getUniformLocation(program, name));
      }
      return cache.get(name) ?? null;
    },
  };
}

function createTexture2D(
  gl: WebGL2RenderingContext,
  w: number,
  h: number,
  internalFmt: number,
  fmt: number,
  type: number,
  data: ArrayBufferView | HTMLCanvasElement | null,
): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  if (data instanceof HTMLCanvasElement) {
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, fmt, type, data);
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, w, h, 0, fmt, type, data);
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

/**
 * Verifies real RGBA16F + HALF_FLOAT + GL_LINEAR sampling on the active GPU
 * by sampling a 2x2 half-float texture into a 1x1 RGBA8 FBO and checking readback.
 * Returns false on any driver/headless GPU that drops linear half-float precision,
 * triggering our exact RGBA8 encoded fallback with zero black/NaN risk.
 */
function probeHalfFloatLinear(gl: WebGL2RenderingContext, vao: WebGLVertexArrayObject | null): boolean {
  // Touch common float extensions in case an ANGLE backend enables capabilities lazily
  gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('OES_texture_float_linear');
  gl.getExtension('OES_texture_half_float_linear');

  // Clear any prior GL errors
  while (gl.getError() !== gl.NO_ERROR) {
    // drain
  }

  const probeFrag = `#version 300 es
precision highp float;
uniform sampler2D tTest;
out vec4 outColor;
void main() {
  vec4 v = texture(tTest, vec2(0.5, 0.5));
  outColor = vec4(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, v.z * 0.5 + 0.5, v.w);
}
`;
  const prog = buildProgram(gl, probeFrag);
  if (!prog) return false;

  const sampleFloats = new Float32Array([
    0.5, 0.25, -0.25, 1.0,
    0.5, 0.25, -0.25, 1.0,
    0.5, 0.25, -0.25, 1.0,
    0.5, 0.25, -0.25, 1.0,
  ]);
  const srcTex = createTexture2D(
    gl,
    2,
    2,
    gl.RGBA16F,
    gl.RGBA,
    gl.HALF_FLOAT,
    toHalfFloatArray(sampleFloats),
  );
  const dstTex = createTexture2D(gl, 1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fbo = gl.createFramebuffer();

  let ok = false;
  if (srcTex && dstTex && fbo) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, dstTex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
      gl.viewport(0, 0, 1, 1);
      gl.useProgram(prog.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, srcTex);
      gl.uniform1i(prog.loc('tTest'), 0);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const pixel = new Uint8Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      const err = gl.getError();
      const r = pixel[0] ?? 0;
      const g = pixel[1] ?? 0;
      const b = pixel[2] ?? 0;
      const a = pixel[3] ?? 0;
      // Expected: [191, 159, 96, 255]
      ok =
        err === gl.NO_ERROR &&
        Math.abs(r - 191) <= 6 &&
        Math.abs(g - 159) <= 6 &&
        Math.abs(b - 96) <= 6 &&
        a >= 250;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  if (fbo) gl.deleteFramebuffer(fbo);
  if (srcTex) gl.deleteTexture(srcTex);
  if (dstTex) gl.deleteTexture(dstTex);
  gl.deleteProgram(prog.program);
  return ok;
}

// -----------------------------------------------------------------------------
// Pixel-for-Pixel DOM Wordmark Rasterizer (Range.getBoundingClientRect)
// -----------------------------------------------------------------------------

interface RasterizedWordmark {
  readonly typeCanvas: HTMLCanvasElement;
  readonly edtPixels: Uint8ClampedArray;
  readonly edtW: number;
  readonly edtH: number;
  readonly edtScaleToCssPx: number;
}

function rasterizeWordmark(
  wordEl: HTMLElement,
  canvas: HTMLCanvasElement,
  pw: number,
  ph: number,
): RasterizedWordmark | null {
  const canvasRect = canvas.getBoundingClientRect();
  if (canvasRect.width < 2 || canvasRect.height < 2) return null;

  const typeCanvas = document.createElement('canvas');
  typeCanvas.width = pw;
  typeCanvas.height = ph;
  const ctx = typeCanvas.getContext('2d');
  if (!ctx) return null;

  const scaleX = pw / canvasRect.width;
  const scaleY = ph / canvasRect.height;

  ctx.clearRect(0, 0, pw, ph);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, pw, ph);

  ctx.save();
  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  const range = document.createRange();
  const walker = document.createTreeWalker(wordEl, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();

  while (node) {
    const text = node.nodeValue ?? '';
    if (text.length > 0) {
      const parentEl = node.parentElement ?? wordEl;
      const cs = getComputedStyle(parentEl);
      const fontStyle = cs.fontStyle || 'normal';
      const fontWeight = cs.fontWeight || '640';
      const fontSize = cs.fontSize || '160px';
      const fontFamily = cs.fontFamily || 'Inter Variable, sans-serif';
      const textTransform = cs.textTransform;
      ctx.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;

      for (let i = 0; i < text.length; i++) {
        const rawCh = text[i];
        if (!rawCh || /^\s$/.test(rawCh)) continue;
        const ch =
          textTransform === 'uppercase'
            ? rawCh.toUpperCase()
            : textTransform === 'lowercase'
              ? rawCh.toLowerCase()
              : rawCh;
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const r = range.getBoundingClientRect();
        if (r.width <= 0 && r.height <= 0) continue;

        const x = r.left - canvasRect.left;
        const metrics = ctx.measureText(ch);
        const fontAsc = metrics.fontBoundingBoxAscent;
        const fontDesc = metrics.fontBoundingBoxDescent;

        let baselineY: number;
        if (
          typeof fontAsc === 'number' &&
          typeof fontDesc === 'number' &&
          fontAsc + fontDesc > 0
        ) {
          const fontH = fontAsc + fontDesc;
          baselineY = r.top - canvasRect.top + (r.height - fontH) * 0.5 + fontAsc;
        } else {
          ctx.textBaseline = 'middle';
          baselineY = r.top - canvasRect.top + r.height * 0.5;
        }

        ctx.fillText(ch, x, baselineY);
        ctx.textBaseline = 'alphabetic';
      }
    }
    node = walker.nextNode();
  }

  ctx.restore();
  range.detach();

  // Downsample to <= 900px width for fast exact Felzenszwalb-Huttenlocher EDT
  const edtW = Math.max(2, Math.min(pw, EDT_MAX_WIDTH));
  const edtH = Math.max(2, Math.round(edtW * (canvasRect.height / canvasRect.width)));
  const edtCanvas = document.createElement('canvas');
  edtCanvas.width = edtW;
  edtCanvas.height = edtH;
  const edtCtx = edtCanvas.getContext('2d', { willReadFrequently: true });
  if (!edtCtx) return null;

  edtCtx.drawImage(typeCanvas, 0, 0, edtW, edtH);
  const edtData = edtCtx.getImageData(0, 0, edtW, edtH).data;

  return {
    typeCanvas,
    edtPixels: edtData,
    edtW,
    edtH,
    edtScaleToCssPx: canvasRect.width / edtW,
  };
}

// -----------------------------------------------------------------------------
// Mount Bleed Hero Engine
// -----------------------------------------------------------------------------

export function mountBleedHero(opts: BleedHeroOptions): BleedHeroHandle {
  const { stage, wordEl, canvas, gripBtn, isDark } = opts;

  let destroyed = false;
  let gpuActive = false;
  let retired = false;

  const glCtx = canvas.getContext('webgl2', {
    antialias: false,
    premultipliedAlpha: true,
    alpha: true,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
  });

  if (!glCtx) {
    stage.classList.remove('is-gpu-active');
    return {
      refreshTheme(): void {},
      destroy(): void {
        stage.classList.remove('is-gpu-active');
      },
    };
  }

  const gl: WebGL2RenderingContext = glCtx;

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const useHalfFloat = probeHalfFloatLinear(gl, vao);
  const paperProg = buildProgram(gl, buildPaperFrag(!useHalfFloat));
  const dropProg = buildProgram(gl, buildDropFrag(!useHalfFloat));

  if (!paperProg || !dropProg) {
    if (paperProg) gl.deleteProgram(paperProg.program);
    if (dropProg) gl.deleteProgram(dropProg.program);
    if (vao) gl.deleteVertexArray(vao);
    stage.classList.remove('is-gpu-active');
    return {
      refreshTheme(): void {},
      destroy(): void {
        stage.classList.remove('is-gpu-active');
      },
    };
  }

  const runner = createOffThreadRunner();

  // GPU textures & FBO
  let tField: WebGLTexture | null = null;
  let tLight: WebGLTexture | null = null;
  let tType: WebGLTexture | null = null;
  let tAway: WebGLTexture | null = null;
  let tArt: WebGLTexture | null = null;
  const artFbo = gl.createFramebuffer();

  // Readiness flags
  let fontsReady = false;
  let opticsReady = false;
  let typeReady = false;
  let edtReady = false;
  let edtJobSeq = 0;

  // Layout & DPR state
  let cssW = 0;
  let cssH = 0;
  let stageW = 0;
  let stageH = 0;
  let pw = 0;
  let ph = 0;
  let dpr = 1;
  let sizeCss = 16;
  let homeX = 0;
  let homeY = 0;
  let hasLayout = false;
  let gripOwnedSize = false;

  // Theme state
  let theme = readThemePalette(stage, isDark());

  // Reduced motion & visibility gating (STRICT 0 rAF/sec offscreen!)
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = reducedMotionQuery.matches;
  let inView = true;
  let rafId = 0;
  let lastNow = 0;
  let dirty = true;

  // Physics state (canvas CSS coords for drop bounding-box visual center)
  let t = reducedMotion ? 4 : 0;
  let glassT = reducedMotion ? 1 : 0;
  let glass = reducedMotion ? 1 : 0;
  let posX = 0;
  let posY = 0;
  let vx = 0;
  let vy = 0;
  let targetX = 0;
  let targetY = 0;
  let anchorX = 0;
  let anchorY = 0;
  let turn = 0;
  let leanX = 0;
  let leanY = 0;
  let leanTargetX = 0;
  let leanTargetY = 0;
  let idleTime = 0;
  let stroll = 0;
  let wanderSign = -1;

  // Pointer drag state
  let dragging = false;
  let dragPointerId = -1;
  let grabOffsetX = 0;
  let grabOffsetY = 0;

  // 16-slot wet capillary ink bleed ring buffer
  const wetSpots: WetSpot[] = Array.from({ length: WET_COUNT }, () => ({
    x: 0,
    y: 0,
    r: 1,
    age: 99,
    wet: 0,
    active: false,
  }));
  const wetUniformData = new Float32Array(WET_COUNT * 4);
  let wetCursor = 0;
  let lastSpotX = 0;
  let lastSpotY = 0;
  let seededInitialWet = false;

  const prevGripCursor = gripBtn.style.cursor;
  const prevGripTouchAction = gripBtn.style.touchAction;
  gripBtn.style.cursor = 'grab';
  gripBtn.style.touchAction = 'none';

  function dropWetSpot(x: number, y: number, initialWet = 0, initialAge = 0): void {
    const slot = wetSpots[wetCursor];
    if (!slot) return;
    wetCursor = (wetCursor + 1) % WET_COUNT;
    slot.x = x;
    slot.y = y;
    slot.r = sizeCss * 13.5;
    slot.age = initialAge;
    slot.wet = initialWet;
    slot.active = true;
    lastSpotX = x;
    lastSpotY = y;
  }

  function retireGpu(): void {
    if (retired) return;
    retired = true;
    gpuActive = false;
    stopLoop();
    stage.classList.remove('is-gpu-active');
  }

  function stopLoop(): void {
    if (rafId !== 0) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastNow = 0;
  }

  function isReadyToRender(): boolean {
    return !destroyed && !retired && opticsReady && typeReady && edtReady && pw > 1 && ph > 1;
  }

  function canRunContinuousLoop(): boolean {
    return !destroyed && !retired && !reducedMotion && inView && !document.hidden;
  }

  function syncGripTransform(): void {
    if (!hasLayout) return;
    const dx = posX - homeX;
    const dy = posY - homeY;
    gripBtn.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) rotate(${turn.toFixed(4)}rad)`;
  }

  function uploadFloatTexture(
    existing: WebGLTexture | null,
    w: number,
    h: number,
    floatData: Float32Array,
    packRgba8: (src: Float32Array) => Uint8Array,
  ): WebGLTexture | null {
    if (existing) gl.deleteTexture(existing);
    if (useHalfFloat) {
      return createTexture2D(
        gl,
        w,
        h,
        gl.RGBA16F,
        gl.RGBA,
        gl.HALF_FLOAT,
        toHalfFloatArray(floatData),
      );
    }
    return createTexture2D(
      gl,
      w,
      h,
      gl.RGBA8,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      packRgba8(floatData),
    );
  }

  function rebuildArtTarget(): boolean {
    if (!artFbo || pw < 2 || ph < 2) return false;
    if (tArt) gl.deleteTexture(tArt);
    tArt = createTexture2D(gl, pw, ph, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null);
    if (!tArt) return false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, artFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tArt, 0);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return complete;
  }

  function computeLayout(): boolean {
    const stageRect = stage.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    if (canvasRect.width < 2 || canvasRect.height < 2 || stageRect.width < 2 || stageRect.height < 2) {
      return false;
    }

    const prevHasLayout = hasLayout;
    const prevStageW = stageW || stageRect.width;
    const prevStageH = stageH || stageRect.height;

    stageW = stageRect.width;
    stageH = stageRect.height;
    cssW = canvasRect.width;
    cssH = canvasRect.height;

    const nextDpr = Math.min(
      window.devicePixelRatio || 1,
      2,
      Math.sqrt(PIXEL_BUDGET / Math.max(1, cssW * cssH)),
    );
    const nextPw = Math.max(2, Math.round(cssW * nextDpr));
    const nextPh = Math.max(2, Math.round(cssH * nextDpr));

    const canvasOffsetX = canvasRect.left - stageRect.left;
    const canvasOffsetY = canvasRect.top - stageRect.top;

    const gW = gripBtn.offsetWidth;
    const gH = gripBtn.offsetHeight;

    if (!gripOwnedSize && gW > 40 && gH > 40) {
      // Respect CSS-authored grip layout box (Bleed pattern)
      sizeCss = Math.max(5, Math.min(gW / DROP_GEOM.boxW, gH / DROP_GEOM.boxH));
      homeX = gripBtn.offsetLeft + gW * 0.5 - canvasOffsetX;
      homeY = gripBtn.offsetTop + gH * 0.5 - canvasOffsetY;
    } else {
      // Fallback sizing when CSS does not specify grip dimensions
      gripOwnedSize = true;
      const isMobile = stageW <= 640;
      sizeCss = isMobile
        ? Math.max(5.5, Math.min(stageW * 0.0228, stageH * 0.021))
        : Math.max(7, Math.min(stageW * 0.0114, stageH * 0.0298));
      const boxW = sizeCss * DROP_GEOM.boxW;
      const boxH = sizeCss * DROP_GEOM.boxH;
      const stageHomeX = stageW * (isMobile ? 0.68 : 0.71);
      const stageHomeY = stageH * (isMobile ? 0.6 : 0.48);
      gripBtn.style.width = `${boxW.toFixed(1)}px`;
      gripBtn.style.height = `${boxH.toFixed(1)}px`;
      gripBtn.style.left = `${(stageHomeX - boxW * 0.5).toFixed(1)}px`;
      gripBtn.style.top = `${(stageHomeY - boxH * 0.5).toFixed(1)}px`;
      homeX = stageHomeX - canvasOffsetX;
      homeY = stageHomeY - canvasOffsetY;
    }

    if (!prevHasLayout) {
      posX = homeX;
      posY = homeY;
      targetX = homeX;
      targetY = homeY;
      anchorX = homeX;
      anchorY = homeY;
      wanderSign = anchorX >= cssW * 0.5 ? -1 : 1;
    } else if (Math.abs(stageW - prevStageW) > 1 || Math.abs(stageH - prevStageH) > 1) {
      const rx = stageW / prevStageW;
      const ry = stageH / prevStageH;
      posX = clamp(posX * rx, sizeCss * 8, cssW - sizeCss * 8);
      posY = clamp(posY * ry, sizeCss * 10, cssH - sizeCss * 12);
      targetX = clamp(targetX * rx, sizeCss * 8, cssW - sizeCss * 8);
      targetY = clamp(targetY * ry, sizeCss * 10, cssH - sizeCss * 12);
      anchorX = targetX;
      anchorY = targetY;
      for (let i = 0; i < WET_COUNT; i++) {
        const s = wetSpots[i];
        if (s && s.active) {
          s.x *= rx;
          s.y *= ry;
          s.r = sizeCss * 13.5;
        }
      }
    }

    hasLayout = true;
    syncGripTransform();

    const resized = nextPw !== pw || nextPh !== ph || Math.abs(nextDpr - dpr) > 0.001;
    dpr = nextDpr;
    pw = nextPw;
    ph = nextPh;

    if (resized) {
      canvas.width = pw;
      canvas.height = ph;
      if (!rebuildArtTarget()) {
        retireGpu();
        return false;
      }
    }

    return true;
  }

  function refreshWordmarkRaster(): void {
    if (destroyed || retired || pw < 2 || ph < 2) return;
    const raster = rasterizeWordmark(wordEl, canvas, pw, ph);
    if (!raster) return;

    if (tType) gl.deleteTexture(tType);
    tType = createTexture2D(
      gl,
      pw,
      ph,
      gl.R8,
      gl.RED,
      gl.UNSIGNED_BYTE,
      raster.typeCanvas,
    );
    if (!tType) {
      retireGpu();
      return;
    }
    typeReady = true;

    const myJob = ++edtJobSeq;
    void runner.edt(raster.edtPixels, raster.edtW, raster.edtH, raster.edtScaleToCssPx).then((res) => {
      if (destroyed || retired || myJob !== edtJobSeq) return;
      tAway = uploadFloatTexture(tAway, res.w, res.h, res.distFloat, packAwayToRgba8);
      if (!tAway) {
        retireGpu();
        return;
      }
      edtReady = true;
      dirty = true;
      if (!seededInitialWet && hasLayout) {
        seededInitialWet = true;
        dropWetSpot(posX, posY, reducedMotion ? 0.82 : 0.35, reducedMotion ? 1.0 : 0.0);
      }
      scheduleNext();
    });
  }

  function stepPhysics(dt: number): void {
    if (reducedMotion) {
      t = 4;
      glassT = 1;
      glass = 1;
      posX = targetX;
      posY = targetY;
      vx = 0;
      vy = 0;
      turn = 0;
      leanX = 0;
      leanY = 0;
      if (!seededInitialWet && hasLayout) {
        seededInitialWet = true;
        dropWetSpot(posX, posY, 0.82, 1.0);
      }
      syncGripTransform();
      return;
    }

    t += dt;
    if (glassT < 1) {
      glassT = Math.min(1, glassT + dt * 1.15);
      const inv = 1 - glassT;
      glass = 1 - inv * inv * inv;
    }

    // Idle wander after 4s untouched (+-17% stage width)
    let goalX = targetX;
    let goalY = targetY;
    if (!dragging) {
      idleTime += dt;
      if (idleTime > 4) {
        stroll += dt;
        const excursion = (1 - Math.cos(stroll * 0.3)) * stageW * 0.17 * wanderSign;
        const padX = Math.min(stageW * 0.16, sizeCss * 9.5);
        goalX = clamp(anchorX + excursion, padX, Math.max(padX, cssW - padX));
      }
      goalY = anchorY + Math.sin(t * 0.61) * sizeCss * 0.4;
    }

    // Sub-stepped underdamped spring (k = 90, damping = 15)
    const steps = dt > 0.02 ? 2 : 1;
    const hDt = dt / steps;
    for (let s = 0; s < steps; s++) {
      const ax = (goalX - posX) * 90 - vx * 15;
      const ay = (goalY - posY) * 90 - vy * 15;
      vx += ax * hDt;
      vy += ay * hDt;
      posX += vx * hDt;
      posY += vy * hDt;
    }

    const desiredTurn =
      clamp(vx / Math.max(sizeCss * 260, 1), -0.3, 0.3) + Math.sin(t * 0.37) * 0.018;
    turn += (desiredTurn - turn) * ease(10, dt);

    const leanK = ease(4, dt);
    leanX += (leanTargetX - leanX) * leanK;
    leanY += (leanTargetY - leanY) * leanK;

    // 16-slot capillary wet trail (drop every 4 logo units of motion)
    const moved = Math.hypot(posX - lastSpotX, posY - lastSpotY);
    if (moved >= sizeCss * 4.0) {
      dropWetSpot(posX, posY, 0.12, 0);
    }

    const wetUp = ease(2, dt);
    const dryMul = Math.exp(-0.6 * dt);
    for (let i = 0; i < WET_COUNT; i++) {
      const spot = wetSpots[i];
      if (!spot || !spot.active) continue;
      spot.age += dt;
      if (spot.age < 1.8) {
        spot.wet += (1 - spot.wet) * wetUp;
      } else {
        spot.wet *= dryMul;
        if (spot.wet < 0.004) {
          spot.wet = 0;
          spot.active = false;
        }
      }
    }

    syncGripTransform();
  }

  function renderFrame(): void {
    if (!isReadyToRender() || !paperProg || !dropProg || !tField || !tLight || !tType || !tAway || !tArt || !artFbo) {
      return;
    }

    const sizePx = sizeCss * dpr;
    // Shift from visual bounding-box center (posX, posY) to SDF origin (0, 0)
    // accounting for drop tilt around visual center (0, midY = -2.0).
    const offsetLocalY = -DROP_GEOM.midY * sizePx;
    const atX = posX * dpr - Math.sin(turn) * offsetLocalY;
    const atY = posY * dpr + Math.cos(turn) * offsetLocalY;

    // Pack 16 wet spots into vec4 array (framebuffer pixels)
    for (let i = 0; i < WET_COUNT; i++) {
      const spot = wetSpots[i];
      const base = i * 4;
      if (spot && spot.active && spot.wet > 0.004) {
        wetUniformData[base] = spot.x * dpr;
        wetUniformData[base + 1] = spot.y * dpr;
        wetUniformData[base + 2] = Math.max(1, spot.r * dpr);
        wetUniformData[base + 3] = spot.wet;
      } else {
        wetUniformData[base] = -9999;
        wetUniformData[base + 1] = -9999;
        wetUniformData[base + 2] = 1;
        wetUniformData[base + 3] = 0;
      }
    }

    gl.bindVertexArray(vao);
    gl.viewport(0, 0, pw, ph);

    // -------------------------------------------------------------------------
    // Pass 1: PAPER (Wordmark + 16-Slot Capillary Ink Bleed + Caustics/Shadow)
    // -------------------------------------------------------------------------
    gl.bindFramebuffer(gl.FRAMEBUFFER, artFbo);
    gl.useProgram(paperProg.program);

    gl.uniform2f(paperProg.loc('uRes'), pw, ph);
    gl.uniform2f(paperProg.loc('uAt'), atX, atY);
    gl.uniform1f(paperProg.loc('uSize'), sizePx);
    gl.uniform1f(paperProg.loc('uTurn'), turn);
    gl.uniform1f(paperProg.loc('uDpr'), dpr);
    gl.uniform1f(paperProg.loc('uGlass'), glass);
    gl.uniform3f(paperProg.loc('uBg'), theme.bg[0], theme.bg[1], theme.bg[2]);
    gl.uniform3f(paperProg.loc('uInk'), theme.ink[0], theme.ink[1], theme.ink[2]);
    gl.uniform3f(paperProg.loc('uRed'), theme.red[0], theme.red[1], theme.red[2]);
    gl.uniform1f(paperProg.loc('uCaustic'), theme.caustic);
    gl.uniform1f(paperProg.loc('uLift'), theme.lift);
    gl.uniform1f(paperProg.loc('uLight'), theme.light);
    gl.uniform4fv(paperProg.loc('uWet[0]'), wetUniformData);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tType);
    gl.uniform1i(paperProg.loc('tType'), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, tAway);
    gl.uniform1i(paperProg.loc('tAway'), 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, tLight);
    gl.uniform1i(paperProg.loc('tLight'), 2);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // -------------------------------------------------------------------------
    // Pass 2: DROP (12-Sample Spectral Refraction + Schlick Fresnel + Studio)
    // -------------------------------------------------------------------------
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(dropProg.program);

    gl.uniform2f(dropProg.loc('uRes'), pw, ph);
    gl.uniform2f(dropProg.loc('uAt'), atX, atY);
    gl.uniform2f(dropProg.loc('uLean'), leanX, leanY);
    gl.uniform1f(dropProg.loc('uSize'), sizePx);
    gl.uniform1f(dropProg.loc('uTurn'), turn);
    gl.uniform1f(dropProg.loc('uGlass'), glass);
    gl.uniform1f(dropProg.loc('uHigh'), GLASS.height);
    gl.uniform1f(dropProg.loc('uBase'), GLASS.base);
    gl.uniform1f(dropProg.loc('uGap'), GLASS.gap);
    gl.uniform1f(dropProg.loc('uIor'), GLASS.ior);
    gl.uniform1f(dropProg.loc('uSpread'), GLASS.spread);
    gl.uniform1f(dropProg.loc('uDye'), theme.dye);
    gl.uniform1f(dropProg.loc('uSky'), theme.sky);
    gl.uniform1f(dropProg.loc('uGel'), theme.gel);
    gl.uniform1f(dropProg.loc('uClear'), theme.clear);
    gl.uniform3f(dropProg.loc('uRed'), theme.red[0], theme.red[1], theme.red[2]);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tArt);
    gl.uniform1i(dropProg.loc('tArt'), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, tField);
    gl.uniform1i(dropProg.loc('tField'), 1);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (!gpuActive) {
      if (gl.getError() === gl.NO_ERROR) {
        gpuActive = true;
        stage.classList.add('is-gpu-active');
      } else {
        retireGpu();
      }
    }
  }

  function tick(now: number): void {
    rafId = 0;
    if (destroyed || retired) return;

    if (!isReadyToRender()) {
      return;
    }

    if (reducedMotion) {
      if (dirty && inView && !document.hidden) {
        dirty = false;
        stepPhysics(1);
        renderFrame();
      }
      // STRICT: stop loop completely in prefers-reduced-motion
      return;
    }

    if (!canRunContinuousLoop()) {
      return;
    }

    const dt = lastNow > 0 ? clamp((now - lastNow) / 1000, 0.001, 0.05) : 1 / 60;
    lastNow = now;
    dirty = false;
    stepPhysics(dt);
    renderFrame();

    if (canRunContinuousLoop()) {
      rafId = window.requestAnimationFrame(tick);
    }
  }

  function scheduleNext(): void {
    if (destroyed || retired || !isReadyToRender()) return;
    if (!inView || document.hidden) {
      stopLoop();
      return;
    }
    if (reducedMotion) {
      if (dirty && rafId === 0) {
        rafId = window.requestAnimationFrame(tick);
      }
      return;
    }
    if (rafId === 0) {
      lastNow = 0;
      rafId = window.requestAnimationFrame(tick);
    }
  }

  // ---------------------------------------------------------------------------
  // Pointer Drag, Keyboard Arrows & Global Parallax Listeners
  // ---------------------------------------------------------------------------

  function clientToCanvasCss(clientX: number, clientY: number): [number, number] {
    const r = canvas.getBoundingClientRect();
    return [clientX - r.left, clientY - r.top];
  }

  function clampTarget(x: number, y: number): [number, number] {
    const padX = Math.min(cssW * 0.14, sizeCss * 7.5);
    const padTop = sizeCss * 6;
    const padBot = sizeCss * 8;
    return [
      clamp(x, padX, Math.max(padX, cssW - padX)),
      clamp(y, padTop, Math.max(padTop, cssH - padBot)),
    ];
  }

  const onGripPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!hasLayout) return;
    e.preventDefault();
    dragging = true;
    dragPointerId = e.pointerId;
    idleTime = 0;
    stroll = 0;
    const [px, py] = clientToCanvasCss(e.clientX, e.clientY);
    grabOffsetX = targetX - px;
    grabOffsetY = targetY - py;
    gripBtn.style.cursor = 'grabbing';
    try {
      gripBtn.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic event capture failures
    }
    dirty = true;
    scheduleNext();
  };

  const onGripPointerMove = (e: PointerEvent): void => {
    if (!dragging || e.pointerId !== dragPointerId) return;
    const [px, py] = clientToCanvasCss(e.clientX, e.clientY);
    const [nx, ny] = clampTarget(px + grabOffsetX, py + grabOffsetY);
    targetX = nx;
    targetY = ny;
    anchorX = nx;
    anchorY = ny;
    idleTime = 0;
    stroll = 0;
    if (reducedMotion) {
      posX = nx;
      posY = ny;
      dropWetSpot(nx, ny, 0.82, 1.0);
      syncGripTransform();
      dirty = true;
      scheduleNext();
    }
  };

  const endDrag = (e: PointerEvent): void => {
    if (!dragging || (dragPointerId !== -1 && e.pointerId !== dragPointerId)) return;
    dragging = false;
    dragPointerId = -1;
    anchorX = targetX;
    anchorY = targetY;
    wanderSign = anchorX >= cssW * 0.5 ? -1 : 1;
    idleTime = 0;
    stroll = 0;
    gripBtn.style.cursor = 'grab';
    try {
      if (gripBtn.hasPointerCapture(e.pointerId)) {
        gripBtn.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const onGripKeyDown = (e: KeyboardEvent): void => {
    if (!hasLayout) return;
    const step = e.shiftKey ? 80 : 40;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;

    e.preventDefault();
    const [nx, ny] = clampTarget(targetX + dx, targetY + dy);
    targetX = nx;
    targetY = ny;
    anchorX = nx;
    anchorY = ny;
    wanderSign = anchorX >= cssW * 0.5 ? -1 : 1;
    idleTime = 0;
    stroll = 0;
    if (reducedMotion) {
      posX = nx;
      posY = ny;
      dropWetSpot(nx, ny, 0.82, 1.0);
      syncGripTransform();
    }
    dirty = true;
    scheduleNext();
  };

  const onWindowPointerMove = (e: PointerEvent): void => {
    const iw = Math.max(1, window.innerWidth);
    const ih = Math.max(1, window.innerHeight);
    leanTargetX = clamp((e.clientX / iw) * 2 - 1, -1, 1);
    leanTargetY = clamp((e.clientY / ih) * 2 - 1, -1, 1);
  };

  const onVisibilityChange = (): void => {
    if (document.hidden) {
      stopLoop();
    } else {
      dirty = true;
      scheduleNext();
    }
  };

  const onReducedMotionChange = (e: MediaQueryListEvent): void => {
    reducedMotion = e.matches;
    if (reducedMotion) {
      stopLoop();
      t = 4;
      glassT = 1;
      glass = 1;
      dirty = true;
      scheduleNext();
    } else {
      dirty = true;
      scheduleNext();
    }
  };

  const onContextLost = (e: Event): void => {
    e.preventDefault();
    retireGpu();
  };

  gripBtn.addEventListener('pointerdown', onGripPointerDown);
  gripBtn.addEventListener('pointermove', onGripPointerMove);
  gripBtn.addEventListener('pointerup', endDrag);
  gripBtn.addEventListener('pointercancel', endDrag);
  gripBtn.addEventListener('lostpointercapture', endDrag);
  gripBtn.addEventListener('keydown', onGripKeyDown);
  window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);
  reducedMotionQuery.addEventListener('change', onReducedMotionChange);
  canvas.addEventListener('webglcontextlost', onContextLost);

  // ---------------------------------------------------------------------------
  // Observers: IntersectionObserver (0 rAF/sec offscreen), ResizeObserver, Theme
  // ---------------------------------------------------------------------------

  const initialStageRect = stage.getBoundingClientRect();
  inView = initialStageRect.bottom > 0 && initialStageRect.top < window.innerHeight;

  const io = new IntersectionObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      inView = entry.isIntersecting;
      if (!inView) {
        stopLoop();
      } else {
        dirty = true;
        scheduleNext();
      }
    },
    { threshold: 0 },
  );
  io.observe(stage);

  let resizeTimer = 0;
  const ro = new ResizeObserver(() => {
    if (destroyed || retired) return;
    if (computeLayout()) {
      dirty = true;
      if (!fontsReady) return;
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = 0;
        if (!destroyed && !retired) {
          refreshWordmarkRaster();
        }
      }, 48);
    }
  });
  ro.observe(stage);
  ro.observe(canvas);

  const onFontsLoadingDone = (): void => {
    if (destroyed || retired) return;
    if (computeLayout()) {
      refreshWordmarkRaster();
    }
  };
  document.fonts?.addEventListener?.('loadingdone', onFontsLoadingDone);

  function refreshTheme(): void {
    if (destroyed || retired) return;
    theme = readThemePalette(stage, isDark());
    dirty = true;
    scheduleNext();
  }

  let lastThemeAttr = document.documentElement.dataset.theme ?? '';
  const themeObserver = new MutationObserver(() => {
    const nextAttr = document.documentElement.dataset.theme ?? '';
    if (nextAttr !== lastThemeAttr) {
      lastThemeAttr = nextAttr;
      refreshTheme();
    }
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  // ---------------------------------------------------------------------------
  // Async Boot: Off-Thread PDE/Caustics Bake + document.fonts.ready Raster
  // ---------------------------------------------------------------------------

  const fontsReadyPromise = Promise.race([
    document.fonts ? document.fonts.ready : Promise.resolve(),
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, 1500);
    }),
  ]);

  void runner.bake().then((baked) => {
    if (destroyed || retired) return;
    tField = uploadFloatTexture(tField, baked.fieldW, baked.fieldH, baked.skinFloat, packSkinToRgba8);
    tLight = uploadFloatTexture(tLight, baked.lightW, baked.lightH, baked.lightFloat, packLightToRgba8);
    if (!tField || !tLight) {
      retireGpu();
      return;
    }
    opticsReady = true;
    dirty = true;
    scheduleNext();
  });

  void fontsReadyPromise.then(() => {
    if (destroyed || retired) return;
    fontsReady = true;
    if (computeLayout()) {
      refreshWordmarkRaster();
    }
  });

  // ---------------------------------------------------------------------------
  // Cleanup Handle
  // ---------------------------------------------------------------------------

  return {
    refreshTheme,

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      stopLoop();
      if (resizeTimer) {
        window.clearTimeout(resizeTimer);
        resizeTimer = 0;
      }

      io.disconnect();
      ro.disconnect();
      themeObserver.disconnect();
      document.fonts?.removeEventListener?.('loadingdone', onFontsLoadingDone);

      gripBtn.removeEventListener('pointerdown', onGripPointerDown);
      gripBtn.removeEventListener('pointermove', onGripPointerMove);
      gripBtn.removeEventListener('pointerup', endDrag);
      gripBtn.removeEventListener('pointercancel', endDrag);
      gripBtn.removeEventListener('lostpointercapture', endDrag);
      gripBtn.removeEventListener('keydown', onGripKeyDown);
      window.removeEventListener('pointermove', onWindowPointerMove);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      reducedMotionQuery.removeEventListener('change', onReducedMotionChange);
      canvas.removeEventListener('webglcontextlost', onContextLost);

      runner.dispose();

      if (tField) gl.deleteTexture(tField);
      if (tLight) gl.deleteTexture(tLight);
      if (tType) gl.deleteTexture(tType);
      if (tAway) gl.deleteTexture(tAway);
      if (tArt) gl.deleteTexture(tArt);
      if (artFbo) gl.deleteFramebuffer(artFbo);
      if (vao) gl.deleteVertexArray(vao);
      gl.deleteProgram(paperProg.program);
      gl.deleteProgram(dropProg.program);

      stage.classList.remove('is-gpu-active');
      gripBtn.style.transform = '';
      gripBtn.style.cursor = prevGripCursor;
      gripBtn.style.touchAction = prevGripTouchAction;
      if (gripOwnedSize) {
        gripBtn.style.width = '';
        gripBtn.style.height = '';
        gripBtn.style.left = '';
        gripBtn.style.top = '';
      }
    },
  };
}
