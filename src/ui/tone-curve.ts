import type { ToneCurvePoints } from '../data/types.ts';

export interface ToneCurveWidget {
  setCurve(curve: ToneCurvePoints): void;
  setHistogram(bins: readonly number[]): void;
  destroy(): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const VB_W = 220;
const VB_H = 120;
const PAD_X = 8;
const PAD_Y = 8;
const PLOT_W = VB_W - PAD_X * 2;
const PLOT_H = VB_H - PAD_Y * 2;

const SHADOW_X = 0.25;
const HIGHLIGHT_X = 0.75;
const MIN_GAP = 0.04;
const SHADOW_MIN = 0.02;
const SHADOW_MAX = 0.88;
const HIGHLIGHT_MIN = 0.12;
const HIGHLIGHT_MAX = 0.98;

const DEFAULT_HISTOGRAM: readonly number[] = [
  0.08, 0.12, 0.18, 0.26, 0.34, 0.44, 0.56, 0.68,
  0.76, 0.82, 0.79, 0.71, 0.64, 0.58, 0.55, 0.60,
  0.66, 0.74, 0.78, 0.72, 0.62, 0.52, 0.44, 0.38,
  0.34, 0.31, 0.27, 0.22, 0.17, 0.13, 0.09, 0.06,
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function normalizeCurve(curve: ToneCurvePoints): ToneCurvePoints {
  let shadow = clamp(curve.shadow, SHADOW_MIN, SHADOW_MAX);
  let highlight = clamp(curve.highlight, HIGHLIGHT_MIN, HIGHLIGHT_MAX);
  if (shadow > highlight - MIN_GAP) {
    const mid = clamp(
      (shadow + highlight) * 0.5,
      SHADOW_MIN + MIN_GAP * 0.5,
      HIGHLIGHT_MAX - MIN_GAP * 0.5,
    );
    shadow = clamp(mid - MIN_GAP * 0.5, SHADOW_MIN, SHADOW_MAX);
    highlight = clamp(mid + MIN_GAP * 0.5, HIGHLIGHT_MIN, HIGHLIGHT_MAX);
  }
  return { shadow: round2(shadow), highlight: round2(highlight) };
}

function mapX(nx: number): number {
  return PAD_X + nx * PLOT_W;
}

function mapY(ny: number): number {
  return PAD_Y + (1 - ny) * PLOT_H;
}

/**
 * Fritsch-Carlson monotone cubic Hermite spline path through
 * (0, 0) -> (0.25, shadow) -> (0.75, highlight) -> (1, 1).
 * Tangents are clamped so the spline never overshoots between knots.
 */
function buildMonotoneCurvePath(curve: ToneCurvePoints): string {
  const xs = [0, SHADOW_X, HIGHLIGHT_X, 1] as const;
  const ys = [0, curve.shadow, curve.highlight, 1] as const;

  const h: number[] = [
    xs[1] - xs[0],
    xs[2] - xs[1],
    xs[3] - xs[2],
  ];
  const d: number[] = [
    (ys[1] - ys[0]) / (h[0] ?? 0.25),
    (ys[2] - ys[1]) / (h[1] ?? 0.5),
    (ys[3] - ys[2]) / (h[2] ?? 0.25),
  ];

  const m: number[] = [d[0] ?? 1, 0, 0, d[2] ?? 1];

  for (let i = 1; i <= 2; i += 1) {
    const dPrev = d[i - 1] ?? 0;
    const dCurr = d[i] ?? 0;
    const hPrev = h[i - 1] ?? 0.25;
    const hCurr = h[i] ?? 0.25;
    if (dPrev * dCurr <= 0) {
      m[i] = 0;
    } else {
      const w1 = 2 * hCurr + hPrev;
      const w2 = hCurr + 2 * hPrev;
      m[i] = (w1 + w2) / (w1 / dPrev + w2 / dCurr);
    }
  }

  for (let i = 0; i < 3; i += 1) {
    const di = d[i] ?? 0;
    if (Math.abs(di) < 1e-6) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = (m[i] ?? 0) / di;
      const b = (m[i + 1] ?? 0) / di;
      const sumSq = a * a + b * b;
      if (sumSq > 9) {
        const tau = 3 / Math.sqrt(sumSq);
        m[i] = tau * a * di;
        m[i + 1] = tau * b * di;
      }
    }
  }

  const parts: string[] = [`M ${mapX(xs[0]).toFixed(2)} ${mapY(ys[0]).toFixed(2)}`];
  for (let i = 0; i < 3; i += 1) {
    const x0 = xs[i] ?? 0;
    const y0 = ys[i] ?? 0;
    const x1 = xs[i + 1] ?? 1;
    const y1 = ys[i + 1] ?? 1;
    const hi = h[i] ?? 0.25;
    const m0 = m[i] ?? 1;
    const m1 = m[i + 1] ?? 1;

    const cp1x = x0 + hi / 3;
    const cp1y = clamp(y0 + (m0 * hi) / 3, 0, 1);
    const cp2x = x1 - hi / 3;
    const cp2y = clamp(y1 - (m1 * hi) / 3, 0, 1);

    parts.push(
      `C ${mapX(cp1x).toFixed(2)} ${mapY(cp1y).toFixed(2)}, ${mapX(cp2x).toFixed(2)} ${mapY(cp2y).toFixed(2)}, ${mapX(x1).toFixed(2)} ${mapY(y1).toFixed(2)}`,
    );
  }

  return parts.join(' ');
}

function buildHistogramPath(bins: readonly number[]): string {
  const source = bins.length >= 2 ? bins : DEFAULT_HISTOGRAM;
  let peak = 0;
  for (let i = 0; i < source.length; i += 1) {
    const value = source[i] ?? 0;
    if (value > peak) peak = value;
  }
  const scale = peak > 1e-4 ? 0.86 / peak : 0;
  const count = source.length;
  const baseY = mapY(0);

  const points: string[] = [`M ${mapX(0).toFixed(2)} ${baseY.toFixed(2)}`];
  for (let i = 0; i < count; i += 1) {
    const nx = count > 1 ? i / (count - 1) : 0;
    const raw = source[i] ?? 0;
    const prev = source[Math.max(0, i - 1)] ?? raw;
    const next = source[Math.min(count - 1, i + 1)] ?? raw;
    const smoothed = (prev * 0.25 + raw * 0.5 + next * 0.25) * scale;
    points.push(`L ${mapX(nx).toFixed(2)} ${mapY(clamp(smoothed, 0, 0.92)).toFixed(2)}`);
  }
  points.push(`L ${mapX(1).toFixed(2)} ${baseY.toFixed(2)} Z`);
  return points.join(' ');
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    el.setAttribute(key, val);
  }
  return el;
}

export function createToneCurveWidget(
  container: HTMLElement,
  initialCurve: ToneCurvePoints,
  onChange: (curve: ToneCurvePoints) => void,
): ToneCurveWidget {
  const defaultCurve = normalizeCurve(initialCurve);
  let currentCurve: ToneCurvePoints = { ...defaultCurve };
  let activeHandle: 'shadow' | 'highlight' | null = null;
  let activePointerId: number | null = null;

  container.textContent = '';

  const header = document.createElement('div');
  header.className = 'curve-box__head';

  const title = document.createElement('span');
  title.className = 'fader-label';
  title.textContent = 'Tone Curve';

  const readout = document.createElement('output');
  readout.className = 'fader-val curve-readout';
  readout.setAttribute('aria-live', 'off');

  header.append(title, readout);

  const svg = svgEl('svg', {
    class: 'curve-svg',
    viewBox: `0 0 ${VB_W} ${VB_H}`,
    role: 'group',
    'aria-label': 'Interactive monotone luminance tone curve with histogram',
  });

  // 4x4 hairline grid
  const gridGroup = svgEl('g', {
    class: 'curve-grid',
    stroke: 'var(--line)',
    'stroke-width': '1',
    fill: 'none',
  });

  gridGroup.appendChild(
    svgEl('rect', {
      x: String(PAD_X),
      y: String(PAD_Y),
      width: String(PLOT_W),
      height: String(PLOT_H),
    }),
  );

  for (let step = 1; step <= 3; step += 1) {
    const t = step / 4;
    const gx = mapX(t).toFixed(2);
    const gy = mapY(t).toFixed(2);
    gridGroup.appendChild(
      svgEl('line', {
        x1: gx,
        y1: String(PAD_Y),
        x2: gx,
        y2: String(PAD_Y + PLOT_H),
      }),
    );
    gridGroup.appendChild(
      svgEl('line', {
        x1: String(PAD_X),
        y1: gy,
        x2: String(PAD_X + PLOT_W),
        y2: gy,
      }),
    );
  }

  // Neutral identity reference diagonal
  const diagLine = svgEl('line', {
    class: 'curve-diag',
    x1: String(mapX(0)),
    y1: String(mapY(0)),
    x2: String(mapX(1)),
    y2: String(mapY(1)),
    stroke: 'var(--line-strong)',
    'stroke-width': '1',
    'stroke-dasharray': '2 3',
  });

  // Filled luminance histogram behind spline
  const histPath = svgEl('path', {
    class: 'curve-hist',
    d: buildHistogramPath(DEFAULT_HISTOGRAM),
    fill: 'var(--ink)',
    'fill-opacity': '0.14',
    stroke: 'none',
  });

  // Monotone cubic spline curve
  const curvePath = svgEl('path', {
    class: 'curve-path',
    fill: 'none',
    stroke: 'var(--ink)',
    'stroke-width': '1.6',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  });

  // Fixed black and white endpoint anchors
  const blackDot = svgEl('rect', {
    x: (mapX(0) - 2).toFixed(2),
    y: (mapY(0) - 2).toFixed(2),
    width: '4',
    height: '4',
    fill: 'var(--ink-dim)',
  });
  const whiteDot = svgEl('rect', {
    x: (mapX(1) - 2).toFixed(2),
    y: (mapY(1) - 2).toFixed(2),
    width: '4',
    height: '4',
    fill: 'var(--ink-dim)',
  });

  // Draggable + keyboard-accessible square control handles
  const shadowHandle = svgEl('rect', {
    class: 'curve-handle',
    width: '8',
    height: '8',
    fill: 'var(--bg-elev)',
    stroke: 'var(--ink)',
    'stroke-width': '1.5',
    tabindex: '0',
    role: 'slider',
    'aria-label': 'Shadow tone curve point',
    'aria-valuemin': SHADOW_MIN.toFixed(2),
    'aria-valuemax': SHADOW_MAX.toFixed(2),
    'data-curve-handle': 'shadow',
  });
  shadowHandle.style.cursor = 'ns-resize';

  const highlightHandle = svgEl('rect', {
    class: 'curve-handle',
    width: '8',
    height: '8',
    fill: 'var(--bg-elev)',
    stroke: 'var(--ink)',
    'stroke-width': '1.5',
    tabindex: '0',
    role: 'slider',
    'aria-label': 'Highlight tone curve point',
    'aria-valuemin': HIGHLIGHT_MIN.toFixed(2),
    'aria-valuemax': HIGHLIGHT_MAX.toFixed(2),
    'data-curve-handle': 'highlight',
  });
  highlightHandle.style.cursor = 'ns-resize';

  svg.append(
    gridGroup,
    diagLine,
    histPath,
    curvePath,
    blackDot,
    whiteDot,
    shadowHandle,
    highlightHandle,
  );

  container.append(header, svg);

  function render(): void {
    curvePath.setAttribute('d', buildMonotoneCurvePath(currentCurve));

    const sx = mapX(SHADOW_X);
    const sy = mapY(currentCurve.shadow);
    shadowHandle.setAttribute('x', (sx - 4).toFixed(2));
    shadowHandle.setAttribute('y', (sy - 4).toFixed(2));
    shadowHandle.setAttribute('aria-valuenow', currentCurve.shadow.toFixed(2));
    shadowHandle.setAttribute('aria-valuetext', `Shadow ${currentCurve.shadow.toFixed(2)}`);

    const hx = mapX(HIGHLIGHT_X);
    const hy = mapY(currentCurve.highlight);
    highlightHandle.setAttribute('x', (hx - 4).toFixed(2));
    highlightHandle.setAttribute('y', (hy - 4).toFixed(2));
    highlightHandle.setAttribute('aria-valuenow', currentCurve.highlight.toFixed(2));
    highlightHandle.setAttribute('aria-valuetext', `Highlight ${currentCurve.highlight.toFixed(2)}`);

    readout.textContent = `S ${currentCurve.shadow.toFixed(2)}  H ${currentCurve.highlight.toFixed(2)}`;
  }

  function applyUpdate(next: ToneCurvePoints, emit: boolean): void {
    const normalized = normalizeCurve(next);
    if (
      normalized.shadow === currentCurve.shadow &&
      normalized.highlight === currentCurve.highlight
    ) {
      return;
    }
    currentCurve = normalized;
    render();
    if (emit) {
      onChange({ ...currentCurve });
    }
  }

  function pointerToNormalized(event: PointerEvent): { nx: number; ny: number } {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return { nx: 0.5, ny: 0.5 };
    }
    const vbX = ((event.clientX - rect.left) / rect.width) * VB_W;
    const vbY = ((event.clientY - rect.top) / rect.height) * VB_H;
    const nx = clamp((vbX - PAD_X) / PLOT_W, 0, 1);
    const ny = clamp(1 - (vbY - PAD_Y) / PLOT_H, 0, 1);
    return { nx, ny };
  }

  function updateFromPointer(event: PointerEvent): void {
    if (!activeHandle) return;
    const { ny } = pointerToNormalized(event);
    if (activeHandle === 'shadow') {
      const clampedShadow = clamp(
        ny,
        SHADOW_MIN,
        Math.min(SHADOW_MAX, currentCurve.highlight - MIN_GAP),
      );
      applyUpdate({ shadow: clampedShadow, highlight: currentCurve.highlight }, true);
    } else {
      const clampedHighlight = clamp(
        ny,
        Math.max(HIGHLIGHT_MIN, currentCurve.shadow + MIN_GAP),
        HIGHLIGHT_MAX,
      );
      applyUpdate({ shadow: currentCurve.shadow, highlight: clampedHighlight }, true);
    }
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const target = event.target as Element | null;
    const explicitHandle = target?.getAttribute('data-curve-handle');
    if (explicitHandle === 'shadow' || explicitHandle === 'highlight') {
      activeHandle = explicitHandle;
    } else {
      const { nx } = pointerToNormalized(event);
      activeHandle = nx < 0.5 ? 'shadow' : 'highlight';
    }
    activePointerId = event.pointerId;
    try {
      svg.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic events
    }
    if (activeHandle === 'shadow') {
      shadowHandle.setAttribute('stroke', 'var(--accent)');
    } else {
      highlightHandle.setAttribute('stroke', 'var(--accent)');
    }
    updateFromPointer(event);
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!activeHandle || activePointerId !== event.pointerId) return;
    updateFromPointer(event);
  };

  const finishDrag = (event: PointerEvent): void => {
    if (activePointerId !== event.pointerId) return;
    activeHandle = null;
    activePointerId = null;
    shadowHandle.setAttribute('stroke', 'var(--ink)');
    highlightHandle.setAttribute('stroke', 'var(--ink)');
    try {
      if (svg.hasPointerCapture(event.pointerId)) {
        svg.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const onDoubleClick = (): void => {
    applyUpdate(defaultCurve, true);
  };

  const makeHandleKeyDown = (which: 'shadow' | 'highlight') => (event: KeyboardEvent): void => {
    const step = event.shiftKey ? 0.08 : 0.02;
    let handled = true;

    if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
      if (which === 'shadow') {
        const nextVal = clamp(
          currentCurve.shadow + step,
          SHADOW_MIN,
          Math.min(SHADOW_MAX, currentCurve.highlight - MIN_GAP),
        );
        applyUpdate({ shadow: nextVal, highlight: currentCurve.highlight }, true);
      } else {
        const nextVal = clamp(
          currentCurve.highlight + step,
          Math.max(HIGHLIGHT_MIN, currentCurve.shadow + MIN_GAP),
          HIGHLIGHT_MAX,
        );
        applyUpdate({ shadow: currentCurve.shadow, highlight: nextVal }, true);
      }
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
      if (which === 'shadow') {
        const nextVal = clamp(
          currentCurve.shadow - step,
          SHADOW_MIN,
          Math.min(SHADOW_MAX, currentCurve.highlight - MIN_GAP),
        );
        applyUpdate({ shadow: nextVal, highlight: currentCurve.highlight }, true);
      } else {
        const nextVal = clamp(
          currentCurve.highlight - step,
          Math.max(HIGHLIGHT_MIN, currentCurve.shadow + MIN_GAP),
          HIGHLIGHT_MAX,
        );
        applyUpdate({ shadow: currentCurve.shadow, highlight: nextVal }, true);
      }
    } else if (event.key === 'Home') {
      if (which === 'shadow') {
        applyUpdate({ shadow: SHADOW_MIN, highlight: currentCurve.highlight }, true);
      } else {
        applyUpdate(
          { shadow: currentCurve.shadow, highlight: Math.max(HIGHLIGHT_MIN, currentCurve.shadow + MIN_GAP) },
          true,
        );
      }
    } else if (event.key === 'End') {
      if (which === 'shadow') {
        applyUpdate(
          { shadow: Math.min(SHADOW_MAX, currentCurve.highlight - MIN_GAP), highlight: currentCurve.highlight },
          true,
        );
      } else {
        applyUpdate({ shadow: currentCurve.shadow, highlight: HIGHLIGHT_MAX }, true);
      }
    } else if (event.key === '0') {
      applyUpdate(defaultCurve, true);
    } else {
      handled = false;
    }

    if (handled) {
      event.preventDefault();
    }
  };

  const onShadowKeyDown = makeHandleKeyDown('shadow');
  const onHighlightKeyDown = makeHandleKeyDown('highlight');

  svg.addEventListener('pointerdown', onPointerDown);
  svg.addEventListener('pointermove', onPointerMove);
  svg.addEventListener('pointerup', finishDrag);
  svg.addEventListener('pointercancel', finishDrag);
  svg.addEventListener('dblclick', onDoubleClick);
  shadowHandle.addEventListener('keydown', onShadowKeyDown);
  highlightHandle.addEventListener('keydown', onHighlightKeyDown);

  render();

  return {
    setCurve(curve: ToneCurvePoints): void {
      currentCurve = normalizeCurve(curve);
      render();
    },
    setHistogram(bins: readonly number[]): void {
      histPath.setAttribute('d', buildHistogramPath(bins));
    },
    destroy(): void {
      svg.removeEventListener('pointerdown', onPointerDown);
      svg.removeEventListener('pointermove', onPointerMove);
      svg.removeEventListener('pointerup', finishDrag);
      svg.removeEventListener('pointercancel', finishDrag);
      svg.removeEventListener('dblclick', onDoubleClick);
      shadowHandle.removeEventListener('keydown', onShadowKeyDown);
      highlightHandle.removeEventListener('keydown', onHighlightKeyDown);
      container.textContent = '';
    },
  };
}
