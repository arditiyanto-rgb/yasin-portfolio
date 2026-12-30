// =============================================================================
// Bleed.build Live WebGL2 Optical Shader Workbench
// 5 Full-Bleed GPU Shaders: Chromatic Glass, Liquid Metal, Ripple, Neuro Noise, God Rays
// Strict GPU Power Discipline: 1.5x DPR cap, 0 rAF/s offscreen, chromatic-glass idle settle,
// prefers-reduced-motion static frame (t = 4), interleaved gradient dither anti-banding.
// =============================================================================

export interface BenchParamSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
}

export interface BenchShaderSpec {
  id: 'chromatic-glass' | 'liquid-metal' | 'ripple' | 'neuro-noise' | 'god-rays';
  label: string;
  params: [BenchParamSpec, BenchParamSpec, BenchParamSpec];
}

export const BENCH_SHADERS: readonly BenchShaderSpec[] = [
  {
    id: 'chromatic-glass',
    label: 'Chromatic Glass',
    params: [
      { key: 'flutes', label: 'Flutes', min: 4, max: 60, step: 1, value: 26 },
      { key: 'dispersion', label: 'Dispersion', min: 0, max: 0.3, step: 0.01, value: 0.07 },
      { key: 'frost', label: 'Frost', min: 0, max: 0.5, step: 0.01, value: 0.02 },
    ],
  },
  {
    id: 'liquid-metal',
    label: 'Liquid Metal',
    params: [
      { key: 'scale', label: 'Scale', min: 0.8, max: 5.0, step: 0.1, value: 2.2 },
      { key: 'contrast', label: 'Contrast', min: 0.6, max: 2.2, step: 0.05, value: 1.35 },
      { key: 'dispersion', label: 'Dispersion', min: 0, max: 0.04, step: 0.002, value: 0.012 },
    ],
  },
  {
    id: 'ripple',
    label: 'Ripple',
    params: [
      { key: 'frequency', label: 'Frequency', min: 6, max: 40, step: 1, value: 18 },
      { key: 'amplitude', label: 'Amplitude', min: 0.1, max: 1.5, step: 0.05, value: 0.8 },
      { key: 'decay', label: 'Decay', min: 0.6, max: 3.0, step: 0.1, value: 1.6 },
    ],
  },
  {
    id: 'neuro-noise',
    label: 'Neuro Noise',
    params: [
      { key: 'scale', label: 'Scale', min: 1.0, max: 5.0, step: 0.1, value: 2.4 },
      { key: 'speed', label: 'Speed', min: 0.1, max: 1.2, step: 0.05, value: 0.45 },
      { key: 'brightness', label: 'Brightness', min: 0.5, max: 1.8, step: 0.05, value: 1.15 },
    ],
  },
  {
    id: 'god-rays',
    label: 'God Rays',
    params: [
      { key: 'density', label: 'Density', min: 0.2, max: 1.6, step: 0.05, value: 0.85 },
      { key: 'intensity', label: 'Intensity', min: 0.5, max: 2.2, step: 0.05, value: 1.35 },
      { key: 'falloff', label: 'Falloff', min: 0.6, max: 2.6, step: 0.05, value: 1.4 },
    ],
  },
] as const;

export interface BleedBenchOptions {
  container: HTMLElement;
  canvas: HTMLCanvasElement;
  isDark: () => boolean;
}

export interface BleedBenchHandle {
  setShader: (id: BenchShaderSpec['id']) => void;
  setParam: (index: 0 | 1 | 2, value: number) => void;
  refreshTheme: () => void;
  getState: () => { shaderId: BenchShaderSpec['id']; backend: 'webgl2' | '2d' };
  destroy: () => void;
}

type ShaderId = BenchShaderSpec['id'];

const MAX_DPR = 1.5;
const MAX_PIXEL_BUDGET = 5_600_000;
const TRAIL_SLOTS = 10;
const RIPPLE_SLOTS = 8;
const STATIC_REDUCED_TIME = 4.0;
const IDLE_SETTLE_MS = 400;
const RIPPLE_AUTO_INTERVAL_S = 1.7;
const DEFAULT_SLAB_X = 0.68;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function ease(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

function findShaderSpec(id: ShaderId): BenchShaderSpec {
  for (let i = 0; i < BENCH_SHADERS.length; i++) {
    const item = BENCH_SHADERS[i];
    if (item && item.id === id) return item;
  }
  return BENCH_SHADERS[0] as BenchShaderSpec;
}

// =============================================================================
// Offscreen Graphic Archival Poster (#efe8da cream, #121213 Didone Y/A curves,
// #e12631 crimson optical disc) — refracted live by Chromatic Glass & Ripple
// =============================================================================

function drawArchivalPoster(target: HTMLCanvasElement, width: number, height: number): void {
  const w = Math.max(2, Math.round(width));
  const h = Math.max(2, Math.round(height));
  if (target.width !== w || target.height !== h) {
    target.width = w;
    target.height = h;
  }
  const ctx = target.getContext('2d');
  if (!ctx) return;

  // 1. Warm archival cream paper (#efe8da) — exact Bleed .bl-lab backing
  ctx.fillStyle = '#efe8da';
  ctx.fillRect(0, 0, w, h);

  const u = Math.min(h, w * 0.92);
  const narrow = w / Math.max(h, 1) < 1.15;

  // 2. Bold #e12631 crimson optical disc positioned directly beneath the default
  // fluted glass slab so vertical flutes refract crimson + obsidian + cream boundaries
  const discX = narrow ? w * 0.62 : w * 0.64;
  const discY = h * 0.44;
  const discR = narrow ? u * 0.36 : h * 0.355;
  ctx.fillStyle = '#e12631';
  ctx.beginPath();
  ctx.arc(discX, discY, discR, 0, Math.PI * 2);
  ctx.fill();

  // 3. Monumental #121213 sculpted overlapping Didone letterforms (Y & A) +
  // sweeping geometric cinema curves bleeding cleanly off all 4 edges
  ctx.fillStyle = '#121213';
  ctx.strokeStyle = '#121213';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.save();

  // --- Left-to-center monumental sculpted 'Y' (sweeping Didone arms & bowl) ---
  // Upper-left teardrop ball-terminal arm bleeding off top-left edge
  ctx.beginPath();
  ctx.moveTo(w * -0.06, h * -0.08);
  ctx.bezierCurveTo(w * 0.08, h * -0.09, w * 0.22, h * -0.02, w * 0.215, h * 0.08);
  ctx.bezierCurveTo(w * 0.21, h * 0.19, w * 0.08, h * 0.23, w * -0.06, h * 0.21);
  ctx.closePath();
  ctx.fill();

  // Sweeping lower-left bracketed crossbar & curved Didone ear (clean, zero notches)
  ctx.beginPath();
  ctx.moveTo(w * -0.04, h * 0.32);
  ctx.bezierCurveTo(w * 0.08, h * 0.315, w * 0.16, h * 0.32, w * 0.235, h * 0.29);
  ctx.bezierCurveTo(w * 0.215, h * 0.355, w * 0.195, h * 0.42, w * 0.215, h * 0.485);
  ctx.bezierCurveTo(w * 0.245, h * 0.58, w * 0.33, h * 0.675, w * 0.415, h * 0.725);
  ctx.bezierCurveTo(w * 0.34, h * 0.755, w * 0.235, h * 0.765, w * 0.145, h * 0.725);
  ctx.bezierCurveTo(w * 0.095, h * 0.70, w * 0.065, h * 0.64, w * 0.065, h * 0.57);
  ctx.lineTo(w * -0.04, h * 0.57);
  ctx.closePath();
  ctx.fill();

  // Crisp hairline counter-loop sweeping cleanly off lower-left edge
  ctx.lineWidth = Math.max(4, u * 0.021);
  ctx.beginPath();
  ctx.moveTo(w * -0.05, h * 0.735);
  ctx.bezierCurveTo(w * 0.075, h * 0.735, w * 0.145, h * 0.675, w * 0.14, h * 0.58);
  ctx.stroke();

  // Monumental sweeping Didone 'Y' main S-arch & thick crescent bowl
  ctx.beginPath();
  ctx.moveTo(w * 0.37, h * -0.07);
  ctx.bezierCurveTo(w * 0.20, h * 0.06, w * 0.205, h * 0.35, w * 0.305, h * 0.51);
  ctx.bezierCurveTo(w * 0.405, h * 0.67, w * 0.475, h * 0.79, w * 0.41, h * 0.945);
  ctx.bezierCurveTo(w * 0.36, h * 1.055, w * 0.235, h * 1.08, w * 0.12, h * 1.05);
  ctx.lineTo(w * 0.185, h * 0.895);
  ctx.bezierCurveTo(w * 0.27, h * 0.925, w * 0.35, h * 0.875, w * 0.35, h * 0.795);
  ctx.bezierCurveTo(w * 0.35, h * 0.70, w * 0.22, h * 0.56, w * 0.175, h * 0.43);
  ctx.bezierCurveTo(w * 0.125, h * 0.25, w * 0.19, h * 0.005, w * 0.315, h * -0.08);
  ctx.closePath();
  ctx.fill();

  // --- Center-right monumental sculpted 'A' + cinema aperture loop over crimson disc ---
  // Thick sweeping right stem of 'A' plunging diagonally across the crimson disc
  ctx.beginPath();
  ctx.moveTo(w * 0.455, h * -0.07);
  ctx.bezierCurveTo(w * 0.505, h * 0.12, w * 0.555, h * 0.36, w * 0.635, h * 0.64);
  ctx.bezierCurveTo(w * 0.685, h * 0.80, w * 0.735, h * 0.94, w * 0.805, h * 1.08);
  ctx.lineTo(w * 0.63, h * 1.08);
  ctx.bezierCurveTo(w * 0.58, h * 0.91, w * 0.54, h * 0.72, w * 0.50, h * 0.51);
  ctx.bezierCurveTo(w * 0.47, h * 0.32, w * 0.435, h * 0.12, w * 0.405, h * -0.07);
  ctx.closePath();
  ctx.fill();

  // Sculpted obsidian arch + circular cinema-aperture bowl (clean even-odd ring with ZERO overlap slivers)
  ctx.beginPath();
  ctx.moveTo(w * 0.425, h * 0.55);
  ctx.bezierCurveTo(w * 0.55, h * 0.465, w * 0.71, h * 0.465, w * 0.84, h * 0.565);
  ctx.bezierCurveTo(w * 0.94, h * 0.645, w * 0.985, h * 0.79, w * 0.935, h * 0.955);
  ctx.bezierCurveTo(w * 0.895, h * 1.06, w * 0.79, h * 1.09, w * 0.67, h * 1.06);
  ctx.lineTo(w * 0.365, h * 0.875);
  ctx.bezierCurveTo(w * 0.355, h * 0.70, w * 0.375, h * 0.585, w * 0.425, h * 0.55);
  ctx.closePath();
  ctx.fill();

  // Clean cream inner cinema-aperture eye carved inside the solid obsidian arch
  const eyeX = w * 0.745;
  const eyeY = h * 0.79;
  ctx.fillStyle = '#efe8da';
  ctx.beginPath();
  ctx.ellipse(eyeX, eyeY, u * 0.142, u * 0.185, -0.20, 0, Math.PI * 2);
  ctx.fill();

  // Clean lower-center counter notch preserving the sweeping 'A' leg separation
  ctx.beginPath();
  ctx.moveTo(w * 0.435, h * 0.77);
  ctx.bezierCurveTo(w * 0.46, h * 0.66, w * 0.53, h * 0.64, w * 0.565, h * 0.77);
  ctx.lineTo(w * 0.61, h * 1.07);
  ctx.lineTo(w * 0.42, h * 1.07);
  ctx.closePath();
  ctx.fill();

  // Upper-right delicate cinema-aperture ear peeking gracefully past the right edge of the glass slab
  ctx.strokeStyle = '#121213';
  ctx.lineWidth = Math.max(5, u * 0.025);
  ctx.beginPath();
  ctx.arc(w * 0.995, h * 0.21, u * 0.135, Math.PI * 0.32, Math.PI * 1.68);
  ctx.stroke();

  ctx.fillStyle = '#121213';
  ctx.beginPath();
  ctx.moveTo(w * 0.935, h * 0.41);
  ctx.bezierCurveTo(w * 0.985, h * 0.42, w * 1.03, h * 0.49, w * 1.04, h * 0.60);
  ctx.lineTo(w * 1.04, h * 0.93);
  ctx.bezierCurveTo(w * 0.985, h * 0.96, w * 0.935, h * 0.955, w * 0.90, h * 0.91);
  ctx.bezierCurveTo(w * 0.945, h * 0.82, w * 0.965, h * 0.65, w * 0.935, h * 0.41);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

// =============================================================================
// GLSL ES 3.00 Shared Library & 5 Bleed Workbench Fragment Shaders
// =============================================================================

const FULLSCREEN_VERT = `#version 300 es
precision highp float;
void main() {
  float x = float(gl_VertexID % 2) * 4.0 - 1.0;
  float y = 1.0 - float(gl_VertexID / 2) * 4.0;
  gl_Position = vec4(x, y, 0.0, 1.0);
}
`;

const COMMON_GLSL = `
const float TAU = 6.2831853;

vec2 rot2(vec2 p, float a) {
  float c = cos(a), s = sin(a);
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

float fbm(vec2 q, int octaves) {
  vec2 p = q;
  float v = 0.0;
  float a = 0.5;
  float norm = 0.0;
  for (int i = 0; i < 5; i++) {
    if (i >= octaves) break;
    v += a * (gnoise(p) * 0.5 + 0.5);
    norm += a;
    p = vec2(p.x * 1.6 - p.y * 1.2, p.x * 1.2 + p.y * 1.6) + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v / max(norm, 0.0001);
}

float dither(vec2 p) {
  return (fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}

uniform vec2 uRes;
uniform float uTime;
uniform float uDpr;
uniform float uDark;
uniform vec2 uMouse;
uniform float uSlabX;
uniform vec3 uParams;
uniform vec4 uTrail[${TRAIL_SLOTS}];
uniform vec4 uRipples[${RIPPLE_SLOTS}];
uniform sampler2D uPoster;

vec3 art(vec2 uv) {
  return texture(uPoster, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
}

vec2 applyFluidWake(vec2 uv, float aspect) {
  vec2 shift = vec2(0.0);
  for (int i = 0; i < ${TRAIL_SLOTS}; i++) {
    vec4 tr = uTrail[i];
    vec2 d = (uv - tr.xy) * vec2(aspect, 1.0);
    float w = exp(-dot(d, d) * 17.5);
    shift += tr.zw * w;
  }
  return uv - clamp(shift * 1.55, vec2(-0.18), vec2(0.18));
}
`;

// 1. Chromatic Glass — Exact Bleed Appendix A.4 (26-flute vertical glass slab, 14-sample spectral RGB dispersion)
const FRAG_CHROMATIC_GLASS = `#version 300 es
precision highp float;
precision highp sampler2D;
out vec4 outColor;
${COMMON_GLSL}

void main() {
  vec2 xy = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = xy / uRes;

  float flutes = max(uParams.x, 1.0);
  float disp = uParams.y;
  float frostAmt = uParams.z;
  float x = uv.x - uSlabX;
  float edge = 0.24 - abs(x);

  if (edge < 0.0) {
    float shadow = exp(edge * 26.0) * 0.42 * step(0.0, x) + exp(edge * 90.0) * 0.25;
    vec3 col = art(uv) * (1.0 - shadow);
    outColor = vec4(clamp(col + vec3(dither(xy)), 0.0, 1.0), 1.0);
    return;
  }

  float rib = fract(x * flutes) * 2.0 - 1.0;
  float lens = sin(rib * 1.5707963);
  float bevel = 1.0 - smoothstep(0.0, 0.007, edge);
  float shift = lens / max(flutes * 0.35, 1.0) * 0.65 - bevel * sign(x) * 0.03;
  vec2 frost = (hash22(floor(uv * uRes)) - vec2(0.5)) * frostAmt * 0.08;

  vec3 sum = vec3(0.0);
  vec3 weight = vec3(0.0);
  float jitter = hash21(floor(uv * uRes) + vec2(7.0, 3.0));
  for (int i = 0; i < 14; i++) {
    float l = (float(i) + jitter) / 7.0 - 1.0;
    vec3 w = max(vec3(1.0) - abs(vec3(l + 0.6, l, l - 0.6)) * 1.5, vec3(0.0));
    sum += art(uv + vec2(shift + disp * lens * l * 0.6, 0.0) + frost) * w;
    weight += w;
  }

  float ridge = pow(clamp(1.0 - abs(rib + 0.35), 0.0, 1.0), 10.0) * 0.3;
  float groove = smoothstep(0.8, 1.0, abs(rib)) * 0.3;
  vec3 col = sum / max(weight, vec3(0.0001)) * (1.0 - groove) + vec3(ridge + bevel * 0.35);
  outColor = vec4(clamp(col + vec3(dither(xy)), 0.0, 1.0), 1.0);
}
`;

// 2. Liquid Metal — Bleed §5.4 double-warped gradient-noise chromatic chrome + Fresnel + crimson edge bounce + fluid wake
const FRAG_LIQUID_METAL = `#version 300 es
precision highp float;
precision highp sampler2D;
out vec4 outColor;
${COMMON_GLSL}

float metalHeight(vec2 q, float t) {
  vec2 w1 = vec2(
    gnoise(q * 0.90 + vec2(t * 0.13, -t * 0.10)),
    gnoise(q * 0.90 + vec2(5.4 - t * 0.11, 2.1 + t * 0.12))
  );
  vec2 w2 = vec2(
    gnoise(q * 1.42 + w1 * 1.38 + vec2(-t * 0.08, t * 0.14)),
    gnoise(q * 1.42 + w1 * 1.38 + vec2(3.8 + t * 0.10, 7.9 - t * 0.09))
  );
  float n = gnoise(q * 1.15 + w2 * 1.12);
  float ridge = sin(dot(q + w2 * 0.92, vec2(2.4, 1.85)) + n * 2.9 + t * 0.28) * 0.34;
  return n * 0.78 + ridge + w2.x * 0.24;
}

void main() {
  vec2 xy = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = xy / uRes;
  float aspect = uRes.x / max(uRes.y, 1.0);

  float scale = uParams.x;
  float contrast = uParams.y;
  float disp = uParams.z;
  float t = uTime;

  vec2 wuv = applyFluidWake(uv, aspect);
  vec2 p = (wuv - vec2(0.5)) * vec2(aspect, 1.0) * scale;

  // Finite-difference liquid mercury surface normal
  float eps = 0.012;
  float h0 = metalHeight(p, t);
  float hx = metalHeight(p + vec2(eps, 0.0), t);
  float hy = metalHeight(p + vec2(0.0, eps), t);
  vec2 grad = vec2(h0 - hx, h0 - hy) / eps;

  vec2 lean = (uMouse - vec2(0.5)) * 0.55;
  vec3 n = normalize(vec3(grad * 0.38 + lean * 0.24, 1.0));
  vec3 viewDir = vec3(0.0, 0.0, -1.0);
  vec3 r = reflect(viewDir, n);
  float fres = 0.04 + 0.96 * pow(1.0 - clamp(n.z, 0.0, 1.0), 3.4);

  // Chromatic iridescent sine environment reflection (#14161c -> #c8ced8 -> #ffffff)
  // Authentic Bleed liquid mercury chrome with subtle prismatic Fresnel edge dispersion
  float env = r.y * 2.15 + r.x * 0.95 + h0 * 0.88 + lean.x * 0.65;
  vec3 spread = vec3(1.0, 0.0, -1.0) * disp * (2.6 + 5.2 * fres);
  vec3 bandA = vec3(0.5) + 0.5 * sin((vec3(env) + spread) * 3.6 + vec3(lean.y * 0.75));
  vec3 bandB = vec3(0.5) + 0.5 * cos((vec3(env * 1.75 - r.x * 0.7) - spread * 1.2) * 2.3 + t * 0.12);
  vec3 spec = mix(bandA, bandB, 0.28);

  // Contrast shaping around chrome midtone
  spec = clamp((spec - vec3(0.5)) * contrast + vec3(0.5), 0.0, 1.0);

  vec3 darkChrome = vec3(0.0784, 0.0863, 0.1098); // #14161c
  vec3 midChrome  = vec3(0.7843, 0.8078, 0.8471); // #c8ced8
  vec3 pureWhite  = vec3(1.0000, 1.0000, 1.0000); // #ffffff

  vec3 col = mix(darkChrome, midChrome, smoothstep(vec3(0.08), vec3(0.62), spec));
  col = mix(col, pureWhite, smoothstep(vec3(0.62), vec3(0.95), spec));

  // Fresnel rim lift + specular studio softbox crest
  col += vec3(0.86, 0.89, 0.94) * fres * 0.34;
  float studioPeak = pow(clamp(dot(r, normalize(vec3(-0.34, -0.58, 0.74))), 0.0, 1.0), 20.0);
  col += pureWhite * studioPeak * 0.44;

  // Subtle Bleed crimson studio right-edge reflection bounce (#e12631)
  float redBounce = clamp(r.x * 0.90 - r.y * 0.48 - 0.24, 0.0, 1.0);
  col = mix(col, col * vec3(1.0, 0.18, 0.20) + vec3(0.11, 0.01, 0.015), redBounce * 0.72);

  // Filmic soft shoulder compression + anti-banding dither
  col = col / (vec3(1.0) + max(col - vec3(0.85), vec3(0.0)) * 0.45);
  outColor = vec4(clamp(col + vec3(dither(xy)), 0.0, 1.0), 1.0);
}
`;

// 3. Ripple — Up to 8 circular refractive wave rings over archival poster with RGB chromatic refraction & specular glints
const FRAG_RIPPLE = `#version 300 es
precision highp float;
precision highp sampler2D;
out vec4 outColor;
${COMMON_GLSL}

void main() {
  vec2 xy = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = xy / uRes;
  float aspect = uRes.x / max(uRes.y, 1.0);

  float freq = uParams.x;
  float amp = uParams.y;
  float decay = uParams.z;

  vec2 grad = vec2(0.0);
  float waveSum = 0.0;

  for (int i = 0; i < ${RIPPLE_SLOTS}; i++) {
    vec4 rp = uRipples[i];
    if (rp.w <= 0.001) continue;
    float age = uTime - rp.z;
    if (age < 0.0 || age > 7.5) continue;

    vec2 d = (uv - rp.xy) * vec2(aspect, 1.0);
    float dist = length(d);
    float front = age * 0.40;
    float ringDist = dist - front;

    // Traveling localized wave packet with crisp concentric ripples
    float packet = exp(-ringDist * ringDist * (14.0 + decay * 4.0));
    float fade = exp(-age * decay * 0.62)
               * smoothstep(0.0, 0.045, age)
               * smoothstep(0.0015, 0.022, dist);
    float env = packet * fade * amp * rp.w;
    float phase = ringDist * freq * 3.1415926;

    float h = sin(phase) * env;
    float slope = cos(phase) * env;
    vec2 dir = d / max(dist, 0.0001);
    grad += dir * slope;
    waveSum += h;
  }

  // Chromatic RGB refraction through liquid surface
  vec2 refractBase = grad * vec2(0.032 / max(aspect, 0.5), 0.032);
  vec3 refracted = vec3(
    art(uv + refractBase * 1.32).r,
    art(uv + refractBase * 1.00).g,
    art(uv + refractBase * 0.68).b
  );

  // Sharp specular studio glints (pow 42) + subtle crest depth shading
  vec3 n = normalize(vec3(-grad * 2.15, 1.0));
  vec3 keyLight = normalize(vec3(-0.36, -0.54, 0.76));
  vec3 rimLight = normalize(vec3(0.56, 0.34, 0.75));
  float specKey = pow(max(dot(n, keyLight), 0.0), 42.0) * 0.92;
  float specRim = pow(max(dot(n, rimLight), 0.0), 30.0) * 0.38;
  float crestTint = clamp(-dot(grad, vec2(0.45, 0.55)) * 0.24 + waveSum * 0.06, -0.14, 0.14);

  vec3 col = refracted * (1.0 + crestTint)
           + vec3(1.0, 0.985, 0.96) * specKey
           + vec3(0.95, 0.74, 0.68) * specRim;

  outColor = vec4(clamp(col + vec3(dither(xy)), 0.0, 1.0), 1.0);
}
`;

// 4. Neuro Noise — Bleed 9-octave iterative domain rotation + glowing crimson-amber caustic ridges (#07060d, #e12631, #ffb36b)
const FRAG_NEURO_NOISE = `#version 300 es
precision highp float;
precision highp sampler2D;
out vec4 outColor;
${COMMON_GLSL}

void main() {
  vec2 xy = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = xy / uRes;
  float aspect = uRes.x / max(uRes.y, 1.0);

  float scale = uParams.x;
  float speed = uParams.y;
  float brightness = uParams.z;
  float ts = uTime * speed;

  vec2 wuv = applyFluidWake(uv, aspect);
  vec2 p = (wuv - vec2(0.5)) * vec2(aspect, 1.0) * scale;

  // Subtle organic pointer-field pull
  vec2 mp = (uMouse - vec2(0.5)) * vec2(aspect, 1.0) * scale;
  vec2 dm = p - mp;
  p += dm * exp(-dot(dm, dm) * 1.15) * 0.18;

  // 9-octave iterative domain rotation + caustic ridge accumulation
  mat2 rot = mat2(0.7374, 0.6755, -0.6755, 0.7374);
  vec2 q = p;
  vec2 n = vec2(0.0);
  float acc = 0.0;
  float hot = 0.0;
  float amp = 1.0;

  for (int i = 0; i < 9; i++) {
    q = rot * q;
    n = rot * n;
    vec2 wave = q * 1.18 + vec2(ts * 0.72, -ts * 0.56) + n * 0.62;
    float sWave = sin(wave.x + cos(wave.y * 1.08 + ts * 0.34));
    float ridge = pow(clamp(1.0 - abs(sWave), 0.0, 1.0), 3.2);
    acc += ridge * amp;
    hot += pow(ridge, 2.4) * amp;
    n += cos(wave);
    q = q * 1.24 + sin(wave) * 0.26;
    amp *= 0.76;
  }

  float energy = acc * 0.40 * brightness;
  float core = hot * 0.48 * brightness;

  vec3 voidCol = vec3(0.0275, 0.0235, 0.0510); // #07060d
  vec3 crimson = vec3(0.8824, 0.1490, 0.1922); // #e12631
  vec3 amber   = vec3(1.0000, 0.7020, 0.4196); // #ffb36b
  vec3 filament = vec3(1.0000, 0.9350, 0.8400);

  vec3 col = mix(voidCol, crimson, smoothstep(0.10, 0.86, energy));
  col = mix(col, amber, smoothstep(0.56, 1.38, energy + core * 0.45));
  col += filament * smoothstep(0.80, 1.65, core) * 0.54;

  // Soft edge framing + filmic highlight shoulder
  float vig = 1.0 - dot(uv - vec2(0.5), uv - vec2(0.5)) * 0.36;
  col *= clamp(vig, 0.68, 1.0);
  col = col / (vec3(1.0) + max(col - vec3(0.84), vec3(0.0)) * 0.45);
  outColor = vec4(clamp(col + vec3(dither(xy)), 0.0, 1.0), 1.0);
}
`;

// 5. God Rays — Warm golden cinema studio volumetric light beams (#0a0807, #ffd18f) tilting +-35 deg with pointer X
const FRAG_GOD_RAYS = `#version 300 es
precision highp float;
precision highp sampler2D;
out vec4 outColor;
${COMMON_GLSL}

void main() {
  vec2 xy = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = xy / uRes;
  float aspect = uRes.x / max(uRes.y, 1.0);

  float density = uParams.x;
  float intensity = uParams.y;
  float falloff = uParams.z;
  float t = uTime;

  // Pointer X tilts volumetric beam rake angle +-35 degrees (+-0.610865 rad)
  float rake = (uMouse.x - 0.5) * 2.0 * 0.6108652;
  vec2 wuv = mix(uv, applyFluidWake(uv, aspect), 0.30);

  vec2 p = vec2((wuv.x - 0.5) * aspect, wuv.y);
  vec2 emitter = vec2(-sin(rake) * 0.48, -0.32);
  vec2 b = rot2(p - emitter, -rake);

  float along = b.y;
  float spread = max(along + 0.48, 0.22);
  float across = b.x / spread;

  // Razor-crisp directional volumetric cinema louver shafts (coherent along beam axis)
  float broad = gnoise(vec2(across * 3.2 * density + t * 0.045, along * 0.14 - t * 0.02)) * 0.5 + 0.5;
  float mid   = gnoise(vec2(across * 7.8 * density - t * 0.06, along * 0.20 + t * 0.025)) * 0.5 + 0.5;
  float sharp = 0.5 + 0.5 * sin(across * 14.5 * density + gnoise(vec2(across * 3.2, t * 0.09)) * 2.2 - t * 0.18);
  float slits = 0.5 + 0.5 * cos(across * 26.0 * density - t * 0.12);
  float rays = pow(broad, 1.35) * 0.48
             + pow(mid, 1.85) * 0.34
             + pow(sharp, 2.8) * 0.26
             + pow(slits, 4.0) * 0.14;

  // Silky elongated studio haze drift (aligned softly along ray direction, zero blotches)
  float haze = fbm(vec2(across * 1.4 + t * 0.03, along * 0.85 - t * 0.05), 3);

  // Broad cinema soundstage cone + smooth physical falloff across full vertical drop
  float cone = exp(-across * across * (0.42 + 0.18 * falloff));
  float depthAtten = exp(-max(along, 0.0) * falloff * 0.52) * smoothstep(-0.10, 0.24, along);
  float sourceGlow = exp(-dot(b - vec2(0.0, 0.12), b - vec2(0.0, 0.12)) * (1.5 + falloff * 0.45)) * 0.42;

  float beam = (rays * (0.76 + 0.36 * haze) * cone * depthAtten + sourceGlow * cone) * intensity;

  vec3 studioBg = vec3(0.0392, 0.0314, 0.0275); // #0a0807
  vec3 deepGold = vec3(0.5800, 0.2950, 0.1150);
  vec3 warmGold = vec3(1.0000, 0.8196, 0.5608); // #ffd18f
  vec3 hotCore  = vec3(1.0000, 0.9600, 0.8700);

  vec3 col = studioBg;
  col += deepGold * smoothstep(0.02, 0.68, beam) * 0.62;
  col = mix(col, warmGold, smoothstep(0.16, 1.05, beam));
  col += hotCore * smoothstep(0.84, 1.75, beam) * 0.52;

  // Faint crimson floor bounce tying God Rays to the darkroom identity
  float floorBounce = smoothstep(0.70, 1.0, uv.y) * cone * 0.075 * intensity;
  col += vec3(0.8824, 0.1490, 0.1922) * floorBounce;

  // Soft shoulder rolloff + anti-banding dither
  col = col / (vec3(1.0) + max(col - vec3(0.82), vec3(0.0)) * 0.50);
  outColor = vec4(clamp(col + vec3(dither(xy)), 0.0, 1.0), 1.0);
}
`;

const SHADER_SOURCES: Record<ShaderId, string> = {
  'chromatic-glass': FRAG_CHROMATIC_GLASS,
  'liquid-metal': FRAG_LIQUID_METAL,
  ripple: FRAG_RIPPLE,
  'neuro-noise': FRAG_NEURO_NOISE,
  'god-rays': FRAG_GOD_RAYS,
};

// =============================================================================
// WebGL2 Program Helpers
// =============================================================================

interface CompiledBenchProgram {
  readonly program: WebGLProgram;
  readonly uRes: WebGLUniformLocation | null;
  readonly uTime: WebGLUniformLocation | null;
  readonly uDpr: WebGLUniformLocation | null;
  readonly uDark: WebGLUniformLocation | null;
  readonly uMouse: WebGLUniformLocation | null;
  readonly uSlabX: WebGLUniformLocation | null;
  readonly uParams: WebGLUniformLocation | null;
  readonly uTrail: WebGLUniformLocation | null;
  readonly uRipples: WebGLUniformLocation | null;
  readonly uPoster: WebGLUniformLocation | null;
}

function compileGlShader(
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

function buildBenchProgram(
  gl: WebGL2RenderingContext,
  vertShader: WebGLShader,
  fragSource: string,
): CompiledBenchProgram | null {
  const fs = compileGlShader(gl, gl.FRAGMENT_SHADER, fragSource);
  if (!fs) return null;
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vertShader);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return {
    program,
    uRes: gl.getUniformLocation(program, 'uRes'),
    uTime: gl.getUniformLocation(program, 'uTime'),
    uDpr: gl.getUniformLocation(program, 'uDpr'),
    uDark: gl.getUniformLocation(program, 'uDark'),
    uMouse: gl.getUniformLocation(program, 'uMouse'),
    uSlabX: gl.getUniformLocation(program, 'uSlabX'),
    uParams: gl.getUniformLocation(program, 'uParams'),
    uTrail: gl.getUniformLocation(program, 'uTrail[0]'),
    uRipples: gl.getUniformLocation(program, 'uRipples[0]'),
    uPoster: gl.getUniformLocation(program, 'uPoster'),
  };
}

// =============================================================================
// Bleed Workbench Controller
// =============================================================================

export function mountBleedBench(opts: BleedBenchOptions): BleedBenchHandle {
  const { container, isDark } = opts;
  let canvas = opts.canvas;
  let contextLostAttached = false;
  let resizeObserver: ResizeObserver | null = null;

  let destroyed = false;
  let activeShaderId: ShaderId = 'chromatic-glass';
  let activeSpec: BenchShaderSpec = findShaderSpec(activeShaderId);
  let activeParams: [number, number, number] = [
    activeSpec.params[0].value,
    activeSpec.params[1].value,
    activeSpec.params[2].value,
  ];

  let darkMode = Boolean(isDark());
  const reducedMotionQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  let reducedMotion = reducedMotionQuery ? reducedMotionQuery.matches : false;

  // Layout & viewport state
  let dpr = 1;
  let cssW = 0;
  let cssH = 0;
  let rafId = 0;
  let dirty = true;
  let inView = true;

  // Time & idle-settle tracking
  let shaderTime = 0;
  let lastFrameMs = performance.now();
  let lastActivityMs = performance.now();
  let lastAutoRippleTime = 0;

  // Pointer state: rawMouse [0..1], slabX clamped [0.2, 0.8] for Chromatic Glass
  let targetMouseX = DEFAULT_SLAB_X;
  let targetMouseY = 0.48;
  let curMouseX = DEFAULT_SLAB_X;
  let curMouseY = 0.48;
  let targetSlabX = DEFAULT_SLAB_X;
  let curSlabX = DEFAULT_SLAB_X;
  let prevPointerX = DEFAULT_SLAB_X;
  let prevPointerY = 0.48;
  let hasPrevPointer = false;
  let lastTrailRippleMs = 0;

  // 10-slot pointer fluid wake uniform buffer (px, py, vx, vy)
  const trailData = new Float32Array(TRAIL_SLOTS * 4);
  let trailCursor = 0;

  // 8-slot ripple ring uniform buffer (cx, cy, birthTime, strength)
  const rippleData = new Float32Array(RIPPLE_SLOTS * 4);
  let rippleCursor = 0;

  function clearRipples(): void {
    for (let i = 0; i < RIPPLE_SLOTS; i++) {
      rippleData[i * 4] = 0.5;
      rippleData[i * 4 + 1] = 0.5;
      rippleData[i * 4 + 2] = -20.0;
      rippleData[i * 4 + 3] = 0.0;
    }
  }

  function spawnRipple(nx: number, ny: number, birthTime: number, strength: number): void {
    const slot = rippleCursor % RIPPLE_SLOTS;
    rippleCursor = (rippleCursor + 1) % RIPPLE_SLOTS;
    rippleData[slot * 4] = clamp(nx, 0.02, 0.98);
    rippleData[slot * 4 + 1] = clamp(ny, 0.02, 0.98);
    rippleData[slot * 4 + 2] = birthTime;
    rippleData[slot * 4 + 3] = strength;
  }

  function seedInitialRipples(refTime: number): void {
    clearRipples();
    spawnRipple(0.62, 0.45, refTime - 0.55, 1.0);
    spawnRipple(0.36, 0.56, refTime - 1.35, 0.85);
    lastAutoRippleTime = refTime;
  }

  seedInitialRipples(STATIC_REDUCED_TIME);

  // Offscreen archival poster canvas (used by WebGL2 poster texture & 2D fallback)
  const posterCanvas = document.createElement('canvas');

  // WebGL2 initialization
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });

  const sharedVert = gl ? compileGlShader(gl, gl.VERTEX_SHADER, FULLSCREEN_VERT) : null;
  const vao = gl && sharedVert ? gl.createVertexArray() : null;
  const posterTex = gl && sharedVert ? gl.createTexture() : null;
  const programs = new Map<ShaderId, CompiledBenchProgram>();

  let backend: 'webgl2' | '2d' = gl && sharedVert && vao && posterTex ? 'webgl2' : '2d';
  let ctx2d: CanvasRenderingContext2D | null = null;

  function onContextLost(ev: Event): void {
    ev.preventDefault();
    stopLoop();
    switchTo2dFallback();
    renderStaticFrame();
  }

  function switchTo2dFallback(): void {
    backend = '2d';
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
    if (resizeObserver && canvas !== container) {
      resizeObserver.unobserve(canvas);
    }
    if (canvas.parentNode) {
      canvas.parentNode.replaceChild(next, canvas);
    }
    canvas = next;
    if (resizeObserver && canvas !== container) {
      resizeObserver.observe(canvas);
    }
    ctx2d = canvas.getContext('2d');
  }

  if (backend === '2d') {
    switchTo2dFallback();
  }

  function ensureProgram(id: ShaderId): CompiledBenchProgram | null {
    if (backend !== 'webgl2' || !gl || !sharedVert) return null;
    const cached = programs.get(id);
    if (cached) return cached;
    const compiled = buildBenchProgram(gl, sharedVert, SHADER_SOURCES[id]);
    if (!compiled) {
      switchTo2dFallback();
      return null;
    }
    programs.set(id, compiled);
    return compiled;
  }

  // Compile default Chromatic Glass program up-front to verify backend accurately
  if (backend === 'webgl2' && !ensureProgram(activeShaderId)) {
    switchTo2dFallback();
  }

  function uploadPosterTexture(): void {
    if (backend !== 'webgl2' || !gl || !posterTex) return;
    gl.bindTexture(gl.TEXTURE_2D, posterTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, posterCanvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  function render2dFallback(t: number): void {
    if (!ctx2d) return;
    const w = canvas.width;
    const h = canvas.height;
    if (w < 1 || h < 1) return;

    const p0 = activeParams[0];
    const p1 = activeParams[1];
    const p2 = activeParams[2];

    if (activeShaderId === 'chromatic-glass') {
      ctx2d.drawImage(posterCanvas, 0, 0, w, h);
      const slabW = w * 0.48;
      const slabLeft = Math.round(curSlabX * w - slabW * 0.5);
      const flutes = Math.max(4, Math.round(p0 * 0.48));
      const ribW = slabW / flutes;

      // Cast drop shadow right of slab
      const sh = ctx2d.createLinearGradient(slabLeft + slabW, 0, slabLeft + slabW + w * 0.08, 0);
      sh.addColorStop(0, 'rgba(18, 18, 19, 0.42)');
      sh.addColorStop(1, 'rgba(18, 18, 19, 0)');
      ctx2d.fillStyle = sh;
      ctx2d.fillRect(slabLeft + slabW, 0, w * 0.08, h);

      // Vertical optical flutes with refracted offset & specular ridge
      for (let i = 0; i < flutes; i++) {
        const dx = slabLeft + i * ribW;
        const shift = Math.sin((i / flutes) * Math.PI * 2) * ribW * (0.6 + p1 * 5.0);
        const sx = clamp(dx + shift, 0, Math.max(0, w - ribW));
        ctx2d.drawImage(posterCanvas, sx, 0, ribW, h, dx, 0, ribW + 0.5, h);
        ctx2d.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx2d.fillRect(dx + ribW * 0.2, 0, Math.max(1, ribW * 0.18), h);
        ctx2d.fillStyle = 'rgba(18, 18, 19, 0.22)';
        ctx2d.fillRect(dx + ribW * 0.88, 0, Math.max(1, ribW * 0.12), h);
      }
      ctx2d.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx2d.lineWidth = Math.max(1, dpr);
      ctx2d.strokeRect(slabLeft, 0, slabW, h);
    } else if (activeShaderId === 'ripple') {
      ctx2d.drawImage(posterCanvas, 0, 0, w, h);
      ctx2d.save();
      for (let i = 0; i < RIPPLE_SLOTS; i++) {
        const strength = rippleData[i * 4 + 3] ?? 0;
        if (strength <= 0.001) continue;
        const age = t - (rippleData[i * 4 + 2] ?? -20);
        if (age < 0 || age > 5) continue;
        const cx = (rippleData[i * 4] ?? 0.5) * w;
        const cy = (rippleData[i * 4 + 1] ?? 0.5) * h;
        const r = age * Math.min(w, h) * 0.42;
        const alpha = clamp(Math.exp(-age * p2 * 0.65) * p1 * strength, 0, 0.8);
        ctx2d.strokeStyle = `rgba(255, 252, 245, ${alpha.toFixed(3)})`;
        ctx2d.lineWidth = Math.max(1.5, dpr * 2.2);
        ctx2d.beginPath();
        ctx2d.arc(cx, cy, Math.max(4, r), 0, Math.PI * 2);
        ctx2d.stroke();
      }
      ctx2d.restore();
    } else if (activeShaderId === 'liquid-metal') {
      const grad = ctx2d.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#14161c');
      grad.addColorStop(0.35, '#c8ced8');
      grad.addColorStop(0.55, '#ffffff');
      grad.addColorStop(0.8, '#262934');
      grad.addColorStop(1, '#4a181e');
      ctx2d.fillStyle = grad;
      ctx2d.fillRect(0, 0, w, h);
    } else if (activeShaderId === 'neuro-noise') {
      ctx2d.fillStyle = '#07060d';
      ctx2d.fillRect(0, 0, w, h);
      const glow = ctx2d.createRadialGradient(
        curMouseX * w,
        curMouseY * h,
        w * 0.02,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.65,
      );
      glow.addColorStop(0, '#ffb36b');
      glow.addColorStop(0.38, '#e12631');
      glow.addColorStop(1, '#07060d');
      ctx2d.fillStyle = glow;
      ctx2d.fillRect(0, 0, w, h);
    } else {
      ctx2d.fillStyle = '#0a0807';
      ctx2d.fillRect(0, 0, w, h);
      const rake = (curMouseX - 0.5) * 2.0 * 0.6108652;
      ctx2d.save();
      ctx2d.translate(w * 0.5, -h * 0.12);
      ctx2d.rotate(rake);
      const beam = ctx2d.createLinearGradient(0, 0, 0, h * 1.15);
      beam.addColorStop(0, 'rgba(255, 209, 143, 0.72)');
      beam.addColorStop(0.55, 'rgba(255, 209, 143, 0.18)');
      beam.addColorStop(1, 'rgba(10, 8, 7, 0)');
      ctx2d.fillStyle = beam;
      ctx2d.fillRect(-w * 0.28, 0, w * 0.56, h * 1.25);
      ctx2d.restore();
    }
  }

  function drawGpuFrame(t: number): void {
    const prog = ensureProgram(activeShaderId);
    if (backend !== 'webgl2' || !gl || !vao || !posterTex || !prog) {
      render2dFallback(t);
      return;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(prog.program);
    gl.bindVertexArray(vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, posterTex);
    if (prog.uPoster) gl.uniform1i(prog.uPoster, 0);

    if (prog.uRes) gl.uniform2f(prog.uRes, canvas.width, canvas.height);
    if (prog.uTime) gl.uniform1f(prog.uTime, t);
    if (prog.uDpr) gl.uniform1f(prog.uDpr, dpr);
    if (prog.uDark) gl.uniform1f(prog.uDark, darkMode ? 1.0 : 0.0);
    if (prog.uMouse) gl.uniform2f(prog.uMouse, curMouseX, curMouseY);
    if (prog.uSlabX) gl.uniform1f(prog.uSlabX, curSlabX);
    if (prog.uParams) gl.uniform3f(prog.uParams, activeParams[0], activeParams[1], activeParams[2]);
    if (prog.uTrail) gl.uniform4fv(prog.uTrail, trailData);
    if (prog.uRipples) gl.uniform4fv(prog.uRipples, rippleData);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  function renderStaticFrame(): void {
    if (destroyed) return;
    curMouseX = targetMouseX;
    curMouseY = targetMouseY;
    curSlabX = targetSlabX;
    if (activeShaderId === 'ripple') {
      // Ensure at least one visible wave ring exists at the static frame time
      let hasVisible = false;
      for (let i = 0; i < RIPPLE_SLOTS; i++) {
        const str = rippleData[i * 4 + 3] ?? 0;
        const age = STATIC_REDUCED_TIME - (rippleData[i * 4 + 2] ?? -20);
        if (str > 0.001 && age >= 0.05 && age <= 4.5) {
          hasVisible = true;
          break;
        }
      }
      if (!hasVisible) seedInitialRipples(STATIC_REDUCED_TIME);
    }
    drawGpuFrame(reducedMotion ? STATIC_REDUCED_TIME : shaderTime);
    dirty = false;
  }

  function stopLoop(): void {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function stepSimulation(now: number): boolean {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameMs) / 1000));
    lastFrameMs = now;
    shaderTime += dt;

    // Smooth pointer tracking
    const kPtr = ease(14.0, dt);
    curMouseX = mix(curMouseX, targetMouseX, kPtr);
    curMouseY = mix(curMouseY, targetMouseY, kPtr);
    curSlabX = mix(curSlabX, targetSlabX, kPtr);

    // Decay 10-slot pointer velocity fluid wake (Bleed BENCH_MAIN k = exp(-dt * 2.6))
    const wakeDecay = Math.exp(-dt * 2.6);
    for (let i = 0; i < TRAIL_SLOTS; i++) {
      const idx = i * 4;
      trailData[idx + 2] = (trailData[idx + 2] ?? 0) * wakeDecay;
      trailData[idx + 3] = (trailData[idx + 3] ?? 0) * wakeDecay;
    }

    // Auto-drop gentle circular ripples every 1.7s while Ripple shader is active & visible
    if (
      activeShaderId === 'ripple' &&
      inView &&
      !document.hidden &&
      shaderTime - lastAutoRippleTime >= RIPPLE_AUTO_INTERVAL_S
    ) {
      lastAutoRippleTime = shaderTime;
      const rx = 0.24 + ((Math.sin(shaderTime * 1.73) * 0.5 + 0.5) * 0.52);
      const ry = 0.24 + ((Math.cos(shaderTime * 1.31) * 0.5 + 0.5) * 0.52);
      spawnRipple(rx, ry, shaderTime, 0.92);
    }

    drawGpuFrame(shaderTime);
    dirty = false;

    // Chromatic Glass ultra-low idle GPU settle: halt rAF once pointer & params settle > 400ms
    if (activeShaderId === 'chromatic-glass') {
      const settled = Math.abs(curSlabX - targetSlabX) < 0.00025;
      const idleElapsed = now - lastActivityMs > IDLE_SETTLE_MS;
      if (settled && idleElapsed) {
        curSlabX = targetSlabX;
        curMouseX = targetMouseX;
        curMouseY = targetMouseY;
        drawGpuFrame(shaderTime);
        return false;
      }
    }

    return true;
  }

  function tick(now: number): void {
    rafId = 0;
    if (destroyed || reducedMotion || !inView || document.hidden) return;
    const keepGoing = stepSimulation(now);
    if (keepGoing && inView && !document.hidden && !reducedMotion && !destroyed) {
      rafId = window.requestAnimationFrame(tick);
    }
  }

  function wake(): void {
    if (destroyed) return;
    dirty = true;
    lastActivityMs = performance.now();

    if (reducedMotion) {
      stopLoop();
      renderStaticFrame();
      return;
    }

    if (!inView || document.hidden) {
      stopLoop();
      return;
    }

    if (!rafId) {
      lastFrameMs = performance.now();
      rafId = window.requestAnimationFrame(tick);
    }
  }

  function computeInitialInView(): boolean {
    const rect = container.getBoundingClientRect();
    const vh = window.innerHeight || document.documentElement.clientHeight || 900;
    const vw = window.innerWidth || document.documentElement.clientWidth || 1440;
    if (rect.width === 0 && rect.height === 0) return true;
    return rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;
  }

  function resize(): void {
    if (destroyed) return;
    const rect = canvas.getBoundingClientRect();
    const rawW = rect.width || canvas.clientWidth || container.clientWidth || 640;
    const rawH = rect.height || canvas.clientHeight || container.clientHeight || 360;
    if (rawW < 2 || rawH < 2) return;

    const budgetDpr = Math.sqrt(MAX_PIXEL_BUDGET / Math.max(1, rawW * rawH));
    const nextDpr = Math.min(window.devicePixelRatio || 1, MAX_DPR, budgetDpr);
    const nextW = Math.max(1, Math.round(rawW * nextDpr));
    const nextH = Math.max(1, Math.round(rawH * nextDpr));

    const sizeChanged =
      nextW !== canvas.width ||
      nextH !== canvas.height ||
      Math.abs(rawW - cssW) > 0.5 ||
      Math.abs(rawH - cssH) > 0.5;

    cssW = rawW;
    cssH = rawH;
    dpr = nextDpr;

    if (sizeChanged || posterCanvas.width !== nextW || posterCanvas.height !== nextH) {
      canvas.width = nextW;
      canvas.height = nextH;
      drawArchivalPoster(posterCanvas, nextW, nextH);
      uploadPosterTexture();
    }

    // Always paint 1 immediate frame on resize so canvas is never blank,
    // then schedule rAF only if visible & motion is enabled
    renderStaticFrame();
    if (!reducedMotion && inView && !document.hidden) {
      wake();
    }
  }

  // Pointer interaction listeners (passive so page scroll is never blocked)
  function pointerUv(ev: PointerEvent): [number, number] | null {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    const nx = clamp((ev.clientX - rect.left) / rect.width, 0, 1);
    const ny = clamp((ev.clientY - rect.top) / rect.height, 0, 1);
    return [nx, ny];
  }

  const onPointerMove = (ev: PointerEvent): void => {
    if (destroyed) return;
    const uv = pointerUv(ev);
    if (!uv) return;
    const [nx, ny] = uv;

    targetMouseX = nx;
    targetMouseY = ny;
    targetSlabX = clamp(nx, 0.2, 0.8);

    if (hasPrevPointer) {
      const dx = clamp(nx - prevPointerX, -0.08, 0.08);
      const dy = clamp(ny - prevPointerY, -0.08, 0.08);
      const slot = trailCursor % TRAIL_SLOTS;
      trailCursor = (trailCursor + 1) % TRAIL_SLOTS;
      trailData[slot * 4] = nx;
      trailData[slot * 4 + 1] = ny;
      trailData[slot * 4 + 2] = dx;
      trailData[slot * 4 + 3] = dy;

      if (activeShaderId === 'ripple' && !reducedMotion) {
        const now = performance.now();
        const dist = Math.hypot(nx - prevPointerX, ny - prevPointerY);
        if (dist > 0.065 && now - lastTrailRippleMs >= 95) {
          lastTrailRippleMs = now;
          spawnRipple(nx, ny, shaderTime, 0.68);
        }
      }
    }

    prevPointerX = nx;
    prevPointerY = ny;
    hasPrevPointer = true;
    wake();
  };

  const onPointerDown = (ev: PointerEvent): void => {
    if (destroyed) return;
    const uv = pointerUv(ev);
    if (!uv) return;
    const [nx, ny] = uv;

    targetMouseX = nx;
    targetMouseY = ny;
    targetSlabX = clamp(nx, 0.2, 0.8);
    prevPointerX = nx;
    prevPointerY = ny;
    hasPrevPointer = true;

    if (activeShaderId === 'ripple') {
      const birth = reducedMotion ? STATIC_REDUCED_TIME - 0.35 : shaderTime;
      spawnRipple(nx, ny, birth, 1.15);
    }
    wake();
  };

  const onVisibilityChange = (): void => {
    if (destroyed) return;
    if (document.hidden) {
      stopLoop();
    } else if (inView && !reducedMotion) {
      if (activeShaderId !== 'chromatic-glass' || dirty) {
        wake();
      }
    }
  };

  const onReducedMotionChange = (ev: MediaQueryListEvent): void => {
    if (destroyed) return;
    reducedMotion = ev.matches;
    if (reducedMotion) {
      stopLoop();
      renderStaticFrame();
    } else if (inView && !document.hidden) {
      wake();
    }
  };

  container.addEventListener('pointermove', onPointerMove, { passive: true });
  container.addEventListener('pointerdown', onPointerDown, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);
  if (backend === 'webgl2') {
    canvas.addEventListener('webglcontextlost', onContextLost);
    contextLostAttached = true;
  }
  reducedMotionQuery?.addEventListener('change', onReducedMotionChange);

  resizeObserver =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  resizeObserver?.observe(container);
  if (canvas !== container) {
    resizeObserver?.observe(canvas);
  }

  inView = computeInitialInView();

  const intersectionObserver =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (entries) => {
            const latest = entries[entries.length - 1];
            const nextInView = latest ? latest.isIntersecting : true;
            inView = nextInView;
            if (!inView) {
              stopLoop();
            } else if (!reducedMotion && !document.hidden) {
              if (activeShaderId !== 'chromatic-glass' || dirty) {
                wake();
              }
            }
          },
          { rootMargin: '0px', threshold: 0 },
        )
      : null;
  intersectionObserver?.observe(container);

  // Initial sizing & frame-1 paint (never blank; respects 0 rAF/s if offscreen or reduced-motion)
  resize();

  return {
    setShader(id: ShaderId): void {
      if (destroyed || id === activeShaderId) return;
      activeShaderId = id;
      activeSpec = findShaderSpec(id);
      activeParams = [
        activeSpec.params[0].value,
        activeSpec.params[1].value,
        activeSpec.params[2].value,
      ];
      if (id === 'ripple') {
        seedInitialRipples(reducedMotion ? STATIC_REDUCED_TIME : shaderTime);
      }
      if (backend === 'webgl2') {
        ensureProgram(id);
      }
      renderStaticFrame();
      if (!reducedMotion && inView && !document.hidden) {
        wake();
      }
    },

    setParam(index: 0 | 1 | 2, value: number): void {
      if (destroyed || !Number.isFinite(value)) return;
      const spec = activeSpec.params[index];
      activeParams[index] = clamp(value, spec.min, spec.max);
      if (reducedMotion || !inView || document.hidden) {
        renderStaticFrame();
      } else {
        wake();
      }
    },

    refreshTheme(): void {
      if (destroyed) return;
      darkMode = Boolean(isDark());
      renderStaticFrame();
      if (!reducedMotion && inView && !document.hidden && activeShaderId !== 'chromatic-glass') {
        wake();
      }
    },

    getState(): { shaderId: ShaderId; backend: 'webgl2' | '2d' } {
      return { shaderId: activeShaderId, backend };
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      stopLoop();
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (contextLostAttached) {
        canvas.removeEventListener('webglcontextlost', onContextLost);
        contextLostAttached = false;
      }
      reducedMotionQuery?.removeEventListener('change', onReducedMotionChange);
      if (gl && !gl.isContextLost()) {
        for (const entry of programs.values()) {
          gl.deleteProgram(entry.program);
        }
        programs.clear();
        if (sharedVert) gl.deleteShader(sharedVert);
        if (posterTex) gl.deleteTexture(posterTex);
        if (vao) gl.deleteVertexArray(vao);
      }
    },
  };
}
