import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';

import { PORTFOLIO_DATA } from './data/portfolio.ts';
import type {
  AppState,
  GradeLookAdjustments,
  OpticalBenchPreset,
  ThemeMode,
  ToneCurvePoints,
  WorkViewMode,
} from './data/types.ts';
import { createGradeLab } from './engine/grade-lab.ts';
import { createHeroShader } from './engine/hero-shader.ts';
import { createOpticalBench } from './engine/optical-bench.ts';
import { createCaseStudyModal } from './ui/modal.ts';
import { matchesWorkFilter, renderPortfolioApp } from './ui/sections.ts';
import { createToneCurveWidget } from './ui/tone-curve.ts';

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
    // Storage may be blocked in restricted browser contexts
  }
  return 'dark';
}

function syncThemeColorMeta(theme: ThemeMode): void {
  const color = theme === 'light' ? THEME_COLOR_LIGHT : THEME_COLOR_DARK;
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (metas.length === 0) {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = color;
    document.head.appendChild(meta);
    return;
  }

  let updatedUnscoped = false;
  metas.forEach((meta) => {
    if (!meta.media) {
      meta.content = color;
      updatedUnscoped = true;
    }
  });
  if (!updatedUnscoped) {
    metas.forEach((meta) => {
      meta.content = color;
    });
  }
}

function applyTheme(theme: ThemeMode): void {
  document.documentElement.dataset.theme = theme;
  syncThemeColorMeta(theme);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy selection copy
  }

  try {
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', 'true');
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    helper.style.pointerEvents = 'none';
    document.body.appendChild(helper);
    helper.select();
    const ok = document.execCommand('copy');
    helper.remove();
    return ok;
  } catch {
    return false;
  }
}

function boot(): void {
  const mount = document.getElementById('app');
  if (!mount) {
    throw new Error('Missing #app root container.');
  }

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const initialWork = PORTFOLIO_DATA.works[0];
  const initialBrand = PORTFOLIO_DATA.brandWorlds[0];
  const initialOpticalPreset = PORTFOLIO_DATA.opticalPresets[0];

  if (!initialWork || !initialBrand || !initialOpticalPreset) {
    throw new Error('Portfolio dataset requires works, brand worlds, and optical presets.');
  }

  const state: AppState = {
    theme: readInitialTheme(),
    workView: 'visual',
    workFilter: 'all',
    activeProjectId: initialWork.id,
    activeBrandId: initialBrand.id,
    gradeSplit: 0.52,
    gradeAdjustments: {
      temperatureOffset: 0,
      halation: initialBrand.shaderPreset.halation,
      grain: initialBrand.shaderPreset.grain,
      intensity: 1,
    },
    gradeCurve: {
      shadow: 0.24,
      highlight: 0.78,
    },
    activeOpticalPresetId: initialOpticalPreset.id,
    opticalParams: {
      paramA: initialOpticalPreset.params[0].defaultValue,
      paramB: initialOpticalPreset.params[1].defaultValue,
      paramC: initialOpticalPreset.params[2].defaultValue,
    },
    reducedMotion: reducedMotionQuery.matches,
  };

  applyTheme(state.theme);

  const modal = createCaseStudyModal(document.body);

  let heroShader: ReturnType<typeof createHeroShader> | null = null;
  let gradeLab: ReturnType<typeof createGradeLab> | null = null;
  let opticalBench: ReturnType<typeof createOpticalBench> | null = null;
  let copyTimer: number | null = null;

  function getActiveOpticalPreset(): OpticalBenchPreset {
    return (
      PORTFOLIO_DATA.opticalPresets.find((preset) => preset.id === state.activeOpticalPresetId) ??
      initialOpticalPreset!
    );
  }

  function toggleTheme(): void {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(state.theme);
    app.updateTheme(state.theme);
    heroShader?.setTheme(state.theme);
    gradeLab?.setTheme(state.theme);
    opticalBench?.setTheme(state.theme);
  }

  const app = renderPortfolioApp(mount, PORTFOLIO_DATA, state, {
    onToggleTheme(): void {
      toggleTheme();
    },

    onSelectWorkView(mode: WorkViewMode): void {
      state.workView = mode;
      app.updateWorkView(mode);
    },

    onSelectWorkFilter(category: string): void {
      state.workFilter = category;
      const filtered = PORTFOLIO_DATA.works.filter((item) => matchesWorkFilter(item, category));
      const stillVisible = filtered.some((item) => item.id === state.activeProjectId);
      if (!stillVisible && filtered[0]) {
        state.activeProjectId = filtered[0].id;
      }
      app.updateWorkFilter(category, state.activeProjectId);
    },

    onSelectActiveProject(projectId: string): void {
      const exists = PORTFOLIO_DATA.works.some((item) => item.id === projectId);
      if (!exists || state.activeProjectId === projectId) return;
      state.activeProjectId = projectId;
      app.updateActiveProject(projectId);
    },

    onSelectBrandWorld(brandId: string): void {
      const world = PORTFOLIO_DATA.brandWorlds.find((item) => item.id === brandId);
      if (!world) return;
      state.activeBrandId = world.id;
      state.gradeAdjustments = {
        temperatureOffset: 0,
        halation: world.shaderPreset.halation,
        grain: world.shaderPreset.grain,
        intensity: 1,
      };
      app.updateBrandWorld(world);
      app.updateGradeAdjustments(state.gradeAdjustments);
      gradeLab?.setBrandWorld(world);
      gradeLab?.setAdjustments?.(state.gradeAdjustments);
    },

    onOpenProject(projectId: string, triggerEl: HTMLElement | null): void {
      const project = PORTFOLIO_DATA.works.find((item) => item.id === projectId);
      if (!project) return;
      if (state.activeProjectId !== project.id && matchesWorkFilter(project, state.workFilter)) {
        state.activeProjectId = project.id;
        app.updateActiveProject(project.id);
      }
      modal.open(project, triggerEl);
    },

    onGradeSplitChange(ratio: number): void {
      state.gradeSplit = ratio;
      app.updateGradeSplit(ratio);
      gradeLab?.setSplit(ratio);
    },

    onGradeAdjustChange(adj: Partial<GradeLookAdjustments>): void {
      state.gradeAdjustments = {
        ...state.gradeAdjustments,
        ...adj,
      };
      app.updateGradeAdjustments(state.gradeAdjustments);
      gradeLab?.setAdjustments?.(state.gradeAdjustments);
    },

    onGradeCurveChange(curve: ToneCurvePoints): void {
      state.gradeCurve = curve;
      gradeLab?.setCurvePoints?.(curve);
    },

    onSelectOpticalPreset(presetId: OpticalBenchPreset['id']): void {
      const preset = PORTFOLIO_DATA.opticalPresets.find((item) => item.id === presetId);
      if (!preset) return;
      state.activeOpticalPresetId = preset.id;
      state.opticalParams = {
        paramA: preset.params[0].defaultValue,
        paramB: preset.params[1].defaultValue,
        paramC: preset.params[2].defaultValue,
      };
      app.updateOpticalPreset(preset, state.opticalParams);
      opticalBench?.setPreset(preset.id);
      opticalBench?.setParams(state.opticalParams);
    },

    onOpticalParamChange(key: 'paramA' | 'paramB' | 'paramC', value: number): void {
      state.opticalParams = {
        ...state.opticalParams,
        [key]: value,
      };
      app.updateOpticalParams(getActiveOpticalPreset(), state.opticalParams);
      opticalBench?.setParams(state.opticalParams);
    },

    onCopyEmail(): void {
      void copyTextToClipboard(PORTFOLIO_DATA.profile.email).then((copied) => {
        if (!copied) return;
        app.setCopyFeedback(true);
        if (copyTimer !== null) {
          window.clearTimeout(copyTimer);
        }
        copyTimer = window.setTimeout(() => {
          app.setCopyFeedback(false);
          copyTimer = null;
        }, 1800);
      });
    },
  });

  const toneCurve = createToneCurveWidget(
    app.toneCurveHost,
    state.gradeCurve,
    (curve: ToneCurvePoints) => {
      state.gradeCurve = curve;
      gradeLab?.setCurvePoints?.(curve);
    },
  );

  heroShader = createHeroShader(
    app.heroCanvas,
    PORTFOLIO_DATA.heroPreset,
    state.theme,
    state.reducedMotion,
  );
  heroShader.onReadout?.((readout) => {
    app.updateHeroReadout(readout);
  });

  gradeLab = createGradeLab(
    app.gradeCanvas,
    initialBrand,
    state.gradeSplit,
    state.theme,
    state.reducedMotion,
  );
  gradeLab.setAdjustments?.(state.gradeAdjustments);
  gradeLab.setCurvePoints?.(state.gradeCurve);
  gradeLab.onHistogram?.((bins) => {
    toneCurve.setHistogram(bins);
  });

  opticalBench = createOpticalBench(
    app.opticalCanvas,
    state.activeOpticalPresetId,
    state.opticalParams,
    state.theme,
    state.reducedMotion,
  );

  // Keyboard shortcut: press T outside inputs to switch theme
  const onGlobalKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isEditableTarget(event.target)) return;
    if (event.key === 't' || event.key === 'T') {
      toggleTheme();
    }
  };
  document.addEventListener('keydown', onGlobalKeyDown);

  // Focused hero canvas keyboard nudging for refractive optical prism
  const onHeroCanvasKeyDown = (event: KeyboardEvent): void => {
    const step = event.shiftKey ? 72 : 36;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      heroShader?.nudge?.(-step, 0);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      heroShader?.nudge?.(step, 0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      heroShader?.nudge?.(0, -step);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      heroShader?.nudge?.(0, step);
    }
  };
  app.heroCanvas.addEventListener('keydown', onHeroCanvasKeyDown);

  // Live prefers-reduced-motion synchronization
  const onReducedMotionChange = (event: MediaQueryListEvent): void => {
    state.reducedMotion = event.matches;
    heroShader?.setReducedMotion(event.matches);
    gradeLab?.setReducedMotion(event.matches);
    opticalBench?.setReducedMotion(event.matches);
  };
  reducedMotionQuery.addEventListener('change', onReducedMotionChange);
}

boot();
