import type { BrandWorld, GradeLabController, ThemeMode } from '../data/types.ts';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return [0.55, 0.58, 0.65];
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
uniform float uSplit;
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform float uContrast;
uniform float uExposure;
uniform float uSaturation;
uniform float uIsLight;

void main() {
  vec2 uv = vUv;
  vec2 p = uv - 0.5;
  p.x *= uResolution.x / max(uResolution.y, 1.0);

  // Synthetic studio sweep + sculptural cylinder highlight (neutral Log base)
  float radial = exp(-dot(p * vec2(1.15, 1.4), p * vec2(1.15, 1.4)) * 2.4);
  float rim = exp(-pow((length(p - vec2(0.05, 0.0)) - 0.24) * 14.0, 2.0));
  float sweep = smoothstep(-0.6, 0.7, p.x * 0.6 + p.y * 0.8);

  float rawLuma = clamp(0.18 + radial * 0.44 + rim * 0.24 + sweep * 0.08, 0.0, 1.0);
  vec3 rawLog = vec3(rawLuma * 0.96, rawLuma * 0.97, rawLuma);

  // Brand-graded transform
  vec3 graded = mix(uSecondary, uPrimary, clamp(radial * 0.85 + rim * 0.75, 0.0, 1.0));
  graded = mix(graded, vec3(0.96, 0.95, 0.93), rim * 0.62);
  graded = (graded - 0.5) * uContrast + 0.5 + uExposure;
  float luma = dot(graded, vec3(0.2126, 0.7152, 0.0722));
  graded = mix(vec3(luma), graded, uSaturation);
  graded = clamp(graded, 0.0, 1.0);

  // Split wipe: left = Raw Log, right = Brand Grade
  float mask = step(uSplit, uv.x);
  vec3 col = mix(rawLog, graded, mask);

  // Crisp 1px split line
  float px = 1.5 / max(uResolution.x, 1.0);
  float divider = 1.0 - smoothstep(0.0, px * 1.6, abs(uv.x - uSplit));
  col = mix(col, mix(vec3(0.96), vec3(0.12), uIsLight * 0.2), divider);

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
 * Wave 1 baseline WebGL2 Brand Color & Light Grade Lab (with graceful 2D fallback).
 * Wave 2 shader specialist owns this file to deepen photographic LUT / Kelvin / split-diopter simulation.
 */
export function createGradeLab(
  canvas: HTMLCanvasElement,
  initialWorld: BrandWorld,
  initialSplit: number,
  initialTheme: ThemeMode,
  initialReducedMotion: boolean,
): GradeLabController {
  let world = initialWorld;
  let split = Math.min(0.95, Math.max(0.05, initialSplit));
  let theme = initialTheme;
  let _reducedMotion = initialReducedMotion;
  let destroyed = false;

  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: true,
    depth: false,
    stencil: false,
  });

  const program = gl ? createProgram(gl) : null;
  const ctx2d = !gl || !program ? canvas.getContext('2d') : null;
  const backend: 'webgl2' | 'webgl' | '2d' = gl && program ? 'webgl2' : '2d';
  const vao = gl && program ? gl.createVertexArray() : null;

  const uniforms =
    gl && program
      ? {
          resolution: gl.getUniformLocation(program, 'uResolution'),
          split: gl.getUniformLocation(program, 'uSplit'),
          primary: gl.getUniformLocation(program, 'uPrimary'),
          secondary: gl.getUniformLocation(program, 'uSecondary'),
          contrast: gl.getUniformLocation(program, 'uContrast'),
          exposure: gl.getUniformLocation(program, 'uExposure'),
          saturation: gl.getUniformLocation(program, 'uSaturation'),
          isLight: gl.getUniformLocation(program, 'uIsLight'),
        }
      : null;

  function render(): void {
    if (destroyed) return;
    if (gl && program && uniforms && vao) {
      const [pr, pg, pb] = hexToRgb(world.shaderPreset.tintHex);
      const [sr, sg, sb] = hexToRgb(world.shaderPreset.secondaryHex);
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform2f(uniforms.resolution, canvas.width, canvas.height);
      gl.uniform1f(uniforms.split, split);
      gl.uniform3f(uniforms.primary, pr, pg, pb);
      gl.uniform3f(uniforms.secondary, sr, sg, sb);
      gl.uniform1f(uniforms.contrast, world.shaderPreset.contrast);
      gl.uniform1f(uniforms.exposure, world.shaderPreset.exposure);
      gl.uniform1f(uniforms.saturation, world.shaderPreset.saturation);
      gl.uniform1f(uniforms.isLight, theme === 'light' ? 1.0 : 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      return;
    }

    if (ctx2d) {
      const w = canvas.width;
      const h = canvas.height;
      const splitX = Math.round(w * split);

      const rawGrad = ctx2d.createLinearGradient(0, 0, w, h);
      rawGrad.addColorStop(0, '#3a3a3d');
      rawGrad.addColorStop(1, '#68686d');
      ctx2d.fillStyle = rawGrad;
      ctx2d.fillRect(0, 0, splitX, h);

      const gradeGrad = ctx2d.createLinearGradient(splitX, 0, w, h);
      gradeGrad.addColorStop(0, world.shaderPreset.secondaryHex);
      gradeGrad.addColorStop(1, world.shaderPreset.tintHex);
      ctx2d.fillStyle = gradeGrad;
      ctx2d.fillRect(splitX, 0, w - splitX, h);

      ctx2d.fillStyle = '#f3f1ec';
      ctx2d.fillRect(splitX - 1, 0, 2, h);
    }
  }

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
    render();
  }

  const resizeObserver =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  resizeObserver?.observe(canvas);

  resize();

  return {
    backend,
    setBrandWorld(nextWorld: BrandWorld): void {
      world = nextWorld;
      render();
    },
    setSplit(nextRatio: number): void {
      split = Math.min(0.95, Math.max(0.05, nextRatio));
      render();
    },
    setTheme(nextTheme: ThemeMode): void {
      theme = nextTheme;
      render();
    },
    setReducedMotion(nextReduced: boolean): void {
      _reducedMotion = nextReduced;
      void _reducedMotion;
      render();
    },
    resize,
    destroy(): void {
      destroyed = true;
      resizeObserver?.disconnect();
      if (gl) {
        if (vao) gl.deleteVertexArray(vao);
        if (program) gl.deleteProgram(program);
      }
    },
  };
}
