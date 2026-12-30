import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';

import { PORTFOLIO_DATA } from './data/portfolio.ts';
import type { AppState, ThemeMode } from './data/types.ts';
import { createGradeLab } from './engine/grade-lab.ts';
import { createHeroShader } from './engine/hero-shader.ts';
import { createCinemaModal } from './ui/modal.ts';
import { renderPortfolioApp } from './ui/sections.ts';

const THEME_STORAGE_KEY = 'yasin-theme';
const THEME_COLOR_DARK = '#0a0a0b';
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
    // Ignore privacy-mode storage errors
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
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
  const initialBrand = PORTFOLIO_DATA.brandWorlds[0];
  if (!initialBrand) {
    throw new Error('Portfolio dataset requires at least one brand world.');
  }

  const state: AppState = {
    theme: readInitialTheme(),
    activeBrandId: initialBrand.id,
    gradeSplit: 0.52,
    reducedMotion: reducedMotionQuery.matches,
  };

  applyTheme(state.theme);

  const modal = createCinemaModal(document.body);
  let heroShader: ReturnType<typeof createHeroShader> | null = null;
  let gradeLab: ReturnType<typeof createGradeLab> | null = null;
  let copyTimer: number | null = null;

  function toggleTheme(): void {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(state.theme);
    app.updateTheme(state.theme);
    heroShader?.setTheme(state.theme);
    gradeLab?.setTheme(state.theme);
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

    onSelectBrandWorld(brandId: string): void {
      const world = PORTFOLIO_DATA.brandWorlds.find((item) => item.id === brandId);
      if (!world) return;
      state.activeBrandId = world.id;
      app.updateBrandWorld(world);
      gradeLab?.setBrandWorld(world);
    },

    onGradeSplitChange(ratio: number): void {
      state.gradeSplit = ratio;
      app.updateGradeSplit(ratio);
      gradeLab?.setSplit(ratio);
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

  document.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isEditableTarget(event.target)) return;
    if (event.key === 't' || event.key === 'T') {
      toggleTheme();
    }
  });

  app.heroCanvas.addEventListener('keydown', (event: KeyboardEvent) => {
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
  });

  reducedMotionQuery.addEventListener('change', (event: MediaQueryListEvent) => {
    state.reducedMotion = event.matches;
    heroShader?.setReducedMotion(event.matches);
    gradeLab?.setReducedMotion(event.matches);
  });
}

boot();
