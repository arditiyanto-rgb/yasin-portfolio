import type {
  AppState,
  BrandKey,
  BrandWorld,
  PortfolioData,
  PublishedFilm,
  SectionCallbacks,
  ThemeMode,
} from '../data/types.ts';
import { BENCH_SHADERS, type BenchParamSpec, type BenchShaderSpec } from '../engine/bleed-bench.ts';
import type { DarkroomFx } from '../engine/bleed-darkroom.ts';

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatParamValue(param: BenchParamSpec, val: number): string {
  if (param.step >= 1) return String(Math.round(val));
  if (param.step >= 0.1) return val.toFixed(1);
  if (param.step >= 0.01) return val.toFixed(2);
  return val.toFixed(3);
}

const CROP_TICKS = `
  <span class="bl-crop bl-crop--tl" aria-hidden="true"></span>
  <span class="bl-crop bl-crop--tr" aria-hidden="true"></span>
  <span class="bl-crop bl-crop--bl" aria-hidden="true"></span>
  <span class="bl-crop bl-crop--br" aria-hidden="true"></span>
`;

const PLAY_ICON_SVG = `
  <svg class="icon-play" viewBox="0 0 14 14" aria-hidden="true">
    <polygon points="3,1.5 12.5,7 3,12.5" fill="currentColor" />
  </svg>
`;

const EXT_ICON_SVG = `
  <svg class="icon-ext" viewBox="0 0 14 14" aria-hidden="true">
    <path d="M4.5 3.5H10.5V9.5M10.2 3.8L3.5 10.5" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="square" />
  </svg>
`;

function renderFilmHtml(film: PublishedFilm, index: number): string {
  const priorityAttr = index === 0 ? ' fetchpriority="high"' : '';
  return `
    <article class="bl-work" data-film-id="${esc(film.id)}">
      <div class="bl-triptych bl-trim">
        ${CROP_TICKS}
        <button
          type="button"
          class="bl-triptych__btn"
          data-project-open="${esc(film.id)}"
          aria-label="Open film player for ${esc(film.brand)} ${esc(film.title)}"
        >
          <span class="bl-triptych__cell bl-triptych__cell--side">
            <img
              class="bl-triptych__img"
              src="${esc(film.triptych.leftSrc)}"
              alt="${esc(film.triptych.leftAlt)}"
              width="576"
              height="776"
              decoding="async"
            />
          </span>
          <span class="bl-triptych__cell bl-triptych__cell--center">
            <img
              class="bl-triptych__img"
              src="${esc(film.triptych.centerSrc)}"
              alt="${esc(film.triptych.centerAlt)}"
              width="1440"
              height="720"${priorityAttr}
              decoding="async"
            />
            <span class="bl-triptych__cue" aria-hidden="true">
              ${PLAY_ICON_SVG}
              <span>Watch film</span>
            </span>
          </span>
          <span class="bl-triptych__cell bl-triptych__cell--side">
            <img
              class="bl-triptych__img"
              src="${esc(film.triptych.rightSrc)}"
              alt="${esc(film.triptych.rightAlt)}"
              width="576"
              height="776"
              decoding="async"
            />
          </span>
        </button>
      </div>

      <div class="bl-work-foot">
        <div class="bl-work-left">
          <img
            class="bl-logo bl-work-logo bl-logo--${esc(film.brandId)}"
            src="${esc(film.logoSrc)}"
            alt="${esc(film.brand)}"
            decoding="async"
          />
          <span class="bl-work-sep" aria-hidden="true">·</span>
          <h3 class="bl-work-title">${esc(film.title)}</h3>
        </div>
        <div class="bl-work-right tabular">
          <span>${esc(film.year)}</span>
          <a
            class="bl-work-yt"
            href="${esc(film.youtubeUrl)}"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Watch ${esc(film.title)} on YouTube"
          >
            <span>YouTube</span>
            ${EXT_ICON_SVG}
          </a>
        </div>
      </div>
    </article>
  `;
}

function renderBenchDialsHtml(shader: BenchShaderSpec): string {
  return shader.params
    .map((param, idx) => {
      const inputId = `bench-dial-${idx}`;
      return `
        <div class="bl-dial">
          <label for="${inputId}">${esc(param.label)}</label>
          <output for="${inputId}" data-bench-output="${idx}">${esc(formatParamValue(param, param.value))}</output>
          <input
            id="${inputId}"
            type="range"
            min="${param.min}"
            max="${param.max}"
            step="${param.step}"
            value="${param.value}"
            data-bench-param="${idx}"
            aria-label="${esc(param.label)}"
          />
        </div>
      `;
    })
    .join('');
}

export interface RenderedApp {
  readonly heroStage: HTMLElement;
  readonly heroWord: HTMLElement;
  readonly heroCanvas: HTMLCanvasElement;
  readonly heroGrip: HTMLButtonElement;
  readonly darkroomStage: HTMLElement;
  readonly darkroomCanvas: HTMLCanvasElement;
  readonly curveHost: HTMLElement;
  readonly benchStage: HTMLElement;
  readonly benchCanvas: HTMLCanvasElement;
  updateTheme(theme: ThemeMode): void;
  updateDarkroomBrand(world: BrandWorld): void;
  updateDarkroomFx(fx: Record<DarkroomFx, boolean>): void;
  updateDarkroomSplit(ratio: number): void;
  updateBenchShader(shader: BenchShaderSpec): void;
}

export function renderPortfolioApp(
  root: HTMLElement,
  data: PortfolioData,
  initialState: AppState,
  callbacks: SectionCallbacks,
): RenderedApp {
  const activeWorld =
    data.brandWorlds.find((w) => w.id === initialState.activeBrandId) ?? data.brandWorlds[0];
  if (!activeWorld) {
    throw new Error('PortfolioData requires at least one brand world.');
  }

  const activeShader =
    BENCH_SHADERS.find((s) => s.id === initialState.activeShaderId) ?? BENCH_SHADERS[0];
  if (!activeShader) {
    throw new Error('BENCH_SHADERS requires at least one shader.');
  }

  let currentSplit = clamp(initialState.darkroomSplit, 0.05, 0.95);
  let currentShaderSpec: BenchShaderSpec = activeShader;
  const splitPct = Math.round(currentSplit * 100);
  const themeLabel =
    initialState.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  const brandStripHtml = data.brandWorlds
    .map(
      (world) => `
      <a
        class="bl-brand-item"
        href="#darkroom"
        data-brand-jump="${esc(world.id)}"
        aria-label="${esc(world.name)} color grade plate"
      >
        <img
          class="bl-logo bl-logo--${esc(world.id)}"
          src="${esc(world.logoSrc)}"
          alt="${esc(world.logoAlt)}"
          decoding="async"
        />
      </a>
    `,
    )
    .join('');

  const worksHtml = data.works.map((film, idx) => renderFilmHtml(film, idx)).join('');

  const darkroomBrandTabsHtml = data.brandWorlds
    .map((world) => {
      const active = world.id === activeWorld.id;
      return `
        <button
          type="button"
          class="bl-brand-tab"
          role="tab"
          data-darkroom-brand="${esc(world.id)}"
          aria-label="${esc(world.name)}"
          aria-selected="${active ? 'true' : 'false'}"
          data-active="${active ? 'true' : 'false'}"
        >
          <img
            class="bl-logo bl-logo--${esc(world.id)}"
            src="${esc(world.logoSrc)}"
            alt="${esc(world.name)}"
            decoding="async"
          />
        </button>
      `;
    })
    .join('');

  const darkroomFxButtonsHtml = data.darkroomEffects
    .map((item) => {
      const on = Boolean(initialState.darkroomFx[item.id]);
      return `
        <button
          type="button"
          data-darkroom-fx="${esc(item.id)}"
          aria-pressed="${on ? 'true' : 'false'}"
          data-active="${on ? 'true' : 'false'}"
        >
          ${esc(item.label)}
        </button>
      `;
    })
    .join('');

  const benchShaderButtonsHtml = BENCH_SHADERS.map((shader) => {
    const active = shader.id === activeShader.id;
    return `
      <button
        type="button"
        role="radio"
        data-bench-shader="${esc(shader.id)}"
        aria-checked="${active ? 'true' : 'false'}"
        data-active="${active ? 'true' : 'false'}"
      >
        ${esc(shader.label)}
      </button>
    `;
  }).join('');

  const brandWallHtml = data.brandWorlds
    .map(
      (world) => `
      <div class="bl-brand-cell">
        <img
          class="bl-logo bl-logo--${esc(world.id)}"
          src="${esc(world.logoSrc)}"
          alt="${esc(world.logoAlt)}"
          decoding="async"
        />
      </div>
    `,
    )
    .join('');

  const experienceHtml = data.experience
    .map(
      (entry) => `
      <div class="bl-os-cell">
        <b>${esc(entry.organization)}</b>
        <small>${esc(entry.meta)}</small>
      </div>
    `,
    )
    .join('');

  root.innerHTML = `
    <button
      type="button"
      class="bl-theme"
      data-act="theme"
      data-theme-toggle="true"
      aria-label="${esc(themeLabel)}"
      aria-pressed="${initialState.theme === 'light' ? 'true' : 'false'}"
      title="Switch theme (T)"
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.25" />
        <path d="M8 2.5a5.5 5.5 0 0 1 0 11Z" fill="currentColor" />
      </svg>
    </button>

    <main id="main">
      <section id="hero" class="bl-hero" aria-labelledby="hero-heading">
        <div class="bl-stage" data-hero-stage="true">
          <canvas
            class="bl-hero-canvas"
            data-hero-canvas="true"
            aria-hidden="true"
          ></canvas>
          <h1 id="hero-heading" class="bl-word" data-hero-word="true"><span>Yas</span><span>sin</span></h1>
          <button
            type="button"
            class="bl-grip"
            data-hero-grip="true"
            aria-label="Drag optical glass lens across Yassin wordmark"
          ></button>
        </div>

        <div class="bl-lead bl-wrap">
          <p class="bl-line">${esc(data.profile.leadLine)}</p>
          <div class="bl-go">
            <button type="button" class="bl-btn" data-project-open="work-bose">Watch reel</button>
            <div class="bl-go-links">
              <a class="bl-quiet" href="#works">Works</a>
              <a class="bl-quiet" href="#darkroom">Darkroom</a>
              <a class="bl-quiet" href="#about">About</a>
            </div>
          </div>
        </div>

        <div class="bl-brands bl-wrap" aria-label="Commercial brand partners">
          ${brandStripHtml}
        </div>
      </section>

      <section id="works" class="bl-works bl-wrap" aria-labelledby="works-heading">
        <div class="bl-cap">
          <h2 id="works-heading">Selected Works</h2>
          <span class="tabular">6 Published Commercials · 2025 to 2026</span>
        </div>

        <div class="bl-works-stack">
          ${worksHtml}
        </div>
      </section>

      <section id="darkroom" class="bl-photo bl-wrap" aria-labelledby="darkroom-heading">
        <h2 id="darkroom-heading" class="sr-only">Cinema Darkroom</h2>

        <div class="bl-dark-bar">
          <div class="bl-brand-tabs" role="tablist" aria-label="Brand color plates">
            ${darkroomBrandTabsHtml}
          </div>
          <span class="bl-dark-meta tabular" data-darkroom-meta="true">
            ${esc(activeWorld.name)} · ${activeWorld.lightingKelvin}K · ${esc(activeWorld.specLine)}
          </span>
        </div>

        <div
          class="bl-dark bl-trim"
          data-darkroom-stage="true"
          data-active-brand="${esc(activeWorld.id)}"
          style="--split:${currentSplit.toFixed(4)}"
        >
          ${CROP_TICKS}
          <canvas
            class="bl-dark-canvas"
            data-darkroom-canvas="true"
            aria-label="Interactive WebGL2 cinema color grading darkroom"
          ></canvas>
          <div
            class="bl-split"
            role="slider"
            tabindex="0"
            data-darkroom-split="true"
            aria-label="Compare S-Log3 flat plate versus graded output"
            aria-valuemin="5"
            aria-valuemax="95"
            aria-valuenow="${splitPct}"
            aria-valuetext="${splitPct} percent split"
          >
            <span class="bl-split__pill" aria-hidden="true">
              <i></i><i></i>
            </span>
          </div>
        </div>

        <div class="bl-under">
          <div>
            <div class="bl-words" role="group" aria-label="Stackable darkroom effects">
              ${darkroomFxButtonsHtml}
            </div>
            <p class="bl-dark-note">
              S-Log3 left, graded right · Drag curve knots or double-click to reset
            </p>
          </div>
          <div class="bl-curve-host" data-curve-host="true"></div>
        </div>
      </section>

      <section id="optics" class="bl-bench" aria-labelledby="optics-heading">
        <h2 id="optics-heading" class="sr-only">Optical Shaders</h2>

        <div class="bl-lab" data-bench-stage="true">
          <canvas
            class="bl-bench-canvas"
            data-bench-canvas="true"
            aria-label="Interactive full-bleed optical shader workbench"
          ></canvas>
        </div>

        <div class="bl-under bl-wrap">
          <div class="bl-words" role="radiogroup" aria-label="Optical shaders">
            ${benchShaderButtonsHtml}
          </div>
          <div class="bl-dials" data-bench-dials="true">
            ${renderBenchDialsHtml(activeShader)}
          </div>
        </div>
      </section>

      <section id="about" class="bl-about" aria-labelledby="about-heading">
        <div class="bl-pair bl-wrap">
          <figure class="bl-plate bl-trim">
            ${CROP_TICKS}
            <img
              class="bl-plate__img"
              src="${esc(data.profile.portraitSrc)}"
              alt="${esc(data.profile.portraitAlt)}"
              width="960"
              height="1200"
              decoding="async"
            />
          </figure>

          <div class="bl-about-col">
            <h2 id="about-heading" class="bl-statement">${esc(data.profile.aboutStatement)}</h2>

            <div class="bl-brand-wall" aria-label="Brands directed and graded">
              ${brandWallHtml}
            </div>

            <p class="bl-craft">${esc(data.profile.craftLine)}</p>
          </div>
        </div>

        <div class="bl-os bl-wrap" aria-label="Production experience">
          ${experienceHtml}
        </div>
      </section>
    </main>

    <footer class="bl-foot bl-wrap">
      <div class="bl-foot-brand">
        <svg class="bl-foot-mark" viewBox="0 0 18 18" aria-hidden="true">
          <rect x="1" y="1" width="16" height="16" rx="4.2" stroke-width="1" />
        </svg>
        <span>${esc(data.profile.displayName)}</span>
      </div>

      <div class="bl-foot-links">
        <a href="mailto:${esc(data.profile.email)}">${esc(data.profile.email)}</a>
        <a href="${esc(data.profile.instagramUrl)}" target="_blank" rel="noopener noreferrer">Instagram</a>
        <a href="${esc(data.profile.githubUrl)}" target="_blank" rel="noopener noreferrer">GitHub</a>
        <button type="button" data-act="theme-footer">
          ${initialState.theme === 'dark' ? 'Light theme' : 'Dark theme'}
        </button>
      </div>
    </footer>
  `;

  const heroStage = root.querySelector<HTMLElement>('[data-hero-stage]');
  const heroWord = root.querySelector<HTMLElement>('[data-hero-word]');
  const heroCanvas = root.querySelector<HTMLCanvasElement>('[data-hero-canvas]');
  const heroGrip = root.querySelector<HTMLButtonElement>('[data-hero-grip]');
  const darkroomStage = root.querySelector<HTMLElement>('[data-darkroom-stage]');
  const darkroomCanvas = root.querySelector<HTMLCanvasElement>('[data-darkroom-canvas]');
  const darkroomSplitEl = root.querySelector<HTMLElement>('[data-darkroom-split]');
  const darkroomMetaEl = root.querySelector<HTMLElement>('[data-darkroom-meta]');
  const curveHost = root.querySelector<HTMLElement>('[data-curve-host]');
  const benchStage = root.querySelector<HTMLElement>('[data-bench-stage]');
  const benchCanvas = root.querySelector<HTMLCanvasElement>('[data-bench-canvas]');
  const benchDialsEl = root.querySelector<HTMLElement>('[data-bench-dials]');
  const themeBtn = root.querySelector<HTMLButtonElement>('[data-act="theme"]');
  const footerThemeBtn = root.querySelector<HTMLButtonElement>('[data-act="theme-footer"]');

  if (
    !heroStage ||
    !heroWord ||
    !heroCanvas ||
    !heroGrip ||
    !darkroomStage ||
    !darkroomCanvas ||
    !darkroomSplitEl ||
    !darkroomMetaEl ||
    !curveHost ||
    !benchStage ||
    !benchCanvas ||
    !benchDialsEl
  ) {
    throw new Error('Failed to bind required Bleed portfolio DOM nodes.');
  }

  themeBtn?.addEventListener('click', () => callbacks.onToggleTheme());
  footerThemeBtn?.addEventListener('click', () => callbacks.onToggleTheme());

  // Delegated interactive clicks
  root.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const openTrigger = target.closest<HTMLElement>('[data-project-open]');
    if (openTrigger) {
      const filmId = openTrigger.dataset.projectOpen;
      if (filmId) callbacks.onOpenFilm(filmId, openTrigger);
      return;
    }

    const brandJump = target.closest<HTMLElement>('[data-brand-jump]');
    if (brandJump) {
      const brandId = brandJump.dataset.brandJump as BrandKey | undefined;
      if (brandId) callbacks.onSelectDarkroomBrand(brandId);
      return;
    }

    const darkroomBrandBtn = target.closest<HTMLButtonElement>('[data-darkroom-brand]');
    if (darkroomBrandBtn) {
      const brandId = darkroomBrandBtn.dataset.darkroomBrand as BrandKey | undefined;
      if (brandId) callbacks.onSelectDarkroomBrand(brandId);
      return;
    }

    const fxBtn = target.closest<HTMLButtonElement>('[data-darkroom-fx]');
    if (fxBtn) {
      const fx = fxBtn.dataset.darkroomFx as DarkroomFx | undefined;
      if (fx) callbacks.onToggleDarkroomFx(fx);
      return;
    }

    const shaderBtn = target.closest<HTMLButtonElement>('[data-bench-shader]');
    if (shaderBtn) {
      const shaderId = shaderBtn.dataset.benchShader as BenchShaderSpec['id'] | undefined;
      if (shaderId) callbacks.onSelectBenchShader(shaderId);
    }
  });

  // Bench range slider input delegation
  benchDialsEl.addEventListener('input', (event) => {
    const input = event.target instanceof HTMLInputElement ? event.target : null;
    if (!input || input.dataset.benchParam === undefined) return;
    const idx = Number.parseInt(input.dataset.benchParam, 10) as 0 | 1 | 2;
    const val = Number.parseFloat(input.value);
    if (!Number.isFinite(val) || idx < 0 || idx > 2) return;

    const paramSpec = currentShaderSpec.params[idx];
    const outputEl = benchDialsEl.querySelector<HTMLElement>(`[data-bench-output="${idx}"]`);
    if (outputEl && paramSpec) {
      outputEl.textContent = formatParamValue(paramSpec, val);
    }
    callbacks.onBenchParamChange(idx, val);
  });

  // Darkroom split drag + Fluted Glass hover pointer-X tracking
  let draggingSplit = false;

  const clientToNormX = (clientX: number): number => {
    const rect = darkroomStage.getBoundingClientRect();
    if (rect.width <= 0) return 0.5;
    return clamp((clientX - rect.left) / rect.width, 0, 1);
  };

  darkroomStage.addEventListener('pointerdown', (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    draggingSplit = true;
    try {
      darkroomStage.setPointerCapture(event.pointerId);
    } catch {
      // ignore synthetic events
    }
    callbacks.onDarkroomSplitChange(clamp(clientToNormX(event.clientX), 0.05, 0.95));
  });

  darkroomStage.addEventListener('pointermove', (event: PointerEvent) => {
    const nx = clientToNormX(event.clientX);
    if (draggingSplit) {
      callbacks.onDarkroomSplitChange(clamp(nx, 0.05, 0.95));
    } else {
      callbacks.onDarkroomPointerX(nx);
    }
  });

  const endSplitDrag = (event: PointerEvent): void => {
    if (!draggingSplit) return;
    draggingSplit = false;
    try {
      if (darkroomStage.hasPointerCapture(event.pointerId)) {
        darkroomStage.releasePointerCapture(event.pointerId);
      }
    } catch {
      // ignore
    }
  };

  darkroomStage.addEventListener('pointerup', endSplitDrag);
  darkroomStage.addEventListener('pointercancel', endSplitDrag);

  darkroomSplitEl.addEventListener('keydown', (event: KeyboardEvent) => {
    const step = event.shiftKey ? 0.1 : 0.04;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      callbacks.onDarkroomSplitChange(clamp(currentSplit - step, 0.05, 0.95));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      callbacks.onDarkroomSplitChange(clamp(currentSplit + step, 0.05, 0.95));
    } else if (event.key === 'Home') {
      event.preventDefault();
      callbacks.onDarkroomSplitChange(0.05);
    } else if (event.key === 'End') {
      event.preventDefault();
      callbacks.onDarkroomSplitChange(0.95);
    }
  });

  return {
    heroStage,
    heroWord,
    heroCanvas,
    heroGrip,
    darkroomStage,
    darkroomCanvas,
    curveHost,
    benchStage,
    benchCanvas,

    updateTheme(theme: ThemeMode): void {
      if (themeBtn) {
        themeBtn.setAttribute('aria-pressed', theme === 'light' ? 'true' : 'false');
        themeBtn.setAttribute(
          'aria-label',
          theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
        );
      }
      if (footerThemeBtn) {
        footerThemeBtn.textContent = theme === 'dark' ? 'Light theme' : 'Dark theme';
      }
    },

    updateDarkroomBrand(world: BrandWorld): void {
      root.querySelectorAll<HTMLButtonElement>('[data-darkroom-brand]').forEach((tab) => {
        const isActive = tab.dataset.darkroomBrand === world.id;
        tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
        tab.dataset.active = isActive ? 'true' : 'false';
      });
      darkroomStage.dataset.activeBrand = world.id;
      darkroomMetaEl.textContent = `${world.name} · ${world.lightingKelvin}K · ${world.specLine}`;
    },

    updateDarkroomFx(fx: Record<DarkroomFx, boolean>): void {
      root.querySelectorAll<HTMLButtonElement>('[data-darkroom-fx]').forEach((btn) => {
        const key = btn.dataset.darkroomFx as DarkroomFx | undefined;
        if (!key) return;
        const on = Boolean(fx[key]);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.dataset.active = on ? 'true' : 'false';
      });
    },

    updateDarkroomSplit(ratio: number): void {
      currentSplit = clamp(ratio, 0.05, 0.95);
      const pct = Math.round(currentSplit * 100);
      darkroomStage.style.setProperty('--split', currentSplit.toFixed(4));
      darkroomSplitEl.setAttribute('aria-valuenow', String(pct));
      darkroomSplitEl.setAttribute('aria-valuetext', `${pct} percent split`);
    },

    updateBenchShader(shader: BenchShaderSpec): void {
      currentShaderSpec = shader;
      root.querySelectorAll<HTMLButtonElement>('[data-bench-shader]').forEach((btn) => {
        const isActive = btn.dataset.benchShader === shader.id;
        btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
        btn.dataset.active = isActive ? 'true' : 'false';
      });
      benchDialsEl.innerHTML = renderBenchDialsHtml(shader);
    },
  };
}
