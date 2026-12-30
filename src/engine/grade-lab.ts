import type {
  BrandWorld,
  GradeLabController,
  GradeLookAdjustments,
  ThemeMode,
  ToneCurvePoints,
} from '../data/types.ts';

// =============================================================================
// Full-Bleed WebGL2 Split-Screen Darkroom Color-Grade Engine
// Left: 10-bit S-Log3 Flat Neutral Log | Right: Real-Time Brand Look CST Grade
// + Monotone Cubic Hermite Curve LUT (Fritsch-Carlson) + Live 32-Bin Histogram
// =============================================================================

const HISTOGRAM_BINS = 32;
const SAMPLE_W = 64;
const SAMPLE_H = 36;

function clamp(v: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, v));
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
      ? `${clean[0] ?? '8'}${clean[0] ?? '8'}${clean[1] ?? '8'}${clean[1] ?? '8'}${clean[2] ?? '8'}${clean[2] ?? '8'}`
      : clean;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return [0.55, 0.56, 0.58];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

/**
 * Normalizes unit-flexible inputs cleanly (supports 0..1 or 0..100 for halation/grain/intensity).
 */
function normUnit(val: number, maxVal = 1.5): number {
  const scaled = val > 1.5 ? val / 100 : val;
  return clamp(scaled, 0, maxVal);
}

/**
 * Supports Kelvin offsets (e.g. -1200..+1200) or normalized offsets (-1..+1).
 */
function normKelvinOffset(val: number): number {
  if (val !== 0 && Math.abs(val) <= 2.0) {
    return clamp(val * 1500, -2400, 2400);
  }
  return clamp(val, -2400, 2400);
}

/**
 * Fritsch-Carlson monotone cubic Hermite LUT over 4 anchor points:
 * [[0,0], [0.25, shadow], [0.75, highlight], [1,1]] -> 256 samples in [0, 1].
 */
function buildMonotoneCurveLut(curve: ToneCurvePoints): Float32Array {
  const pts: readonly (readonly [number, number])[] = [
    [0, 0],
    [0.25, clamp(curve.shadow, 0.02, 0.96)],
    [0.75, clamp(curve.highlight, 0.04, 0.98)],
    [1, 1],
  ];
  const n = pts.length;
  const dx: number[] = [];
  const m: number[] = [];
  const tangents: number[] = [];

  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[i] ?? [0, 0];
    const p1 = pts[i + 1] ?? [1, 1];
    const dxi = Math.max(1e-4, p1[0] - p0[0]);
    dx.push(dxi);
    m.push((p1[1] - p0[1]) / dxi);
  }

  tangents.push(m[0] ?? 1);
  for (let i = 1; i < n - 1; i++) {
    const mPrev = m[i - 1] ?? 1;
    const mCurr = m[i] ?? 1;
    const dxPrev = dx[i - 1] ?? 0.25;
    const dxCurr = dx[i] ?? 0.25;
    if (mPrev * mCurr <= 0) {
      tangents.push(0);
    } else {
      tangents.push(
        (3 * (dxPrev + dxCurr)) /
          ((2 * dxCurr + dxPrev) / mPrev + (dxCurr + 2 * dxPrev) / mCurr),
      );
    }
  }
  tangents.push(m[n - 2] ?? 1);

  const lut = new Float32Array(256);
  for (let k = 0; k < 256; k++) {
    const x = k / 255;
    let i = 0;
    while (i < n - 2 && x > (pts[i + 1]?.[0] ?? 1)) i++;
    const p0 = pts[i] ?? [0, 0];
    const p1 = pts[i + 1] ?? [1, 1];
    const h = dx[i] ?? 0.25;
    const s = clamp((x - p0[0]) / h, 0, 1);
    const s2 = s * s;
    const s3 = s2 * s;
    const t0 = tangents[i] ?? 1;
    const t1 = tangents[i + 1] ?? 1;
    lut[k] = clamp(
      (2 * s3 - 3 * s2 + 1) * p0[1] +
        (s3 - 2 * s2 + s) * h * t0 +
        (3 * s2 - 2 * s3) * p1[1] +
        (s3 - s2) * h * t1,
      0,
      1,
    );
  }
  return lut;
}

/**
 * High-craft 16:9 procedural studio still-life fallback plate (frame-1 zero-blank guarantee).
 * Features brushed metal cylinder, dark walnut plinth, stoneware cup, crimson-amber optical orb,
 * directional window sweep, and neutral calibration wedge.
 */
function buildProceduralStudioPlate(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 1280;
  c.height = 720;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const W = c.width;
  const H = c.height;

  // Cyclorama wall + tabletop horizon
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#3a3b3f');
  bg.addColorStop(0.65, '#252629');
  bg.addColorStop(0.67, '#1d1c1b');
  bg.addColorStop(1, '#121213');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Directional softbox window light sweep
  const win = ctx.createLinearGradient(W * 0.1, 0, W * 0.85, H * 0.72);
  win.addColorStop(0, 'rgba(248, 244, 236, 0.34)');
  win.addColorStop(0.45, 'rgba(220, 212, 200, 0.12)');
  win.addColorStop(1, 'rgba(20, 20, 22, 0)');
  ctx.fillStyle = win;
  ctx.beginPath();
  ctx.moveTo(W * 0.08, 0);
  ctx.lineTo(W * 0.56, 0);
  ctx.lineTo(W * 0.88, H * 0.7);
  ctx.lineTo(W * 0.24, H * 0.7);
  ctx.closePath();
  ctx.fill();

  // Contact shadows
  ctx.fillStyle = 'rgba(6, 6, 8, 0.62)';
  ctx.beginPath();
  ctx.ellipse(W * 0.23, H * 0.72, W * 0.14, H * 0.048, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(W * 0.52, H * 0.73, W * 0.18, H * 0.052, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(W * 0.79, H * 0.72, W * 0.13, H * 0.044, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subject 1: Matte acoustic monolith with hard specular rim
  const c1 = ctx.createLinearGradient(W * 0.13, 0, W * 0.33, 0);
  c1.addColorStop(0, '#141518');
  c1.addColorStop(0.55, '#2a2c31');
  c1.addColorStop(0.84, '#6d7179');
  c1.addColorStop(0.94, '#edece8');
  c1.addColorStop(1, '#26282c');
  ctx.fillStyle = c1;
  ctx.beginPath();
  ctx.roundRect(W * 0.13, H * 0.19, W * 0.2, H * 0.53, 28);
  ctx.fill();

  ctx.fillStyle = 'rgba(14, 15, 18, 0.55)';
  for (let y = H * 0.26; y < H * 0.65; y += 12) {
    for (let x = W * 0.16; x < W * 0.29; x += 12) {
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Subject 2: Walnut plinth + brushed stainless espresso vessel + ceramic cup
  const wal = ctx.createLinearGradient(W * 0.38, H * 0.55, W * 0.67, H * 0.74);
  wal.addColorStop(0, '#624834');
  wal.addColorStop(1, '#342419');
  ctx.fillStyle = wal;
  ctx.fillRect(W * 0.38, H * 0.56, W * 0.29, H * 0.16);

  const steel = ctx.createLinearGradient(W * 0.41, 0, W * 0.56, 0);
  steel.addColorStop(0, '#2e2c2a');
  steel.addColorStop(0.24, '#9a9690');
  steel.addColorStop(0.46, '#f4f2ed');
  steel.addColorStop(0.62, '#7d7a74');
  steel.addColorStop(0.84, '#4b4946');
  steel.addColorStop(1, '#222120');
  ctx.fillStyle = steel;
  ctx.beginPath();
  ctx.roundRect(W * 0.41, H * 0.15, W * 0.15, H * 0.41, 10);
  ctx.fill();

  // Warm ceramic cup & crema
  const cup = ctx.createLinearGradient(W * 0.55, 0, W * 0.66, 0);
  cup.addColorStop(0, '#9e9688');
  cup.addColorStop(0.45, '#dad4c8');
  cup.addColorStop(1, '#615b52');
  ctx.fillStyle = cup;
  ctx.beginPath();
  ctx.roundRect(W * 0.55, H * 0.41, W * 0.105, H * 0.16, [4, 4, 22, 22]);
  ctx.fill();
  ctx.fillStyle = '#9c6230';
  ctx.beginPath();
  ctx.ellipse(W * 0.602, H * 0.415, W * 0.048, H * 0.017, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subject 3: Editorial crimson monolith + optical glass orb (highlight halation test target)
  const redCol = ctx.createLinearGradient(W * 0.72, H * 0.22, W * 0.87, H * 0.71);
  redCol.addColorStop(0, '#c83436');
  redCol.addColorStop(0.6, '#8b1e23');
  redCol.addColorStop(1, '#471216');
  ctx.fillStyle = redCol;
  ctx.beginPath();
  ctx.roundRect(W * 0.72, H * 0.22, W * 0.145, H * 0.49, 6);
  ctx.fill();

  const orb = ctx.createRadialGradient(
    W * 0.76,
    H * 0.44,
    W * 0.006,
    W * 0.785,
    H * 0.5,
    W * 0.086,
  );
  orb.addColorStop(0, '#ffffff');
  orb.addColorStop(0.28, 'rgba(235, 190, 165, 0.78)');
  orb.addColorStop(0.72, 'rgba(130, 52, 46, 0.54)');
  orb.addColorStop(1, 'rgba(42, 22, 24, 0.18)');
  ctx.fillStyle = orb;
  ctx.beginPath();
  ctx.arc(W * 0.785, H * 0.5, W * 0.084, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fffdf8';
  ctx.beginPath();
  ctx.ellipse(W * 0.758, H * 0.445, W * 0.015, H * 0.018, -0.5, 0, Math.PI * 2);
  ctx.fill();

  // Neutral step wedge
  const steps = ['#161618', '#2c2c30', '#49494e', '#6f6f74', '#9a9a9e', '#c7c7ca', '#ecebe7'];
  for (let i = 0; i < steps.length; i++) {
    ctx.fillStyle = steps[i] ?? '#808080';
    ctx.fillRect(W * 0.04 + i * 24, H * 0.87, 22, 16);
  }

  return c;
}

/**
 * Downscales any loaded plate or canvas onto a 64x36 offscreen buffer and extracts
 * a 256-bin raw display-luminance distribution for instantaneous 60fps histogram updates.
 */
function sampleRawLumaBins(source: HTMLImageElement | HTMLCanvasElement): Float32Array {
  const bins = new Float32Array(256);
  const c = document.createElement('canvas');
  c.width = SAMPLE_W;
  c.height = SAMPLE_H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return bins;

  ctx.drawImage(source, 0, 0, SAMPLE_W, SAMPLE_H);
  const data = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const l = Math.min(255, Math.max(0, Math.round(r * 0.2126 + g * 0.7152 + b * 0.0722)));
    bins[l] = (bins[l] ?? 0) + 1;
  }
  return bins;
}

// =============================================================================
// GLSL ES 3.00 Darkroom Color-Grade Shader
// =============================================================================

const VERT_SRC = `#version 300 es
precision highp float;
void main() {
  float x = float(gl_VertexID % 2) * 4.0 - 1.0;
  float y = 1.0 - float(gl_VertexID / 2) * 4.0;
  gl_Position = vec4(x, y, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;
precision highp sampler2D;

out vec4 outColor;

uniform sampler2D uPlate;
uniform sampler2D uLut;
uniform vec2 uRes;
uniform float uDpr;
uniform float uPlateAspect;
uniform float uSplit;
uniform float uIsLight;
uniform vec3 uPrimaryTint;
uniform vec3 uShadowTint;
uniform float uKelvin;
uniform float uContrast;
uniform float uExposure;
uniform float uSaturation;
uniform float uHalation;
uniform float uGrain;
uniform float uIntensity;

float hash21(vec2 p) {
  vec3 q = fract(vec3(p.x, p.y, p.x) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float dither(vec2 p) {
  return (fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}

vec3 toLin(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }
vec3 toSrgb(vec3 c) { return pow(max(c, vec3(0.0)), vec3(0.4545454)); }

vec2 coverUv(vec2 uv) {
  float viewAspect = uRes.x / max(uRes.y, 1.0);
  vec2 puv = uv;
  if (viewAspect > uPlateAspect) {
    float sc = uPlateAspect / viewAspect;
    puv.y = (uv.y - 0.5) * sc + 0.5;
  } else {
    float sc = viewAspect / uPlateAspect;
    puv.x = (uv.x - 0.5) * sc + 0.5;
  }
  return clamp(puv, vec2(0.001), vec2(0.999));
}

// Realistic Sony S-Log3 10-bit flat neutral camera log simulation
vec3 toSLog3Flat(vec3 srgb) {
  vec3 lin = toLin(srgb);
  // S-Log3 OETF log transfer around 18% middle gray with authentic lifted 95/1023 black toe
  vec3 slog = (420.0 + log2(max(lin * 0.92 + 0.01125, vec3(0.0001)) / 0.19) * 78.72) / 1023.0;
  slog = clamp(slog, 0.0, 1.0);
  // Compress dynamic range into flat low-contrast log gamut (lifted blacks, soft highlights, neutral chroma)
  float luma = dot(slog, vec3(0.2126, 0.7152, 0.0722));
  vec3 flatLog = mix(vec3(luma), slog, 0.44);
  flatLog = flatLog * 0.68 + vec3(0.155, 0.158, 0.162);
  return clamp(flatLog, 0.0, 1.0);
}

// Bradford-inspired chromatic adaptation shift from neutral 5000K
vec3 applyKelvinMatrix(vec3 lin, float kelvin) {
  // Warm < 5000K adds golden tungsten warmth; Cool > 5000K pushes crisp daylight/cyan balance
  float shift = clamp((5000.0 - kelvin) / 2200.0, -1.25, 1.25);
  vec3 wb = vec3(
    exp(shift * 0.24),
    exp(shift * 0.03),
    exp(-shift * 0.30)
  );
  // Subtle Bradford cross-channel matrix warmth for filmic skin & metal fidelity
  mat3 bradford = mat3(
    1.0 + 0.04 * shift, 0.02 * max(shift, 0.0), 0.0,
    -0.01 * shift,      1.0,                    0.015 * max(-shift, 0.0),
    0.0,                -0.02 * max(shift, 0.0), 1.0 - 0.03 * shift
  );
  return max(bradford * (lin * wb), vec3(0.0));
}

vec3 applyToneCurveLut(vec3 c) {
  return vec3(
    texture(uLut, vec2(clamp(c.r, 0.0, 1.0) * 0.996 + 0.002, 0.5)).r,
    texture(uLut, vec2(clamp(c.g, 0.0, 1.0) * 0.996 + 0.002, 0.5)).r,
    texture(uLut, vec2(clamp(c.b, 0.0, 1.0) * 0.996 + 0.002, 0.5)).r
  );
}

vec3 applyBrandCSTGrade(vec3 srgb) {
  vec3 lin = toLin(srgb);

  // 1. Exposure + Kelvin Bradford white balance in scene-linear light
  lin *= exp2(uExposure * 1.45);
  lin = applyKelvinMatrix(lin, uKelvin);

  // 2. Filmic pivot contrast around 18% middle gray + soft shoulder roll-off
  vec3 pivoted = pow(max(lin / 0.18, vec3(0.0001)), vec3(uContrast)) * 0.18;
  vec3 filmic = (pivoted * (2.51 * pivoted + 0.03)) / (pivoted * (2.43 * pivoted + 0.59) + 0.14);
  vec3 disp = toSrgb(clamp(filmic * 1.08, 0.0, 1.0));

  // 3. Monotone cubic Tone Curve LUT (live shadow/highlight control knots)
  disp = applyToneCurveLut(disp);

  // 4. Brand split-toning (shadow density + mid/high brand character) + saturation
  float lum = dot(disp, vec3(0.2126, 0.7152, 0.0722));
  float shadowMask = pow(1.0 - lum, 2.2);
  float midMask = 4.0 * lum * (1.0 - lum);
  vec3 shGrade = mix(disp, disp * (0.76 + 0.42 * uShadowTint) + uShadowTint * 0.06, shadowMask * 0.45);
  vec3 hiGrade = mix(shGrade, shGrade * mix(vec3(1.0), uPrimaryTint * 1.12 + vec3(0.22), 0.24), midMask * 0.58);

  float finalLum = dot(hiGrade, vec3(0.2126, 0.7152, 0.0722));
  vec3 graded = mix(vec3(finalLum), hiGrade, uSaturation);
  return clamp(graded, 0.0, 1.0);
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 uv = px / uRes;
  vec2 puv = coverUv(uv);

  vec3 src = texture(uPlate, puv).rgb;
  vec3 flatLog = toSLog3Flat(src);
  vec3 col = flatLog;

  if (uv.x >= uSplit) {
    vec3 graded = applyBrandCSTGrade(src);

    // Highlight-threshold 35mm optical crimson-amber halation blur (12-tap dual ring)
    if (uHalation > 0.005) {
      vec3 bloom = vec3(0.0);
      float rInner = 5.5 * uDpr;
      float rOuter = 13.5 * uDpr;
      for (int i = 0; i < 6; i++) {
        float a1 = float(i) * 1.0471975;
        float a2 = a1 + 0.5235988;
        vec2 o1 = vec2(cos(a1), sin(a1)) * rInner / uRes;
        vec2 o2 = vec2(cos(a2), sin(a2)) * rOuter / uRes;
        vec3 s1 = applyBrandCSTGrade(texture(uPlate, clamp(puv + o1, vec2(0.001), vec2(0.999))).rgb);
        vec3 s2 = applyBrandCSTGrade(texture(uPlate, clamp(puv + o2, vec2(0.001), vec2(0.999))).rgb);
        float l1 = dot(s1, vec3(0.2126, 0.7152, 0.0722));
        float l2 = dot(s2, vec3(0.2126, 0.7152, 0.0722));
        bloom += s1 * smoothstep(0.62, 0.96, l1) * 0.65;
        bloom += s2 * smoothstep(0.66, 0.98, l2) * 0.35;
      }
      bloom /= 6.0;
      graded += bloom * vec3(1.0, 0.28, 0.13) * uHalation * 0.92;
    }

    // Luminance-weighted 35mm celluloid film grain (peaked in midtones)
    if (uGrain > 0.002) {
      vec2 gCell = floor(px / max(1.0, uDpr * 0.85));
      float l = dot(graded, vec3(0.2126, 0.7152, 0.0722));
      float speck = hash21(gCell) + hash21(gCell + vec2(31.0, 17.0)) - 1.0;
      graded += vec3(speck * uGrain * 0.155 * (0.22 + 0.78 * 4.0 * l * (1.0 - l)));
    }

    // Smooth look intensity mix
    col = mix(flatLog, clamp(graded, 0.0, 1.0), uIntensity);
  }

  // Subtle 1px optical wipe seam
  float seamPx = 1.1 / max(uRes.x, 1.0);
  float seam = 1.0 - smoothstep(0.0, seamPx * 1.4, abs(uv.x - uSplit));
  vec3 seamCol = mix(vec3(0.95, 0.94, 0.91), vec3(0.14, 0.14, 0.15), uIsLight * 0.18);
  col = mix(col, seamCol, seam * 0.72);

  outColor = vec4(clamp(col + dither(px), 0.0, 1.0), 1.0);
}
`;

// =============================================================================
// WebGL2 Helpers & Plate Texture Cache
// =============================================================================

interface PlateCacheEntry {
  readonly texture: WebGLTexture;
  readonly aspect: number;
  readonly rawBins: Float32Array;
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

function buildProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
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

function uploadImageTexture(
  gl: WebGL2RenderingContext,
  source: HTMLImageElement | HTMLCanvasElement,
): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

// =============================================================================
// Grade Lab Controller
// =============================================================================

export function createGradeLab(
  canvas: HTMLCanvasElement,
  initialWorld: BrandWorld,
  initialSplit: number,
  initialTheme: ThemeMode,
  initialReducedMotion: boolean,
): GradeLabController {
  let world: BrandWorld = initialWorld;
  let theme: ThemeMode = initialTheme;
  let reducedMotion = initialReducedMotion;
  let destroyed = false;
  let inView = true;
  let rafId = 0;
  let dpr = 1;
  let lastTs = performance.now();
  let dirty = true;

  let targetSplit = clamp(initialSplit, 0.04, 0.96);
  let curSplit = targetSplit;

  let adjustments: GradeLookAdjustments = {
    temperatureOffset: 0,
    halation: initialWorld.shaderPreset.halation,
    grain: initialWorld.shaderPreset.grain,
    intensity: 1.0,
  };
  let curvePoints: ToneCurvePoints = { shadow: 0.22, highlight: 0.82 };
  let activeLut = buildMonotoneCurveLut(curvePoints);

  // Smoothly interpolated grade uniforms for seamless brand switches
  const curGrade = {
    primary: hexToRgb(initialWorld.shaderPreset.tintHex),
    shadow: hexToRgb(initialWorld.shaderPreset.secondaryHex),
    kelvin: initialWorld.shaderPreset.temperatureKelvin,
    contrast: initialWorld.shaderPreset.contrast,
    exposure: initialWorld.shaderPreset.exposure,
    saturation: initialWorld.shaderPreset.saturation,
    halation: normUnit(initialWorld.shaderPreset.halation),
    grain: normUnit(initialWorld.shaderPreset.grain),
    intensity: 1.0,
  };

  let histogramListener: ((bins: readonly number[]) => void) | null = null;

  // Frame-1 procedural studio fallback plate + raw histogram bins
  const fallbackCanvas = buildProceduralStudioPlate();
  const fallbackRawBins = sampleRawLumaBins(fallbackCanvas);
  let activeRawBins: Float32Array = fallbackRawBins;
  let activeFallbackImg: HTMLImageElement | null = null;

  // WebGL2 setup
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });

  const program = gl ? buildProgram(gl) : null;
  const vao = gl && program ? gl.createVertexArray() : null;
  const fallbackTex = gl && program ? uploadImageTexture(gl, fallbackCanvas) : null;
  const lutTex = gl && program ? gl.createTexture() : null;
  let gpuActive = Boolean(gl && program && vao && fallbackTex && lutTex);
  let ctx2d: CanvasRenderingContext2D | null = !gpuActive ? canvas.getContext('2d') : null;
  const backend: 'webgl2' | 'webgl' | '2d' = gpuActive ? 'webgl2' : '2d';

  const plateCache = new Map<string, PlateCacheEntry>();
  const pendingLoads = new Set<string>();
  let activePlateTex: WebGLTexture | null = fallbackTex;
  let activePlateAspect = 16 / 9;

  const uLoc =
    gl && program
      ? {
          plate: gl.getUniformLocation(program, 'uPlate'),
          lut: gl.getUniformLocation(program, 'uLut'),
          res: gl.getUniformLocation(program, 'uRes'),
          dpr: gl.getUniformLocation(program, 'uDpr'),
          plateAspect: gl.getUniformLocation(program, 'uPlateAspect'),
          split: gl.getUniformLocation(program, 'uSplit'),
          isLight: gl.getUniformLocation(program, 'uIsLight'),
          primaryTint: gl.getUniformLocation(program, 'uPrimaryTint'),
          shadowTint: gl.getUniformLocation(program, 'uShadowTint'),
          kelvin: gl.getUniformLocation(program, 'uKelvin'),
          contrast: gl.getUniformLocation(program, 'uContrast'),
          exposure: gl.getUniformLocation(program, 'uExposure'),
          saturation: gl.getUniformLocation(program, 'uSaturation'),
          halation: gl.getUniformLocation(program, 'uHalation'),
          grain: gl.getUniformLocation(program, 'uGrain'),
          intensity: gl.getUniformLocation(program, 'uIntensity'),
        }
      : null;

  function uploadLutTexture(): void {
    activeLut = buildMonotoneCurveLut(curvePoints);
    if (!gpuActive || !gl || !lutTex) return;
    const bytes = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) {
      const v = Math.round((activeLut[i] ?? 0) * 255);
      bytes[i * 4] = v;
      bytes[i * 4 + 1] = v;
      bytes[i * 4 + 2] = v;
      bytes[i * 4 + 3] = 255;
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

  /**
   * Analytically projects the downscaled plate luminance histogram through the active
   * Brand CST contrast/exposure/Kelvin + monotone cubic curve LUT + intensity mix -> 32 bins.
   */
  function emitHistogram(): void {
    if (!histogramListener) return;
    const out = new Float32Array(HISTOGRAM_BINS);
    const sp = world.shaderPreset;
    const effKelvin = clamp(sp.temperatureKelvin + normKelvinOffset(adjustments.temperatureOffset), 2200, 8500);
    const wbLumaBias = clamp((5000 - effKelvin) / 2200, -1.25, 1.25) * 0.045;
    const expGain = Math.pow(2, sp.exposure * 1.45);
    const contrast = sp.contrast;
    const intensity = normUnit(adjustments.intensity, 1.0);
    const halBoost = normUnit(adjustments.halation, 1.5) * 0.14;

    for (let i = 0; i < 256; i++) {
      const count = activeRawBins[i] ?? 0;
      if (count <= 0) continue;
      const x = i / 255;
      const lin = Math.pow(x, 2.2);

      // S-Log3 baseline luma
      const slogRaw = clamp((420 + Math.log2(Math.max(lin * 0.92 + 0.01125, 1e-4) / 0.19) * 78.72) / 1023, 0, 1);
      const flatLuma = clamp(slogRaw * 0.68 + 0.158, 0, 1);

      // Brand CST luma
      const exposed = Math.max(lin * expGain * (1 + wbLumaBias), 1e-4);
      const pivoted = Math.pow(exposed / 0.18, contrast) * 0.18;
      const filmic = (pivoted * (2.51 * pivoted + 0.03)) / (pivoted * (2.43 * pivoted + 0.59) + 0.14);
      const disp = Math.pow(clamp(filmic * 1.08, 0, 1), 0.4545454);
      const lutIdx = Math.min(255, Math.max(0, Math.round(disp * 255)));
      const curved = activeLut[lutIdx] ?? disp;
      const withHalo = clamp(curved + Math.max(0, curved - 0.65) * halBoost, 0, 1);

      const finalLuma = clamp(mix(flatLuma, withHalo, intensity), 0, 0.9999);
      const pos = finalLuma * (HISTOGRAM_BINS - 1);
      const lo = Math.floor(pos);
      const frac = pos - lo;
      out[lo] = (out[lo] ?? 0) + count * (1 - frac);
      if (lo + 1 < HISTOGRAM_BINS) {
        out[lo + 1] = (out[lo + 1] ?? 0) + count * frac;
      }
    }

    let peak = 1;
    for (let b = 0; b < HISTOGRAM_BINS; b++) {
      const val = out[b] ?? 0;
      if (val > peak) peak = val;
    }

    const normalized: number[] = new Array<number>(HISTOGRAM_BINS);
    for (let b = 0; b < HISTOGRAM_BINS; b++) {
      // Mild sqrt lift matches darkroom scope readability
      normalized[b] = Number(Math.min(1, Math.sqrt((out[b] ?? 0) / peak)).toFixed(4));
    }
    histogramListener(normalized);
  }

  function loadPlateForWorld(targetWorld: BrandWorld): void {
    const src = targetWorld.plateSrc;
    if (!src) {
      activePlateTex = fallbackTex;
      activePlateAspect = 16 / 9;
      activeRawBins = fallbackRawBins;
      activeFallbackImg = null;
      emitHistogram();
      return;
    }

    const cached = plateCache.get(src);
    if (cached) {
      activePlateTex = cached.texture;
      activePlateAspect = cached.aspect;
      activeRawBins = cached.rawBins;
      activeFallbackImg = cached.image;
      dirty = true;
      emitHistogram();
      scheduleRender();
      return;
    }

    if (pendingLoads.has(src)) return;
    pendingLoads.add(src);

    const img = new Image();
    img.decoding = 'async';
    img.onload = (): void => {
      pendingLoads.delete(src);
      if (destroyed) return;
      const aspect =
        img.naturalWidth > 0 && img.naturalHeight > 0
          ? img.naturalWidth / img.naturalHeight
          : 16 / 9;
      const rawBins = sampleRawLumaBins(img);

      if (gpuActive && gl) {
        const tex = uploadImageTexture(gl, img);
        if (tex) {
          plateCache.set(src, { texture: tex, aspect, rawBins, image: img });
          if (world.plateSrc === src) {
            activePlateTex = tex;
            activePlateAspect = aspect;
            activeRawBins = rawBins;
            activeFallbackImg = img;
            dirty = true;
            emitHistogram();
            scheduleRender();
          }
        }
      } else {
        // Store 2D cache without WebGLTexture
        if (world.plateSrc === src) {
          activePlateAspect = aspect;
          activeRawBins = rawBins;
          activeFallbackImg = img;
          dirty = true;
          emitHistogram();
          render2dFallback();
        }
      }
    };
    img.onerror = (): void => {
      pendingLoads.delete(src);
      // Silently keep procedural studio still-life fallback (zero console errors)
    };
    img.src = src;
  }

  function render2dFallback(): void {
    if (!ctx2d) return;
    const w = canvas.width;
    const h = canvas.height;
    const source: HTMLImageElement | HTMLCanvasElement = activeFallbackImg ?? fallbackCanvas;
    const splitX = Math.round(w * curSplit);

    ctx2d.clearRect(0, 0, w, h);

    // Draw cover-fitted source plate
    const srcW = source instanceof HTMLImageElement ? source.naturalWidth || 1280 : source.width;
    const srcH = source instanceof HTMLImageElement ? source.naturalHeight || 720 : source.height;
    const srcAspect = srcW / Math.max(srcH, 1);
    const dstAspect = w / Math.max(h, 1);
    let drawW = w;
    let drawH = h;
    let offX = 0;
    let offY = 0;
    if (dstAspect > srcAspect) {
      drawH = w / srcAspect;
      offY = (h - drawH) * 0.5;
    } else {
      drawW = h * srcAspect;
      offX = (w - drawW) * 0.5;
    }

    // Left: Flat S-Log3 neutral look
    ctx2d.save();
    ctx2d.beginPath();
    ctx2d.rect(0, 0, splitX, h);
    ctx2d.clip();
    ctx2d.filter = 'contrast(0.72) saturate(0.45) brightness(1.08)';
    ctx2d.drawImage(source, offX, offY, drawW, drawH);
    ctx2d.restore();

    // Right: Brand CST Look
    ctx2d.save();
    ctx2d.beginPath();
    ctx2d.rect(splitX, 0, w - splitX, h);
    ctx2d.clip();
    const ct = clamp(world.shaderPreset.contrast, 0.7, 1.6);
    const sat = clamp(world.shaderPreset.saturation, 0.15, 1.6);
    ctx2d.filter = `contrast(${ct.toFixed(2)}) saturate(${sat.toFixed(2)})`;
    ctx2d.drawImage(source, offX, offY, drawW, drawH);
    ctx2d.globalCompositeOperation = 'soft-light';
    ctx2d.fillStyle = world.shaderPreset.tintHex;
    ctx2d.globalAlpha = 0.22 * normUnit(adjustments.intensity, 1.0);
    ctx2d.fillRect(splitX, 0, w - splitX, h);
    ctx2d.restore();

    ctx2d.fillStyle = theme === 'light' ? 'rgba(18,18,19,0.72)' : 'rgba(243,239,230,0.85)';
    ctx2d.fillRect(splitX - 1, 0, 2, h);
    dirty = false;
  }

  function stepUniforms(dt: number): boolean {
    const sp = world.shaderPreset;
    const targetPrimary = hexToRgb(sp.tintHex);
    const targetShadow = hexToRgb(sp.secondaryHex);
    const targetKelvin = clamp(
      sp.temperatureKelvin + normKelvinOffset(adjustments.temperatureOffset),
      2200,
      8500,
    );
    const targetHal = normUnit(adjustments.halation, 1.5);
    const targetGrain = normUnit(adjustments.grain, 1.5);
    const targetIntensity = normUnit(adjustments.intensity, 1.0);

    const k = reducedMotion ? 1 : ease(11.5, dt);
    const splitK = reducedMotion ? 1 : ease(22.0, dt);

    curSplit = mix(curSplit, targetSplit, splitK);
    curGrade.kelvin = mix(curGrade.kelvin, targetKelvin, k);
    curGrade.contrast = mix(curGrade.contrast, sp.contrast, k);
    curGrade.exposure = mix(curGrade.exposure, sp.exposure, k);
    curGrade.saturation = mix(curGrade.saturation, sp.saturation, k);
    curGrade.halation = mix(curGrade.halation, targetHal, k);
    curGrade.grain = mix(curGrade.grain, targetGrain, k);
    curGrade.intensity = mix(curGrade.intensity, targetIntensity, k);

    let stillMoving =
      Math.abs(curSplit - targetSplit) > 0.0005 ||
      Math.abs(curGrade.kelvin - targetKelvin) > 2.0 ||
      Math.abs(curGrade.contrast - sp.contrast) > 0.002 ||
      Math.abs(curGrade.exposure - sp.exposure) > 0.002 ||
      Math.abs(curGrade.saturation - sp.saturation) > 0.002 ||
      Math.abs(curGrade.halation - targetHal) > 0.002 ||
      Math.abs(curGrade.grain - targetGrain) > 0.002 ||
      Math.abs(curGrade.intensity - targetIntensity) > 0.002;

    for (let i = 0; i < 3; i++) {
      const pCur = curGrade.primary[i] ?? 0;
      const pGoal = targetPrimary[i] ?? 0;
      const sCur = curGrade.shadow[i] ?? 0;
      const sGoal = targetShadow[i] ?? 0;
      curGrade.primary[i] = mix(pCur, pGoal, k);
      curGrade.shadow[i] = mix(sCur, sGoal, k);
      if (Math.abs((curGrade.primary[i] ?? 0) - pGoal) > 0.002 || Math.abs((curGrade.shadow[i] ?? 0) - sGoal) > 0.002) {
        stillMoving = true;
      }
    }

    if (!stillMoving) {
      curSplit = targetSplit;
      curGrade.kelvin = targetKelvin;
      curGrade.contrast = sp.contrast;
      curGrade.exposure = sp.exposure;
      curGrade.saturation = sp.saturation;
      curGrade.halation = targetHal;
      curGrade.grain = targetGrain;
      curGrade.intensity = targetIntensity;
      curGrade.primary = targetPrimary;
      curGrade.shadow = targetShadow;
    }

    return !reducedMotion && stillMoving;
  }

  function renderFrame(now: number): boolean {
    if (destroyed) return false;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;
    const moving = stepUniforms(dt);

    if (!gpuActive || !gl || !program || !vao || !uLoc || !activePlateTex || !lutTex) {
      render2dFallback();
      return moving;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(program);
    gl.bindVertexArray(vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, activePlateTex);
    gl.uniform1i(uLoc.plate, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, lutTex);
    gl.uniform1i(uLoc.lut, 1);

    gl.uniform2f(uLoc.res, canvas.width, canvas.height);
    gl.uniform1f(uLoc.dpr, dpr);
    gl.uniform1f(uLoc.plateAspect, activePlateAspect);
    gl.uniform1f(uLoc.split, curSplit);
    gl.uniform1f(uLoc.isLight, theme === 'light' ? 1.0 : 0.0);
    gl.uniform3f(uLoc.primaryTint, curGrade.primary[0], curGrade.primary[1], curGrade.primary[2]);
    gl.uniform3f(uLoc.shadowTint, curGrade.shadow[0], curGrade.shadow[1], curGrade.shadow[2]);
    gl.uniform1f(uLoc.kelvin, curGrade.kelvin);
    gl.uniform1f(uLoc.contrast, curGrade.contrast);
    gl.uniform1f(uLoc.exposure, curGrade.exposure);
    gl.uniform1f(uLoc.saturation, curGrade.saturation);
    gl.uniform1f(uLoc.halation, curGrade.halation);
    gl.uniform1f(uLoc.grain, curGrade.grain);
    gl.uniform1f(uLoc.intensity, curGrade.intensity);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    dirty = false;
    return moving;
  }

  function tick(now: number): void {
    rafId = 0;
    if (destroyed || !inView || document.hidden) return;
    const more = renderFrame(now);
    if (more && !reducedMotion) {
      rafId = window.requestAnimationFrame(tick);
    }
  }

  function scheduleRender(immediate = false): void {
    if (destroyed) return;
    dirty = true;
    if (reducedMotion || immediate) {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      renderFrame(performance.now());
      return;
    }
    if (!inView || document.hidden) return;
    if (!rafId) {
      lastTs = performance.now();
      rafId = window.requestAnimationFrame(tick);
    }
  }

  function resize(): void {
    if (destroyed) return;
    const rect = canvas.getBoundingClientRect();
    const rawW = rect.width || canvas.clientWidth || 640;
    const rawH = rect.height || canvas.clientHeight || 360;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = Math.max(1, Math.round(rawW * dpr));
    const height = Math.max(1, Math.round(rawH * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    renderFrame(performance.now());
  }

  const onVisibilityChange = (): void => {
    if (document.hidden) {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    } else if (dirty && inView) {
      scheduleRender();
    }
  };

  const onContextLost = (e: Event): void => {
    e.preventDefault();
    gpuActive = false;
    ctx2d = canvas.getContext('2d');
    render2dFallback();
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  canvas.addEventListener('webglcontextlost', onContextLost);

  const resizeObserver =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  resizeObserver?.observe(canvas.parentElement ?? canvas);

  const intersectionObserver =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (entries) => {
            const latest = entries[entries.length - 1];
            inView = latest ? latest.isIntersecting : true;
            if (!inView && rafId) {
              window.cancelAnimationFrame(rafId);
              rafId = 0;
            } else if (inView && dirty) {
              scheduleRender();
            }
          },
          { rootMargin: '160px 0px' },
        )
      : null;
  intersectionObserver?.observe(canvas);

  uploadLutTexture();
  resize();
  loadPlateForWorld(initialWorld);

  return {
    backend,
    setBrandWorld(nextWorld: BrandWorld): void {
      world = nextWorld;
      adjustments = {
        ...adjustments,
        halation: nextWorld.shaderPreset.halation,
        grain: nextWorld.shaderPreset.grain,
      };
      loadPlateForWorld(nextWorld);
      emitHistogram();
      scheduleRender();
    },
    setSplit(nextRatio: number): void {
      targetSplit = clamp(nextRatio, 0.04, 0.96);
      scheduleRender();
    },
    setTheme(nextTheme: ThemeMode): void {
      theme = nextTheme;
      scheduleRender(true);
    },
    setReducedMotion(nextReduced: boolean): void {
      reducedMotion = nextReduced;
      scheduleRender(nextReduced);
    },
    setAdjustments(adj: Partial<GradeLookAdjustments>): void {
      adjustments = {
        temperatureOffset: adj.temperatureOffset ?? adjustments.temperatureOffset,
        halation: adj.halation ?? adjustments.halation,
        grain: adj.grain ?? adjustments.grain,
        intensity: adj.intensity ?? adjustments.intensity,
      };
      emitHistogram();
      scheduleRender();
    },
    setCurvePoints(curve: ToneCurvePoints): void {
      curvePoints = {
        shadow: clamp(curve.shadow, 0.02, 0.96),
        highlight: clamp(curve.highlight, 0.04, 0.98),
      };
      uploadLutTexture();
      emitHistogram();
      scheduleRender();
    },
    onHistogram(listener: (bins: readonly number[]) => void): void {
      histogramListener = listener;
      emitHistogram();
    },
    resize,
    destroy(): void {
      destroyed = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      if (gl) {
        for (const entry of plateCache.values()) {
          gl.deleteTexture(entry.texture);
        }
        plateCache.clear();
        if (fallbackTex) gl.deleteTexture(fallbackTex);
        if (lutTex) gl.deleteTexture(lutTex);
        if (vao) gl.deleteVertexArray(vao);
        if (program) gl.deleteProgram(program);
      }
    },
  };
}
