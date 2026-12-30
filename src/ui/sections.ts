import type {
  AppState,
  BrandWorld,
  HeroOpticalReadout,
  PortfolioData,
  PublishedFilm,
  SectionCallbacks,
  ThemeMode,
} from '../data/types.ts';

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

const CROP_MARKS = `
  <span class="crop-mark crop-mark--tl" aria-hidden="true"></span>
  <span class="crop-mark crop-mark--tr" aria-hidden="true"></span>
  <span class="crop-mark crop-mark--bl" aria-hidden="true"></span>
  <span class="crop-mark crop-mark--br" aria-hidden="true"></span>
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

const DOWN_ICON_SVG = `
  <svg class="icon-down" viewBox="0 0 14 14" aria-hidden="true">
    <path d="M7 2.5V11.2M3.5 8L7 11.5L10.5 8" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="square" />
  </svg>
`;

function renderFilmPlateHtml(film: PublishedFilm, index: number): string {
  const priorityAttr = index === 0 ? ' fetchpriority="high"' : '';
  return `
    <article class="film-plate" data-film-id="${esc(film.id)}">
      <div class="film-plate__top">
        <div class="film-plate__id mono tabular">
          <span class="film-plate__idx">${esc(film.indexLabel)}</span>
          <span class="film-plate__sep" aria-hidden="true">·</span>
          <span class="film-plate__brand">${esc(film.brand)}</span>
        </div>
        <div class="film-plate__spec mono tabular">
          ${esc(film.year)} · ${film.kelvin}K · ${esc(film.camera)}
        </div>
        <button
          type="button"
          class="film-plate__play-trigger"
          data-project-open="${esc(film.id)}"
          aria-label="Play film: ${esc(film.title)}"
        >
          <span>Play Film</span>
          ${PLAY_ICON_SVG}
        </button>
      </div>

      <div class="film-triptych crop-frame">
        ${CROP_MARKS}
        <button
          type="button"
          class="film-triptych__btn"
          data-project-open="${esc(film.id)}"
          aria-label="Open cinema player for ${esc(film.brand)} ${esc(film.title)}"
        >
          <span class="film-triptych__cell film-triptych__cell--side">
            <img
              class="film-triptych__img"
              src="${esc(film.triptych.leftSrc)}"
              alt="${esc(film.triptych.leftAlt)}"
              width="576"
              height="776"
              decoding="async"
            />
          </span>
          <span class="film-triptych__cell film-triptych__cell--center">
            <img
              class="film-triptych__img"
              src="${esc(film.triptych.centerSrc)}"
              alt="${esc(film.triptych.centerAlt)}"
              width="1440"
              height="720"${priorityAttr}
              decoding="async"
            />
            <span class="film-triptych__cue" aria-hidden="true">
              ${PLAY_ICON_SVG}
              <span>Play Film</span>
            </span>
          </span>
          <span class="film-triptych__cell film-triptych__cell--side">
            <img
              class="film-triptych__img"
              src="${esc(film.triptych.rightSrc)}"
              alt="${esc(film.triptych.rightAlt)}"
              width="576"
              height="776"
              decoding="async"
            />
          </span>
        </button>
      </div>

      <div class="film-plate__foot">
        <div class="film-plate__caption">
          <h3 class="film-plate__title">${esc(film.title)}</h3>
          <p class="film-plate__credit">${esc(film.creditLine)}</p>
        </div>
        <a
          class="film-plate__yt"
          href="${esc(film.youtubeUrl)}"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Watch ${esc(film.title)} on YouTube"
        >
          <span>YouTube</span>
          ${EXT_ICON_SVG}
        </a>
      </div>
    </article>
  `;
}

function renderGradeSpecHtml(world: BrandWorld, splitPct: number): string {
  const chips = [world.colorTokens.canvas, world.colorTokens.primary, world.colorTokens.accent]
    .map(
      (hex) => `
        <span class="grade-chip" title="${esc(hex)}">
          <span class="grade-chip__dot" style="background-color:${esc(hex)}"></span>
          <span class="grade-chip__hex mono">${esc(hex)}</span>
        </span>
      `,
    )
    .join('');

  return `
    <div class="grade-spec__left">
      <span class="grade-spec__kelvin mono tabular">${world.lightingKelvin}K</span>
      <span class="grade-spec__sep" aria-hidden="true">·</span>
      <span class="grade-spec__desc">${esc(world.specLine)}</span>
    </div>
    <div class="grade-spec__right">
      <div class="grade-chips">${chips}</div>
      <span class="grade-spec__ratio mono tabular" data-grade-ratio="true">Split ${splitPct}%</span>
    </div>
  `;
}

export interface RenderedApp {
  readonly heroCanvas: HTMLCanvasElement;
  readonly gradeCanvas: HTMLCanvasElement;
  updateTheme(theme: ThemeMode): void;
  updateBrandWorld(world: BrandWorld): void;
  updateGradeSplit(ratio: number): void;
  updateHeroReadout(readout: HeroOpticalReadout): void;
  setCopyFeedback(copied: boolean): void;
}

export function renderPortfolioApp(
  root: HTMLElement,
  data: PortfolioData,
  initialState: AppState,
  callbacks: SectionCallbacks,
): RenderedApp {
  const activeWorld =
    data.brandWorlds.find((world) => world.id === initialState.activeBrandId) ??
    data.brandWorlds[0];

  if (!activeWorld) {
    throw new Error('PortfolioData requires at least one brand world.');
  }

  let currentSplit = clamp(initialState.gradeSplit, 0.05, 0.95);
  const splitPct = Math.round(currentSplit * 100);
  const themeLabel =
    initialState.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  const proofHtml = data.profile.metrics
    .map(
      (metric) => `
      <div class="proof-cell">
        <span class="proof-cell__val tabular">${esc(metric.value)}</span>
        <span class="proof-cell__label">${esc(metric.label)}</span>
      </div>
    `,
    )
    .join('');

  const worksHtml = data.works.map((film, idx) => renderFilmPlateHtml(film, idx)).join('');

  const brandTabsHtml = data.brandWorlds
    .map((world) => {
      const active = world.id === activeWorld.id;
      return `
        <button
          type="button"
          class="bleed-word-tab"
          role="tab"
          data-brand-world="${esc(world.id)}"
          aria-selected="${active ? 'true' : 'false'}"
          data-active="${active ? 'true' : 'false'}"
        >
          ${esc(world.shortName)}
        </button>
      `;
    })
    .join('');

  const experienceHtml = data.experience
    .map(
      (entry) => `
      <li class="exp-row">
        <span class="exp-row__period mono tabular">${esc(entry.period)}</span>
        <div class="exp-row__info">
          <h3 class="exp-row__org">${esc(entry.organization)}</h3>
          <p class="exp-row__role">${esc(entry.role)}</p>
        </div>
      </li>
    `,
    )
    .join('');

  root.innerHTML = `
    <header class="topbar">
      <div class="topbar__inner wrap">
        <a class="topbar__brand" href="#hero" aria-label="${esc(data.profile.displayName)} home">
          <svg class="topbar__mark" viewBox="0 0 32 32" aria-hidden="true">
            <rect x="1" y="1" width="30" height="30" rx="7" fill="#0a0a0b" stroke="#27272c" stroke-width="1.5" />
            <path d="M7.5 8.5H12.1L16 15.2L19.9 8.5H24.5L18.2 18.4V25H13.8V18.4Z" fill="#f4f3ef" />
            <circle cx="16" cy="9.1" r="2.45" fill="#e12631" />
          </svg>
          <span>${esc(data.profile.displayName)}</span>
        </a>

        <nav class="topbar__nav" aria-label="Primary">
          <a class="topbar__link" href="#works">Works</a>
          <a class="topbar__link" href="#grade">Grade</a>
          <a class="topbar__link" href="#about">About</a>
          <a class="topbar__link" href="#contact">Contact</a>
        </nav>

        <button
          type="button"
          class="theme-btn"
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
      </div>
    </header>

    <main id="main">
      <section id="hero" class="sec sec-hero wrap" aria-labelledby="hero-heading">
        <div class="hero-stage crop-frame">
          ${CROP_MARKS}
          <h1 id="hero-heading" class="hero-wordmark">${esc(data.profile.displayName)}</h1>
          <canvas
            class="hero-canvas"
            data-hero-canvas="true"
            tabindex="0"
            aria-label="Interactive refractive optical glass over Yassin wordmark"
          ></canvas>
          <span class="hero-readout mono tabular" data-hero-readout="true" aria-live="off">
            IOR ${data.heroPreset.ior.toFixed(2)} · Drag prism
          </span>
        </div>

        <div class="hero-lead-row">
          <p class="hero-lead-text">${esc(data.profile.leadLine)}</p>
          <div class="hero-lead-actions">
            <a class="btn-bleed" href="#works">
              <span>Selected Works</span>
              ${DOWN_ICON_SVG}
            </a>
            <a class="link-quiet mono" href="mailto:${esc(data.profile.email)}">
              ${esc(data.profile.email)}
            </a>
          </div>
        </div>

        <div class="proof-strip" aria-label="Production summary">
          ${proofHtml}
        </div>
      </section>

      <section id="works" class="sec sec-works wrap" aria-labelledby="works-heading">
        <header class="sec-head">
          <h2 id="works-heading" class="sec-title">Selected Works</h2>
          <span class="sec-meta mono tabular">6 Published Commercials · 2025 to 2026</span>
        </header>

        <div class="works-stack">
          ${worksHtml}
        </div>
      </section>

      <section id="grade" class="sec sec-grade wrap" aria-labelledby="grade-heading">
        <header class="sec-head">
          <h2 id="grade-heading" class="sec-title">Grade Lab</h2>
          <span class="sec-meta mono">S-Log3 to Rec.709 · 6 Brand Lighting Worlds</span>
        </header>

        <div class="bleed-words" role="tablist" aria-label="Brand lighting worlds">
          ${brandTabsHtml}
        </div>

        <div class="grade-stage crop-frame" data-grade-stage="true" style="--split:${currentSplit.toFixed(4)}">
          ${CROP_MARKS}
          <canvas
            class="grade-canvas"
            data-grade-canvas="true"
            aria-label="Interactive WebGL2 S-Log3 to Rec.709 brand color grade comparison"
          ></canvas>
          <span class="grade-tag grade-tag--left mono" aria-hidden="true">S-Log3 Flat</span>
          <span class="grade-tag grade-tag--right mono tabular" data-grade-right-tag="true" aria-hidden="true">
            Rec.709 · ${activeWorld.lightingKelvin}K
          </span>
          <div
            class="grade-split"
            role="slider"
            tabindex="0"
            data-grade-split="true"
            aria-label="Compare S-Log3 log versus Rec.709 brand grade"
            aria-valuemin="5"
            aria-valuemax="95"
            aria-valuenow="${splitPct}"
            aria-valuetext="${splitPct} percent split"
          >
            <span class="grade-split__grip" aria-hidden="true">
              <i></i><i></i>
            </span>
          </div>
        </div>

        <div
          class="grade-spec"
          data-brand-world-panel="true"
          data-active-brand="${esc(activeWorld.id)}"
        >
          ${renderGradeSpecHtml(activeWorld, splitPct)}
        </div>
      </section>

      <section id="about" class="sec sec-about wrap" aria-labelledby="about-heading">
        <header class="sec-head">
          <h2 id="about-heading" class="sec-title">About &amp; Experience</h2>
          <span class="sec-meta mono tabular">2020 to Present</span>
        </header>

        <div class="about-grid">
          <div class="about-profile">
            <figure class="portrait-frame crop-frame">
              ${CROP_MARKS}
              <img
                class="portrait-frame__img"
                src="${esc(data.profile.portraitSrc)}"
                alt="${esc(data.profile.portraitAlt)}"
                width="960"
                height="1200"
                decoding="async"
              />
            </figure>

            <p class="about-bio">${esc(data.profile.bio)}</p>
            <p class="about-edu">${esc(data.profile.education)}</p>
            <p class="about-stack mono">${esc(data.profile.stackLine)}</p>
          </div>

          <div class="about-experience">
            <div class="exp-head mono">
              <span>Period</span>
              <span>Organization &amp; Role</span>
            </div>
            <ol class="exp-ledger">
              ${experienceHtml}
            </ol>
          </div>
        </div>
      </section>

      <section id="contact" class="sec sec-contact wrap" aria-labelledby="contact-heading">
        <h2 id="contact-heading" class="closing-word">Let's Collaborate</h2>

        <div class="contact-row">
          <div class="contact-email-group">
            <a class="contact-item contact-item--email" href="mailto:${esc(data.profile.email)}">
              ${esc(data.profile.email)}
            </a>
            <button type="button" class="copy-btn mono" data-copy-email="true">
              Copy
            </button>
          </div>
          <a
            class="contact-item"
            href="${esc(data.profile.instagramUrl)}"
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>${esc(data.profile.instagramHandle)}</span>
            ${EXT_ICON_SVG}
          </a>
          <a
            class="contact-item"
            href="${esc(data.profile.githubUrl)}"
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>GitHub</span>
            ${EXT_ICON_SVG}
          </a>
          <span class="contact-item contact-item--loc">${esc(data.profile.location)}</span>
        </div>
      </section>
    </main>

    <footer class="site-footer wrap">
      <span>${esc(data.profile.fullName)}</span>
      <span class="mono">${esc(data.profile.displayName)} · ${esc(data.profile.location)}</span>
    </footer>
  `;

  const heroCanvas = root.querySelector<HTMLCanvasElement>('[data-hero-canvas]');
  const gradeCanvas = root.querySelector<HTMLCanvasElement>('[data-grade-canvas]');
  const themeBtn = root.querySelector<HTMLButtonElement>('[data-theme-toggle]');
  const heroReadoutEl = root.querySelector<HTMLElement>('[data-hero-readout]');
  const gradeStageEl = root.querySelector<HTMLElement>('[data-grade-stage]');
  const gradeSplitEl = root.querySelector<HTMLElement>('[data-grade-split]');
  const gradeRightTagEl = root.querySelector<HTMLElement>('[data-grade-right-tag]');
  const brandPanelEl = root.querySelector<HTMLElement>('[data-brand-world-panel]');
  const copyEmailBtn = root.querySelector<HTMLButtonElement>('[data-copy-email]');

  if (!heroCanvas || !gradeCanvas || !gradeStageEl || !gradeSplitEl || !brandPanelEl) {
    throw new Error('Failed to bind required portfolio DOM nodes.');
  }

  // Theme button
  themeBtn?.addEventListener('click', () => callbacks.onToggleTheme());

  // Copy email button
  copyEmailBtn?.addEventListener('click', () => callbacks.onCopyEmail());

  // Delegated film opener clicks (triptych plates + top Play Film triggers)
  root.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const openTrigger = target.closest<HTMLElement>('[data-project-open]');
    if (openTrigger) {
      const filmId = openTrigger.dataset.projectOpen;
      if (filmId) {
        callbacks.onOpenFilm(filmId, openTrigger);
      }
      return;
    }

    const brandTab = target.closest<HTMLButtonElement>('[data-brand-world]');
    if (brandTab) {
      const brandId = brandTab.dataset.brandWorld;
      if (brandId) {
        callbacks.onSelectBrandWorld(brandId);
      }
    }
  });

  // Grade Lab tactile pointer & keyboard split wipe
  let draggingSplit = false;

  const updateSplitFromClientX = (clientX: number): void => {
    const rect = gradeStageEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = clamp((clientX - rect.left) / rect.width, 0.05, 0.95);
    callbacks.onGradeSplitChange(ratio);
  };

  gradeStageEl.addEventListener('pointerdown', (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    draggingSplit = true;
    gradeStageEl.classList.add('is-dragging');
    try {
      gradeStageEl.setPointerCapture(event.pointerId);
    } catch {
      // ignore synthetic events
    }
    updateSplitFromClientX(event.clientX);
  });

  gradeStageEl.addEventListener('pointermove', (event: PointerEvent) => {
    if (!draggingSplit) return;
    updateSplitFromClientX(event.clientX);
  });

  const endSplitDrag = (event: PointerEvent): void => {
    if (!draggingSplit) return;
    draggingSplit = false;
    gradeStageEl.classList.remove('is-dragging');
    try {
      if (gradeStageEl.hasPointerCapture(event.pointerId)) {
        gradeStageEl.releasePointerCapture(event.pointerId);
      }
    } catch {
      // ignore
    }
  };

  gradeStageEl.addEventListener('pointerup', endSplitDrag);
  gradeStageEl.addEventListener('pointercancel', endSplitDrag);

  gradeSplitEl.addEventListener('keydown', (event: KeyboardEvent) => {
    const step = event.shiftKey ? 0.1 : 0.04;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      callbacks.onGradeSplitChange(clamp(currentSplit - step, 0.05, 0.95));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      callbacks.onGradeSplitChange(clamp(currentSplit + step, 0.05, 0.95));
    } else if (event.key === 'Home') {
      event.preventDefault();
      callbacks.onGradeSplitChange(0.05);
    } else if (event.key === 'End') {
      event.preventDefault();
      callbacks.onGradeSplitChange(0.95);
    }
  });

  return {
    heroCanvas,
    gradeCanvas,

    updateTheme(theme: ThemeMode): void {
      if (!themeBtn) return;
      themeBtn.setAttribute('aria-pressed', theme === 'light' ? 'true' : 'false');
      themeBtn.setAttribute(
        'aria-label',
        theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
      );
    },

    updateBrandWorld(world: BrandWorld): void {
      root.querySelectorAll<HTMLButtonElement>('[data-brand-world]').forEach((tab) => {
        const isActive = tab.dataset.brandWorld === world.id;
        tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
        tab.dataset.active = isActive ? 'true' : 'false';
      });
      brandPanelEl.dataset.activeBrand = world.id;
      brandPanelEl.innerHTML = renderGradeSpecHtml(world, Math.round(currentSplit * 100));
      if (gradeRightTagEl) {
        gradeRightTagEl.textContent = `Rec.709 · ${world.lightingKelvin}K`;
      }
    },

    updateGradeSplit(ratio: number): void {
      currentSplit = clamp(ratio, 0.05, 0.95);
      const pct = Math.round(currentSplit * 100);
      gradeStageEl.style.setProperty('--split', currentSplit.toFixed(4));
      gradeSplitEl.setAttribute('aria-valuenow', String(pct));
      gradeSplitEl.setAttribute('aria-valuetext', `${pct} percent split`);
      const ratioEl = brandPanelEl.querySelector<HTMLElement>('[data-grade-ratio]');
      if (ratioEl) {
        ratioEl.textContent = `Split ${pct}%`;
      }
    },

    updateHeroReadout(readout: HeroOpticalReadout): void {
      if (!heroReadoutEl) return;
      heroReadoutEl.textContent = readout.dragging
        ? `IOR ${readout.ior.toFixed(2)} · X ${readout.offsetX.toFixed(2)} · Y ${readout.offsetY.toFixed(2)}`
        : `IOR ${readout.ior.toFixed(2)} · Drag prism`;
    },

    setCopyFeedback(copied: boolean): void {
      if (!copyEmailBtn) return;
      copyEmailBtn.textContent = copied ? 'Copied' : 'Copy';
      copyEmailBtn.dataset.copied = copied ? 'true' : 'false';
    },
  };
}
