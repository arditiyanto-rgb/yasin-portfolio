import type {
  HeroOpticalReadout,
  HeroShaderController,
  ShaderPreset,
  ThemeMode,
} from '../data/types.ts';

// =============================================================================
// Optical Constants & Cached SOR Membrane / Photon-Mapped Caustic Field
// Adapted from bleed.build's exact 2D Poisson SOR (omega=1.93) + 4-ray caustics
// =============================================================================

const FIELD = { x: -16, y: -12, w: 32, h: 24, cells: 8 } as const;
const LIGHT = { x: -22, y: -17, w: 46, h: 36, cells: 6 } as const;
const GLASS = { height: 4.05, base: 0.34, gap: 1.82, ior: 1.48, float: 3.55 } as const;
const RISE = 1.1;
const WET_COUNT = 16;
const MAX_PIXEL_BUDGET = 5_600_000;

interface SolvedField {
  readonly W: number;
  readonly H: number;
  readonly out: Float32Array;
  readonly skinHalf: Uint16Array;
}

interface BakedLight {
  readonly w: number;
  readonly h: number;
  readonly mapHalf: Uint16Array;
}

interface BakedOptics {
  readonly field: SolvedField;
  readonly light: BakedLight;
}

let cachedOptics: BakedOptics | null = null;

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value));
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function ease(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? `${clean[0] ?? 'e'}${clean[0] ?? 'e'}${clean[1] ?? '2'}${clean[1] ?? '2'}${clean[2] ?? '3'}${clean[2] ?? '3'}`
      : clean;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return [0.882, 0.149, 0.192];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function toHalf(arr: Float32Array): Uint16Array {
  const f = new Float32Array(1);
  const u = new Uint32Array(f.buffer);
  const out = new Uint16Array(arr.length);
  for (let idx = 0; idx < arr.length; idx++) {
    f[0] = arr[idx] ?? 0;
    const b = u[0] ?? 0;
    const sign = (b >> 16) & 0x8000;
    const exp = ((b >> 23) & 255) - 112;
    out[idx] =
      exp <= 0
        ? sign
        : exp > 30
          ? sign | 0x7bff
          : sign | (exp << 10) | ((b >> 13) & 0x3ff);
  }
  return out;
}

/**
 * Signed distance to the Anamorphic Cinema-Lens Prism (negative inside).
 * Outer super-ellipse cinema barrel (1.45:1) minus vertical 2x anamorphic aperture.
 */
function lensDistance(x: number, y: number): number {
  const ax = Math.abs(x) / 13.8;
  const ay = Math.abs(y) / 9.5;
  const p = 3.2;
  const r = Math.pow(Math.pow(ax, p) + Math.pow(ay, p), 1 / p);
  const outer = (r - 1.0) * 10.6;
  const ex = x / 2.65;
  const ey = y / 4.45;
  const inner = (Math.hypot(ex, ey) - 1.0) * 3.1;
  return Math.max(outer, -inner);
}

/**
 * Solves 2D Poisson membrane PDE (grad^2 u = -1, u = 0 on boundary) via
 * 112 iterations of Successive Over-Relaxation (omega = 1.93) with cut-cell
 * boundary weights and Bleed's smooth rim skin factorization.
 */
function solveAnamorphicField(): SolvedField {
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
    d[k] = -lensDistance(px, py);
  }

  for (let k = 0; k < N; k++) {
    const dk = d[k] ?? 0;
    if (dk > 0) {
      u[k] = dk * (7.5 - Math.min(dk, 3.8)) * 0.45;
      let ssum = 0;
      for (let sIdx = 0; sIdx < sides.length; sIdx++) {
        const s = sides[sIdx] ?? 0;
        const dn = d[k + s] ?? 0;
        ssum += Math.min(0, dn) / dk;
      }
      share[k] = 0.25 / (1 - 0.25 * ssum);
    }
  }

  const omega = 1.93;
  const step = 1 / (cells * cells);
  for (let it = 0; it < 112; it++) {
    for (let k = W; k < N - W; k++) {
      if ((d[k] ?? 0) > 0) {
        const uk = u[k] ?? 0;
        const nbrs =
          (u[k - 1] ?? 0) + (u[k + 1] ?? 0) + (u[k - W] ?? 0) + (u[k + W] ?? 0) + step;
        u[k] = uk + omega * (nbrs * (share[k] ?? 0) - uk);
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
  const skin = new Float32Array(N * 4);
  const g = new Float32Array(N);

  for (let k = 0; k < N; k++) {
    const dk = d[k] ?? 0;
    if (dk > 0) {
      const uk = u[k] ?? 0;
      g[k] = uk / top / rise(dk);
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

  for (let k = W; k < N - W; k++) {
    const gk = g[k] ?? 0;
    if (gk) {
      const gp1 = g[k + 1] ?? 0;
      const gm1 = g[k - 1] ?? 0;
      const gpW = g[k + W] ?? 0;
      const gmW = g[k - W] ?? 0;
      skin[k * 4] = gk;
      skin[k * 4 + 1] = gp1 && gm1 ? (gp1 - gm1) * cells * 0.5 : 0;
      skin[k * 4 + 2] = gpW && gmW ? (gpW - gmW) * cells * 0.5 : 0;
      skin[k * 4 + 3] = 1;
    }
  }

  return { W, H, out, skinHalf: toHalf(skin) };
}

function refractVec(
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

/**
 * 4-ray-per-cell stratified photon mapping for RGB spectral caustics + soft contact shadow.
 */
function castAnamorphicLight(solved: SolvedField): BakedLight {
  const { W, H, out } = solved;
  const lw = LIGHT.w * LIGHT.cells;
  const lh = LIGHT.h * LIGHT.cells;
  const map = new Float32Array(lw * lh * 4);
  const clear: readonly [number, number, number] = [0.95, 0.22, 0.17];
  const sn = Math.hypot(0.38, 0.6, 1);
  const sun: readonly [number, number, number] = [0.38 / sn, 0.6 / sn, -1 / sn];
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
        const ior = GLASS.ior + (c - 1) * 0.026;
        const r = refractVec(sun, up, 1 / ior);
        if (!r) continue;
        const run = (h + GLASS.base) / Math.max(-r[2], 0.08);
        const q = refractVec(r, down, ior);
        if (!q || q[2] >= -0.001) continue;
        land(
          px + r[0] * run - (q[0] / q[2]) * GLASS.float,
          py + r[1] * run - (q[1] / q[2]) * GLASS.float,
          c,
          wt * Math.pow(clear[c] ?? 0.5, run * 0.38),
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
    for (let pIdx = 0; pIdx < passes.length; pIdx++) {
      const passSpec = passes[pIdx];
      if (!passSpec) continue;
      const [count, len, major, minor] = passSpec;
      for (let a = 0; a < count; a++) {
        let sum = 0;
        for (let b = 0; b < len; b++) {
          line[b] = map[a * major + b * minor + channel] ?? 0;
        }
        for (let b = 0; b < rad; b++) {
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
    [3, 4],
    [3, 4],
  ];
  for (let i = 0; i < blurPlan.length; i++) {
    const step = blurPlan[i];
    if (step) boxBlur(step[0], step[1]);
  }

  return { w: lw, h: lh, mapHalf: toHalf(map) };
}

function getBakedOptics(): BakedOptics {
  if (!cachedOptics) {
    const field = solveAnamorphicField();
    const light = castAnamorphicLight(field);
    cachedOptics = { field, light };
  }
  return cachedOptics;
}

/**
 * Exact O(W*H) Felzenszwalb-Huttenlocher 2D Euclidean Distance Transform
 * over the rasterized wordmark alpha/luminance mask.
 */
function computeInkDistanceHalf(
  pixels: Uint8ClampedArray,
  w: number,
  h: number,
  scaleToCssPx: number,
): Uint16Array {
  const INF = 1e9;
  const g = new Float32Array(w * h);
  const maxDim = Math.max(w, h);
  const f = new Float64Array(maxDim);
  const v = new Uint32Array(maxDim);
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
    let i = 0;
    for (let q = 0; q < len; q++) {
      while ((z[i + 1] ?? INF) < q) i++;
      const vi = v[i] ?? 0;
      g[start + q * stride] = (f[vi] ?? INF) + (q - vi) * (q - vi);
    }
  };

  for (let x = 0; x < w; x++) pass1D(x, w, h);
  for (let y = 0; y < h; y++) pass1D(y * w, 1, w);

  const out = new Float32Array(w * h * 4);
  for (let i = 0; i < g.length; i++) {
    const dist = Math.min(200, Math.sqrt(Math.max(0, g[i] ?? INF)) * scaleToCssPx);
    out[i * 4] = dist;
    out[i * 4 + 3] = 1;
  }
  return toHalf(out);
}

// =============================================================================
// GLSL ES 3.00 Shaders (Exact Bleed Optical Physics + Cinema-Lens Prism)
// =============================================================================

const FULLSCREEN_VERT = `#version 300 es
precision highp float;
void main() {
  float x = float(gl_VertexID % 2) * 4.0 - 1.0;
  float y = 1.0 - float(gl_VertexID / 2) * 4.0;
  gl_Position = vec4(x, y, 0.0, 1.0);
}
`;

const SHADER_LIB = `
vec2 rot2(vec2 p, float a) {
  float c = cos(a), s = sin(a);
  return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}
vec2 hash22(vec2 p) {
  vec3 q = fract(vec3(p.x, p.y, p.x) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
float gnoise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  vec2 s = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 a = hash22(i) * 2.0 - 1.0;
  vec2 b = hash22(i + vec2(1.0, 0.0)) * 2.0 - 1.0;
  vec2 c = hash22(i + vec2(0.0, 1.0)) * 2.0 - 1.0;
  vec2 d = hash22(i + vec2(1.0, 1.0)) * 2.0 - 1.0;
  return mix(
    mix(dot(a, f), dot(b, f - vec2(1.0, 0.0)), s.x),
    mix(dot(c, f - vec2(0.0, 1.0)), dot(d, f - vec2(1.0, 1.0)), s.x),
    s.y
  ) * 1.4142;
}
float fbm2(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  float norm = 0.0;
  for (int i = 0; i < 2; i++) {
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

const PAPER_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

out vec4 outColor;
${SHADER_LIB}

uniform vec2 uRes;
uniform vec2 uAt;
uniform float uSize;
uniform float uTurn;
uniform float uDpr;
uniform vec3 uBg;
uniform vec3 uInk;
uniform vec3 uRed;
uniform vec3 uAmber;
uniform float uCaustic;
uniform float uLift;
uniform float uLight;
uniform float uHalation;
uniform vec4 uWet[${WET_COUNT}];
uniform sampler2D tType;
uniform sampler2D tAway;
uniform sampler2D tLight;

void main() {
  vec2 xy = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = xy / uRes;

  float glyph = texture(tType, uv).r;
  float away = texture(tAway, uv).r * uDpr;

  float wet = 0.0;
  if (glyph < 0.996 && away < uDpr * 46.0) {
    for (int i = 0; i < ${WET_COUNT}; i++) {
      vec4 s = uWet[i];
      vec2 q = (xy - s.xy) / max(s.z, 1.0);
      wet = max(wet, s.w * exp(-dot(q, q) * 2.25));
    }
  }

  vec3 paper = toLin(uBg);
  vec3 inkLin = toLin(uInk);
  vec3 col = mix(paper, inkLin, glyph);

  // Felzenszwalb-Huttenlocher EDT driven capillary crimson-amber ink bleed / 35mm halation
  if (wet > 0.01) {
    vec2 p = xy / max(uDpr, 0.5);
    vec2 bend = vec2(fbm2(p * 0.045), fbm2(p * 0.045 + vec2(9.0, 3.0))) - 0.5;
    float vein = 1.0 - abs(gnoise(p * 0.085 + bend * 2.6)) * 1.45;
    float hair = 1.0 - abs(gnoise(p * 0.23 + bend * 4.8)) * 1.32;
    float reach = wet * uDpr * (5.5 + 31.0 * pow(clamp(vein, 0.0, 1.0), 3.8) + 12.0 * pow(clamp(hair, 0.0, 1.0), 3.0)) * (0.65 + 0.7 * uHalation);
    float run = away / max(reach, 0.001);
    float front = (1.0 - smoothstep(0.62, 1.0, run)) * step(0.0001, reach);
    float body = front * mix(0.95, 0.48, clamp(run, 0.0, 1.0)) * smoothstep(0.0, 0.25, wet);
    vec3 bleedLin = mix(toLin(uAmber), toLin(uRed), smoothstep(0.08, 0.65, run));
    // Dark mode: luminous crimson-amber optical halation + bleed; light mode: archival crimson capillary bleed
    vec3 darkBleed = col + bleedLin * body * 1.08;
    vec3 lightBleed = mix(col, toLin(uRed), body * 0.92);
    vec3 mixedBleed = mix(lightBleed, darkBleed, step(0.001, uLift));
    col = mix(col, mixedBleed, 1.0 - glyph);
  }

  // Photon-mapped RGB caustics & soft directional contact shadow
  vec2 q = rot2(xy - uAt, -uTurn) / max(uSize, 0.001);
  vec2 m = (q - vec2(${LIGHT.x}.0, ${LIGHT.y}.0)) / vec2(${LIGHT.w}.0, ${LIGHT.h}.0);
  if (m.x > 0.0 && m.y > 0.0 && m.x < 1.0 && m.y < 1.0) {
    vec4 l = texture(tLight, m);
    float edge = smoothstep(0.0, 0.06, m.x) * (1.0 - smoothstep(0.94, 1.0, m.x))
               * smoothstep(0.0, 0.06, m.y) * (1.0 - smoothstep(0.94, 1.0, m.y));
    float shade = clamp(l.a * 0.9, 0.0, 0.94);
    vec3 lit = vec3(1.0 - shade) + l.rgb * uCaustic;
    col = mix(col, (col + vec3(uLift)) * lit - vec3(uLift * (1.0 - shade)), uLight * edge);
  }

  outColor = vec4(toSrgb(clamp(col, 0.0, 1.5)) + dither(xy), 1.0);
}
`;

const LENS_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

out vec4 outColor;
${SHADER_LIB}

uniform vec2 uRes;
uniform vec2 uAt;
uniform vec2 uLean;
uniform float uSize;
uniform float uTurn;
uniform float uIor;
uniform float uSpread;
uniform float uDye;
uniform float uGel;
uniform float uSky;
uniform float uDark;
uniform vec3 uTint;
uniform sampler2D tArt;
uniform sampler2D tField;

float lensSDF(vec2 p) {
  vec2 a = abs(p) / vec2(13.8, 9.5);
  float r = pow(pow(a.x, 3.2) + pow(a.y, 3.2), 1.0 / 3.2);
  float outer = (r - 1.0) * 10.6;
  vec2 e = p / vec2(2.65, 4.45);
  float inner = (length(e) - 1.0) * 3.1;
  return max(outer, -inner);
}

float boxSoft(vec2 p, vec2 c, vec2 h, float a, float soft) {
  vec2 q = abs(rot2(p - c, a)) - h;
  return 1.0 - smoothstep(-soft, soft, max(q.x, q.y));
}

// Dual studio softbox + rim strip + warm tungsten bounce environment
vec3 studioEnv(vec3 r) {
  vec2 p = r.xy / max(1.0 + r.z, 0.06) + uLean * 0.13;
  float far = length(p);
  float keyBox = boxSoft(p, vec2(-0.35, -0.39), vec2(0.21, 0.115), 0.36, 0.013);
  keyBox *= 1.0 - boxSoft(p, vec2(-0.35, -0.39), vec2(0.26, 0.0048), 0.36, 0.004);
  float rimStrip = boxSoft(p, vec2(0.66, 0.08), vec2(0.022, 0.44), -0.14, 0.018);
  float lowCard = boxSoft(p, vec2(0.11, 0.73), vec2(0.32, 0.038), 0.11, 0.048);
  float anamCoat = exp(-abs(p.y + 0.05) * 28.0) * smoothstep(0.95, 0.12, abs(p.x)) * 0.42;
  float sky = smoothstep(0.34, 1.08, far) * (0.55 - 0.45 * clamp(p.y, -1.0, 1.0));
  return vec3(1.0, 0.985, 0.96) * (keyBox * 23.0 + rimStrip * 8.4)
       + vec3(1.0, 0.68, 0.40) * (lowCard * 2.8 + anamCoat * 2.0)
       + vec3(1.0, 0.98, 0.96) * sky * uSky;
}

// Bleed's 4-tap hardware-bilinear B-spline bicubic lookup + analytic rim skin product rule
vec3 sampleSkin(vec2 q) {
  float d = lensSDF(q);
  float k = 1.0 - clamp(-d / ${RISE}, 0.0, 1.0);
  float rise = 1.0 - k * k * k;
  vec2 way = vec2(
    lensSDF(q - vec2(0.022, 0.0)) - lensSDF(q + vec2(0.022, 0.0)),
    lensSDF(q - vec2(0.0, 0.022)) - lensSDF(q + vec2(0.0, 0.022))
  ) * 22.727;

  vec2 c = (q - vec2(${FIELD.x}.0, ${FIELD.y}.0)) * ${FIELD.cells}.0 - vec2(0.5);
  vec2 i = floor(c);
  vec2 t = c - i;
  vec2 w3 = t * t * t / 6.0;
  vec2 w0 = vec2(1.0 / 6.0) - t * 0.5 + t * t * 0.5 - w3;
  vec2 farW = vec2(1.0 / 6.0) + t * 0.5 + t * t * 0.5 - t * t * t / 3.0;
  vec2 nearW = vec2(1.0) - farW;
  vec2 fSize = vec2(${FIELD.w * FIELD.cells}.0, ${FIELD.h * FIELD.cells}.0);
  vec2 a = clamp((i + vec2(0.5) - w0 / nearW) / fSize, vec2(0.002), vec2(0.998));
  vec2 b = clamp((i + vec2(1.5) + w3 / farW) / fSize, vec2(0.002), vec2(0.998));

  vec4 f = (texture(tField, a) * nearW.x + texture(tField, vec2(b.x, a.y)) * farW.x) * nearW.y
         + (texture(tField, vec2(a.x, b.y)) * nearW.x + texture(tField, b) * farW.x) * farW.y;

  float s = sqrt(max(f.x * rise, 0.0012));
  vec2 grad = (f.yz * rise + way * f.x * 3.0 * k * k / ${RISE}) / (2.0 * s);
  return vec3(grad, s);
}

vec2 artUv(vec2 p) {
  return clamp(vec2(p.x / uRes.x, 1.0 - p.y / uRes.y), vec2(0.001), vec2(0.999));
}

void main() {
  vec2 xy = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec3 under = texture(tArt, artUv(xy)).rgb;
  vec2 q = rot2(xy - uAt, -uTurn) / max(uSize, 0.001);
  float d = lensSDF(q);
  float cover = clamp(0.5 - d * uSize, 0.0, 1.0);
  if (cover <= 0.001) {
    outColor = vec4(under, 1.0);
    return;
  }

  float high = ${GLASS.height};
  vec3 eye = normalize(vec3(uLean * 0.11, -1.0));
  vec3 sum = vec3(0.0);
  vec3 wsum = vec3(0.0);
  vec3 shine = vec3(0.0);
  vec3 nAvg = vec3(0.0);
  float sAvg = 0.0;

  // Beer-Lambert crimson dye spectrum blended gently with active preset tint
  vec3 tintLin = toLin(uTint);
  vec3 dyeBase = mix(vec3(0.95, 0.21, 0.22), clamp(tintLin * 1.15 + vec3(0.18, 0.06, 0.08), 0.12, 0.97), 0.35);

  // 4 rotated subpixels x 3 wavelengths = 12 stratified spectral Snell rays
  for (int j = 0; j < 4; j++) {
    vec2 spot = vec2(float(j % 2) - 0.5, float(j / 2) - 0.5) * 0.5
              + vec2(float(j / 2) - 0.5, 0.5 - float(j % 2)) * 0.25;
    vec3 f = sampleSkin(q + spot / max(uSize, 0.001));
    float h = high * f.z;
    vec2 slope = f.xy * vec2(1.1, 0.95) * high;
    vec3 m = normalize(vec3(-rot2(slope, uTurn), 1.0));
    float fres = 0.035 + 0.965 * pow(1.0 - clamp(m.z, 0.0, 1.0), 4.6);
    nAvg += m;
    sAvg += f.z * 0.25;

    for (int i = 0; i < 3; i++) {
      float l = (float(i * 4 + j) + 0.5) / 6.0 - 1.0;
      float ior = uIor + l * uSpread;
      vec3 a = refract(eye, m, 1.0 / ior);
      float run = (h + ${GLASS.base}) / max(-a.z, 0.12);
      vec3 b = refract(a, vec3(0.0, 0.0, 1.0), ior);
      vec2 out2 = (b.z < -0.0001) ? (b.xy / max(-b.z, 0.22)) : (a.xy * 2.2);
      vec2 hit = (a.xy * run + out2 * ${GLASS.gap}) * uSize;
      vec3 w = max(vec3(1.0) - abs(vec3(l + 0.62, l, l - 0.62)) * vec3(1.5, 1.9, 1.5), vec3(0.0));
      vec3 c = toLin(texture(tArt, artUv(xy + hit)).rgb);
      vec3 absorb = pow(dyeBase, vec3(run * uDye));
      sum += c * w * absorb * (1.0 - fres);
      wsum += w;
    }

    vec3 r = reflect(vec3(0.0, 0.0, -1.0), m);
    vec3 inner = studioEnv(normalize(vec3(-r.xy * 0.82, abs(r.z) + 0.25))) * vec3(0.92, 0.12, 0.13) * 0.055;
    shine += (inner + studioEnv(r) * fres) * 0.25;
  }

  nAvg = normalize(nAvg);
  vec3 through = sum / max(wsum, vec3(0.001));
  float wrap = clamp(dot(nAvg.xy, vec2(0.55, 0.62)) * 0.5 + 0.5, 0.0, 1.0);
  float thin = 1.0 - sAvg;
  vec3 gel = vec3(0.62, 0.018, 0.024) * (0.20 + 0.94 * wrap * wrap) * (0.52 + 0.74 * sAvg)
           + vec3(0.84, 0.16, 0.055) * pow(wrap, 4.8) * (0.32 + thin * 0.85);

  vec3 col = through + gel * uGel + shine;
  // Filmic soft-shoulder highlight rolloff (Bleed exact curve)
  col = col / (vec3(1.0) + max(col - vec3(0.75), vec3(0.0)) * 0.55);
  float rimRing = smoothstep(0.28, 0.0, abs(d)) * 0.10;
  col += vec3(0.96, 0.42, 0.28) * rimRing * (0.35 + 0.65 * uDark);

  outColor = vec4(mix(under, toSrgb(col), cover) + dither(xy), 1.0);
}
`;

// =============================================================================
// WebGL2 Helpers
// =============================================================================

interface ProgramHandle {
  readonly program: WebGLProgram;
  loc(name: string): WebGLUniformLocation | null;
}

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
  const locs = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    loc(name: string): WebGLUniformLocation | null {
      if (!locs.has(name)) {
        locs.set(name, gl.getUniformLocation(program, name));
      }
      return locs.get(name) ?? null;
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

// =============================================================================
// Monumental Edge-to-Edge Wordmark Rasterizer (Desktop 1-line, Mobile 2-line)
// =============================================================================

function measureTrackedLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  tracking: number,
): number {
  let total = 0;
  for (let i = 0; i < text.length; i++) {
    total += ctx.measureText(text[i] ?? '').width;
    if (i < text.length - 1) total += tracking;
  }
  return total;
}

function drawTrackedLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  baselineY: number,
  tracking: number,
): void {
  const totalW = measureTrackedLine(ctx, text, tracking);
  let cursorX = centerX - totalW * 0.5;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? '';
    ctx.fillText(ch, cursorX, baselineY);
    cursorX += ctx.measureText(ch).width + tracking;
  }
}

function rasterizeWordmark(
  cssW: number,
  cssH: number,
  scale: number,
  inkColor: string,
  bgColor: string,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(cssW * scale));
  c.height = Math.max(1, Math.round(cssH * scale));
  const ctx = c.getContext('2d', { willReadFrequently: scale < 1 });
  if (!ctx) return c;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.scale(scale, scale);

  const fontStack =
    '"Inter Variable", "Inter Fallback", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  const isNarrow = cssW < 640;

  ctx.fillStyle = inkColor;
  ctx.textBaseline = 'alphabetic';

  if (isNarrow) {
    // Stacked monumental 2-line Yas / sin echoing bleed.build's Ble / ed mobile poster
    const lines = ['Yas', 'sin'] as const;
    const baseSize = 100;
    const trackRatio = -0.052;
    ctx.font = `640 ${baseSize}px ${fontStack}`;
    const widestBase = Math.max(
      measureTrackedLine(ctx, lines[0], baseSize * trackRatio),
      measureTrackedLine(ctx, lines[1], baseSize * trackRatio),
    );
    const maxW = cssW * 0.92;
    const maxH = cssH * 0.84;
    const byWidth = (maxW / Math.max(widestBase, 1)) * baseSize;
    const byHeight = maxH / 1.56;
    const fontSize = Math.max(54, Math.min(byWidth, byHeight));
    const tracking = fontSize * trackRatio;

    ctx.font = `640 ${fontSize}px ${fontStack}`;
    const m = ctx.measureText('Y');
    const capH = m.actualBoundingBoxAscent || fontSize * 0.72;
    const lineStep = capH * 1.04;
    const totalBlockH = capH + lineStep;
    const topY = (cssH - totalBlockH) * 0.5 + capH;

    drawTrackedLine(ctx, lines[0], cssW * 0.5, topY, tracking);
    drawTrackedLine(ctx, lines[1], cssW * 0.5, topY + lineStep, tracking);
  } else {
    // Single-line full-bleed monumental Yassin echoing bleed.build's 640-weight wordmark
    const word = 'Yassin';
    const baseSize = 100;
    const trackRatio = -0.052;
    ctx.font = `640 ${baseSize}px ${fontStack}`;
    const baseW = measureTrackedLine(ctx, word, baseSize * trackRatio);
    const targetW = cssW * 0.955;
    const byWidth = (targetW / Math.max(baseW, 1)) * baseSize;
    const byHeight = (cssH * 0.82) / 0.72;
    const fontSize = Math.max(68, Math.min(byWidth, byHeight));
    const tracking = fontSize * trackRatio;

    ctx.font = `640 ${fontSize}px ${fontStack}`;
    const m = ctx.measureText('Y');
    const capH = m.actualBoundingBoxAscent || fontSize * 0.72;
    const baselineY = (cssH + capH) * 0.5 - fontSize * 0.015;
    drawTrackedLine(ctx, word, cssW * 0.5, baselineY, tracking);
  }

  return c;
}

// =============================================================================
// Hero Optical Controller
// =============================================================================

interface WetSpot {
  x: number;
  y: number;
  w: number;
  age: number;
}

export function createHeroShader(
  canvas: HTMLCanvasElement,
  initialPreset: ShaderPreset,
  initialTheme: ThemeMode,
  initialReducedMotion: boolean,
): HeroShaderController {
  let theme: ThemeMode = initialTheme;
  let preset: ShaderPreset = initialPreset;
  let reducedMotion = initialReducedMotion;
  let destroyed = false;
  let rafId = 0;
  let inView = true;
  let initialized = false;
  let dirty = true;

  let cssW = 640;
  let cssH = 360;
  let pw = 640;
  let ph = 360;
  let dpr = 1;

  // Critically damped optical spring state
  const lens = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    tx: 0,
    ty: 0,
    turn: -0.022,
  };
  const lean = { x: 0, y: 0, tx: 0, ty: 0 };
  const wet: WetSpot[] = Array.from({ length: WET_COUNT }, () => ({
    x: 0,
    y: 0,
    w: 0,
    age: 99,
  }));
  const wetFlat = new Float32Array(WET_COUNT * 4);
  let wetSlot = 0;

  let pointerInside = false;
  let dragging: { pointerId: number; dx: number; dy: number; lastX: number; tiltGoal: number } | null = null;
  let idleTime = 0;
  let lastFrameTs = performance.now();

  let readoutListener: ((readout: HeroOpticalReadout) => void) | null = null;
  let lastReadoutTs = 0;
  let lastReadoutDrag = false;
  let lastReadoutX = Number.NaN;
  let lastReadoutY = Number.NaN;

  // Attempt WebGL2 setup (preserveDrawingBuffer: true guarantees clean snapshots even when paused)
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });

  let paperProg: ProgramHandle | null = null;
  let lensProg: ProgramHandle | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let fbo: WebGLFramebuffer | null = null;
  let fieldTex: WebGLTexture | null = null;
  let lightTex: WebGLTexture | null = null;
  let typeTex: WebGLTexture | null = null;
  let awayTex: WebGLTexture | null = null;
  let artTex: WebGLTexture | null = null;
  let gpuActive = false;

  if (gl) {
    paperProg = buildProgram(gl, PAPER_FRAG);
    lensProg = buildProgram(gl, LENS_FRAG);
    vao = gl.createVertexArray();
    fbo = gl.createFramebuffer();
    if (paperProg && lensProg && vao && fbo) {
      const optics = getBakedOptics();
      fieldTex = createTexture2D(
        gl,
        optics.field.W,
        optics.field.H,
        gl.RGBA16F,
        gl.RGBA,
        gl.HALF_FLOAT,
        optics.field.skinHalf,
      );
      lightTex = createTexture2D(
        gl,
        optics.light.w,
        optics.light.h,
        gl.RGBA16F,
        gl.RGBA,
        gl.HALF_FLOAT,
        optics.light.mapHalf,
      );
      if (fieldTex && lightTex) {
        gpuActive = true;
      }
    }
  }

  let ctx2d: CanvasRenderingContext2D | null = !gpuActive ? canvas.getContext('2d') : null;
  const backend: 'webgl2' | 'webgl' | '2d' = gpuActive ? 'webgl2' : '2d';

  function syncGpuActiveClasses(active: boolean): void {
    const parent = canvas.parentElement;
    if (!parent) return;
    parent.classList.toggle('is-gpu-active', active);
    const wordmark = parent.querySelector('.hero-wordmark');
    if (wordmark) {
      wordmark.classList.toggle('is-gpu-active', active);
    }
  }

  function lensUnit(): number {
    if (cssW < 640) {
      return Math.min(cssW * 0.0132, cssH * 0.0285);
    }
    return Math.min(cssW * 0.0108, cssH * 0.0355);
  }

  function restingPose(): [number, number] {
    if (cssW < 640) {
      return [cssW * 0.62, cssH * 0.54];
    }
    // Rest asymmetrically over second s / i so Yassin reads instantly on frame 1
    return [cssW * 0.655, cssH * 0.54];
  }

  function seedInitialWet(cx: number, cy: number): void {
    const u = lensUnit();
    for (let i = 0; i < WET_COUNT; i++) {
      const spot = wet[i];
      if (spot) {
        spot.x = cx;
        spot.y = cy;
        spot.w = 0;
        spot.age = 99;
      }
    }
    const s0 = wet[0];
    const s1 = wet[1];
    if (s0) {
      s0.x = cx - u * 2.6;
      s0.y = cy + u * 0.35;
      s0.w = 0.78;
      s0.age = 0.4;
    }
    if (s1) {
      s1.x = cx;
      s1.y = cy;
      s1.w = 0.96;
      s1.age = 0.1;
    }
    wetSlot = 1;
  }

  function emitReadout(now: number, force = false): void {
    if (!readoutListener) return;
    const isDragging = dragging !== null;
    const normX = Number(clamp((lens.x / Math.max(cssW, 1)) * 2 - 1, -1, 1).toFixed(2));
    const normY = Number(clamp((lens.y / Math.max(cssH, 1)) * 2 - 1, -1, 1).toFixed(2));
    const moved = Math.abs(normX - lastReadoutX) >= 0.01 || Math.abs(normY - lastReadoutY) >= 0.01;
    if (!force && isDragging === lastReadoutDrag && (!moved || now - lastReadoutTs < 75)) {
      return;
    }
    lastReadoutTs = now;
    lastReadoutDrag = isDragging;
    lastReadoutX = normX;
    lastReadoutY = normY;
    readoutListener({
      offsetX: normX,
      offsetY: normY,
      ior: preset.ior || GLASS.ior,
      dragging: isDragging,
    });
  }

  function bakeWordmarkBuffers(): void {
    if (!gpuActive || !gl || !fbo) return;
    if (typeTex) gl.deleteTexture(typeTex);
    if (awayTex) gl.deleteTexture(awayTex);
    if (artTex) gl.deleteTexture(artTex);

    const hi = rasterizeWordmark(cssW, cssH, dpr, '#ffffff', '#000000');
    typeTex = createTexture2D(gl, hi.width, hi.height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, hi);

    const distScale = Math.min(0.6, 512 / Math.max(cssW, 1));
    const lo = rasterizeWordmark(cssW, cssH, distScale, '#ffffff', '#000000');
    const loCtx = lo.getContext('2d', { willReadFrequently: true });
    if (loCtx) {
      const px = loCtx.getImageData(0, 0, lo.width, lo.height).data;
      const distHalf = computeInkDistanceHalf(px, lo.width, lo.height, 1 / distScale);
      awayTex = createTexture2D(gl, lo.width, lo.height, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, distHalf);
    }

    artTex = createTexture2D(gl, pw, ph, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null);

    // Verify FBO completeness once after resize; gracefully drop to 2D if unsupported
    if (artTex) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, artTex, 0);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        gpuActive = false;
        syncGpuActiveClasses(false);
        ctx2d = canvas.getContext('2d');
      }
    }
    dirty = true;
  }

  function resize(): void {
    if (destroyed) return;
    const rect = canvas.getBoundingClientRect();
    const rawW = rect.width || canvas.clientWidth || 640;
    const rawH = rect.height || canvas.clientHeight || 360;
    if (rawW < 4 || rawH < 4) return;

    const maxDprForBudget = Math.sqrt(MAX_PIXEL_BUDGET / Math.max(1, rawW * rawH));
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2.0, maxDprForBudget);
    const nextPw = Math.max(1, Math.round(rawW * nextDpr));
    const nextPh = Math.max(1, Math.round(rawH * nextDpr));

    const prevW = cssW;
    const prevH = cssH;
    const prevNarrow = prevW < 640;
    const sizeChanged =
      nextPw !== pw || nextPh !== ph || Math.abs(rawW - cssW) > 0.5 || Math.abs(rawH - cssH) > 0.5;
    cssW = rawW;
    cssH = rawH;
    dpr = nextDpr;
    pw = nextPw;
    ph = nextPh;

    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }

    const nextNarrow = cssW < 640;
    if (!initialized || prevNarrow !== nextNarrow) {
      const [rx, ry] = restingPose();
      lens.x = lens.tx = rx;
      lens.y = lens.ty = ry;
      lens.vx = 0;
      lens.vy = 0;
      seedInitialWet(rx, ry);
      initialized = true;
    } else if (sizeChanged) {
      const sx = cssW / Math.max(prevW, 1);
      const sy = cssH / Math.max(prevH, 1);
      const u = lensUnit();
      const padX = Math.min(u * 13.5, cssW * 0.36);
      const padY = Math.min(u * 10.5, cssH * 0.36);
      lens.x = clamp(lens.x * sx, padX, cssW - padX);
      lens.y = clamp(lens.y * sy, padY, cssH - padY);
      lens.tx = clamp(lens.tx * sx, padX, cssW - padX);
      lens.ty = clamp(lens.ty * sy, padY, cssH - padY);
      for (let i = 0; i < WET_COUNT; i++) {
        const spot = wet[i];
        if (spot) {
          spot.x *= sx;
          spot.y *= sy;
        }
      }
    }

    if (sizeChanged || !typeTex) {
      bakeWordmarkBuffers();
    }

    dirty = true;
    renderFrame(performance.now(), true);
  }

  function render2dFallback(): void {
    if (!ctx2d) return;
    const isLight = theme === 'light';
    const bg = isLight ? '#f6f5f2' : '#0a0a0b';
    const ink = isLight ? '#121213' : '#f3efe6';
    const red = isLight ? '#d31b29' : '#e12631';

    const wordCanvas = rasterizeWordmark(cssW, cssH, dpr, ink, bg);
    ctx2d.clearRect(0, 0, pw, ph);
    ctx2d.drawImage(wordCanvas, 0, 0, pw, ph);

    const cx = lens.x * dpr;
    const cy = lens.y * dpr;
    const u = lensUnit() * dpr;
    const rx = u * 13.8;
    const ry = u * 9.5;

    ctx2d.save();
    ctx2d.translate(cx, cy);
    ctx2d.rotate(lens.turn);

    // Subtle crimson contact caustic glow
    const glow = ctx2d.createRadialGradient(u * 2.2, u * 3.0, u * 2, 0, 0, rx * 1.35);
    glow.addColorStop(0, isLight ? 'rgba(211,27,41,0.30)' : 'rgba(225,38,49,0.36)');
    glow.addColorStop(1, 'rgba(225,38,49,0)');
    ctx2d.fillStyle = glow;
    ctx2d.beginPath();
    ctx2d.ellipse(u * 1.8, u * 2.4, rx * 1.25, ry * 1.25, 0, 0, Math.PI * 2);
    ctx2d.fill();

    // Sculpted crimson cinema lens barrel + anamorphic vertical aperture cutout
    ctx2d.beginPath();
    ctx2d.roundRect(-rx, -ry, rx * 2, ry * 2, ry * 0.56);
    ctx2d.ellipse(0, 0, u * 2.65, u * 4.45, 0, 0, Math.PI * 2, true);
    const bodyGrad = ctx2d.createLinearGradient(-rx, -ry, rx, ry);
    bodyGrad.addColorStop(0, 'rgba(255,148,128,0.42)');
    bodyGrad.addColorStop(0.45, isLight ? 'rgba(211,27,41,0.68)' : 'rgba(225,38,49,0.74)');
    bodyGrad.addColorStop(1, 'rgba(98,20,24,0.82)');
    ctx2d.fillStyle = bodyGrad;
    ctx2d.fill('evenodd');

    ctx2d.strokeStyle = red;
    ctx2d.lineWidth = Math.max(1.5, dpr * 1.4);
    ctx2d.stroke();
    ctx2d.restore();
  }

  function stepSimulation(now: number, dt: number): boolean {
    const u = lensUnit();
    if (reducedMotion) {
      lens.x = lens.tx;
      lens.y = lens.ty;
      lens.vx = 0;
      lens.vy = 0;
      lens.turn = -0.022;
      lean.x = 0;
      lean.y = 0;
      const liveSpot = wet[WET_COUNT - 1];
      if (liveSpot) {
        liveSpot.x = lens.x;
        liveSpot.y = lens.y;
        liveSpot.w = 0.94;
        liveSpot.age = 0;
      }
      return false;
    }

    if (!pointerInside && !dragging) {
      idleTime += dt;
      if (idleTime > 2.2) {
        const stroll = idleTime - 2.2;
        const [rx, ry] = restingPose();
        lens.tx = clamp(rx + Math.sin(stroll * 0.36) * cssW * 0.13, u * 11, cssW - u * 11);
        lens.ty = clamp(ry + Math.sin(stroll * 0.62) * cssH * 0.055, u * 8.5, cssH - u * 8.5);
      }
    }

    // Critically-damped fluid-head spring physics
    const kSpring = dragging ? 135 : 86;
    const cDamp = dragging ? 20.5 : 15.2;
    lens.vx += ((lens.tx - lens.x) * kSpring - lens.vx * cDamp) * dt;
    lens.vy += ((lens.ty - lens.y) * kSpring - lens.vy * cDamp) * dt;
    lens.x += lens.vx * dt;
    lens.y += lens.vy * dt;

    // 0.111 rad drag tilt + subtle velocity-coupled optical inertia
    const targetTurn = dragging
      ? clamp(dragging.tiltGoal + lens.vx / Math.max(u * 280, 1), -0.111, 0.111)
      : clamp(lens.vx / Math.max(u * 250, 1), -0.111, 0.111) + Math.sin(now * 0.00045) * 0.015;
    lens.turn = mix(lens.turn, targetTurn, ease(9.5, dt));
    lean.x = mix(lean.x, lean.tx, ease(5.0, dt));
    lean.y = mix(lean.y, lean.ty, ease(5.0, dt));

    // Deposit capillary ink-bleed wet spots along motion trail
    const curSpot = wet[wetSlot];
    if (curSpot && Math.hypot(lens.x - curSpot.x, lens.y - curSpot.y) > u * 3.6) {
      wetSlot = (wetSlot + 1) % (WET_COUNT - 1);
      const nextSpot = wet[wetSlot];
      if (nextSpot) {
        nextSpot.x = lens.x;
        nextSpot.y = lens.y;
        nextSpot.w = 0.22;
        nextSpot.age = 0;
      }
    }
    for (let i = 0; i < WET_COUNT - 1; i++) {
      const s = wet[i];
      if (!s) continue;
      s.age += dt;
      const goal = s.age < 1.9 ? 1.0 : 0.0;
      s.w = mix(s.w, goal, ease(goal > 0 ? 2.4 : 0.58, dt));
    }
    const anchorSpot = wet[WET_COUNT - 1];
    if (anchorSpot) {
      anchorSpot.x = lens.x;
      anchorSpot.y = lens.y;
      anchorSpot.w = 0.96;
      anchorSpot.age = 0;
    }

    return true;
  }

  function renderFrame(now: number, force = false): void {
    if (destroyed) return;
    if (!force && !dirty && reducedMotion) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTs) / 1000));
    lastFrameTs = now;
    stepSimulation(now, dt);
    emitReadout(now, force);

    if (!gpuActive || !gl || !paperProg || !lensProg || !vao || !fbo || !typeTex || !awayTex || !artTex || !fieldTex || !lightTex) {
      render2dFallback();
      dirty = false;
      return;
    }

    const dark = theme === 'dark';
    const bgCol = hexToRgb(dark ? '#0a0a0b' : '#f6f5f2');
    const inkCol = hexToRgb(dark ? '#f3efe6' : '#121213');
    const redCol = hexToRgb(dark ? '#e12631' : '#d31b29');
    const amberCol = hexToRgb(dark ? '#ee6e2b' : '#c94c14');
    const tintCol = hexToRgb(preset.tintHex);
    const u = lensUnit();

    for (let i = 0; i < WET_COUNT; i++) {
      const s = wet[i];
      wetFlat[i * 4] = (s ? s.x : 0) * dpr;
      wetFlat[i * 4 + 1] = (s ? s.y : 0) * dpr;
      wetFlat[i * 4 + 2] = u * 9.4 * dpr;
      wetFlat[i * 4 + 3] = s ? s.w : 0;
    }

    gl.bindVertexArray(vao);

    // Pass 1: PAPER, wordmark + EDT capillary ink bleed / halation + baked RGB caustics -> artTex FBO
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, artTex, 0);
    gl.viewport(0, 0, pw, ph);
    gl.useProgram(paperProg.program);
    gl.uniform2f(paperProg.loc('uRes'), pw, ph);
    gl.uniform2f(paperProg.loc('uAt'), lens.x * dpr, lens.y * dpr);
    gl.uniform1f(paperProg.loc('uSize'), u * dpr);
    gl.uniform1f(paperProg.loc('uTurn'), lens.turn);
    gl.uniform1f(paperProg.loc('uDpr'), dpr);
    gl.uniform3f(paperProg.loc('uBg'), bgCol[0], bgCol[1], bgCol[2]);
    gl.uniform3f(paperProg.loc('uInk'), inkCol[0], inkCol[1], inkCol[2]);
    gl.uniform3f(paperProg.loc('uRed'), redCol[0], redCol[1], redCol[2]);
    gl.uniform3f(paperProg.loc('uAmber'), amberCol[0], amberCol[1], amberCol[2]);
    gl.uniform1f(paperProg.loc('uCaustic'), dark ? 1.44 : 0.88);
    gl.uniform1f(paperProg.loc('uLift'), dark ? 0.055 : 0.0);
    gl.uniform1f(paperProg.loc('uLight'), dark ? 1.0 : 0.88);
    gl.uniform1f(paperProg.loc('uHalation'), clamp(preset.halation, 0, 1.5));
    gl.uniform4fv(paperProg.loc('uWet'), wetFlat);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, typeTex);
    gl.uniform1i(paperProg.loc('tType'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, awayTex);
    gl.uniform1i(paperProg.loc('tAway'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, lightTex);
    gl.uniform1i(paperProg.loc('tLight'), 2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 2: LENS, 12-sample spectral Snell refraction + Beer-Lambert dye + dual softbox Fresnel -> Screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, pw, ph);
    gl.useProgram(lensProg.program);
    gl.uniform2f(lensProg.loc('uRes'), pw, ph);
    gl.uniform2f(lensProg.loc('uAt'), lens.x * dpr, lens.y * dpr);
    gl.uniform2f(lensProg.loc('uLean'), lean.x, lean.y);
    gl.uniform1f(lensProg.loc('uSize'), u * dpr);
    gl.uniform1f(lensProg.loc('uTurn'), lens.turn);
    gl.uniform1f(lensProg.loc('uIor'), preset.ior > 1.05 ? preset.ior : GLASS.ior);
    gl.uniform1f(lensProg.loc('uSpread'), clamp(preset.dispersion * 2.0, 0.024, 0.085));
    gl.uniform1f(lensProg.loc('uDye'), dark ? 0.56 : 0.48);
    gl.uniform1f(lensProg.loc('uGel'), dark ? 0.44 : 0.28);
    gl.uniform1f(lensProg.loc('uSky'), dark ? 0.52 : 1.06);
    gl.uniform1f(lensProg.loc('uDark'), dark ? 1.0 : 0.0);
    gl.uniform3f(lensProg.loc('uTint'), tintCol[0], tintCol[1], tintCol[2]);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, artTex);
    gl.uniform1i(lensProg.loc('tArt'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, fieldTex);
    gl.uniform1i(lensProg.loc('tField'), 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindVertexArray(null);
    syncGpuActiveClasses(true);
    dirty = false;
  }

  function tick(now: number): void {
    rafId = 0;
    if (destroyed || !inView || document.hidden || reducedMotion) return;
    renderFrame(now);
    rafId = window.requestAnimationFrame(tick);
  }

  function syncLoop(): void {
    if (destroyed) return;
    if (reducedMotion || !inView || document.hidden) {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (reducedMotion && inView && !document.hidden && dirty) {
        renderFrame(performance.now(), true);
      }
      return;
    }
    if (!rafId) {
      lastFrameTs = performance.now();
      rafId = window.requestAnimationFrame(tick);
    }
  }

  // Pointer & direct drag interaction
  function toStageCoords(e: PointerEvent): [number, number] {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  function setTarget(x: number, y: number): void {
    const u = lensUnit();
    lens.tx = clamp(x, u * 10.5, cssW - u * 10.5);
    lens.ty = clamp(y, u * 8.2, cssH - u * 8.2);
  }

  const onPointerEnter = (): void => {
    pointerInside = true;
    idleTime = 0;
  };

  const onPointerLeave = (): void => {
    pointerInside = false;
    lean.tx = 0;
    lean.ty = 0;
  };

  const onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const [x, y] = toStageCoords(e);
    const u = lensUnit();
    const hitDist = Math.hypot((x - lens.x) / 14, (y - lens.y) / 10);
    const nearPrism = hitDist < u * 1.45;
    dragging = {
      pointerId: e.pointerId,
      dx: nearPrism ? lens.x - x : 0,
      dy: nearPrism ? lens.y - y : 0,
      lastX: x,
      tiltGoal: 0,
    };
    idleTime = 0;
    canvas.classList.add('is-dragging');
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events may not support capture
    }
    setTarget(x + dragging.dx, y + dragging.dy);
    dirty = true;
    emitReadout(performance.now(), true);
    if (reducedMotion) {
      renderFrame(performance.now(), true);
    } else {
      syncLoop();
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    const [x, y] = toStageCoords(e);
    idleTime = 0;
    lean.tx = clamp((x / Math.max(cssW, 1) - 0.5) * 2, -1, 1);
    lean.ty = clamp((y / Math.max(cssH, 1) - 0.5) * 2, -1, 1);

    if (dragging && dragging.pointerId === e.pointerId) {
      const dx = x - dragging.lastX;
      dragging.lastX = x;
      dragging.tiltGoal = clamp(dragging.tiltGoal * 0.72 + dx * 0.0085, -0.111, 0.111);
      setTarget(x + dragging.dx, y + dragging.dy);
      dirty = true;
      if (reducedMotion) renderFrame(performance.now(), true);
    } else if (e.pointerType === 'mouse' && !reducedMotion) {
      // Gentle magnetic attraction toward cursor while preserving monumental readability
      const [rx, ry] = restingPose();
      setTarget(mix(rx, x, 0.72), mix(ry, y, 0.62));
    }
  };

  const endDrag = (e: PointerEvent): void => {
    if (!dragging || dragging.pointerId !== e.pointerId) return;
    dragging = null;
    canvas.classList.remove('is-dragging');
    try {
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release failure
    }
    emitReadout(performance.now(), true);
  };

  const onVisibilityChange = (): void => {
    syncLoop();
  };

  const onContextLost = (e: Event): void => {
    e.preventDefault();
    gpuActive = false;
    syncGpuActiveClasses(false);
    ctx2d = canvas.getContext('2d');
    render2dFallback();
  };

  canvas.addEventListener('pointerenter', onPointerEnter, { passive: true });
  canvas.addEventListener('pointerleave', onPointerLeave, { passive: true });
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove, { passive: true });
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('webglcontextlost', onContextLost);
  document.addEventListener('visibilitychange', onVisibilityChange);

  const resizeObserver =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  resizeObserver?.observe(canvas.parentElement ?? canvas);

  const intersectionObserver =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (entries) => {
            const latest = entries[entries.length - 1];
            inView = latest ? latest.isIntersecting : true;
            syncLoop();
          },
          { rootMargin: '0px' },
        )
      : null;
  intersectionObserver?.observe(canvas);

  // Initial synchronous build & paint so frame 1 is never empty
  resize();
  syncLoop();

  // Re-bake wordmark + EDT cleanly once Inter Variable font finishes loading
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
    void document.fonts.ready
      .then(() => {
        if (destroyed) return;
        bakeWordmarkBuffers();
        renderFrame(performance.now(), true);
      })
      .catch(() => {
        // Ignore font load rejections offline
      });
  }

  return {
    backend,
    setTheme(nextTheme: ThemeMode): void {
      if (theme === nextTheme) return;
      theme = nextTheme;
      dirty = true;
      renderFrame(performance.now(), true);
    },
    setPreset(nextPreset: ShaderPreset): void {
      preset = nextPreset;
      dirty = true;
      renderFrame(performance.now(), true);
    },
    setReducedMotion(nextReduced: boolean): void {
      reducedMotion = nextReduced;
      dirty = true;
      syncLoop();
    },
    nudge(dx: number, dy: number): void {
      idleTime = 0;
      setTarget(lens.tx + dx, lens.ty + dy);
      dirty = true;
      if (reducedMotion) {
        renderFrame(performance.now(), true);
      } else {
        syncLoop();
      }
    },
    onReadout(listener: (readout: HeroOpticalReadout) => void): void {
      readoutListener = listener;
      emitReadout(performance.now(), true);
    },
    resize,
    destroy(): void {
      destroyed = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      syncGpuActiveClasses(false);
      canvas.classList.remove('is-dragging');
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      canvas.removeEventListener('pointerenter', onPointerEnter);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', endDrag);
      canvas.removeEventListener('pointercancel', endDrag);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (gl) {
        if (typeTex) gl.deleteTexture(typeTex);
        if (awayTex) gl.deleteTexture(awayTex);
        if (artTex) gl.deleteTexture(artTex);
        if (fieldTex) gl.deleteTexture(fieldTex);
        if (lightTex) gl.deleteTexture(lightTex);
        if (fbo) gl.deleteFramebuffer(fbo);
        if (vao) gl.deleteVertexArray(vao);
        if (paperProg) gl.deleteProgram(paperProg.program);
        if (lensProg) gl.deleteProgram(lensProg.program);
      }
    },
  };
}
