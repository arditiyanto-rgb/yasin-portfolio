// =============================================================================
// Interactive Bleed 280x200 SVG Tone Curve + Live 70-Bin Luminance Histogram
// Modeled directly on bleed.build Photo Darkroom (.bl-curve):
// - 4x4 1px calibration grid (var(--line)) + diagonal identity guide
// - Smooth filled luminance histogram polygon (fill="var(--ink)" fill-opacity="0.13")
// - 1.5px Fritsch-Carlson monotone cubic Hermite curve stroke (var(--ink))
// - 2 crisp square control knots (shadows p1, highlights p2) with pointer capture
//   drag + accessible keyboard arrow nudging + double-click reset to cinema S-curve
// =============================================================================

export interface CurveEditorOptions {
  container: HTMLElement;
  p1?: [number, number];
  p2?: [number, number];
  onChange: (p1: [number, number], p2: [number, number]) => void;
}

export interface CurveEditorHandle {
  setHistogram: (bins: Float32Array) => void;
  setPoints: (p1: [number, number], p2: [number, number]) => void;
  destroy: () => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const W = 280;
const H = 200;
const HIST_MAX_H = 186;
const CURVE_SAMPLES = 84;
const KNOT_SIZE = 8;
const HIT_SIZE = 28;
const MIN_GAP_X = 0.12;
const P1_MIN_X = 0.08;
const P2_MAX_X = 0.92;
const RESET_DURATION_MS = 220;

const DEFAULT_P1: readonly [number, number] = [0.26, 0.18];
const DEFAULT_P2: readonly [number, number] = [0.72, 0.84];

function clamp(v: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, v));
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function sanitizePair(
  rawP1: readonly [number, number],
  rawP2: readonly [number, number],
): [[number, number], [number, number]] {
  let x1 = clamp(rawP1[0], P1_MIN_X, P2_MAX_X - MIN_GAP_X);
  let x2 = clamp(rawP2[0], P1_MIN_X + MIN_GAP_X, P2_MAX_X);
  if (x2 - x1 < MIN_GAP_X) {
    const mid = clamp((x1 + x2) * 0.5, P1_MIN_X + MIN_GAP_X * 0.5, P2_MAX_X - MIN_GAP_X * 0.5);
    x1 = mid - MIN_GAP_X * 0.5;
    x2 = mid + MIN_GAP_X * 0.5;
  }
  return [
    [x1, clamp(rawP1[1], 0, 1)],
    [x2, clamp(rawP2[1], 0, 1)],
  ];
}

/**
 * Fritsch-Carlson monotone cubic Hermite spline matching bleed-darkroom.ts LUT 1:1.
 */
function buildCurvePath(
  p1: readonly [number, number],
  p2: readonly [number, number],
): string {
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

  let d = '';
  for (let k = 0; k <= CURVE_SAMPLES; k++) {
    const x = k / CURVE_SAMPLES;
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

    const y = clamp(
      (2 * t3 - 3 * t2 + 1) * y0 +
        (t3 - 2 * t2 + t) * hi * m0 +
        (-2 * t3 + 3 * t2) * y1 +
        (t3 - t2) * hi * m1,
      0,
      1,
    );

    const sx = (x * W).toFixed(2);
    const sy = ((1 - y) * H).toFixed(2);
    d += k === 0 ? `M${sx} ${sy}` : ` L${sx} ${sy}`;
  }
  return d;
}

/**
 * Converts a normalized Float32Array (70 bins) into a smooth closed SVG silhouette path.
 */
function buildHistogramPath(bins: Float32Array): string {
  const n = bins.length;
  if (n < 2) return '';

  const pts: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * W;
    const v = clamp(bins[i] ?? 0, 0, 1);
    const y = H - v * HIST_MAX_H;
    pts.push([x, y]);
  }

  const first = pts[0] ?? [0, H];
  let d = `M0 ${H} L${first[0].toFixed(2)} ${first[1].toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const curr = pts[i] ?? [0, H];
    const next = pts[i + 1] ?? [W, H];
    const mx = (curr[0] + next[0]) * 0.5;
    const my = (curr[1] + next[1]) * 0.5;
    d += ` Q${curr[0].toFixed(2)} ${curr[1].toFixed(2)} ${mx.toFixed(2)} ${my.toFixed(2)}`;
  }
  const last = pts[n - 1] ?? [W, H];
  d += ` L${last[0].toFixed(2)} ${last[1].toFixed(2)} L${W} ${H} Z`;
  return d;
}

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, v);
  }
  return node;
}

export function mountCurveEditor(opts: CurveEditorOptions): CurveEditorHandle {
  const { container, onChange } = opts;

  let [p1, p2] = sanitizePair(opts.p1 ?? DEFAULT_P1, opts.p2 ?? DEFAULT_P2);
  let activeDrag: 0 | 1 | null = null;
  let activePointerId: number | null = null;
  let resetRafId = 0;
  let destroyed = false;

  const motionQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

  // Root SVG
  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`,
    role: 'group',
    'aria-label': 'Interactive tone curve editor with luminance histogram',
    class: 'bd-curve-svg',
  });
  svg.style.display = 'block';
  svg.style.width = '100%';
  svg.style.height = 'auto';
  svg.style.overflow = 'visible';
  svg.style.touchAction = 'none';
  svg.style.userSelect = 'none';
  svg.style.cursor = 'crosshair';

  // Self-contained SVG interaction styles (works in dark & light with zero external CSS edits)
  const style = el('style', {});
  style.textContent = `
    .bd-curve-knot { cursor: grab; outline: none; }
    .bd-curve-knot:active { cursor: grabbing; }
    .bd-curve-knot .bd-knot-box {
      fill: var(--bg, #0c0c0d);
      stroke: var(--ink, #f3efe6);
      stroke-width: 1.5;
      transition: stroke 140ms ease-out, fill 140ms ease-out;
    }
    .bd-curve-knot:hover .bd-knot-box,
    .bd-curve-knot[data-dragging="true"] .bd-knot-box {
      stroke: var(--accent, #e12631);
    }
    .bd-curve-knot:focus-visible .bd-knot-box {
      stroke: var(--focus, #fb7b78);
      stroke-width: 2;
    }
  `;
  svg.appendChild(style);

  // 4x4 subtle calibration grid (1px var(--line))
  const gridGroup = el('g', { 'aria-hidden': 'true' });
  for (let i = 1; i < 4; i++) {
    const gx = (W / 4) * i;
    const gy = (H / 4) * i;
    gridGroup.appendChild(
      el('line', {
        x1: String(gx),
        y1: '0',
        x2: String(gx),
        y2: String(H),
        stroke: 'var(--line, rgb(243 239 230 / 0.16))',
        'stroke-width': '1',
      }),
    );
    gridGroup.appendChild(
      el('line', {
        x1: '0',
        y1: String(gy),
        x2: String(W),
        y2: String(gy),
        stroke: 'var(--line, rgb(243 239 230 / 0.16))',
        'stroke-width': '1',
      }),
    );
  }
  // Subtle baseline rule matching Bleed darkroom drafting aesthetic
  gridGroup.appendChild(
    el('line', {
      x1: '0',
      y1: String(H),
      x2: String(W),
      y2: String(H),
      stroke: 'var(--line, rgb(243 239 230 / 0.16))',
      'stroke-width': '1',
    }),
  );
  // Diagonal identity guide
  gridGroup.appendChild(
    el('line', {
      x1: '0',
      y1: String(H),
      x2: String(W),
      y2: '0',
      stroke: 'var(--line, rgb(243 239 230 / 0.16))',
      'stroke-width': '1',
      'stroke-dasharray': '3 4',
      'stroke-opacity': '0.75',
    }),
  );
  svg.appendChild(gridGroup);

  // Smooth filled luminance histogram polygon
  const histPath = el('path', {
    d: '',
    fill: 'var(--ink, #f3efe6)',
    'fill-opacity': '0.13',
    'pointer-events': 'none',
    'aria-hidden': 'true',
  });
  svg.appendChild(histPath);

  // Monotone cubic Hermite curve stroke (1.5px var(--ink))
  const curvePath = el('path', {
    d: '',
    fill: 'none',
    stroke: 'var(--ink, #f3efe6)',
    'stroke-width': '1.5',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'pointer-events': 'none',
  });
  svg.appendChild(curvePath);

  // Helper to construct accessible square control knot
  function createKnot(label: string): {
    group: SVGGElement;
    hit: SVGRectElement;
    box: SVGRectElement;
  } {
    const group = el('g', {
      class: 'bd-curve-knot',
      role: 'slider',
      tabindex: '0',
      'aria-label': label,
      'aria-valuemin': '0',
      'aria-valuemax': '100',
      'aria-valuenow': '50',
    });
    const hit = el('rect', {
      width: String(HIT_SIZE),
      height: String(HIT_SIZE),
      fill: 'transparent',
    });
    const box = el('rect', {
      class: 'bd-knot-box',
      width: String(KNOT_SIZE),
      height: String(KNOT_SIZE),
    });
    group.appendChild(hit);
    group.appendChild(box);
    return { group, hit, box };
  }

  const knot1 = createKnot('Shadows tone curve point');
  const knot2 = createKnot('Highlights tone curve point');
  svg.appendChild(knot1.group);
  svg.appendChild(knot2.group);

  function cancelResetAnim(): void {
    if (resetRafId !== 0) {
      cancelAnimationFrame(resetRafId);
      resetRafId = 0;
    }
  }

  function updateKnotDom(
    knot: { group: SVGGElement; hit: SVGRectElement; box: SVGRectElement },
    pt: readonly [number, number],
  ): void {
    const cx = pt[0] * W;
    const cy = (1 - pt[1]) * H;
    knot.hit.setAttribute('x', (cx - HIT_SIZE * 0.5).toFixed(2));
    knot.hit.setAttribute('y', (cy - HIT_SIZE * 0.5).toFixed(2));
    knot.box.setAttribute('x', (cx - KNOT_SIZE * 0.5).toFixed(2));
    knot.box.setAttribute('y', (cy - KNOT_SIZE * 0.5).toFixed(2));
    const inPct = Math.round(pt[0] * 100);
    const outPct = Math.round(pt[1] * 100);
    knot.group.setAttribute('aria-valuenow', String(outPct));
    knot.group.setAttribute('aria-valuetext', `Input ${inPct}%, Output ${outPct}%`);
  }

  function renderCurve(): void {
    curvePath.setAttribute('d', buildCurvePath(p1, p2));
    updateKnotDom(knot1, p1);
    updateKnotDom(knot2, p2);
  }

  function emitChange(): void {
    onChange([round3(p1[0]), round3(p1[1])], [round3(p2[0]), round3(p2[1])]);
  }

  function clientToNorm(clientX: number, clientY: number): [number, number] {
    const rect = svg.getBoundingClientRect();
    const nx = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.5;
    const ny = rect.height > 0 ? 1 - (clientY - rect.top) / rect.height : 0.5;
    return [clamp(nx, 0, 1), clamp(ny, 0, 1)];
  }

  function moveKnot(index: 0 | 1, nx: number, ny: number): void {
    if (index === 0) {
      p1 = [clamp(nx, P1_MIN_X, p2[0] - MIN_GAP_X), clamp(ny, 0, 1)];
    } else {
      p2 = [clamp(nx, p1[0] + MIN_GAP_X, P2_MAX_X), clamp(ny, 0, 1)];
    }
    renderCurve();
    emitChange();
  }

  function resetToDefaultCurve(): void {
    cancelResetAnim();
    const targetP1: [number, number] = [DEFAULT_P1[0], DEFAULT_P1[1]];
    const targetP2: [number, number] = [DEFAULT_P2[0], DEFAULT_P2[1]];

    if (motionQuery?.matches) {
      p1 = targetP1;
      p2 = targetP2;
      renderCurve();
      emitChange();
      return;
    }

    const startP1: [number, number] = [p1[0], p1[1]];
    const startP2: [number, number] = [p2[0], p2[1]];
    const startTime = performance.now();

    const step = (now: number): void => {
      resetRafId = 0;
      if (destroyed) return;
      const rawT = clamp((now - startTime) / RESET_DURATION_MS, 0, 1);
      // Cubic ease-out
      const t = 1 - Math.pow(1 - rawT, 3);
      p1 = [
        startP1[0] + (targetP1[0] - startP1[0]) * t,
        startP1[1] + (targetP1[1] - startP1[1]) * t,
      ];
      p2 = [
        startP2[0] + (targetP2[0] - startP2[0]) * t,
        startP2[1] + (targetP2[1] - startP2[1]) * t,
      ];
      renderCurve();
      emitChange();
      if (rawT < 1) {
        resetRafId = requestAnimationFrame(step);
      }
    };
    resetRafId = requestAnimationFrame(step);
  }

  // Pointer drag interaction (supports grabbing knots directly or nearest knot on canvas)
  const onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    cancelResetAnim();

    const target = e.target as Node | null;
    const [nx, ny] = clientToNorm(e.clientX, e.clientY);

    let chosen: 0 | 1;
    if (target && knot1.group.contains(target)) {
      chosen = 0;
    } else if (target && knot2.group.contains(target)) {
      chosen = 1;
    } else {
      const d1 = Math.hypot(nx - p1[0], ny - p1[1]);
      const d2 = Math.hypot(nx - p2[0], ny - p2[1]);
      chosen = d1 <= d2 ? 0 : 1;
    }

    activeDrag = chosen;
    activePointerId = e.pointerId;
    const activeKnot = chosen === 0 ? knot1.group : knot2.group;
    activeKnot.setAttribute('data-dragging', 'true');
    activeKnot.focus({ preventScroll: true });

    try {
      svg.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic PointerEvents without active pointer id
    }

    moveKnot(chosen, nx, ny);
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (activeDrag === null) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    const [nx, ny] = clientToNorm(e.clientX, e.clientY);
    moveKnot(activeDrag, nx, ny);
  };

  const endDrag = (e: PointerEvent): void => {
    if (activeDrag === null) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    const activeKnot = activeDrag === 0 ? knot1.group : knot2.group;
    activeKnot.removeAttribute('data-dragging');
    try {
      if (svg.hasPointerCapture(e.pointerId)) {
        svg.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release failure on synthetic events
    }
    activeDrag = null;
    activePointerId = null;
  };

  const onDblClick = (e: MouseEvent): void => {
    e.preventDefault();
    resetToDefaultCurve();
  };

  const makeKeyHandler = (index: 0 | 1) => (e: KeyboardEvent): void => {
    const step = e.shiftKey ? 0.06 : 0.02;
    const cur = index === 0 ? p1 : p2;

    switch (e.key) {
      case 'ArrowUp':
        cancelResetAnim();
        moveKnot(index, cur[0], cur[1] + step);
        e.preventDefault();
        break;
      case 'ArrowDown':
        cancelResetAnim();
        moveKnot(index, cur[0], cur[1] - step);
        e.preventDefault();
        break;
      case 'ArrowRight':
        cancelResetAnim();
        moveKnot(index, cur[0] + step, cur[1]);
        e.preventDefault();
        break;
      case 'ArrowLeft':
        cancelResetAnim();
        moveKnot(index, cur[0] - step, cur[1]);
        e.preventDefault();
        break;
      case 'Home':
        cancelResetAnim();
        moveKnot(index, cur[0], 0);
        e.preventDefault();
        break;
      case 'End':
        cancelResetAnim();
        moveKnot(index, cur[0], 1);
        e.preventDefault();
        break;
      case '0':
      case 'Backspace':
        resetToDefaultCurve();
        e.preventDefault();
        break;
      default:
        break;
    }
  };

  const onKey1 = makeKeyHandler(0);
  const onKey2 = makeKeyHandler(1);

  svg.addEventListener('pointerdown', onPointerDown);
  svg.addEventListener('pointermove', onPointerMove);
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);
  svg.addEventListener('dblclick', onDblClick);
  knot1.group.addEventListener('keydown', onKey1);
  knot2.group.addEventListener('keydown', onKey2);

  renderCurve();
  container.appendChild(svg);

  return {
    setHistogram(bins: Float32Array): void {
      if (destroyed) return;
      histPath.setAttribute('d', buildHistogramPath(bins));
    },

    setPoints(nextP1: [number, number], nextP2: [number, number]): void {
      if (destroyed) return;
      cancelResetAnim();
      const [s1, s2] = sanitizePair(nextP1, nextP2);
      p1 = s1;
      p2 = s2;
      renderCurve();
    },

    destroy(): void {
      destroyed = true;
      cancelResetAnim();
      svg.removeEventListener('pointerdown', onPointerDown);
      svg.removeEventListener('pointermove', onPointerMove);
      svg.removeEventListener('pointerup', endDrag);
      svg.removeEventListener('pointercancel', endDrag);
      svg.removeEventListener('dblclick', onDblClick);
      knot1.group.removeEventListener('keydown', onKey1);
      knot2.group.removeEventListener('keydown', onKey2);
      svg.remove();
    },
  };
}
