import type {
  OpticalBenchController,
  OpticalBenchPreset,
  ThemeMode,
} from '../data/types.ts';

// =============================================================================
// Bleed-Inspired Live WebGL2 Optical Shader Bench
// 4 Real-Time Shaders over an Architectural Swiss Editorial Plate ("YA" + 2.39:1):
//   0: chromatic-glass     — Bleed exact 14-sample fluted cylindrical glass slab
//   1: anamorphic-halation — 35mm horizontal anamorphic streak + crimson-amber bloom
//   2: liquid-aperture     — Sculpted metallic cinema iris CSG blades + chrome env
//   3: celluloid-grain     — 4-plate rotated CMYK halftone + 35mm ISO film grain
// =============================================================================

type PresetId = OpticalBenchPreset['id'];

interface BenchParams {
  paramA: number;
  paramB: number;
  paramC: number;
}

const PRESET_INDEX: Record<PresetId, number> = {
  'chromatic-glass': 0,
  'anamorphic-halation': 1,
  'liquid-aperture': 2,
  'celluloid-grain': 3,
};

function clamp(v: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, v));
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function ease(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

/**
 * Renders the theme-adaptive Swiss architectural editorial plate ("YA" monumental letterforms,
 * Blood Red optical sun disc + crimson registration bars + 2.39:1 cinema frame grid).
 */
function paintEditorialPlate(cssW: number, cssH: number, dpr: number, theme: ThemeMode): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const w = Math.max(1, Math.round(cssW * dpr));
  const h = Math.max(1, Math.round(cssH * dpr));
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const isLight = theme === 'light';
  const bg = isLight ? '#efeae0' : '#121214';
  const frameBg = isLight ? '#f7f4ec' : '#17171a';
  const ink = isLight ? '#121213' : '#f3efe6';
  const dim = isLight ? 'rgba(18, 18, 19, 0.34)' : 'rgba(243, 239, 230, 0.34)';
  const faint = isLight ? 'rgba(18, 18, 19, 0.12)' : 'rgba(243, 239, 230, 0.12)';
  const red = isLight ? '#d31b29' : '#e12631';

  // Archival paper / darkroom ground
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle 2.39:1 inner optical matte frame
  const padX = Math.round(w * 0.055);
  const frameW = w - padX * 2;
  const targetFrameH = Math.min(h * 0.84, frameW / 2.25);
  const padY = Math.round((h - targetFrameH) * 0.5);
  const frameH = h - padY * 2;

  ctx.fillStyle = frameBg;
  ctx.fillRect(padX, padY, frameW, frameH);

  // Subtle optical drafting grid (thirds + center cross)
  ctx.strokeStyle = faint;
  ctx.lineWidth = Math.max(1, dpr * 0.8);
  for (let i = 1; i <= 5; i++) {
    const gx = Math.round(padX + (frameW * i) / 6) + 0.5;
    ctx.beginPath();
    ctx.moveTo(gx, padY);
    ctx.lineTo(gx, padY + frameH);
    ctx.stroke();
  }
  for (let j = 1; j <= 3; j++) {
    const gy = Math.round(padY + (frameH * j) / 4) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padX, gy);
    ctx.lineTo(padX + frameW, gy);
    ctx.stroke();
  }

  // Iconic crimson optical sun disc behind right half of "YA" (creates vivid chromatic dispersion!)
  const discR = Math.min(frameW, frameH) * 0.42;
  const discX = w * 0.58;
  const discY = h * 0.5;
  ctx.fillStyle = red;
  ctx.beginPath();
  ctx.arc(discX, discY, discR, 0, Math.PI * 2);
  ctx.fill();

  // Warm cream / ivory highlight accent arc inside the disc for anamorphic halation pickup
  ctx.fillStyle = isLight ? '#fffdf8' : '#f8f2e6';
  ctx.beginPath();
  ctx.arc(discX + discR * 0.42, discY - discR * 0.34, discR * 0.14, 0, Math.PI * 2);
  ctx.fill();

  // Crimson registration bars (top-left & bottom-right optical balance)
  const barH = Math.max(4 * dpr, frameH * 0.022);
  ctx.fillStyle = red;
  ctx.fillRect(padX + frameW * 0.03, padY + frameH * 0.08, frameW * 0.16, barH);
  ctx.fillRect(padX + frameW * 0.81, padY + frameH * 0.9 - barH, frameW * 0.16, barH);

  // Secondary vertical optical slit bar (sharp vertical contrast edge for chromatic glass flutes!)
  ctx.fillStyle = ink;
  ctx.fillRect(padX + frameW * 0.03, padY + frameH * 0.15, Math.max(2 * dpr, frameW * 0.006), frameH * 0.7);
  ctx.fillStyle = red;
  ctx.fillRect(padX + frameW * 0.964, padY + frameH * 0.15, Math.max(2 * dpr, frameW * 0.006), frameH * 0.7);

  // Monumental bold Swiss "YA" wordmark
  const fontStack =
    '"Inter Variable", "Inter Fallback", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  const fontSize = Math.round(Math.min(frameH * 0.96, frameW * 0.44));
  ctx.font = `700 ${fontSize}px ${fontStack}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = ink;
  const word = 'YA';
  const tracking = -fontSize * 0.062;
  const wY = ctx.measureText('Y').width;
  const wA = ctx.measureText('A').width;
  const totalW = wY + wA + tracking;
  const m = ctx.measureText('Y');
  const capH = m.actualBoundingBoxAscent || fontSize * 0.73;
  const startX = w * 0.49 - totalW * 0.5;
  const baseY = h * 0.5 + capH * 0.5 - fontSize * 0.01;
  ctx.fillText(word[0] ?? 'Y', startX, baseY);
  ctx.fillText(word[1] ?? 'A', startX + wY + tracking, baseY);

  // Crisp optical frame border + 2.39:1 registration hairlines
  ctx.strokeStyle = dim;
  ctx.lineWidth = Math.max(1, dpr);
  ctx.strokeRect(padX + 0.5, padY + 0.5, frameW - 1, frameH - 1);

  // Corner ticks + micro cinema bench index captions
  const monoSize = Math.max(10 * dpr, Math.round(frameH * 0.032));
  ctx.font = `500 ${monoSize}px "JetBrains Mono", ui-monospace, Consolas, monospace`;
  ctx.fillStyle = dim;
  ctx.textBaseline = 'top';
  ctx.fillText('2.39:1  ANAMORPHIC  OPTICAL  PLATE', padX + frameW * 0.03, padY + frameH * 0.91);
  ctx.textAlign = 'right';
  ctx.fillText('T1.4  /  50MM  /  REC.709', padX + frameW * 0.97, padY + frameH * 0.06);
  ctx.textAlign = 'left';

  // Precision gray calibration ticks on lower left
  const swW = Math.max(8 * dpr, frameW * 0.018);
  const swH = Math.max(4 * dpr, frameH * 0.016);
  const swatches = isLight
    ? ['#121213', '#444448', '#808084', '#bdbab2', '#d31b29']
    : ['#f3efe6', '#a8a59e', '#64625e', '#323236', '#e12631'];
  for (let i = 0; i < swatches.length; i++) {
    ctx.fillStyle = swatches[i] ?? '#808080';
    ctx.fillRect(padX + frameW * 0.03 + i * (swW + 3 * dpr), padY + frameH * 0.855, swW, swH);
  }

  return c;
}

// =============================================================================
// GLSL ES 3.00 Optical Bench Uber-Shader (4 Distinct Physical Modes)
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
precision highp int;
precision highp sampler2D;

out vec4 outColor;

uniform sampler2D uPlate;
uniform vec2 uRes;
uniform float uDpr;
uniform float uTime;
uniform vec2 uPointer;
uniform float uIsLight;
uniform int uMode;
uniform vec3 uParams;

const float PI = 3.14159265;
const float TAU = 6.2831853;

vec2 rot2(vec2 p, float a) {
  float c = cos(a), s = sin(a);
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

float dither(vec2 p) {
  return (fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}

vec3 sampleArt(vec2 uv) {
  return texture(uPlate, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
}

// ---------------------------------------------------------------------------
// MODE 0: CHROMATIC GLASS (Bleed exact 14-sample fluted cylindrical glass slab)
// ---------------------------------------------------------------------------
vec3 shadeChromaticGlass(vec2 uv, vec2 px) {
  float flutes = clamp(uParams.x, 4.0, 64.0);
  float disp = uParams.y > 0.45 ? uParams.y * 0.16 : clamp(uParams.y, 0.0, 0.28);
  float frostAmt = uParams.z > 0.45 ? uParams.z * 0.12 : clamp(uParams.z, 0.0, 0.24);

  float slabCenter = clamp(uPointer.x, 0.22, 0.78);
  float x = uv.x - slabCenter;
  float edge = 0.245 - abs(x);

  if (edge < 0.0) {
    float shadow = exp(edge * 26.0) * 0.42 * step(0.0, x) + exp(edge * 90.0) * 0.25;
    return sampleArt(uv) * (1.0 - shadow * mix(0.95, 0.55, uIsLight));
  }

  float rib = fract(x * flutes) * 2.0 - 1.0;
  float lens = sin(rib * 1.5707963);
  float bevel = 1.0 - smoothstep(0.0, 0.0075, edge);
  float shift = lens / max(flutes * 0.35, 1.0) * 0.65 - bevel * sign(x) * 0.03;

  vec2 cell = floor(px);
  vec2 frost = (hash22(cell) - 0.5) * frostAmt * 0.095;
  float jitter = hash21(cell + vec2(7.0, 3.0));

  vec3 sum = vec3(0.0);
  vec3 weight = vec3(0.0);
  for (int i = 0; i < 14; i++) {
    float l = (float(i) + jitter) / 7.0 - 1.0;
    vec3 w = max(vec3(1.0) - abs(vec3(l + 0.6, l, l - 0.6)) * 1.5, vec3(0.0));
    vec2 sUv = uv + vec2(shift + disp * lens * l * 0.65, 0.0) + frost;
    sum += sampleArt(sUv) * w;
    weight += w;
  }

  float ridge = pow(clamp(1.0 - abs(rib + 0.35), 0.0, 1.0), 10.0) * mix(0.28, 0.22, uIsLight);
  float groove = smoothstep(0.8, 1.0, abs(rib)) * mix(0.32, 0.22, uIsLight);
  vec3 glassCol = (sum / max(weight, vec3(0.001))) * (1.0 - groove) + vec3(ridge + bevel * 0.34);
  return glassCol;
}

// ---------------------------------------------------------------------------
// MODE 1: ANAMORPHIC HALATION (35mm horizontal lens streak + crimson bloom)
// ---------------------------------------------------------------------------
vec3 shadeAnamorphicHalation(vec2 uv) {
  float bloomAmt = clamp(uParams.x > 2.0 ? uParams.x / 100.0 : uParams.x, 0.0, 1.8);
  float streakAmt = clamp(uParams.y > 2.0 ? uParams.y / 100.0 : uParams.y, 0.0, 1.8);
  float thresh = clamp(uParams.z > 2.0 ? uParams.z / 100.0 : uParams.z, 0.12, 0.94);

  vec3 base = sampleArt(uv);

  // 15-tap wide horizontal 2x anamorphic flare gather
  vec3 streak = vec3(0.0);
  float sWeight = 0.0;
  for (int i = -7; i <= 7; i++) {
    float fi = float(i);
    float w = exp(-abs(fi) * 0.34);
    vec2 off = vec2(fi * 0.0155, 0.0);
    vec3 s = sampleArt(uv + off);
    float energy = max(dot(s, vec3(0.28, 0.56, 0.16)), s.r * 0.88);
    float hi = smoothstep(thresh, min(thresh + 0.34, 1.0), energy);
    // Subtle spectral edge tint along horizontal streak tails
    vec3 coat = mix(vec3(1.0, 0.42, 0.24), vec3(0.95, 0.22, 0.24), abs(fi) / 7.0);
    streak += s * hi * coat * w;
    sWeight += w;
  }
  streak /= max(sWeight, 0.001);

  // 12-tap radial crimson-amber 35mm optical halation bloom
  vec3 halo = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    float ang = float(i) * (TAU / 12.0);
    float rad = (i % 2 == 0) ? 0.014 : 0.032;
    vec2 off = vec2(cos(ang) * rad, sin(ang) * rad * (uRes.x / max(uRes.y, 1.0)));
    vec3 s = sampleArt(uv + off);
    float energy = max(dot(s, vec3(0.26, 0.58, 0.16)), s.r * 0.92);
    float hi = smoothstep(thresh * 0.92, min(thresh + 0.28, 1.0), energy);
    halo += s * hi;
  }
  halo /= 12.0;

  // Pointer-responsive anamorphic flare filament across optical axis
  float dy = abs(uv.y - uPointer.y);
  float dx = abs(uv.x - uPointer.x);
  float flareLine = exp(-dy * 52.0) * exp(-dx * 2.4) * (0.28 + 0.72 * streakAmt);
  vec3 flareCol = vec3(1.0, 0.34, 0.22) * flareLine * mix(0.65, 0.35, uIsLight);

  vec3 glow = halo * vec3(1.0, 0.30, 0.14) * bloomAmt * 1.45
            + streak * streakAmt * 1.55
            + flareCol;

  // Darkroom additive bloom vs light-paper crisp tonal blend
  vec3 darkOut = base + glow;
  vec3 lightOut = 1.0 - (1.0 - base) * (1.0 - clamp(glow * 0.65, 0.0, 0.85)) + glow * 0.22;
  vec3 col = mix(darkOut, lightOut, uIsLight);

  // Subtle cinema lens vignette
  vec2 vp = uv - 0.5;
  col *= 1.0 - dot(vp, vp) * mix(0.32, 0.12, uIsLight);
  return col;
}

// ---------------------------------------------------------------------------
// MODE 2: LIQUID APERTURE (Sculpted metallic cinema iris CSG + liquid chrome)
// ---------------------------------------------------------------------------
float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

// Signed distance to N-blade polygonal cinema iris diaphragm (negative = solid metal blade)
float irisBladeSDF(vec2 p, float blades, float apertureR, float warpAmt) {
  float r = length(p);
  float ang = atan(p.y, p.x);
  float sector = TAU / blades;

  // Slight organic iris breathing + pointer-tracked swirl
  float rotAng = ang + uTime * 0.14 + (uPointer.x - 0.5) * 0.65;
  float localA = mod(rotAng + sector * 0.5, sector) - sector * 0.5;

  // Straight/slightly curved blade chord forming polygonal aperture opening
  float polyDist = r * cos(localA) - apertureR * cos(sector * 0.5);
  // Subtle blade overlap seam grooves
  float seamLine = abs(r * sin(localA) - apertureR * 0.36);
  float bladeGroove = smoothstep(0.018, 0.0, seamLine) * 0.012;

  // Outer lens barrel ring boundary
  float outerRing = 0.44 - r;
  float solidIris = -smin(polyDist, outerRing, 0.032) + bladeGroove;

  // Optional liquid organic surface distortion along blade perimeter
  if (warpAmt > 0.001) {
    float n = gnoise(p * 4.2 + vec2(uTime * 0.22, -uTime * 0.18));
    solidIris += n * warpAmt * 0.032;
  }
  return solidIris;
}

vec3 shadeLiquidAperture(vec2 uv) {
  float blades = clamp(floor(uParams.x + 0.5), 5.0, 12.0);
  float reflAmt = clamp(uParams.y > 2.0 ? uParams.y / 100.0 : uParams.y, 0.0, 1.6);
  float warpAmt = clamp(uParams.z > 2.0 ? uParams.z / 100.0 : uParams.z, 0.0, 1.2);

  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 center = mix(vec2(0.5), uPointer, 0.26);
  vec2 p = (uv - center) * vec2(aspect, 1.0);

  // Aperture opening breathes smoothly with pointer vertical position
  float apertureR = clamp(0.185 + (0.5 - uPointer.y) * 0.08 + sin(uTime * 0.6) * 0.012, 0.11, 0.28);
  float d = irisBladeSDF(p, blades, apertureR, warpAmt);

  // Refracted optical plate visible through the open center + outside barrel
  float insideAperture = smoothstep(apertureR + 0.04, apertureR - 0.04, length(p));
  vec2 lensUv = uv - (uv - center) * insideAperture * 0.08;
  vec3 plateCol = sampleArt(lensUv);

  // Soft directional drop shadow cast by the metallic iris onto the plate
  float shD = irisBladeSDF(p - vec2(0.014, -0.022), blades, apertureR, warpAmt);
  float shadow = 1.0 - smoothstep(-0.015, 0.065, shD);
  vec3 under = plateCol * (1.0 - shadow * mix(0.62, 0.34, uIsLight));

  float pxSize = 1.4 / max(uRes.y, 1.0);
  float cover = 1.0 - smoothstep(-pxSize, pxSize, d);
  if (cover <= 0.001) {
    return under;
  }

  // 12-tap circular gradient ring for liquid-metal normal (Bleed METAL technique)
  vec2 grad = vec2(0.0);
  float eps = 0.014;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * (TAU / 12.0);
    vec2 o = vec2(cos(a), sin(a));
    grad += o * irisBladeSDF(p + o * eps, blades, apertureR, warpAmt);
  }
  grad /= (6.0 * eps);

  float depth = clamp(-d / 0.075, 0.0, 1.0);
  float slope = (1.0 - depth) / sqrt(max(1.0 - (1.0 - depth) * (1.0 - depth), 0.04));

  float w1 = gnoise(p * 4.5 + vec2(uTime * 0.16, -uTime * 0.12));
  float w2 = gnoise(p * 4.5 + vec2(4.2 - uTime * 0.14, 1.7 + uTime * 0.15));
  vec3 n = normalize(vec3(grad * slope * 0.85 + vec2(w1, w2) * (0.14 + 0.42 * warpAmt), 1.0));
  vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);

  // Chromatic brushed titanium & liquid chrome studio environment reflection
  float tiltX = (uPointer.x - 0.5) * 1.4;
  float tiltY = (uPointer.y - 0.5) * 1.4;
  float env = r.y * 2.15 + r.x * 0.95 + w1 * (0.35 + 0.65 * warpAmt) + tiltX * 0.55;
  vec3 specBands = 0.5 + 0.5 * sin((vec3(env) + vec3(0.038, 0.0, -0.038) * (2.4 - 1.3 * depth)) * 3.6 + vec3(tiltY * 0.6));
  vec3 chrome = mix(vec3(0.055, 0.055, 0.064), vec3(0.74, 0.74, 0.77), smoothstep(vec3(0.06), vec3(0.60), specBands));
  chrome = mix(chrome, vec3(1.0, 0.99, 0.97), smoothstep(vec3(0.62), vec3(0.98), specBands) * (0.45 + 0.55 * reflAmt));

  // Signature Blood Red right-edge reflection rim (Bleed liquid metal signature)
  float redRim = clamp(r.x * 0.92 - r.y * 0.48 - 0.16, 0.0, 1.0) * (0.55 + 0.45 * reflAmt);
  chrome = mix(chrome, chrome * vec3(1.0, 0.16, 0.19) + vec3(0.14, 0.01, 0.01), redRim * 0.92);

  // Blend metallic reflectivity intensity cleanly against matte anodized barrel
  vec3 matteMetal = mix(vec3(0.11, 0.11, 0.12), vec3(0.24, 0.24, 0.26), depth * 0.65 + 0.35 * clamp(n.y, 0.0, 1.0));
  vec3 metalCol = mix(matteMetal, chrome, clamp(0.28 + reflAmt * 0.75, 0.0, 1.0));

  return mix(under, metalCol, cover);
}

// ---------------------------------------------------------------------------
// MODE 3: CELLULOID GRAIN (4-plate rotated CMYK halftone + 35mm ISO grain)
// ---------------------------------------------------------------------------
float halftoneDot(vec2 xy, float cell, float angle, float cover) {
  vec2 p = rot2(xy, angle);
  float r = cell * sqrt(clamp(cover, 0.0, 1.0) * 1.12) * 0.62;
  return 1.0 - smoothstep(r - 0.7, r + 0.7, length(p - (floor(p / cell) + 0.5) * cell));
}

vec2 halftoneCenter(vec2 xy, float cell, float angle) {
  return rot2((floor(rot2(xy, angle) / cell) + 0.5) * cell, -angle);
}

vec3 shadeCelluloidGrain(vec2 uv, vec2 px) {
  // Normalize ISO grain (accepts 0..1 OR ISO 100..3200)
  float isoNorm = uParams.x > 4.0 ? clamp((uParams.x - 100.0) / 3100.0, 0.05, 1.0) : clamp(uParams.x, 0.0, 1.5);
  float screenAmt = clamp(uParams.y > 2.0 ? uParams.y / 100.0 : uParams.y, 0.0, 1.0);
  float contrast = clamp(uParams.z < 0.3 ? 0.8 + uParams.z * 3.0 : uParams.z, 0.55, 2.4);

  // Subtle film gate chromatic misregistration near frame edges
  vec2 edgeShift = (uv - 0.5) * 0.004 * (0.3 + 0.7 * isoNorm);
  vec3 src = vec3(
    sampleArt(uv + edgeShift).r,
    sampleArt(uv).g,
    sampleArt(uv - edgeShift).b
  );

  // High-contrast celluloid S-curve grade
  vec3 graded = clamp((src - 0.5) * contrast + 0.5, 0.0, 1.0);
  graded = graded * graded * (3.0 - 2.0 * graded);
  graded = mix(src, graded, 0.78);

  // Authentic 4-plate rotated CMYK halftone screen (Bleed DARKROOM exact angles)
  if (screenAmt > 0.01) {
    float cell = max(3.6, uDpr * (5.2 + (1.0 - screenAmt) * 2.2));
    vec2 uvC = clamp(halftoneCenter(px, cell, 0.2618) / uRes, vec2(0.001), vec2(0.999));
    vec2 uvM = clamp(halftoneCenter(px, cell, 1.3090) / uRes, vec2(0.001), vec2(0.999));
    vec2 uvY = clamp(halftoneCenter(px, cell, 0.0) / uRes, vec2(0.001), vec2(0.999));
    vec2 uvK = clamp(halftoneCenter(px, cell, 0.7854) / uRes, vec2(0.001), vec2(0.999));

    vec3 cCol = clamp((sampleArt(uvC) - 0.5) * contrast + 0.5, 0.0, 1.0);
    vec3 mCol = clamp((sampleArt(uvM) - 0.5) * contrast + 0.5, 0.0, 1.0);
    vec3 yCol = clamp((sampleArt(uvY) - 0.5) * contrast + 0.5, 0.0, 1.0);
    vec3 kCol = clamp((sampleArt(uvK) - 0.5) * contrast + 0.5, 0.0, 1.0);

    float black = pow(1.0 - max(kCol.r, max(kCol.g, kCol.b)), 1.45);
    vec3 paper = mix(vec3(0.955, 0.932, 0.878), vec3(0.97, 0.95, 0.90), uIsLight);
    vec3 ink = paper;
    ink *= mix(vec3(1.0), vec3(0.0, 0.63, 0.86), halftoneDot(px, cell, 0.2618, (1.0 - cCol.r) - black * 0.6));
    ink *= mix(vec3(1.0), vec3(0.89, 0.05, 0.42), halftoneDot(px, cell, 1.3090, (1.0 - mCol.g) - black * 0.6));
    ink *= mix(vec3(1.0), vec3(1.0, 0.87, 0.06), halftoneDot(px, cell, 0.0, (1.0 - yCol.b) - black * 0.6));
    ink *= mix(vec3(1.0), vec3(0.10, 0.09, 0.10), halftoneDot(px, cell, 0.7854, black));

    // Pointer loupe proximity clarifies tonal grain subtly
    float nearCursor = smoothstep(0.32, 0.0, length((uv - uPointer) * vec2(uRes.x / max(uRes.y, 1.0), 1.0)));
    graded = mix(graded, ink, screenAmt * (0.92 - 0.22 * nearCursor));
  }

  // 35mm triangular-PDF luminance-peaked ISO film grain (24fps cinema cadence)
  vec2 gCell = floor(px / max(1.0, uDpr * 0.85));
  float frameSeed = floor(uTime * 18.0);
  float luma = dot(graded, vec3(0.2126, 0.7152, 0.0722));
  float speck = hash21(gCell + vec2(frameSeed * 0.37, 0.0)) + hash21(gCell + vec2(31.0, 17.0 + frameSeed * 0.19)) - 1.0;
  graded += vec3(speck * isoNorm * 0.20 * (0.24 + 0.76 * 4.0 * luma * (1.0 - luma)));

  return graded;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 uv = px / uRes;
  vec3 col;

  if (uMode == 0) {
    col = shadeChromaticGlass(uv, px);
  } else if (uMode == 1) {
    col = shadeAnamorphicHalation(uv);
  } else if (uMode == 2) {
    col = shadeLiquidAperture(uv);
  } else {
    col = shadeCelluloidGrain(uv, px);
  }

  outColor = vec4(clamp(col + dither(px), 0.0, 1.0), 1.0);
}
`;

// =============================================================================
// WebGL2 Helpers
// =============================================================================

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

function uploadCanvasTex(
  gl: WebGL2RenderingContext,
  existing: WebGLTexture | null,
  src: HTMLCanvasElement,
): WebGLTexture | null {
  const tex = existing ?? gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

// =============================================================================
// Optical Bench Controller
// =============================================================================

export function createOpticalBench(
  canvas: HTMLCanvasElement,
  initialPresetId: PresetId,
  initialParams: BenchParams,
  initialTheme: ThemeMode,
  initialReducedMotion: boolean,
): OpticalBenchController {
  let presetId: PresetId = initialPresetId;
  let params: BenchParams = { ...initialParams };
  let theme: ThemeMode = initialTheme;
  let reducedMotion = initialReducedMotion;
  let destroyed = false;
  let inView = true;
  let rafId = 0;

  let cssW = 640;
  let cssH = 340;
  let dpr = 1;
  let elapsed = 1.6;
  let lastTs = performance.now();

  let pointerInside = false;
  const pointer = { x: 0.56, y: 0.5, tx: 0.56, ty: 0.5 };

  let plateCanvas: HTMLCanvasElement = paintEditorialPlate(cssW, cssH, dpr, theme);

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
  let plateTex: WebGLTexture | null = gl && program ? uploadCanvasTex(gl, null, plateCanvas) : null;
  let gpuActive = Boolean(gl && program && vao && plateTex);
  let ctx2d: CanvasRenderingContext2D | null = !gpuActive ? canvas.getContext('2d') : null;
  const backend: 'webgl2' | 'webgl' | '2d' = gpuActive ? 'webgl2' : '2d';

  const uLoc =
    gl && program
      ? {
          plate: gl.getUniformLocation(program, 'uPlate'),
          res: gl.getUniformLocation(program, 'uRes'),
          dpr: gl.getUniformLocation(program, 'uDpr'),
          time: gl.getUniformLocation(program, 'uTime'),
          pointer: gl.getUniformLocation(program, 'uPointer'),
          isLight: gl.getUniformLocation(program, 'uIsLight'),
          mode: gl.getUniformLocation(program, 'uMode'),
          params: gl.getUniformLocation(program, 'uParams'),
        }
      : null;

  function rebuildPlate(): void {
    plateCanvas = paintEditorialPlate(cssW, cssH, dpr, theme);
    if (gpuActive && gl) {
      plateTex = uploadCanvasTex(gl, plateTex, plateCanvas);
    }
  }

  function render2dFallback(): void {
    if (!ctx2d) return;
    ctx2d.clearRect(0, 0, canvas.width, canvas.height);
    ctx2d.drawImage(plateCanvas, 0, 0, canvas.width, canvas.height);

    // Subtle preset optical cue overlay on 2D fallback
    const w = canvas.width;
    const h = canvas.height;
    if (presetId === 'chromatic-glass') {
      const cx = w * clamp(pointer.x, 0.22, 0.78);
      const sw = w * 0.48;
      ctx2d.save();
      ctx2d.fillStyle = theme === 'light' ? 'rgba(255,255,255,0.16)' : 'rgba(243,239,230,0.08)';
      ctx2d.fillRect(cx - sw * 0.5, 0, sw, h);
      const flutes = Math.max(8, Math.min(48, Math.round(params.paramA)));
      ctx2d.strokeStyle = theme === 'light' ? 'rgba(18,18,19,0.14)' : 'rgba(243,239,230,0.16)';
      ctx2d.lineWidth = Math.max(1, dpr);
      for (let i = 0; i <= flutes; i++) {
        const x = cx - sw * 0.5 + (sw * i) / flutes;
        ctx2d.beginPath();
        ctx2d.moveTo(x, 0);
        ctx2d.lineTo(x, h);
        ctx2d.stroke();
      }
      ctx2d.restore();
    } else if (presetId === 'liquid-aperture') {
      ctx2d.save();
      ctx2d.strokeStyle = '#e12631';
      ctx2d.lineWidth = Math.max(2, dpr * 2);
      ctx2d.beginPath();
      ctx2d.arc(w * 0.5, h * 0.5, Math.min(w, h) * 0.26, 0, Math.PI * 2);
      ctx2d.stroke();
      ctx2d.restore();
    }
  }

  function renderFrame(now: number): void {
    if (destroyed) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;

    if (!reducedMotion) {
      elapsed += dt;
      if (!pointerInside) {
        pointer.tx = 0.5 + Math.sin(elapsed * 0.45) * 0.2;
        pointer.ty = 0.5 + Math.cos(elapsed * 0.34) * 0.08;
      }
      pointer.x = mix(pointer.x, pointer.tx, ease(7.5, dt));
      pointer.y = mix(pointer.y, pointer.ty, ease(7.5, dt));
    } else {
      pointer.x = 0.56;
      pointer.y = 0.5;
    }

    if (!gpuActive || !gl || !program || !vao || !uLoc || !plateTex) {
      render2dFallback();
      return;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(program);
    gl.bindVertexArray(vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, plateTex);
    gl.uniform1i(uLoc.plate, 0);

    gl.uniform2f(uLoc.res, canvas.width, canvas.height);
    gl.uniform1f(uLoc.dpr, dpr);
    gl.uniform1f(uLoc.time, reducedMotion ? 1.6 : elapsed);
    gl.uniform2f(uLoc.pointer, pointer.x, 1.0 - pointer.y);
    gl.uniform1f(uLoc.isLight, theme === 'light' ? 1.0 : 0.0);
    gl.uniform1i(uLoc.mode, PRESET_INDEX[presetId] ?? 0);
    gl.uniform3f(uLoc.params, params.paramA, params.paramB, params.paramC);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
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
      if (reducedMotion && inView && !document.hidden) {
        renderFrame(performance.now());
      }
      return;
    }
    if (!rafId) {
      lastTs = performance.now();
      rafId = window.requestAnimationFrame(tick);
    }
  }

  function resize(): void {
    if (destroyed) return;
    const rect = canvas.getBoundingClientRect();
    const rawW = rect.width || canvas.clientWidth || 640;
    const rawH = rect.height || canvas.clientHeight || 340;
    if (rawW < 4 || rawH < 4) return;

    const nextDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = Math.max(1, Math.round(rawW * nextDpr));
    const height = Math.max(1, Math.round(rawH * nextDpr));
    const changed = width !== canvas.width || height !== canvas.height;

    cssW = rawW;
    cssH = rawH;
    dpr = nextDpr;
    if (changed) {
      canvas.width = width;
      canvas.height = height;
    }
    if (changed || !plateTex) {
      rebuildPlate();
    }
    renderFrame(performance.now());
  }

  const onPointerMove = (e: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerInside = true;
    pointer.tx = clamp((e.clientX - rect.left) / rect.width, 0.04, 0.96);
    pointer.ty = clamp((e.clientY - rect.top) / rect.height, 0.06, 0.94);
    if (reducedMotion) {
      pointer.x = pointer.tx;
      pointer.y = pointer.ty;
      renderFrame(performance.now());
    }
  };

  const onPointerLeave = (): void => {
    pointerInside = false;
  };

  const onVisibilityChange = (): void => {
    syncLoop();
  };

  const onContextLost = (e: Event): void => {
    e.preventDefault();
    gpuActive = false;
    ctx2d = canvas.getContext('2d');
    render2dFallback();
  };

  canvas.addEventListener('pointermove', onPointerMove, { passive: true });
  canvas.addEventListener('pointerleave', onPointerLeave, { passive: true });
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
          { rootMargin: '160px 0px' },
        )
      : null;
  intersectionObserver?.observe(canvas);

  resize();
  syncLoop();

  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
    void document.fonts.ready
      .then(() => {
        if (destroyed) return;
        rebuildPlate();
        renderFrame(performance.now());
      })
      .catch(() => {
        // Ignore font load errors offline
      });
  }

  return {
    backend,
    setPreset(nextPresetId: PresetId): void {
      presetId = nextPresetId;
      renderFrame(performance.now());
      syncLoop();
    },
    setParams(nextParams: BenchParams): void {
      params = { ...nextParams };
      renderFrame(performance.now());
    },
    setTheme(nextTheme: ThemeMode): void {
      if (theme === nextTheme) return;
      theme = nextTheme;
      rebuildPlate();
      renderFrame(performance.now());
    },
    setReducedMotion(nextReduced: boolean): void {
      reducedMotion = nextReduced;
      syncLoop();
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
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (gl) {
        if (plateTex) gl.deleteTexture(plateTex);
        if (vao) gl.deleteVertexArray(vao);
        if (program) gl.deleteProgram(program);
      }
    },
  };
}
