import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';

import { PORTFOLIO_DATA } from './data/portfolio.ts';
import type { AppState, BrandKey, ThemeMode } from './data/types.ts';
import {
  BENCH_SHADERS,
  mountBleedBench,
  type BenchShaderSpec,
  type BleedBenchHandle,
} from './engine/bleed-bench.ts';
import {
  mountBleedDarkroom,
  type BleedDarkroomHandle,
  type DarkroomFx,
} from './engine/bleed-darkroom.ts';
import { mountBleedHero, type BleedHeroHandle } from './engine/bleed-hero.ts';
import { mountCurveEditor, type CurveEditorHandle } from './ui/curve-editor.ts';
import { createCinemaModal } from './ui/modal.ts';
import { renderPortfolioApp } from './ui/sections.ts';

const THEME_STORAGE_KEY = 'yasin-theme';
const THEME_COLOR_DARK = '#0c0c0d';
const THEME_COLOR_LIGHT = '#f6f5f2';

function readInitialTheme(): ThemeMode {
  const attr = document.documentElement.dataset.theme;
  if (attr === 'dark' || attr === 'light') return attr;
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Storage may be restricted
  }
  return 'dark';
}

function syncThemeColorMeta(theme: ThemeMode): void {
  const color = theme === 'light' ? THEME_COLOR_LIGHT : THEME_COLOR_DARK;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    meta.content = color;
  }
}

function applyTheme(theme: ThemeMode): void {
  document.documentElement.dataset.theme = theme;
  syncThemeColorMeta(theme);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function boot(): void {
  const mount = document.getElementById('app');
  if (!mount) {
    throw new Error('Missing #app root container.');
  }

  const initialBrand = PORTFOLIO_DATA.brandWorlds[0];
  const initialShader = BENCH_SHADERS[0];
  if (!initialBrand || !initialShader) {
    throw new Error('Portfolio dataset requires brand worlds and bench shaders.');
  }

  const state: AppState = {
    theme: readInitialTheme(),
    activeBrandId: initialBrand.id,
    darkroomSplit: 0.5,
    darkroomFx: {
      curves: true,
      halation: true,
      chromatic: false,
      fluted: false,
      duotone: false,
      halftone: false,
      grain: false,
    },
    activeShaderId: initialShader.id,
  };

  applyTheme(state.theme);

  const modal = createCinemaModal(document.body);
  let hero: BleedHeroHandle | null = null;
  let darkroom: BleedDarkroomHandle | null = null;
  let curveEditor: CurveEditorHandle | null = null;
  let bench: BleedBenchHandle | null = null;

  const isDark = (): boolean => state.theme === 'dark';

  function toggleTheme(): void {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(state.theme);
    app.updateTheme(state.theme);
    hero?.refreshTheme();
    darkroom?.refreshTheme();
    bench?.refreshTheme();
  }

  const app = renderPortfolioApp(mount, PORTFOLIO_DATA, state, {
    onToggleTheme(): void {
      toggleTheme();
    },

    onOpenFilm(filmId: string, triggerEl: HTMLElement | null): void {
      const film = PORTFOLIO_DATA.works.find((item) => item.id === filmId);
      if (!film) return;
      modal.open(film, triggerEl);
    },

    onSelectDarkroomBrand(brandId: BrandKey): void {
      const world = PORTFOLIO_DATA.brandWorlds.find((item) => item.id === brandId);
      if (!world) return;
      state.activeBrandId = world.id;
      app.updateDarkroomBrand(world);
      void darkroom?.setPlate(world.plateSrc);
    },

    onToggleDarkroomFx(fx: DarkroomFx): void {
      const next = !state.darkroomFx[fx];
      state.darkroomFx[fx] = next;
      app.updateDarkroomFx(state.darkroomFx);
      darkroom?.setEffect(fx, next);
    },

    onDarkroomSplitChange(ratio: number): void {
      state.darkroomSplit = ratio;
      app.updateDarkroomSplit(ratio);
      darkroom?.setSplit(ratio);
    },

    onDarkroomPointerX(nx: number): void {
      darkroom?.setPointerX(nx);
    },

    onSelectBenchShader(shaderId: BenchShaderSpec['id']): void {
      const shader = BENCH_SHADERS.find((item) => item.id === shaderId);
      if (!shader) return;
      state.activeShaderId = shader.id;
      app.updateBenchShader(shader);
      bench?.setShader(shader.id);
    },

    onBenchParamChange(index: 0 | 1 | 2, value: number): void {
      bench?.setParam(index, value);
    },
  });

  // Mount Act 1: Edge-to-Edge Bleed Optical Hero
  hero = mountBleedHero({
    stage: app.heroStage,
    wordEl: app.heroWord,
    canvas: app.heroCanvas,
    gripBtn: app.heroGrip,
    isDark,
  });

  // Mount Act 3: SVG Curve + Histogram Editor -> wired live to Bleed Darkroom
  curveEditor = mountCurveEditor({
    container: app.curveHost,
    onChange: (p1, p2) => {
      darkroom?.setCurve(p1, p2);
    },
  });

  darkroom = mountBleedDarkroom({
    container: app.darkroomStage,
    canvas: app.darkroomCanvas,
    isDark,
    initialPlateSrc: initialBrand.plateSrc,
    initialFx: state.darkroomFx,
    onHistogram: (bins) => {
      curveEditor?.setHistogram(bins);
    },
  });

  // Mount Act 4: Full-Bleed Optical Shader Workbench
  bench = mountBleedBench({
    container: app.benchStage,
    canvas: app.benchCanvas,
    isDark,
  });

  // Keyboard shortcut 'T' toggles dark/light theme
  document.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isEditableTarget(event.target)) return;
    if (event.key === 't' || event.key === 'T') {
      toggleTheme();
    }
  });
}

boot();
