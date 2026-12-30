// =============================================================================
// True Bleed Cinema Darkroom Engine (WebGL2 2-Pass Pipeline + 2D Fallback)
// Modeled on bleed.build Photo Darkroom (Appendix A.2) & Chromatic Glass (A.4):
// - Left of uSplit: Authentic Sony S-Log3 flat cinema log emulation
// - Right of uSplit: 7 stackable real-time GPU effects with smooth 0<->1 easing:
//   1. curves    (default ON)  256x1 Fritsch-Carlson monotone cubic LUT
//   2. halation  (default ON)  12-tap >0.72 luminance red-amber emulsion scatter
//   3. chromatic               Directional RGB optical lens split
//   4. fluted                  14-sample jittered spectral-dispersion fluted glass slab
//   5. duotone                 3-stop plum (#13050d) -> crimson (#d91c29) -> cream (#fce6c7)
//   6. halftone                4-plate rotated CMYK halftone screen on archival stock
//   7. grain                   Triangular-PDF two-hash luminance-peaked 35mm cinema grain
// - Smooth 70-bin CPU luminance histogram emitted on every plate load
// - Strict 0 rAF/sec offscreen & idle auto-sleep (EPS = 0.0005) + reduced-motion snap
// =============================================================================

export type DarkroomFx =
  | 'curves'
  | 'halation'
  | 'chromatic'
  | 'fluted'
  | 'duotone'
  | 'halftone'
  | 'grain';

export interface BleedDarkroomOptions {
  container: HTMLElement;
  canvas: HTMLCanvasElement;
  isDark: () => boolean;
  initialPlateSrc: string;
  initialFx?: Partial<Record<DarkroomFx, boolean>>;
  onHistogram?: (bins: Float32Array) => void;
}

export interface BleedDarkroomHandle {
  setPlate: (src: string) => Promise<void>;
  setSplit: (ratio: number) => void;
  setEffect: (fx: DarkroomFx, enabled: boolean) => void;
  setCurve: (p1: [number, number], p2: [number, number]) => void;
  setPointerX: (nx: number) => void;
  refreshTheme: () => void;
  getState: () => { split: number; fx: Record<DarkroomFx, boolean>; backend: 'webgl2' | '2d' };
  destroy: () => void;
}

const FX_KEYS: readonly DarkroomFx[] = [
  'curves',
  'halation',
  'chromatic',
  'fluted',
  'duotone',
  'halftone',
  'grain',
] as const;

const PASS1_FX: readonly DarkroomFx[] = [
  'curves',
  'halation',
  'chromatic',
  'duotone',
  'halftone',
] as const;

const DEFAULT_FX: Readonly<Record<DarkroomFx, boolean>> = {
  curves: true,
  halation: true,
  chromatic: false,
  fluted: false,
  duotone: false,
  halftone: false,
  grain: false,
};

const DEFAULT_P1: readonly [number, number] = [0.26, 0.18];
const DEFAULT_P2: readonly [number, number] = [0.72, 0.84];

const CONVERGE_EPS = 0.0005;
const MAX_DPR = 2;
const MAX_PIXEL_BUDGET = 4_800_000;
const HIST_BINS = 70;
const HIST_SAMPLE_W = 160;
const HIST_SAMPLE_H = 90;

function clamp(v: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, v));
}

function ease(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

function sanitizeCurvePoints(
  p1: readonly [number, number],
  p2: readonly [number, number],
): [[number, number], [number, number]] {
  let x1 = clamp(p1[0], 0.06, 0.80);
  let x2 = clamp(p2[0], 0.20, 0.94);
  if (x2 - x1 < 0.12) {
    const mid = clamp((x1 + x2) * 0.5, 0.14, 0.86);
    x1 = mid - 0.06;
    x2 = mid + 0.06;
  }
  return [
    [x1, clamp(p1[1], 0, 1)],
    [x2, clamp(p2[1], 0, 1)],
  ];
}

/**
 * Fritsch-Carlson monotone cubic Hermite interpolation through
 * [0, 0], p1, p2, [1, 1] -> 256-entry LUT in [0, 1].
 */
function buildCurveLut(
  rawP1: readonly [number, number],
  rawP2: readonly [number, number],
): Float32Array {
  const [p1, p2] = sanitizeCurvePoints(rawP1, rawP2);
  const xs = [0, p1[0], p2[0], 1] as const;
  const ys = [0, p1[1], p2[1], 1] as const;

  const h0 = Math.max(1e-5, xs[1] - xs[0]);
  const h1 = Math.max(1e-5, xs[2] - xs[1]);
  const h2 = Math.max(1e-5, xs[3] - xs[2]);
  const hs = [h0, h1, h2] as const;

  const d0 = (ys[1] - ys[0]) / h0;
  const d1 = (ys[2] - ys[1]) / h1;
  const d2 = (ys[3] - ys[2]) / h2;
  const ds = [d0, d1, d2] as const;

  const m = [d0, 0, 0, d2];

  // Weighted harmonic mean at interior knots (Fritsch-Butland monotone)
  if (d0 * d1 > 0) {
    const w1 = 2 * h1 + h0;
    const w2 = h1 + 2 * h0;
    m[1] = (w1 + w2) / (w1 / d0 + w2 / d1);
  }
  if (d1 * d2 > 0) {
    const w1 = 2 * h2 + h1;
    const w2 = h2 + 2 * h1;
    m[2] = (w1 + w2) / (w1 / d1 + w2 / d2);
  }

  // Fritsch-Carlson overshoot guard (radius <= 3)
  for (let i = 0; i < 3; i++) {
    const di = ds[i] ?? 0;
    if (Math.abs(di) < 1e-6) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = (m[i] ?? 0) / di;
      const b = (m[i + 1] ?? 0) / di;
      const r2 = a * a + b * b;
      if (r2 > 9) {
        const tau = 3 / Math.sqrt(r2);
        m[i] = tau * a * di;
        m[i + 1] = tau * b * di;
      }
    }
  }

  const lut = new Float32Array(256);
  for (let k = 0; k < 256; k++) {
    const x = k / 255;
    let i = 0;
    if (x >= xs[2]) i = 2;
    else if (x >= xs[1]) i = 1;

    const x0 = xs[i] ?? 0;
    const y0 = ys[i] ?? 0;
    const y1 = ys[i + 1] ?? 1;
    const hi = hs[i] ?? 0.25;
    const t = clamp((x - x0) / hi, 0, 1);
    const t2 = t * t;
    const t3 = t2 * t;
    const m0 = m[i] ?? 0;
    const m1 = m[i + 1] ?? 0;

    lut[k] = clamp(
      (2 * t3 - 3 * t2 + 1) * y0 +
        (t3 - 2 * t2 + t) * hi * m0 +
        (-2 * t3 + 3 * t2) * y1 +
        (t3 - t2) * hi * m1,
      0,
      1,
    );
  }
  return lut;
}

/**
 * Computes a smooth, normalized 70-bin Rec.709 luminance histogram on CPU
 * for live display behind the interactive SVG tone curve.
 */
function computeLuminanceHistogram(
  source: HTMLImageElement | HTMLCanvasElement,
): Float32Array {
  const bins = new Float32Array(HIST_BINS);
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = HIST_SAMPLE_W;
  sampleCanvas.height = HIST_SAMPLE_H;
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return bins;

  ctx.drawImage(source, 0, 0, HIST_SAMPLE_W, HIST_SAMPLE_H);
  const data = ctx.getImageData(0, 0, HIST_SAMPLE_W, HIST_SAMPLE_H).data;

  for (let i = 0; i < data.length; i += 4) {
    const r = (data[i] ?? 0) / 255;
    const g = (data[i + 1] ?? 0) / 255;
    const b = (data[i + 2] ?? 0) / 255;
    const luma = clamp(0.2126 * r + 0.7152 * g + 0.0722 * b, 0, 1);
    const pos = luma * (HIST_BINS - 1);
    const lo = Math.floor(pos);
    const frac = pos - lo;
    bins[lo] = (bins[lo] ?? 0) + (1 - frac);
    if (lo + 1 < HIST_BINS) {
      bins[lo + 1] = (bins[lo + 1] ?? 0) + frac;
    }
  }

  // Two-pass [0.25, 0.5, 0.25] binomial smoothing for sculptural darkroom silhouette
  const scratch = new Float32Array(HIST_BINS);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < HIST_BINS; i++) {
      const prev = bins[Math.max(0, i - 1)] ?? 0;
      const curr = bins[i] ?? 0;
      const next = bins[Math.min(HIST_BINS - 1, i + 1)] ?? 0;
      scratch[i] = prev * 0.25 + curr * 0.5 + next * 0.25;
    }
    bins.set(scratch);
  }

  // Reference peak from interior bins (2..67) so clipped black/white studio backdrops
  // never crush midtone detail on chiaroscuro plates (e.g. Bose dark studio).
  let interiorPeak = 0;
  let fullPeak = 1e-6;
  for (let i = 0; i < HIST_BINS; i++) {
    const val = bins[i] ?? 0;
    if (val > fullPeak) fullPeak = val;
    if (i >= 2 && i <= HIST_BINS - 3 && val > interiorPeak) {
      interiorPeak = val;
    }
  }
  const peak = interiorPeak > fullPeak * 0.04 ? interiorPeak : fullPeak;

  for (let i = 0; i < HIST_BINS; i++) {
    bins[i] = Math.pow(clamp((bins[i] ?? 0) / peak, 0, 1), 0.82);
  }
  return bins;
}

/**
 * Procedural 16:9 darkroom still-life fallback so frame 1 is never blank before
 * the first WebP cinema plate finishes decoding.
 */
function buildFallbackPlate(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 960;
  c.height = 540;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const W = c.width;
  const H = c.height;

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#2a2b30');
  bg.addColorStop(0.64, '#1b1c20');
  bg.addColorStop(0.66, '#141312');
  bg.addColorStop(1, '#0c0c0d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const beam = ctx.createLinearGradient(W * 0.12, 0, W * 0.86, H * 0.72);
  beam.addColorStop(0, 'rgba(250, 244, 232, 0.32)');
  beam.addColorStop(0.5, 'rgba(218, 206, 190, 0.10)');
  beam.addColorStop(1, 'rgba(12, 12, 13, 0)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(W * 0.1, 0);
  ctx.lineTo(W * 0.54, 0);
  ctx.lineTo(W * 0.88, H * 0.72);
  ctx.lineTo(W * 0.24, H * 0.72);
  ctx.closePath();
  ctx.fill();

  // Brushed aluminum monolith with specular highlight (>0.85 luma for halation)
  const mono = ctx.createLinearGradient(W * 0.22, 0, W * 0.44, 0);
  mono.addColorStop(0, '#121316');
  mono.addColorStop(0.58, '#383a42');
  mono.addColorStop(0.84, '#d8d5ce');
  mono.addColorStop(0.92, '#ffffff');
  mono.addColorStop(1, '#242529');
  ctx.fillStyle = mono;
  ctx.beginPath();
  ctx.roundRect(W * 0.22, H * 0.18, W * 0.22, H * 0.54, 18);
  ctx.fill();

  // Editorial crimson glass block & bright specular orb
  const block = ctx.createLinearGradient(W * 0.56, H * 0.22, W * 0.78, H * 0.72);
  block.addColorStop(0, '#d92832');
  block.addColorStop(0.55, '#861820');
  block.addColorStop(1, '#2f0b10');
  ctx.fillStyle = block;
  ctx.beginPath();
  ctx.roundRect(W * 0.56, H * 0.22, W * 0.21, H * 0.5, 8);
  ctx.fill();

  const orb = ctx.createRadialGradient(
    W * 0.63,
    H * 0.42,
    4,
    W * 0.66,
    H * 0.47,
    W * 0.085,
  );
  orb.addColorStop(0, '#fffdf8');
  orb.addColorStop(0.28, 'rgba(248, 210, 178, 0.85)');
  orb.addColorStop(0.7, 'rgba(130, 38, 34, 0.42)');
  orb.addColorStop(1, 'rgba(20, 12, 14, 0)');
  ctx.fillStyle = orb;
  ctx.beginPath();
  ctx.arc(W * 0.66, H * 0.47, W * 0.085, 0, Math.PI * 2);
  ctx.fill();

  return c;
}

// =============================================================================
// WebGL2 Shaders (2-Pass Optical Darkroom Pipeline)
// Pass 1 (PASS1_FRAG): Chromatic RGB split + Curves LUT + 12-tap >0.72 Halation
//                      + 3-stop Duotone + 4-plate CMYK Halftone -> FBO texture
// Pass 2 (PASS2_FRAG): S-Log3 left / Graded right + 14-sample Fluted Glass slab
//                      + Triangular-PDF 35mm Grain + wipe seam + anti-band dither
// =============================================================================

const VERT_SRC = `#version 300 es
precision highp float;
void main() {
  float x = float(gl_VertexID % 2) * 4.0 - 1.0;
  float y = 1.0 - float(gl_VertexID / 2) * 4.0;
  gl_Position = vec4(x, y, 0.0, 1.0);
}
`;

const SHARED_GLSL = `
vec2 rot2(vec2 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}

float hash21(vec2 p) {
  vec3 q = fract(vec3(p.x, p.y, p.x) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

vec2 hash22(vec2 p) {
  vec3 q = fract(vec3(p.x, p.y, p.x) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}

vec3 toLin(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }

float dither(vec2 p) {
  return (fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}

vec2 coverUv(vec2 uv, vec2 res, float plateAspect) {
  float viewAspect = res.x / max(res.y, 1.0);
  vec2 p = uv;
  if (viewAspect > plateAspect) {
    float s = plateAspect / viewAspect;
    p.y = (uv.y - 0.5) * s + 0.5;
  } else {
    float s = viewAspect / plateAspect;
    p.x = (uv.x - 0.5) * s + 0.5;
  }
  return clamp(p, vec2(0.001), vec2(0.999));
}
`;

const PASS1_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;

out vec4 outColor;

uniform sampler2D uPlate;
uniform sampler2D uLut;
uniform vec2 uRes;
uniform float uDpr;
uniform float uPlateAspect;
uniform float uCurves;
uniform float uHalation;
uniform float uChromatic;
uniform float uDuotone;
uniform float uHalftone;

${SHARED_GLSL}

vec3 samplePlateRgb(vec2 uv) {
  if (uChromatic > 0.001) {
    vec2 shift = (vec2(1.0, 0.25) * uChromatic * uDpr * 7.0) / uRes;
    float r = texture(uPlate, coverUv(uv - shift, uRes, uPlateAspect)).r;
    float g = texture(uPlate, coverUv(uv, uRes, uPlateAspect)).g;
    float b = texture(uPlate, coverUv(uv + shift, uRes, uPlateAspect)).b;
    return vec3(r, g, b);
  }
  return texture(uPlate, coverUv(uv, uRes, uPlateAspect)).rgb;
}

vec3 pullLut(vec3 c) {
  vec3 cl = clamp(c, 0.0, 1.0);
  return vec3(
    texture(uLut, vec2(cl.r * 0.996 + 0.002, 0.5)).r,
    texture(uLut, vec2(cl.g * 0.996 + 0.002, 0.5)).r,
    texture(uLut, vec2(cl.b * 0.996 + 0.002, 0.5)).r
  );
}

vec3 gradeTone(vec3 src) {
  vec3 g = mix(src, pullLut(src), uCurves);
  if (uDuotone > 0.001) {
    float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
    vec3 tone = mix(
      mix(vec3(0.075, 0.02, 0.05), vec3(0.85, 0.11, 0.16), smoothstep(0.02, 0.46, l)),
      vec3(0.99, 0.90, 0.78),
      smoothstep(0.40, 0.92, l)
    );
    g = mix(g, tone, uDuotone);
  }
  return g;
}

float halftoneScreen(vec2 xy, float cell, float angle, float cover) {
  vec2 p = rot2(xy, angle);
  float r = cell * sqrt(clamp(cover, 0.0, 1.0) * 1.12) * 0.62;
  return 1.0 - smoothstep(r - 0.7, r + 0.7, length(p - (floor(p / cell) + vec2(0.5)) * cell));
}

vec2 halftoneCenter(vec2 xy, float cell, float angle) {
  return rot2((floor(rot2(xy, angle) / cell) + vec2(0.5)) * cell, -angle);
}

void main() {
  // Top-left pixel coordinate convention (matches UNPACK_FLIP_Y_WEBGL = false)
  vec2 xy = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = xy / uRes;

  vec3 col = gradeTone(samplePlateRgb(uv));

  // Multi-tap bright-threshold red-amber film emulsion halation (>0.72 luma)
  vec3 haloBloom = vec3(0.0);
  if (uHalation > 0.001) {
    float rInner = 6.0 * uDpr;
    float rOuter = 16.0 * uDpr;
    vec3 accInner = vec3(0.0);
    vec3 accOuter = vec3(0.0);
    for (int i = 0; i < 6; i++) {
      float a1 = float(i) * 1.0471975;
      float a2 = a1 + 0.5235988;
      vec2 o1 = vec2(cos(a1), sin(a1)) * rInner / uRes;
      vec2 o2 = vec2(cos(a2), sin(a2)) * rOuter / uRes;
      vec3 s1 = gradeTone(texture(uPlate, coverUv(uv + o1, uRes, uPlateAspect)).rgb);
      vec3 s2 = gradeTone(texture(uPlate, coverUv(uv + o2, uRes, uPlateAspect)).rgb);
      float l1 = dot(s1, vec3(0.2126, 0.7152, 0.0722));
      float l2 = dot(s2, vec3(0.2126, 0.7152, 0.0722));
      accInner += s1 * smoothstep(0.72, 0.98, l1);
      accOuter += s2 * smoothstep(0.72, 0.99, l2);
    }
    accInner /= 6.0;
    accOuter /= 6.0;
    haloBloom = (accInner * vec3(1.0, 0.34, 0.12) * 0.62 + accOuter * vec3(0.95, 0.15, 0.07) * 0.48) * uHalation;
    col = clamp(col + haloBloom, 0.0, 1.0);
  }

  // Authentic Bleed 4-plate rotated CMYK halftone screen on warm archival stock
  if (uHalftone > 0.005) {
    float cell = uDpr * 5.6;
    vec3 c = clamp(gradeTone(samplePlateRgb(halftoneCenter(xy, cell, 0.262) / uRes)) + haloBloom * 0.45, 0.0, 1.0);
    vec3 m = clamp(gradeTone(samplePlateRgb(halftoneCenter(xy, cell, 1.309) / uRes)) + haloBloom * 0.45, 0.0, 1.0);
    vec3 y = clamp(gradeTone(samplePlateRgb(halftoneCenter(xy, cell, 0.0) / uRes)) + haloBloom * 0.45, 0.0, 1.0);
    vec3 k = clamp(gradeTone(samplePlateRgb(halftoneCenter(xy, cell, 0.785) / uRes)) + haloBloom * 0.45, 0.0, 1.0);

    float black = pow(1.0 - max(k.r, max(k.g, k.b)), 1.5);
    vec3 ink = vec3(0.965, 0.94, 0.885);
    ink *= mix(vec3(1.0), vec3(0.0, 0.63, 0.86), halftoneScreen(xy, cell, 0.262, (1.0 - c.r) - black * 0.6));
    ink *= mix(vec3(1.0), vec3(0.89, 0.05, 0.42), halftoneScreen(xy, cell, 1.309, (1.0 - m.g) - black * 0.6));
    ink *= mix(vec3(1.0), vec3(1.0, 0.87, 0.06), halftoneScreen(xy, cell, 0.0, (1.0 - y.b) - black * 0.6));
    ink *= mix(vec3(1.0), vec3(0.10, 0.09, 0.10), halftoneScreen(xy, cell, 0.785, black));
    col = mix(col, ink, uHalftone);
  }

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const PASS2_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;

out vec4 outColor;

uniform sampler2D uPlate;
uniform sampler2D uGrade;
uniform vec2 uRes;
uniform float uDpr;
uniform float uPlateAspect;
uniform float uSplit;
uniform float uFluted;
uniform float uGrain;
uniform float uPointerX;
uniform float uIsDark;

${SHARED_GLSL}

// Authentic Sony S-Log3 flat cinema log emulation (desaturated compressed midtone log)
vec3 toSLog3Flat(vec3 srgb) {
  vec3 lin = toLin(srgb);
  vec3 slog = (420.0 + log2(max(lin * 0.92 + 0.01125, vec3(0.0001)) / 0.19) * 78.72) / 1023.0;
  slog = clamp(slog, 0.0, 1.0);
  float luma = dot(slog, vec3(0.2126, 0.7152, 0.0722));
  vec3 flatLog = mix(vec3(luma), slog, 0.42);
  flatLog = flatLog * 0.66 + vec3(0.162, 0.165, 0.169);
  return clamp(flatLog, 0.0, 1.0);
}

void main() {
  vec2 xy = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = xy / uRes;
  vec2 fboUv = gl_FragCoord.xy / uRes;

  vec3 col;
  if (uv.x < uSplit) {
    vec3 raw = texture(uPlate, coverUv(uv, uRes, uPlateAspect)).rgb;
    col = toSLog3Flat(raw);
  } else {
    vec3 graded = texture(uGrade, clamp(fboUv, vec2(0.001), vec2(0.999))).rgb;

    // Authentic Bleed 14-sample jittered spectral-dispersion fluted glass slab
    // (width = 0.44, 24 flutes, beveled edges, cast shadow, specular rib highlights)
    if (uFluted > 0.001) {
      float minCenter = min(0.86, max(0.22, uSplit + 0.10));
      float center = clamp(uPointerX, minCenter, 0.86);
      float x = uv.x - center;
      float edge = 0.22 - abs(x);

      if (edge < 0.0) {
        float shadow = (exp(edge * 26.0) * 0.42 * step(0.0, x) + exp(edge * 90.0) * 0.25) * uFluted;
        graded *= (1.0 - shadow);
      } else {
        float flutes = 24.0;
        float disp = 0.075;
        float rib = fract(x * flutes) * 2.0 - 1.0;
        float lens = sin(rib * 1.5707963);
        float bevel = 1.0 - smoothstep(0.0, 0.007, edge);
        float shift = lens / max(flutes * 0.35, 1.0) * 0.65 - bevel * sign(x) * 0.03;
        vec2 frost = (hash22(floor(xy)) - vec2(0.5)) * 0.018 * 0.08;

        vec3 sum = vec3(0.0);
        vec3 weight = vec3(0.0);
        float jitter = hash21(floor(xy) + vec2(7.0, 3.0));
        for (int i = 0; i < 14; i++) {
          float l = (float(i) + jitter) / 7.0 - 1.0;
          vec3 w = max(vec3(1.0) - abs(vec3(l + 0.6, l, l - 0.6)) * 1.5, vec3(0.0));
          vec2 sampleUv = clamp(fboUv + vec2(shift + disp * lens * l * 0.6, 0.0) + frost, vec2(0.001), vec2(0.999));
          sum += texture(uGrade, sampleUv).rgb * w;
          weight += w;
        }
        float ridge = pow(clamp(1.0 - abs(rib + 0.35), 0.0, 1.0), 10.0) * 0.30;
        float groove = smoothstep(0.8, 1.0, abs(rib)) * 0.28;
        vec3 glassCol = (sum / max(weight, vec3(0.0001))) * (1.0 - groove) + vec3(ridge + bevel * 0.35);
        graded = mix(graded, clamp(glassCol, 0.0, 1.0), uFluted);
      }
    }

    // Triangular-PDF two-hash luminance-peaked 35mm cinema grain (Bleed Appendix A.2)
    if (uGrain > 0.001) {
      vec2 g = floor(xy / max(1.0, uDpr * 0.75));
      float l = dot(graded, vec3(0.3, 0.6, 0.1));
      float speck = hash21(g) + hash21(g + vec2(31.0, 17.0)) - 1.0;
      graded += vec3(speck * uGrain * (0.10 + 0.22 * l * (1.0 - l) * 4.0));
    }

    col = graded;
  }

  // Subtle 1px optical wipe seam
  float seamW = max(1.0, uDpr) / max(uRes.x, 1.0);
  float seam = 1.0 - smoothstep(0.0, seamW * 1.25, abs(uv.x - uSplit));
  vec3 seamCol = mix(vec3(0.18, 0.18, 0.19), vec3(0.95, 0.94, 0.91), uIsDark);
  col = mix(col, seamCol, seam * 0.55);

  outColor = vec4(clamp(col, 0.0, 1.0) + vec3(dither(xy)), 1.0);
}
`;

// =============================================================================
// WebGL2 Helpers
// =============================================================================

interface PlateEntry {
  readonly texture: WebGLTexture | null;
  readonly aspect: number;
  readonly histogram: Float32Array;
  readonly image: HTMLImageElement;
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

function buildProgram(gl: WebGL2RenderingContext, fragSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function uploadPlateTexture(
  gl: WebGL2RenderingContext,
  source: HTMLImageElement | HTMLCanvasElement,
): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

// =============================================================================
// Mount Bleed Darkroom Engine
// =============================================================================

export function mountBleedDarkroom(opts: BleedDarkroomOptions): BleedDarkroomHandle {
  const { container, isDark, initialPlateSrc, initialFx, onHistogram } = opts;
  let canvas = opts.canvas;
  let contextLostAttached = false;

  let destroyed = false;
  let inView = true;
  let docVisible = typeof document !== 'undefined' ? !document.hidden : true;
  let rafId = 0;
  let lastTime = performance.now();
  let dirty = true;
  let pass1Dirty = true;
  let dpr = 1;
  let plateRequestSeq = 0;

  const motionQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  let reducedMotion = motionQuery ? motionQuery.matches : false;

  // Target vs eased shader state
  let targetSplit = 0.5;
  let curSplit = 0.5;
  let targetPointerX = 0.74;
  let curPointerX = 0.74;

  const targetFx: Record<DarkroomFx, boolean> = {
    curves: initialFx?.curves ?? DEFAULT_FX.curves,
    halation: initialFx?.halation ?? DEFAULT_FX.halation,
    chromatic: initialFx?.chromatic ?? DEFAULT_FX.chromatic,
    fluted: initialFx?.fluted ?? DEFAULT_FX.fluted,
    duotone: initialFx?.duotone ?? DEFAULT_FX.duotone,
    halftone: initialFx?.halftone ?? DEFAULT_FX.halftone,
    grain: initialFx?.grain ?? DEFAULT_FX.grain,
  };

  const curFx: Record<DarkroomFx, number> = {
    curves: targetFx.curves ? 1 : 0,
    halation: targetFx.halation ? 1 : 0,
    chromatic: targetFx.chromatic ? 1 : 0,
    fluted: targetFx.fluted ? 1 : 0,
    duotone: targetFx.duotone ? 1 : 0,
    halftone: targetFx.halftone ? 1 : 0,
    grain: targetFx.grain ? 1 : 0,
  };

  let curveP1: [number, number] = [DEFAULT_P1[0], DEFAULT_P1[1]];
  let curveP2: [number, number] = [DEFAULT_P2[0], DEFAULT_P2[1]];
  let activeLut = buildCurveLut(curveP1, curveP2);

  // Frame-1 procedural fallback plate & histogram
  const fallbackCanvas = buildFallbackPlate();
  const fallbackHistogram = computeLuminanceHistogram(fallbackCanvas);
  let activeImage: HTMLImageElement | HTMLCanvasElement = fallbackCanvas;
  let activePlateAspect = fallbackCanvas.width / fallbackCanvas.height;

  // WebGL2 setup (2-pass pipeline + FBO)
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });

  const pass1Prog = gl ? buildProgram(gl, PASS1_FRAG) : null;
  const pass2Prog = gl ? buildProgram(gl, PASS2_FRAG) : null;
  const vao = gl && pass1Prog && pass2Prog ? gl.createVertexArray() : null;
  const fallbackTex = gl && pass1Prog && pass2Prog ? uploadPlateTexture(gl, fallbackCanvas) : null;
  const lutTex = gl && pass1Prog && pass2Prog ? gl.createTexture() : null;
  const gradeFbo = gl && pass1Prog && pass2Prog ? gl.createFramebuffer() : null;
  const gradeTex = gl && pass1Prog && pass2Prog ? gl.createTexture() : null;

  let gpuActive = Boolean(
    gl && pass1Prog && pass2Prog && vao && fallbackTex && lutTex && gradeFbo && gradeTex,
  );
  let ctx2d: CanvasRenderingContext2D | null = null;
  let activePlateTex: WebGLTexture | null = fallbackTex;
  let fboW = 0;
  let fboH = 0;

  function onContextLost(e: Event): void {
    e.preventDefault();
    stopLoop();
    switchTo2dFallback();
    dirty = true;
    render2dFallback();
  }

  function switchTo2dFallback(): void {
    gpuActive = false;
    if (ctx2d) return;
    const direct = canvas.getContext('2d');
    if (direct) {
      ctx2d = direct;
      return;
    }
    const next = canvas.cloneNode(false) as HTMLCanvasElement;
    next.width = canvas.width;
    next.height = canvas.height;
    if (contextLostAttached) {
      canvas.removeEventListener('webglcontextlost', onContextLost);
      contextLostAttached = false;
    }
    if (canvas.parentNode) {
      canvas.parentNode.replaceChild(next, canvas);
    }
    canvas = next;
    ctx2d = canvas.getContext('2d');
  }

  if (!gpuActive) {
    switchTo2dFallback();
  }

  const p1Loc =
    gl && pass1Prog
      ? {
          plate: gl.getUniformLocation(pass1Prog, 'uPlate'),
          lut: gl.getUniformLocation(pass1Prog, 'uLut'),
          res: gl.getUniformLocation(pass1Prog, 'uRes'),
          dpr: gl.getUniformLocation(pass1Prog, 'uDpr'),
          plateAspect: gl.getUniformLocation(pass1Prog, 'uPlateAspect'),
          curves: gl.getUniformLocation(pass1Prog, 'uCurves'),
          halation: gl.getUniformLocation(pass1Prog, 'uHalation'),
          chromatic: gl.getUniformLocation(pass1Prog, 'uChromatic'),
          duotone: gl.getUniformLocation(pass1Prog, 'uDuotone'),
          halftone: gl.getUniformLocation(pass1Prog, 'uHalftone'),
        }
      : null;

  const p2Loc =
    gl && pass2Prog
      ? {
          plate: gl.getUniformLocation(pass2Prog, 'uPlate'),
          grade: gl.getUniformLocation(pass2Prog, 'uGrade'),
          res: gl.getUniformLocation(pass2Prog, 'uRes'),
          dpr: gl.getUniformLocation(pass2Prog, 'uDpr'),
          plateAspect: gl.getUniformLocation(pass2Prog, 'uPlateAspect'),
          split: gl.getUniformLocation(pass2Prog, 'uSplit'),
          fluted: gl.getUniformLocation(pass2Prog, 'uFluted'),
          grain: gl.getUniformLocation(pass2Prog, 'uGrain'),
          pointerX: gl.getUniformLocation(pass2Prog, 'uPointerX'),
          isDark: gl.getUniformLocation(pass2Prog, 'uIsDark'),
        }
      : null;

  const plateCache = new Map<string, PlateEntry>();

  function uploadLutTexture(): void {
    activeLut = buildCurveLut(curveP1, curveP2);
    if (!gpuActive || !gl || !lutTex) return;
    const bytes = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) {
      const v = Math.round((activeLut[i] ?? 0) * 255);
      const o = i * 4;
      bytes[o] = v;
      bytes[o + 1] = v;
      bytes[o + 2] = v;
      bytes[o + 3] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, lutTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  function ensureGradeFbo(w: number, h: number): boolean {
    if (!gpuActive || !gl || !gradeFbo || !gradeTex) return false;
    if (fboW === w && fboH === h) return true;
    fboW = w;
    fboH = h;

    gl.bindTexture(gl.TEXTURE_2D, gradeTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindFramebuffer(gl.FRAMEBUFFER, gradeFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gradeTex, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      switchTo2dFallback();
      return false;
    }
    pass1Dirty = true;
    return true;
  }

  function resizeCanvas(): void {
    if (destroyed) return;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect.width || container.clientWidth || 640));
    const cssH = Math.max(1, Math.round(rect.height || container.clientHeight || 360));
    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    dpr = Math.min(rawDpr, MAX_DPR, Math.sqrt(MAX_PIXEL_BUDGET / Math.max(1, cssW * cssH)));
    const pw = Math.max(1, Math.round(cssW * dpr));
    const ph = Math.max(1, Math.round(cssH * dpr));

    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
      dirty = true;
      pass1Dirty = true;
    }
  }

  function renderWebGL(): void {
    if (!gpuActive || !gl || !pass1Prog || !pass2Prog || !vao || !p1Loc || !p2Loc) return;
    if (!activePlateTex || !lutTex || !gradeFbo || !gradeTex) return;

    const w = canvas.width;
    const h = canvas.height;
    if (w <= 0 || h <= 0) return;
    if (!ensureGradeFbo(w, h)) {
      render2dFallback();
      return;
    }

    gl.bindVertexArray(vao);
    gl.viewport(0, 0, w, h);

    // Pass 1: Graded cinema pipeline (only re-runs when plate/LUT/Pass1 FX/size changes)
    if (pass1Dirty) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, gradeFbo);
      gl.useProgram(pass1Prog);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, activePlateTex);
      gl.uniform1i(p1Loc.plate, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, lutTex);
      gl.uniform1i(p1Loc.lut, 1);

      gl.uniform2f(p1Loc.res, w, h);
      gl.uniform1f(p1Loc.dpr, dpr);
      gl.uniform1f(p1Loc.plateAspect, activePlateAspect);
      gl.uniform1f(p1Loc.curves, curFx.curves);
      gl.uniform1f(p1Loc.halation, curFx.halation);
      gl.uniform1f(p1Loc.chromatic, curFx.chromatic);
      gl.uniform1f(p1Loc.duotone, curFx.duotone);
      gl.uniform1f(p1Loc.halftone, curFx.halftone);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      pass1Dirty = false;
    }

    // Pass 2: S-Log3 left / Graded right + Fluted Glass + 35mm Grain + Dither
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(pass2Prog);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, activePlateTex);
    gl.uniform1i(p2Loc.plate, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gradeTex);
    gl.uniform1i(p2Loc.grade, 1);

    gl.uniform2f(p2Loc.res, w, h);
    gl.uniform1f(p2Loc.dpr, dpr);
    gl.uniform1f(p2Loc.plateAspect, activePlateAspect);
    gl.uniform1f(p2Loc.split, curSplit);
    gl.uniform1f(p2Loc.fluted, curFx.fluted);
    gl.uniform1f(p2Loc.grain, curFx.grain);
    gl.uniform1f(p2Loc.pointerX, curPointerX);
    gl.uniform1f(p2Loc.isDark, isDark() ? 1 : 0);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  function render2dFallback(): void {
    if (!ctx2d) return;
    const w = canvas.width;
    const h = canvas.height;
    if (w <= 0 || h <= 0) return;

    const srcW =
      activeImage instanceof HTMLImageElement ? activeImage.naturalWidth || 960 : activeImage.width;
    const srcH =
      activeImage instanceof HTMLImageElement
        ? activeImage.naturalHeight || 540
        : activeImage.height;
    const viewAspect = w / Math.max(1, h);
    const imgAspect = srcW / Math.max(1, srcH);

    let sx = 0;
    let sy = 0;
    let sw = srcW;
    let sh = srcH;
    if (viewAspect > imgAspect) {
      sh = srcW / viewAspect;
      sy = (srcH - sh) * 0.5;
    } else {
      sw = srcH * viewAspect;
      sx = (srcW - sw) * 0.5;
    }

    const splitX = Math.round(w * curSplit);
    ctx2d.save();

    // Left: S-Log3 flat log emulation
    ctx2d.beginPath();
    ctx2d.rect(0, 0, splitX, h);
    ctx2d.clip();
    ctx2d.filter = 'contrast(0.68) saturate(0.42) brightness(1.08)';
    ctx2d.drawImage(activeImage, sx, sy, sw, sh, 0, 0, w, h);
    ctx2d.fillStyle = 'rgba(130, 134, 138, 0.16)';
    ctx2d.fillRect(0, 0, splitX, h);
    ctx2d.restore();

    // Right: Graded frame
    ctx2d.save();
    ctx2d.beginPath();
    ctx2d.rect(splitX, 0, w - splitX, h);
    ctx2d.clip();
    const contrast = 1 + curFx.curves * 0.18;
    const sat = curFx.duotone > 0.5 ? 0.15 : 1.06;
    ctx2d.filter = `contrast(${contrast.toFixed(2)}) saturate(${sat.toFixed(2)})`;
    ctx2d.drawImage(activeImage, sx, sy, sw, sh, 0, 0, w, h);
    ctx2d.filter = 'none';

    if (curFx.duotone > 0.01) {
      ctx2d.globalCompositeOperation = 'color';
      ctx2d.fillStyle = `rgba(217, 28, 41, ${(curFx.duotone * 0.72).toFixed(3)})`;
      ctx2d.fillRect(splitX, 0, w - splitX, h);
      ctx2d.globalCompositeOperation = 'source-over';
    }

    if (curFx.fluted > 0.01) {
      const minCenter = Math.min(0.86, Math.max(0.22, curSplit + 0.1));
      const center = clamp(curPointerX, minCenter, 0.86);
      const slabX = (center - 0.22) * w;
      const slabW = 0.44 * w;
      const ribW = w / 24;
      for (let rx = slabX; rx < slabX + slabW; rx += ribW) {
        const g = ctx2d.createLinearGradient(rx, 0, rx + ribW, 0);
        g.addColorStop(0, `rgba(0,0,0,${(0.24 * curFx.fluted).toFixed(3)})`);
        g.addColorStop(0.35, `rgba(255,255,255,${(0.22 * curFx.fluted).toFixed(3)})`);
        g.addColorStop(1, `rgba(0,0,0,${(0.22 * curFx.fluted).toFixed(3)})`);
        ctx2d.fillStyle = g;
        ctx2d.fillRect(rx, 0, ribW, h);
      }
    }

    ctx2d.restore();

    // Seam line
    ctx2d.fillStyle = isDark() ? 'rgba(243, 239, 230, 0.65)' : 'rgba(18, 18, 19, 0.5)';
    ctx2d.fillRect(splitX, 0, Math.max(1, Math.round(dpr)), h);
  }

  function renderFrame(): void {
    if (gpuActive) {
      renderWebGL();
    } else {
      render2dFallback();
    }
    dirty = false;
  }

  function snapAllToTargets(): void {
    curSplit = targetSplit;
    curPointerX = targetPointerX;
    for (const fx of FX_KEYS) {
      const targetVal = targetFx[fx] ? 1 : 0;
      if (curFx[fx] !== targetVal) {
        curFx[fx] = targetVal;
        if (PASS1_FX.includes(fx)) pass1Dirty = true;
      }
    }
  }

  function hasPendingTransitions(): boolean {
    if (Math.abs(targetSplit - curSplit) > CONVERGE_EPS) return true;
    if (Math.abs(targetPointerX - curPointerX) > CONVERGE_EPS) return true;
    for (const fx of FX_KEYS) {
      const targetVal = targetFx[fx] ? 1 : 0;
      if (Math.abs(targetVal - curFx[fx]) > CONVERGE_EPS) return true;
    }
    return false;
  }

  function stopLoop(): void {
    if (rafId !== 0) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function tick(now: number): void {
    rafId = 0;
    if (destroyed || !inView || !docVisible) return;

    if (reducedMotion) {
      snapAllToTargets();
      renderFrame();
      return;
    }

    const dt = clamp((now - lastTime) / 1000, 0.001, 0.05);
    lastTime = now;

    let stillMoving = false;

    const splitDiff = targetSplit - curSplit;
    if (Math.abs(splitDiff) <= CONVERGE_EPS) {
      curSplit = targetSplit;
    } else {
      curSplit += splitDiff * ease(16, dt);
      stillMoving = true;
    }

    const ptrDiff = targetPointerX - curPointerX;
    if (Math.abs(ptrDiff) <= CONVERGE_EPS) {
      curPointerX = targetPointerX;
    } else {
      curPointerX += ptrDiff * ease(14, dt);
      stillMoving = true;
    }

    const fxFactor = ease(10, dt);
    for (const fx of FX_KEYS) {
      const targetVal = targetFx[fx] ? 1 : 0;
      const diff = targetVal - curFx[fx];
      if (Math.abs(diff) <= CONVERGE_EPS) {
        if (curFx[fx] !== targetVal) {
          curFx[fx] = targetVal;
          if (PASS1_FX.includes(fx)) pass1Dirty = true;
        }
      } else {
        curFx[fx] += diff * fxFactor;
        if (PASS1_FX.includes(fx)) pass1Dirty = true;
        stillMoving = true;
      }
    }

    renderFrame();

    // Auto-sleep to 0 rAF/sec the instant every eased channel converges within 0.0005
    if (stillMoving) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function wake(): void {
    if (destroyed) return;
    if (!inView || !docVisible) return;
    if (rafId !== 0) return;
    if (!dirty && !hasPendingTransitions()) return;
    lastTime = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function applyPlateEntry(entry: PlateEntry): void {
    activeImage = entry.image;
    activePlateAspect = entry.aspect;
    if (gpuActive && entry.texture) {
      activePlateTex = entry.texture;
    }
    dirty = true;
    pass1Dirty = true;
    onHistogram?.(new Float32Array(entry.histogram));
    wake();
  }

  function setPlate(src: string): Promise<void> {
    const reqSeq = ++plateRequestSeq;
    if (destroyed || !src) return Promise.resolve();

    const cached = plateCache.get(src);
    if (cached) {
      applyPlateEntry(cached);
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.crossOrigin = 'anonymous';

      img.onload = (): void => {
        if (destroyed) {
          resolve();
          return;
        }
        const aspect =
          img.naturalWidth > 0 && img.naturalHeight > 0
            ? img.naturalWidth / img.naturalHeight
            : 16 / 9;
        const histogram = computeLuminanceHistogram(img);
        const texture = gpuActive && gl ? uploadPlateTexture(gl, img) : null;
        const entry: PlateEntry = { texture, aspect, histogram, image: img };
        plateCache.set(src, entry);

        if (reqSeq === plateRequestSeq) {
          applyPlateEntry(entry);
        }
        resolve();
      };

      img.onerror = (): void => {
        // Silently retain active/fallback plate (zero unhandled promise rejections)
        resolve();
      };

      img.src = src;
    });
  }

  // Lifecycle observers (0 rAF/sec offscreen + hidden tab + theme/motion reactivity)
  const io =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (entries) => {
            const entry = entries[0];
            if (!entry) return;
            inView = entry.isIntersecting;
            if (!inView) {
              stopLoop();
            } else if (dirty || hasPendingTransitions()) {
              wake();
            }
          },
          { threshold: 0 },
        )
      : null;
  io?.observe(container);

  const ro =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          resizeCanvas();
          if (dirty) wake();
        })
      : null;
  ro?.observe(container);

  const onVisibilityChange = (): void => {
    docVisible = !document.hidden;
    if (!docVisible) {
      stopLoop();
    } else if (inView && (dirty || hasPendingTransitions())) {
      wake();
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  const onMotionChange = (e: MediaQueryListEvent): void => {
    reducedMotion = e.matches;
    if (reducedMotion) {
      snapAllToTargets();
      dirty = true;
      pass1Dirty = true;
      stopLoop();
      if (inView && docVisible) renderFrame();
    }
  };
  motionQuery?.addEventListener('change', onMotionChange);

  if (gpuActive) {
    canvas.addEventListener('webglcontextlost', onContextLost);
    contextLostAttached = true;
  }

  // Initial synchronous frame-1 mount (zero blank flash + 0 idle rAF)
  uploadLutTexture();
  resizeCanvas();
  renderFrame();
  onHistogram?.(new Float32Array(fallbackHistogram));
  if (initialPlateSrc) {
    void setPlate(initialPlateSrc);
  }

  return {
    setPlate,

    setSplit(ratio: number): void {
      const next = clamp(ratio, 0, 1);
      if (Math.abs(next - targetSplit) <= 1e-6) return;
      targetSplit = next;
      dirty = true;
      if (reducedMotion) curSplit = targetSplit;
      wake();
    },

    setEffect(fx: DarkroomFx, enabled: boolean): void {
      const next = Boolean(enabled);
      if (targetFx[fx] === next) return;
      targetFx[fx] = next;
      dirty = true;
      if (PASS1_FX.includes(fx)) pass1Dirty = true;
      if (reducedMotion) curFx[fx] = next ? 1 : 0;
      wake();
    },

    setCurve(p1: [number, number], p2: [number, number]): void {
      const [s1, s2] = sanitizeCurvePoints(p1, p2);
      curveP1 = s1;
      curveP2 = s2;
      uploadLutTexture();
      dirty = true;
      pass1Dirty = true;
      wake();
    },

    setPointerX(nx: number): void {
      const next = clamp(nx, 0, 1);
      if (Math.abs(next - targetPointerX) <= 1e-5) return;
      targetPointerX = next;
      dirty = true;
      if (reducedMotion) curPointerX = targetPointerX;
      // Only wake GPU if fluted glass is active or transitioning
      if (targetFx.fluted || curFx.fluted > CONVERGE_EPS) {
        wake();
      } else {
        curPointerX = targetPointerX;
      }
    },

    refreshTheme(): void {
      dirty = true;
      pass1Dirty = true;
      wake();
    },

    getState(): { split: number; fx: Record<DarkroomFx, boolean>; backend: 'webgl2' | '2d' } {
      return {
        split: targetSplit,
        fx: { ...targetFx },
        backend: gpuActive ? 'webgl2' : '2d',
      };
    },

    destroy(): void {
      destroyed = true;
      stopLoop();
      io?.disconnect();
      ro?.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      motionQuery?.removeEventListener('change', onMotionChange);
      if (contextLostAttached) {
        canvas.removeEventListener('webglcontextlost', onContextLost);
        contextLostAttached = false;
      }

      if (gl && !gl.isContextLost()) {
        for (const entry of plateCache.values()) {
          if (entry.texture) gl.deleteTexture(entry.texture);
        }
        plateCache.clear();
        if (fallbackTex) gl.deleteTexture(fallbackTex);
        if (lutTex) gl.deleteTexture(lutTex);
        if (gradeTex) gl.deleteTexture(gradeTex);
        if (gradeFbo) gl.deleteFramebuffer(gradeFbo);
        if (vao) gl.deleteVertexArray(vao);
        if (pass1Prog) gl.deleteProgram(pass1Prog);
        if (pass2Prog) gl.deleteProgram(pass2Prog);
      }
    },
  };
}
