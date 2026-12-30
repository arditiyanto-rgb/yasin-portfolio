import type {
  AppState,
  BrandWorld,
  PortfolioData,
  ProjectWork,
  SectionCallbacks,
  ThemeMode,
  WorkViewMode,
} from '../data/types.ts';

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderBrandPanelHtml(world: BrandWorld): string {
  const swatches = Object.entries(world.colorTokens)
    .map(
      ([token, hex]) =>
        `<span class="swatch"><span class="swatch__chip" style="background:${esc(hex)}"></span>${esc(token)} ${esc(hex)}</span>`,
    )
    .join('');

  const principles = world.editorialPrinciples
    .map((line) => `<li style="margin-top:6px;color:var(--ink-secondary);">${esc(line)}</li>`)
    .join('');

  return `
    <div>
      <p class="section__kicker">${esc(world.discipline)} / ${world.lightingKelvin}K ${esc(world.lightingMood)}</p>
      <h3 class="work-card__title" style="font-size:24px;margin-bottom:8px;">${esc(world.name)}</h3>
      <p class="section__lead">${esc(world.tagline)}</p>
      <p style="margin-top:12px;color:var(--ink-secondary);">${esc(world.description)}</p>
      <div class="swatch-row">${swatches}</div>
    </div>
    <div>
      <p class="section__kicker">Editorial &amp; Optical Rules</p>
      <ul>${principles}</ul>
    </div>
  `;
}

function renderWorkCard(work: ProjectWork): string {
  const [c0 = '#18181a', c1 = '#222226', c2 = '#e12631'] = work.visualSpec.palette;
  return `
    <article class="work-card" data-project-id="${esc(work.id)}">
      <div
        class="work-card__frame"
        style="background: linear-gradient(135deg, ${esc(c0)} 0%, ${esc(c1)} 62%, ${esc(c2)} 145%);"
      >
        <div class="work-card__meta" style="color:#f3f1ec;">
          <span class="mono tabular">${esc(work.indexCode)} / ${esc(work.brand)}</span>
          <span class="mono tabular">${work.visualSpec.lightingKelvin}K</span>
        </div>
        <span class="mono" style="font-size:12px;color:rgba(243,241,236,0.82);">${esc(work.visualSpec.mood)}</span>
      </div>
      <div class="work-card__body">
        <div class="work-card__meta">
          <span>${esc(work.category)}</span>
          <span class="mono tabular">${esc(work.year)}</span>
        </div>
        <h3 class="work-card__title">${esc(work.title)}</h3>
        <p class="work-card__summary">${esc(work.summary)}</p>
        <div class="work-card__actions">
          <button
            type="button"
            class="btn"
            data-project-open="${esc(work.id)}"
          >
            Inspect Case Study
          </button>
        </div>
      </div>
    </article>
  `;
}

function renderWorkIndexRow(work: ProjectWork): string {
  return `
    <div class="works-index__row" data-project-id="${esc(work.id)}">
      <span class="mono tabular works-index__hide-sm">${esc(work.indexCode)}</span>
      <strong>${esc(work.title)}</strong>
      <span class="works-index__hide-sm">${esc(work.brand)}</span>
      <span class="works-index__hide-sm" style="color:var(--ink-secondary);">${esc(work.category)}</span>
      <span class="mono tabular works-index__hide-sm">${esc(work.year)}</span>
      <button
        type="button"
        class="btn"
        data-project-open="${esc(work.id)}"
      >
        Open
      </button>
    </div>
  `;
}

export interface RenderedApp {
  readonly heroCanvas: HTMLCanvasElement;
  readonly gradeCanvas: HTMLCanvasElement;
  updateTheme(theme: ThemeMode): void;
  updateWorkView(mode: WorkViewMode): void;
  updateBrandWorld(world: BrandWorld): void;
  updateGradeSplit(ratio: number): void;
}

/**
 * Wave 1 semantic 8-section editorial page renderer.
 * Wave 2 UI builder owns this file to refine typography, layout craft, and interaction polish
 * while preserving the documented `data-*` verification contracts.
 */
export function renderPortfolioApp(
  root: HTMLElement,
  data: PortfolioData,
  state: AppState,
  callbacks: SectionCallbacks,
): RenderedApp {
  const activeWorld =
    data.brandWorlds.find((world) => world.id === state.activeBrandId) ?? data.brandWorlds[0];
  const featuredWork = data.works.find((work) => work.featured) ?? data.works[0];

  if (!activeWorld || !featuredWork) {
    throw new Error('PortfolioData requires at least one brand world and one work item.');
  }

  const metricsHtml = data.profile.metrics
    .map(
      (metric) => `
      <div class="metric-card">
        <div class="metric-card__value tabular">${esc(metric.value)}</div>
        <div class="metric-card__label">${esc(metric.label)}</div>
      </div>
    `,
    )
    .join('');

  const brandTabsHtml = data.brandWorlds
    .map((world) => {
      const active = world.id === activeWorld.id;
      return `
        <button
          type="button"
          class="brand-tab"
          role="tab"
          data-brand-world="${esc(world.id)}"
          aria-selected="${active ? 'true' : 'false'}"
          data-active="${active ? 'true' : 'false'}"
        >
          ${esc(world.name)}
        </button>
      `;
    })
    .join('');

  const pipelineHtml = data.pipeline
    .map(
      (stage) => `
      <article class="panel-card">
        <p class="section__kicker tabular">Stage 0${stage.stageNumber} / ${esc(stage.shortLabel)}</p>
        <h3 class="work-card__title">${esc(stage.name)}</h3>
        <p class="work-card__summary">${esc(stage.summary)}</p>
        <div class="tag-list">
          ${stage.tools.map((tool) => `<span class="tag">${esc(tool)}</span>`).join('')}
        </div>
      </article>
    `,
    )
    .join('');

  const stackHtml = data.stack
    .map(
      (category) => `
      <article class="panel-card">
        <p class="section__kicker">${esc(category.label)}</p>
        <p class="work-card__summary">${esc(category.summary)}</p>
        <ul style="margin-top:8px;display:flex;flex-direction:column;gap:8px;">
          ${category.items
            .map(
              (item) => `
            <li style="display:flex;justify-content:space-between;gap:12px;border-top:1px solid var(--hairline);padding-top:8px;font-size:13px;">
              <strong>${esc(item.name)}</strong>
              <span style="color:var(--ink-secondary);">${esc(item.role)}</span>
            </li>
          `,
            )
            .join('')}
        </ul>
      </article>
    `,
    )
    .join('');

  const timelineHtml = data.timeline
    .map(
      (entry) => `
      <article class="panel-card">
        <p class="section__kicker">${esc(entry.period)} / ${esc(entry.organization)}</p>
        <h3 class="work-card__title">${esc(entry.role)}</h3>
        <p class="work-card__summary">${esc(entry.summary)}</p>
        <ul style="margin-top:8px;display:flex;flex-direction:column;gap:6px;color:var(--ink-secondary);font-size:14px;">
          ${entry.highlights.map((item) => `<li>${esc(item)}</li>`).join('')}
        </ul>
      </article>
    `,
    )
    .join('');

  const verifiedSocialsHtml = data.profile.socials
    .filter((social) => social.status === 'verified' && social.url)
    .map(
      (social) => `
      <a class="btn" href="${esc(social.url ?? '#')}" target="_blank" rel="noopener noreferrer">
        ${esc(social.label)}: ${esc(social.handle ?? social.label)}
      </a>
    `,
    )
    .join('');

  root.innerHTML = `
    <header class="site-header">
      <div class="container site-header__inner">
        <a href="#hero" class="brand-mark">
          <span class="brand-mark__dot" aria-hidden="true"></span>
          <span>${esc(data.profile.displayName)}</span>
        </a>
        <nav class="site-nav" aria-label="Primary">
          <a href="#grade-lab">Grade Lab</a>
          <a href="#selected-works">Works</a>
          <a href="#brand-worlds">Brands</a>
          <a href="#pipeline">Pipeline</a>
          <a href="#career-contact">Contact</a>
        </nav>
        <button
          type="button"
          class="btn"
          data-theme-toggle="true"
          aria-label="Toggle color theme"
          aria-pressed="${state.theme === 'light' ? 'true' : 'false'}"
        >
          ${state.theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
        </button>
      </div>
    </header>

    <main id="main">
      <section id="hero" class="section section--hero" aria-labelledby="hero-heading">
        <div class="container">
          <div class="hero-stage">
            <canvas class="hero-stage__canvas" data-hero-canvas="true" aria-hidden="true"></canvas>
            <div class="hero-stage__top">
              <p class="section__kicker">${esc(data.profile.role)} / ${esc(data.profile.location)}</p>
              <span class="mono" style="font-size:12px;color:var(--ink-secondary);">${esc(data.profile.availability)}</span>
            </div>
            <h1 id="hero-heading" class="hero-stage__display">${esc(data.profile.displayName.toUpperCase())}</h1>
            <div class="hero-stage__bottom">
              <p class="section__lead">${esc(data.profile.tagline)}</p>
              <div style="display:flex;flex-wrap:wrap;gap:8px;">
                <a class="btn btn--primary" href="#selected-works">View Selected Works</a>
                <a class="btn" href="#career-contact">Get in Touch</a>
              </div>
            </div>
          </div>
          <div class="hero-metrics">${metricsHtml}</div>
        </div>
      </section>

      <section id="grade-lab" class="section" aria-labelledby="grade-lab-heading">
        <div class="container">
          <div class="section__header">
            <div>
              <p class="section__kicker">01 / Optical Color &amp; Light Lab</p>
              <h2 id="grade-lab-heading" class="section__title">Raw Log vs Brand Grade</h2>
            </div>
            <p class="section__lead">
              Compare neutral camera log against calibrated brand color worlds in real time.
            </p>
          </div>
          <div class="grade-stage">
            <div class="grade-stage__canvas-wrap">
              <canvas class="grade-stage__canvas" data-grade-canvas="true" aria-hidden="true"></canvas>
            </div>
            <div class="grade-stage__bar">
              <span class="mono tabular" data-grade-label="true">
                ${esc(activeWorld.shaderPreset.label)} / ${activeWorld.lightingKelvin}K
              </span>
              <label style="display:flex;align-items:center;gap:10px;flex:1 1 220px;max-width:340px;">
                <span class="mono" style="font-size:11px;color:var(--ink-muted);">SPLIT</span>
                <input
                  type="range"
                  class="grade-stage__slider"
                  data-grade-slider="true"
                  min="10"
                  max="90"
                  value="${Math.round(state.gradeSplit * 100)}"
                  aria-label="Raw versus graded split ratio"
                />
              </label>
            </div>
          </div>
        </div>
      </section>

      <section id="selected-works" class="section" aria-labelledby="selected-works-heading">
        <div class="container">
          <div class="section__header">
            <div>
              <p class="section__kicker">02 / Selected Works</p>
              <h2 id="selected-works-heading" class="section__title">Commercial Film &amp; Production Systems</h2>
            </div>
            <div class="segmented" role="group" aria-label="Work display mode">
              <button
                type="button"
                class="segmented__btn"
                data-work-view="visual"
                aria-pressed="${state.workView === 'visual' ? 'true' : 'false'}"
                data-active="${state.workView === 'visual' ? 'true' : 'false'}"
              >
                Visual
              </button>
              <button
                type="button"
                class="segmented__btn"
                data-work-view="index"
                aria-pressed="${state.workView === 'index' ? 'true' : 'false'}"
                data-active="${state.workView === 'index' ? 'true' : 'false'}"
              >
                Index
              </button>
            </div>
          </div>

          <div data-works-container="true" data-view="${state.workView}">
            <div class="works-grid">
              ${data.works.map(renderWorkCard).join('')}
            </div>
            <div class="works-index" role="region" aria-label="Production index table">
              <div class="works-index__row works-index__row--head">
                <span>No.</span>
                <span>Title</span>
                <span>Brand</span>
                <span>Category</span>
                <span>Year</span>
                <span>Action</span>
              </div>
              ${data.works.map(renderWorkIndexRow).join('')}
            </div>
          </div>
        </div>
      </section>

      <section id="featured-study" class="section" aria-labelledby="featured-study-heading">
        <div class="container">
          <div class="section__header">
            <div>
              <p class="section__kicker">03 / Featured Case Study</p>
              <h2 id="featured-study-heading" class="section__title">${esc(featuredWork.title)}</h2>
            </div>
            <button type="button" class="btn btn--primary" data-project-open="${esc(featuredWork.id)}">
              Open Full Breakdown
            </button>
          </div>
          <div class="grid-2">
            <article class="panel-card">
              <p class="section__kicker">Production Challenge</p>
              <p>${esc(featuredWork.challenge)}</p>
            </article>
            <article class="panel-card">
              <p class="section__kicker">Lighting &amp; Color Architecture</p>
              <p>${esc(featuredWork.lightingAndColor)}</p>
            </article>
          </div>
        </div>
      </section>

      <section id="brand-worlds" class="section" aria-labelledby="brand-worlds-heading">
        <div class="container">
          <div class="section__header">
            <div>
              <p class="section__kicker">04 / Brand Lighting &amp; Color Systems</p>
              <h2 id="brand-worlds-heading" class="section__title">Six Distinct Visual Worlds</h2>
            </div>
            <p class="section__lead">
              Select a brand world to inspect its color tokens, lighting temperature, and editorial rules.
            </p>
          </div>
          <div class="brand-tabs" role="tablist" aria-label="Brand visual worlds">
            ${brandTabsHtml}
          </div>
          <div class="brand-panel" role="tabpanel" data-brand-world-panel="true" data-active-brand="${esc(activeWorld.id)}">
            ${renderBrandPanelHtml(activeWorld)}
          </div>
        </div>
      </section>

      <section id="pipeline" class="section" aria-labelledby="pipeline-heading">
        <div class="container">
          <div class="section__header">
            <div>
              <p class="section__kicker">05 / Creative &amp; AI Workflow</p>
              <h2 id="pipeline-heading" class="section__title">Six-Stage Production Pipeline</h2>
            </div>
            <p class="section__lead">
              End-to-end execution combining visual research, AI previz, set lighting, color grading, and automated multi-format delivery.
            </p>
          </div>
          <div class="grid-3">${pipelineHtml}</div>
        </div>
      </section>

      <section id="craft-stack" class="section" aria-labelledby="craft-stack-heading">
        <div class="container">
          <div class="section__header">
            <div>
              <p class="section__kicker">06 / Craft &amp; Stack</p>
              <h2 id="craft-stack-heading" class="section__title">Cameras, Color &amp; Code</h2>
            </div>
          </div>
          <div class="grid-3">${stackHtml}</div>
        </div>
      </section>

      <section id="career-contact" class="section" aria-labelledby="career-contact-heading">
        <div class="container">
          <div class="section__header">
            <div>
              <p class="section__kicker">07 / Career &amp; Contact</p>
              <h2 id="career-contact-heading" class="section__title">${esc(data.profile.fullName)}</h2>
            </div>
            <p class="section__lead">${esc(data.profile.summary)}</p>
          </div>
          <div class="grid-2">
            <div style="display:flex;flex-direction:column;gap:16px;">${timelineHtml}</div>
            <div class="panel-card" style="justify-content:space-between;">
              <div>
                <p class="section__kicker">Direct Channels</p>
                <p style="margin-top:8px;color:var(--ink-secondary);">
                  Available for commercial direction, lighting &amp; color direction, and creative production engineering.
                </p>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:16px;">
                ${verifiedSocialsHtml}
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>

    <footer class="site-footer">
      <div class="container site-footer__inner">
        <span>&copy; 2026 ${esc(data.profile.fullName)}</span>
        <span class="mono">Zero-framework TypeScript + WebGL2</span>
      </div>
    </footer>
  `;

  const heroCanvas = root.querySelector<HTMLCanvasElement>('[data-hero-canvas]');
  const gradeCanvas = root.querySelector<HTMLCanvasElement>('[data-grade-canvas]');
  const themeToggle = root.querySelector<HTMLButtonElement>('[data-theme-toggle]');
  const worksContainer = root.querySelector<HTMLElement>('[data-works-container]');
  const brandPanel = root.querySelector<HTMLElement>('[data-brand-world-panel]');
  const gradeLabel = root.querySelector<HTMLElement>('[data-grade-label]');
  const gradeSlider = root.querySelector<HTMLInputElement>('[data-grade-slider]');

  if (!heroCanvas || !gradeCanvas) {
    throw new Error('Required WebGL canvas mount points failed to render.');
  }

  themeToggle?.addEventListener('click', () => callbacks.onToggleTheme());

  root.querySelectorAll<HTMLButtonElement>('[data-work-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.workView;
      if (mode === 'visual' || mode === 'index') {
        callbacks.onSelectWorkView(mode);
      }
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-brand-world]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const brandId = btn.dataset.brandWorld;
      if (brandId) {
        callbacks.onSelectBrandWorld(brandId);
      }
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-project-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const projectId = btn.dataset.projectOpen;
      if (projectId) {
        callbacks.onOpenProject(projectId, btn);
      }
    });
  });

  gradeSlider?.addEventListener('input', () => {
    const raw = Number.parseFloat(gradeSlider.value);
    if (!Number.isNaN(raw)) {
      callbacks.onGradeSplitChange(raw / 100);
    }
  });

  return {
    heroCanvas,
    gradeCanvas,
    updateTheme(theme: ThemeMode): void {
      if (themeToggle) {
        themeToggle.textContent = theme === 'dark' ? 'Light Mode' : 'Dark Mode';
        themeToggle.setAttribute('aria-pressed', theme === 'light' ? 'true' : 'false');
      }
    },
    updateWorkView(mode: WorkViewMode): void {
      if (worksContainer) {
        worksContainer.dataset.view = mode;
      }
      root.querySelectorAll<HTMLButtonElement>('[data-work-view]').forEach((btn) => {
        const isActive = btn.dataset.workView === mode;
        btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        btn.dataset.active = isActive ? 'true' : 'false';
      });
    },
    updateBrandWorld(world: BrandWorld): void {
      document.documentElement.style.setProperty('--brand-primary', world.colorTokens.primary);
      document.documentElement.style.setProperty('--brand-accent', world.colorTokens.accent);
      document.documentElement.style.setProperty('--brand-canvas', world.colorTokens.canvas);

      root.querySelectorAll<HTMLButtonElement>('[data-brand-world]').forEach((btn) => {
        const isActive = btn.dataset.brandWorld === world.id;
        btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
        btn.dataset.active = isActive ? 'true' : 'false';
      });

      if (brandPanel) {
        brandPanel.dataset.activeBrand = world.id;
        brandPanel.innerHTML = renderBrandPanelHtml(world);
      }
      if (gradeLabel) {
        gradeLabel.textContent = `${world.shaderPreset.label} / ${world.lightingKelvin}K`;
      }
    },
    updateGradeSplit(ratio: number): void {
      if (gradeSlider) {
        gradeSlider.value = String(Math.round(ratio * 100));
      }
    },
  };
}
