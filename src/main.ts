import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';

import { PORTFOLIO_DATA } from './data/portfolio.ts';
import type { AppState, ThemeMode, WorkViewMode } from './data/types.ts';
import { createGradeLab } from './engine/grade-lab.ts';
import { createHeroShader } from './engine/hero-shader.ts';
import { createCaseStudyModal } from './ui/modal.ts';
import { renderPortfolioApp } from './ui/sections.ts';

const THEME_STORAGE_KEY = 'yasin-theme';

function readInitialTheme(): ThemeMode {
  const attr = document.documentElement.dataset.theme;
  if (attr === 'dark' || attr === 'light') return attr;
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Storage may be blocked in restricted environments
  }
  return 'dark';
}

function applyTheme(theme: ThemeMode): void {
  document.documentElement.dataset.theme = theme;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore quota/privacy mode errors
  }
}

function boot(): void {
  const mount = document.getElementById('app');
  if (!mount) {
    throw new Error('Missing #app root container.');
  }

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const initialBrand = PORTFOLIO_DATA.brandWorlds[0];
  if (!initialBrand) {
    throw new Error('Missing initial brand world.');
  }

  const state: AppState = {
    theme: readInitialTheme(),
    workView: 'visual',
    activeBrandId: initialBrand.id,
    gradeSplit: 0.5,
    reducedMotion: reducedMotionQuery.matches,
  };

  applyTheme(state.theme);

  const modal = createCaseStudyModal(document.body);

  let heroShader: ReturnType<typeof createHeroShader> | null = null;
  let gradeLab: ReturnType<typeof createGradeLab> | null = null;

  const app = renderPortfolioApp(mount, PORTFOLIO_DATA, state, {
    onToggleTheme(): void {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      applyTheme(state.theme);
      app.updateTheme(state.theme);
      heroShader?.setTheme(state.theme);
      gradeLab?.setTheme(state.theme);
    },
    onSelectWorkView(mode: WorkViewMode): void {
      state.workView = mode;
      app.updateWorkView(mode);
    },
    onSelectBrandWorld(brandId: string): void {
      const world = PORTFOLIO_DATA.brandWorlds.find((item) => item.id === brandId);
      if (!world) return;
      state.activeBrandId = world.id;
      app.updateBrandWorld(world);
      gradeLab?.setBrandWorld(world);
    },
    onOpenProject(projectId: string, triggerEl: HTMLElement | null): void {
      const project = PORTFOLIO_DATA.works.find((item) => item.id === projectId);
      if (!project) return;
      modal.open(project, triggerEl);
    },
    onGradeSplitChange(ratio: number): void {
      state.gradeSplit = ratio;
      app.updateGradeSplit(ratio);
      gradeLab?.setSplit(ratio);
    },
  });

  heroShader = createHeroShader(
    app.heroCanvas,
    PORTFOLIO_DATA.heroPreset,
    state.theme,
    state.reducedMotion,
  );

  gradeLab = createGradeLab(
    app.gradeCanvas,
    initialBrand,
    state.gradeSplit,
    state.theme,
    state.reducedMotion,
  );

  const onReducedMotionChange = (event: MediaQueryListEvent): void => {
    state.reducedMotion = event.matches;
    heroShader?.setReducedMotion(event.matches);
    gradeLab?.setReducedMotion(event.matches);
  };

  reducedMotionQuery.addEventListener('change', onReducedMotionChange);
}

boot();
