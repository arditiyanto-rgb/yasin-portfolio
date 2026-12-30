import type { HeroShaderController, ShaderPreset, ThemeMode } from '../data/types.ts';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return [0.88, 0.15, 0.19];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform vec2 uPointer;
uniform float uIsLight;
uniform vec3 uTint;
uniform float uDispersion;
uniform float uHalation;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

void main() {
  vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
  vec2 uv = (vUv - 0.5) * aspect;
  vec2 center = (uPointer - 0.5) * aspect * 0.35;

  vec2 d = uv - center;
  float r = length(d);
  float radius = 0.34;

  // Base obsidian darkroom or warm archival drafting stock
  vec3 bgDark = vec3(0.067, 0.067, 0.071);
  vec3 bgLight = vec3(0.925, 0.918, 0.894);
  vec3 base = mix(bgDark, bgLight, uIsLight);

  // Subtle calibration grid lines
  vec2 gridUv = abs(fract(uv * 8.0) - 0.5);
  float gridLine = smoothstep(0.492, 0.5, max(gridUv.x, gridUv.y));
  vec3 gridColor = mix(vec3(1.0), vec3(0.08), uIsLight);
  base = mix(base, gridColor, gridLine * 0.06);

  // Refractive optical glass lens field with chromatic RGB dispersion
  float inside = smoothstep(radius + 0.015, radius - 0.025, r);
  float edgeBand = smoothstep(radius + 0.06, radius - 0.01, r) * smoothstep(radius - 0.14, radius, r);
  float angle = atan(d.y, d.x);
  float caustic = 0.5 + 0.5 * sin(angle * 3.0 + uTime * 0.65 - r * 9.0);

  float rRed = length(d - normalize(d + 1e-4) * uDispersion * 1.4);
  float rBlue = length(d + normalize(d + 1e-4) * uDispersion * 1.4);
  float rimR = exp(-pow((rRed - radius) * 26.0, 2.0));
  float rimG = exp(-pow((r - radius) * 28.0, 2.0));
  float rimB = exp(-pow((rBlue - radius) * 26.0, 2.0));

  vec3 spectralRim = vec3(rimR, rimG * 0.45, rimB * 0.6) * (0.65 + 0.35 * caustic);
  vec3 tintCore = uTint * (0.28 + 0.32 * caustic) * inside;
  vec3 halo = uTint * exp(-max(r - radius * 0.65, 0.0) * 5.2) * uHalation;

  // Directional Fresnel sheen
  vec2 lightDir = normalize(vec2(-0.55, 0.65));
  float spec = pow(max(dot(normalize(d + 1e-4), lightDir), 0.0), 4.0) * edgeBand;

  vec3 col = base + halo * mix(0.85, 0.45, uIsLight);
  col = mix(col, col * 0.72 + tintCore, inside * mix(0.9, 0.55, uIsLight));
  col += spectralRim * mix(0.9, 0.65, uIsLight);
  col += vec3(1.0, 0.96, 0.94) * spec * mix(0.65, 0.4, uIsLight);

  // Fine film grain
  float n = (hash(gl_FragCoord.xy + fract(uTime) * 37.0) - 0.5) * 0.025;
  col = clamp(col + n, 0.0, 1.0);

  fragColor = vec4(col, 1.0);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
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

function createProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const vert = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vert || !frag) {
    if (vert) gl.deleteShader(vert);
    if (frag) gl.deleteShader(frag);
    return null;
  }
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

/**
 * Wave 1 baseline WebGL2 hero shader engine (with graceful 2D fallback).
 * Wave 2 shader specialist owns this file to upgrade refraction, glass drop, and typography sampling.
 */
export function createHeroShader(
  canvas: HTMLCanvasElement,
  initialPreset: ShaderPreset,
  initialTheme: ThemeMode,
  initialReducedMotion: boolean,
): HeroShaderController {
  let theme: ThemeMode = initialTheme;
  let preset: ShaderPreset = initialPreset;
  let reducedMotion = initialReducedMotion;
  let rafId = 0;
  let destroyed = false;
  let startTime = performance.now();

  const targetPointer = { x: 0.62, y: 0.48 };
  const pointer = { x: 0.62, y: 0.48 };

  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: true,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });

  const program = gl ? createProgram(gl) : null;
  const ctx2d = !gl || !program ? canvas.getContext('2d') : null;
  const backend: 'webgl2' | 'webgl' | '2d' = gl && program ? 'webgl2' : '2d';

  const vao = gl && program ? gl.createVertexArray() : null;
  const uniforms =
    gl && program
      ? {
          resolution: gl.getUniformLocation(program, 'uResolution'),
          time: gl.getUniformLocation(program, 'uTime'),
          pointer: gl.getUniformLocation(program, 'uPointer'),
          isLight: gl.getUniformLocation(program, 'uIsLight'),
          tint: gl.getUniformLocation(program, 'uTint'),
          dispersion: gl.getUniformLocation(program, 'uDispersion'),
          halation: gl.getUniformLocation(program, 'uHalation'),
        }
      : null;

  function resize(): void {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round((rect.width || canvas.clientWidth || 640) * dpr));
    const height = Math.max(1, Math.round((rect.height || canvas.clientHeight || 360) * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    if (gl && program) {
      gl.viewport(0, 0, width, height);
    }
    renderFrame(performance.now());
  }

  function render2d(elapsedSec: number): void {
    if (!ctx2d) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx2d.fillStyle = theme === 'light' ? '#eceae4' : '#111112';
    ctx2d.fillRect(0, 0, w, h);

    const cx = w * (0.35 + pointer.x * 0.3);
    const cy = h * (0.35 + pointer.y * 0.3);
    const rad = Math.min(w, h) * 0.38;

    const grad = ctx2d.createRadialGradient(cx, cy, rad * 0.08, cx, cy, rad);
    grad.addColorStop(0, preset.tintHex);
    grad.addColorStop(0.55, theme === 'light' ? 'rgba(211, 27, 41, 0.22)' : 'rgba(225, 38, 49, 0.35)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx2d.fillStyle = grad;
    ctx2d.fillRect(0, 0, w, h);

    ctx2d.strokeStyle = theme === 'light' ? 'rgba(20, 20, 21, 0.16)' : 'rgba(243, 241, 236, 0.18)';
    ctx2d.lineWidth = Math.max(1, w * 0.0015);
    ctx2d.beginPath();
    ctx2d.arc(cx, cy, rad * (0.72 + Math.sin(elapsedSec * 0.8) * 0.02), 0, Math.PI * 2);
    ctx2d.stroke();
  }

  function renderFrame(now: number): void {
    if (destroyed) return;
    const elapsedSec = reducedMotion ? 0 : (now - startTime) * 0.001;
    pointer.x += (targetPointer.x - pointer.x) * (reducedMotion ? 1 : 0.08);
    pointer.y += (targetPointer.y - pointer.y) * (reducedMotion ? 1 : 0.08);

    if (gl && program && uniforms && vao) {
      const [tr, tg, tb] = hexToRgb(preset.tintHex);
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform2f(uniforms.resolution, canvas.width, canvas.height);
      gl.uniform1f(uniforms.time, elapsedSec);
      gl.uniform2f(uniforms.pointer, pointer.x, 1.0 - pointer.y);
      gl.uniform1f(uniforms.isLight, theme === 'light' ? 1.0 : 0.0);
      gl.uniform3f(uniforms.tint, tr, tg, tb);
      gl.uniform1f(uniforms.dispersion, preset.dispersion);
      gl.uniform1f(uniforms.halation, preset.halation);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    } else {
      render2d(elapsedSec);
    }
  }

  function tick(now: number): void {
    if (destroyed) return;
    renderFrame(now);
    if (!reducedMotion && !document.hidden) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      rafId = 0;
    }
  }

  function startLoop(): void {
    if (destroyed) return;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (reducedMotion || document.hidden) {
      renderFrame(performance.now());
      return;
    }
    rafId = window.requestAnimationFrame(tick);
  }

  const onPointerMove = (event: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    targetPointer.x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    targetPointer.y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    if (reducedMotion) {
      renderFrame(performance.now());
    }
  };

  const onVisibilityChange = (): void => {
    if (document.hidden && rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    } else if (!document.hidden) {
      startTime = performance.now();
      startLoop();
    }
  };

  const resizeObserver =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  resizeObserver?.observe(canvas);

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);

  resize();
  startLoop();

  return {
    backend,
    setTheme(nextTheme: ThemeMode): void {
      theme = nextTheme;
      renderFrame(performance.now());
    },
    setPreset(nextPreset: ShaderPreset): void {
      preset = nextPreset;
      renderFrame(performance.now());
    },
    setReducedMotion(nextReduced: boolean): void {
      reducedMotion = nextReduced;
      startLoop();
    },
    resize,
    destroy(): void {
      destroyed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (gl) {
        if (vao) gl.deleteVertexArray(vao);
        if (program) gl.deleteProgram(program);
      }
    },
  };
}
