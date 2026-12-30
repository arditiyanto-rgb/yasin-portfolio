import type {
  AppState,
  BrandWorld,
  GradeLookAdjustments,
  HeroOpticalReadout,
  OpticalBenchPreset,
  OpticalParamSpec,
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function rangePct(value: number, min: number, max: number): string {
  if (max <= min) return '0';
  return clamp((value - min) / (max - min), 0, 1).toFixed(4);
}

const CROP_MARKS = `
  <span class="crop-mark crop-mark--tl" aria-hidden="true"></span>
  <span class="crop-mark crop-mark--tr" aria-hidden="true"></span>
  <span class="crop-mark crop-mark--bl" aria-hidden="true"></span>
  <span class="crop-mark crop-mark--br" aria-hidden="true"></span>
`;

const WORK_FILTERS: readonly { id: string; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'commercial', label: 'Commercial' },
  { id: 'color-light', label: 'Color & Light' },
  { id: 'systems', label: 'Systems' },
];

const FALLBACK_OPTICAL_PRESETS: readonly OpticalBenchPreset[] = [
  {
    id: 'chromatic-glass',
    label: 'Chromatic Glass',
    caption: 'Fluted cylindrical refraction splitting RGB channels across optical glass ribs.',
    params: [
      { key: 'paramA', label: 'Flutes', min: 8, max: 48, step: 1, defaultValue: 26, decimals: 0 },
      { key: 'paramB', label: 'Dispersion', min: 0, max: 0.16, step: 0.005, defaultValue: 0.07, decimals: 3 },
      { key: 'paramC', label: 'Frost', min: 0, max: 0.12, step: 0.005, defaultValue: 0.02, decimals: 3 },
    ],
  },
  {
    id: 'anamorphic-halation',
    label: 'Anamorphic Halation',
    caption: 'Horizontal cinema lens flare with crimson-amber 35mm highlight scatter.',
    params: [
      { key: 'paramA', label: 'Bloom', min: 0, max: 1, step: 0.02, defaultValue: 0.62, decimals: 2 },
      { key: 'paramB', label: 'Streak', min: 0, max: 1, step: 0.02, defaultValue: 0.48, decimals: 2 },
      { key: 'paramC', label: 'Threshold', min: 0.2, max: 0.95, step: 0.02, defaultValue: 0.58, decimals: 2 },
    ],
  },
  {
    id: 'liquid-aperture',
    label: 'Liquid Aperture',
    caption: 'Sculpted metallic iris blades bending studio light through reflective chrome.',
    params: [
      { key: 'paramA', label: 'Blades', min: 5, max: 12, step: 1, defaultValue: 8, decimals: 0 },
      { key: 'paramB', label: 'Chrome', min: 0, max: 1, step: 0.02, defaultValue: 0.78, decimals: 2 },
      { key: 'paramC', label: 'Warp', min: 0, max: 1, step: 0.02, defaultValue: 0.34, decimals: 2 },
    ],
  },
  {
    id: 'celluloid-grain',
    label: 'Celluloid Grain',
    caption: 'Luminance-weighted 35mm ISO film grain paired with optical halftone contrast.',
    params: [
      { key: 'paramA', label: 'ISO Grain', min: 0, max: 1, step: 0.02, defaultValue: 0.38, decimals: 2 },
      { key: 'paramB', label: 'Halftone', min: 0, max: 1, step: 0.02, defaultValue: 0.45, decimals: 2 },
      { key: 'paramC', label: 'Contrast', min: 0.8, max: 1.6, step: 0.02, defaultValue: 1.18, decimals: 2 },
    ],
  },
];

function isSystemsWork(work: ProjectWork): boolean {
  const hay = `${work.id} ${work.slug} ${work.brand} ${work.category} ${work.title}`.toLowerCase();
  return /system|pipeline|automation|engineering|tooling/.test(hay);
}

function matchesWorkFilter(work: ProjectWork, filter: string): boolean {
  if (filter === 'all') return true;
  const cat = work.category.toLowerCase();
  if (filter === 'systems') return cat.includes('system') || isSystemsWork(work);
  if (filter === 'color-light') return cat.includes('color') || cat.includes('light');
  if (filter === 'commercial') return cat.includes('commercial');
  return true;
}

function formatKelvinOffset(offset: number): string {
  const rounded = Math.round(offset);
  if (rounded > 0) return `+${rounded}K`;
  if (rounded < 0) return `${rounded}K`;
  return '0K';
}

function formatOpticalParam(spec: OpticalParamSpec, value: number): string {
  const decimals = spec.decimals ?? (spec.step >= 1 ? 0 : 2);
  const formatted = value.toFixed(decimals);
  return spec.unit ? `${formatted}${spec.unit}` : formatted;
}

function renderPlateImg(work: ProjectWork, priority: 'high' | 'lazy'): string {
  if (!work.visualSpec.posterSrc) {
    return `<div class="work-plate-fallback"><span>${esc(work.brand)} · ${work.visualSpec.lightingKelvin}K</span></div>`;
  }
  const loadAttr = priority === 'high' ? 'fetchpriority="high"' : 'loading="lazy"';
  return `<img
    class="work-plate"
    src="${esc(work.visualSpec.posterSrc)}"
    alt="${esc(work.visualSpec.posterAlt)}"
    ${loadAttr}
    decoding="async"
  />`;
}

function renderFeaturedWorkCard(work: ProjectWork): string {
  return `
    <article class="work-feature crop-frame" data-project-id="${esc(work.id)}">
      ${CROP_MARKS}
      <button
        type="button"
        class="work-card__btn"
        data-project-open="${esc(work.id)}"
        aria-label="Open case study: ${esc(work.title)}"
      >
        <div
          class="work-feature__media"
          style="background-color:${esc(work.visualSpec.primaryColor)}"
        >
          ${renderPlateImg(work, 'high')}
        </div>
        <div class="work-feature__caption">
          <div class="work-meta">
            <span>${esc(work.brand)}</span>
            <span>${esc(work.category)}</span>
            <span class="tabular">${esc(work.year)}</span>
            <span class="tabular">${work.visualSpec.lightingKelvin}K</span>
          </div>
          <div class="work-feature__row">
            <div>
              <h3 class="work-title">${esc(work.title)}</h3>
              <p class="work-summary">${esc(work.summary)}</p>
            </div>
            <span class="work-open-link">Open case study</span>
          </div>
        </div>
      </button>
    </article>
  `;
}

function renderEditorialWorkCard(work: ProjectWork, variant: 'lead' | 'offset' | 'standard'): string {
  const variantClass =
    variant === 'lead'
      ? ' work-card--lead'
      : variant === 'offset'
        ? ' work-card--offset'
        : '';

  return `
    <article class="work-card${variantClass}" data-project-id="${esc(work.id)}">
      <button
        type="button"
        class="work-card__btn"
        data-project-open="${esc(work.id)}"
        aria-label="Open case study: ${esc(work.title)}"
      >
        <div
          class="work-card__media"
          style="background-color:${esc(work.visualSpec.primaryColor)}"
        >
          ${renderPlateImg(work, 'lazy')}
        </div>
        <div class="work-card__body">
          <div class="work-meta">
            <span>${esc(work.brand)}</span>
            <span class="tabular">${esc(work.year)}</span>
            <span class="tabular">${work.visualSpec.lightingKelvin}K</span>
          </div>
          <h3 class="work-title">${esc(work.title)}</h3>
          <p class="work-summary">${esc(work.summary)}</p>
          <span class="work-open-link">Open case study</span>
        </div>
      </button>
    </article>
  `;
}

function renderVisualWorksHtml(works: readonly ProjectWork[]): string {
  if (works.length === 0) {
    return `<p class="plate-note">No projects match this filter.</p>`;
  }

  const first = works[0];
  const pair = works.slice(1, 3);
  const rest = works.slice(3);

  const featureHtml = first ? renderFeaturedWorkCard(first) : '';

  const asymmetricHtml =
    pair.length > 0
      ? `<div class="works-asymmetric">
          ${pair
            .map((work, idx) => renderEditorialWorkCard(work, idx === 0 ? 'lead' : 'offset'))
            .join('')}
        </div>`
      : '';

  const gridHtml =
    rest.length > 0
      ? `<div class="works-editorial-grid">
          ${rest.map((work) => renderEditorialWorkCard(work, 'standard')).join('')}
        </div>`
      : '';

  return `
    ${featureHtml}
    ${asymmetricHtml}
    ${gridHtml}
    <p class="plate-note">
      Lighting and grade study plates. Original studio references matched to each brand visual specification.
    </p>
  `;
}

function renderIndexWorksHtml(works: readonly ProjectWork[]): string {
  const rowsHtml = works
    .map(
      (work) => `
      <tr class="index-row" data-project-id="${esc(work.id)}">
        <td class="index-cell index-cell--year tabular">${esc(work.year)}</td>
        <td class="index-cell index-cell--brand">${esc(work.brand)}</td>
        <td class="index-cell index-cell--title">${esc(work.title)}</td>
        <td class="index-cell index-cell--discipline">${esc(work.category)}</td>
        <td class="index-cell index-cell--kelvin tabular">${work.visualSpec.lightingKelvin}K</td>
        <td class="index-cell index-cell--role">${esc(work.role)}</td>
        <td class="index-cell index-cell--action">
          <button
            type="button"
            class="index-row__btn"
            data-project-open="${esc(work.id)}"
            aria-label="View case study: ${esc(work.title)}"
          >
            View
          </button>
        </td>
      </tr>
    `,
    )
    .join('');

  return `
    <div class="index-table-wrap">
      <table class="index-table">
        <thead>
          <tr class="index-row index-row--head">
            <th scope="col">Year</th>
            <th scope="col">Brand</th>
            <th scope="col">Title</th>
            <th scope="col">Discipline</th>
            <th scope="col">Kelvin</th>
            <th scope="col">Role</th>
            <th scope="col"><span class="sr-only">Action</span></th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
    <p class="plate-note">
      Lighting and grade study plates represent client-restricted shoots until public stills are cleared.
    </p>
  `;
}

function renderBrandPanelHtml(world: BrandWorld): string {
  const swatchesHtml = Object.entries(world.colorTokens)
    .map(
      ([token, hex]) => `
      <span class="swatch">
        <span class="swatch__chip" style="background-color:${esc(hex)}"></span>
        <span class="swatch__name">${esc(token)}</span>
        <span class="swatch__hex">${esc(hex)}</span>
      </span>
    `,
    )
    .join('');

  const principlesHtml = world.editorialPrinciples
    .map((rule) => `<li>${esc(rule)}</li>`)
    .join('');

  return `
    <div class="brand-panel__meta">
      <span>${esc(world.discipline)}</span>
      <span class="tabular">${world.lightingKelvin}K · ${esc(world.lightingMood)}</span>
    </div>
    <p class="brand-panel__tagline">${esc(world.tagline)}</p>
    <p class="brand-panel__desc">${esc(world.description)}</p>
    <div class="swatches">${swatchesHtml}</div>
    <ul class="principles-list">${principlesHtml}</ul>
  `;
}

export interface RenderedApp {
  readonly heroCanvas: HTMLCanvasElement;
  readonly gradeCanvas: HTMLCanvasElement;
  readonly opticalCanvas: HTMLCanvasElement;
  readonly toneCurveHost: HTMLElement;
  updateTheme(theme: ThemeMode): void;
  updateWorkView(mode: WorkViewMode): void;
  updateWorkFilter(category: string): void;
  updateBrandWorld(world: BrandWorld): void;
  updateGradeSplit(ratio: number): void;
  updateGradeAdjustments(adj: GradeLookAdjustments): void;
  updateOpticalPreset(
    preset: OpticalBenchPreset,
    params: { paramA: number; paramB: number; paramC: number },
  ): void;
  updateOpticalParams(
    preset: OpticalBenchPreset,
    params: { paramA: number; paramB: number; paramC: number },
  ): void;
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
  const systemsWork =
    data.works.find((work) => isSystemsWork(work)) ??
    data.works.find((work) => work.featured) ??
    data.works[0];
  const opticalPresets =
    data.opticalPresets && data.opticalPresets.length > 0
      ? data.opticalPresets
      : FALLBACK_OPTICAL_PRESETS;
  const activeOpticalPreset =
    opticalPresets.find((preset) => preset.id === initialState.activeOpticalPresetId) ??
    opticalPresets[0];

  if (!activeWorld || !systemsWork || !activeOpticalPreset) {
    throw new Error('PortfolioData requires brand worlds, works, and optical presets.');
  }

  let currentFilter = initialState.workFilter || 'all';
  let currentWorkView: WorkViewMode = initialState.workView;
  let currentBrand = activeWorld;
  let currentGradeSplit = clamp(initialState.gradeSplit, 0.05, 0.95);

  const initialFilteredWorks = data.works.filter((work) => matchesWorkFilter(work, currentFilter));

  const metricsHtml = data.profile.metrics
    .map(
      (metric) => `
      <div class="metric-item">
        <span class="metric-val tabular">${esc(metric.value)}</span>
        <span class="metric-label">${esc(metric.label)}</span>
      </div>
    `,
    )
    .join('');

  const filterButtonsHtml = WORK_FILTERS.map((item) => {
    const active = item.id === currentFilter;
    return `
      <button
        type="button"
        class="filter-btn"
        data-work-filter="${esc(item.id)}"
        aria-pressed="${active ? 'true' : 'false'}"
        data-active="${active ? 'true' : 'false'}"
      >
        ${esc(item.label)}
      </button>
    `;
  }).join('');

  const brandTabsHtml = data.brandWorlds
    .map((world) => {
      const active = world.id === activeWorld.id;
      return `
        <button
          type="button"
          class="word-tabs__btn"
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

  const opticalPresetButtonsHtml = opticalPresets
    .map((preset) => {
      const active = preset.id === activeOpticalPreset.id;
      return `
        <button
          type="button"
          class="word-tabs__btn"
          role="tab"
          data-optical-preset="${esc(preset.id)}"
          aria-selected="${active ? 'true' : 'false'}"
          data-active="${active ? 'true' : 'false'}"
        >
          ${esc(preset.label)}
        </button>
      `;
    })
    .join('');

  const opticalFadersHtml = activeOpticalPreset.params
    .map((spec) => {
      const currentVal = initialState.opticalParams[spec.key];
      const pct = rangePct(currentVal, spec.min, spec.max);
      return `
        <div class="fader-row" data-optical-row="${esc(spec.key)}">
          <div class="fader-row__head">
            <label class="fader-label" for="optical-${esc(spec.key)}" data-optical-label="${esc(spec.key)}">${esc(spec.label)}</label>
            <output class="fader-val tabular" for="optical-${esc(spec.key)}" data-optical-val="${esc(spec.key)}">${esc(formatOpticalParam(spec, currentVal))}</output>
          </div>
          <input
            id="optical-${esc(spec.key)}"
            type="range"
            class="fader-range"
            data-optical-fader="${esc(spec.key)}"
            min="${spec.min}"
            max="${spec.max}"
            step="${spec.step}"
            value="${currentVal}"
            style="--pct:${pct}"
          />
        </div>
      `;
    })
    .join('');

  const pipelineHtml = data.pipeline
    .map(
      (stage) => `
      <article class="stage-row">
        <div class="stage-num tabular">Stage ${stage.stageNumber}</div>
        <div class="stage-body">
          <h3 class="stage-name">${esc(stage.name)}</h3>
          <p class="stage-summary">${esc(stage.summary)}</p>
        </div>
        <div class="stage-io">
          <span>Input ${esc(stage.inputs.join(', '))}</span>
          <span>Output ${esc(stage.outputs.join(', '))}</span>
        </div>
        <div class="stage-tools">
          ${stage.tools.map((tool) => `<span class="stage-tool">${esc(tool)}</span>`).join('')}
        </div>
      </article>
    `,
    )
    .join('');

  const stackHtml = data.stack
    .map(
      (category) => `
      <div class="stack-col">
        <h3 class="stack-col__title">${esc(category.label)}</h3>
        <p class="stack-col__summary">${esc(category.summary)}</p>
        <ul class="stack-list">
          ${category.items
            .map(
              (item) => `
            <li class="stack-item">
              <span class="stack-item__name">${esc(item.name)}</span>
              <span class="stack-item__role">${esc(item.role)}</span>
            </li>
          `,
            )
            .join('')}
        </ul>
      </div>
    `,
    )
    .join('');

  const timelineHtml = data.timeline
    .map(
      (entry) => `
      <article class="timeline-item">
        <div class="timeline-period tabular">${esc(entry.period)}</div>
        <div class="timeline-body">
          <h3 class="timeline-role">${esc(entry.role)}</h3>
          <p class="timeline-org">${esc(entry.organization)}${entry.location ? ` · ${esc(entry.location)}` : ''}</p>
          <p class="timeline-summary">${esc(entry.summary)}</p>
          ${
            entry.highlights.length > 0
              ? `<ul class="timeline-highlights">
                  ${entry.highlights.map((line) => `<li>${esc(line)}</li>`).join('')}
                </ul>`
              : ''
          }
        </div>
      </article>
    `,
    )
    .join('');

  const systemsPlateSrc = systemsWork.visualSpec.posterSrc ?? './plates/plate-systems.webp';
  const studySpecs: readonly { label: string; value: string }[] = [
    {
      label: 'Capture',
      value:
        'Sony FX3 and Sony A6600 in 10-bit 4:2:2 S-Log3, matched with Apple Log 2 B-cam capture for clean skin and metallic highlight roll-off.',
    },
    {
      label: 'Color pipeline',
      value:
        'DaVinci Resolve Studio 20 Color Space Transform node trees locking exact Kelvin boundaries across Breville, Bose, Swisse, Buds Organics, Hokee, and Byonic Beauty.',
    },
    {
      label: 'Audio mastering',
      value:
        'Earshot LUFS loudness audits, stereo balance, and frame-accurate picture sync verification before multi-ratio export.',
    },
    {
      label: 'Local QA',
      value:
        'Python, FFmpeg NVENC, SQLite FTS5 reference indexing, and automated Google Slides visual checks catching crop bars or palette drift early.',
    },
  ];

  const studySpecsHtml = studySpecs
    .map(
      (row) => `
      <div class="spec-row">
        <dt class="spec-row__label">${esc(row.label)}</dt>
        <dd class="spec-row__val">${esc(row.value)}</dd>
      </div>
    `,
    )
    .join('');

  const themeLabel =
    initialState.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  const splitPct = Math.round(currentGradeSplit * 100);
  const tempPct = rangePct(initialState.gradeAdjustments.temperatureOffset, -1200, 1200);
  const halPct = rangePct(initialState.gradeAdjustments.halation, 0, 1);
  const grainPct = rangePct(initialState.gradeAdjustments.grain, 0, 1);
  const mixPct = rangePct(initialState.gradeAdjustments.intensity, 0, 1);

  root.innerHTML = `
    <header class="topbar">
      <a class="topbar__brand" href="#hero" aria-label="${esc(data.profile.displayName)} home">
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <rect x="2" y="2" width="16" height="16" rx="4" fill="currentColor" />
          <ellipse cx="10" cy="10" rx="2.9" ry="5.2" fill="var(--bg)" />
        </svg>
        <span>${esc(data.profile.displayName)}</span>
      </a>
      <nav class="topbar__nav" aria-label="Primary">
        <a class="topbar__link" href="#works">Work</a>
        <a class="topbar__link" href="#brand-worlds">Grade Lab</a>
        <a class="topbar__link" href="#pipeline">Systems</a>
        <a class="topbar__link" href="#career">Contact</a>
      </nav>
      <button
        type="button"
        class="theme-btn"
        data-theme-toggle="true"
        aria-label="${esc(themeLabel)}"
        aria-pressed="${initialState.theme === 'light' ? 'true' : 'false'}"
        title="Switch color theme (T)"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.25" />
          <path d="M8 2.5a5.5 5.5 0 0 1 0 11Z" fill="currentColor" />
        </svg>
      </button>
    </header>

    <main id="main">
      <section id="hero" class="sec sec-hero" aria-labelledby="hero-heading">
        <div class="hero-stage crop-frame">
          ${CROP_MARKS}
          <h1 id="hero-heading" class="hero-wordmark">${esc(data.profile.displayName)}</h1>
          <canvas
            class="hero-canvas"
            data-hero-canvas="true"
            tabindex="0"
            aria-label="Interactive refractive optical glass over Yasin wordmark"
          ></canvas>
          <p class="hero-optics-hint tabular" data-hero-readout="true" aria-live="off">
            Anamorphic 2x · IOR ${data.heroPreset.ior.toFixed(2)} · Drag
          </p>
        </div>

        <div class="hero-bar">
          <div class="hero-lead">
            <p class="hero-headline">${esc(data.profile.tagline)}</p>
            <p class="hero-sub">${esc(data.profile.summary)}</p>
          </div>
          <div class="hero-actions">
            <a class="btn-primary" href="#works">Selected work</a>
            <a class="link-quiet" href="#brand-worlds">Grade lab</a>
            <a class="link-quiet" href="#pipeline">Pipeline</a>
            <a class="link-quiet" href="#career">Contact</a>
          </div>
        </div>

        <div class="hero-metrics" aria-label="Verified production metrics">
          ${metricsHtml}
        </div>
      </section>

      <section id="works" class="sec sec-works" aria-labelledby="works-heading">
        <div class="sec-head">
          <div class="sec-head__left">
            <h2 id="works-heading" class="sec-title">Selected works</h2>
            <div class="word-switch" role="group" aria-label="Work display mode">
              <button
                type="button"
                class="word-switch__btn"
                data-work-view="visual"
                aria-pressed="${currentWorkView === 'visual' ? 'true' : 'false'}"
                data-active="${currentWorkView === 'visual' ? 'true' : 'false'}"
              >
                Visual
              </button>
              <button
                type="button"
                class="word-switch__btn"
                data-work-view="index"
                aria-pressed="${currentWorkView === 'index' ? 'true' : 'false'}"
                data-active="${currentWorkView === 'index' ? 'true' : 'false'}"
              >
                Index
              </button>
            </div>
          </div>

          <div class="filter-bar" role="group" aria-label="Filter projects by discipline">
            ${filterButtonsHtml}
          </div>
        </div>

        <div
          class="works-wrap"
          data-works-container="true"
          data-mode="${currentWorkView}"
          data-view="${currentWorkView}"
        >
          <div class="works-visual" ${currentWorkView === 'visual' ? '' : 'hidden'}>
            ${renderVisualWorksHtml(initialFilteredWorks)}
          </div>
          <div class="works-index" ${currentWorkView === 'index' ? '' : 'hidden'}>
            ${renderIndexWorksHtml(initialFilteredWorks)}
          </div>
        </div>
      </section>

      <section id="featured-study" class="sec sec-study" aria-labelledby="featured-study-heading">
        <div class="sec-head">
          <div class="sec-head__left">
            <h2 id="featured-study-heading" class="sec-title">Six brands, one color discipline</h2>
          </div>
          <p class="sec-lead">
            Shared camera profiles, DaVinci Resolve node trees, and automated local QA keep six distinct consumer categories consistent from set to delivery.
          </p>
        </div>

        <div class="study-grid">
          <figure class="study-plate crop-frame" style="background-color:${esc(systemsWork.visualSpec.primaryColor)}">
            ${CROP_MARKS}
            <img
              class="study-plate__img"
              src="${esc(systemsPlateSrc)}"
              alt="${esc(systemsWork.visualSpec.posterAlt)}"
              loading="lazy"
              decoding="async"
            />
            <figcaption class="plate-note study-plate__caption">
              Studio pipeline lighting study · 10-bit S-Log3 and Apple Log 2 calibration desk.
            </figcaption>
          </figure>

          <div class="study-specs">
            <dl class="spec-list">
              ${studySpecsHtml}
            </dl>
            <div class="study-specs__actions">
              <button
                type="button"
                class="btn-ghost"
                data-project-open="${esc(systemsWork.id)}"
              >
                Inspect Creative Systems study
              </button>
            </div>
          </div>
        </div>
      </section>

      <section id="brand-worlds" class="sec sec-lab" aria-labelledby="brand-worlds-heading">
        <div class="sec-head">
          <div class="sec-head__left">
            <h2 id="brand-worlds-heading" class="sec-title">Darkroom color-grade lab</h2>
          </div>
          <p class="sec-lead">
            Drag the split bar or adjust the tone curve to compare neutral S-Log3 capture against each calibrated brand world.
          </p>
        </div>

        <div class="lab-stage crop-frame" data-lab-stage="true">
          ${CROP_MARKS}
          <canvas
            class="lab-canvas"
            data-grade-canvas="true"
            aria-label="Live WebGL2 split-screen color grade comparison"
          ></canvas>
          <span class="lab-badge lab-badge--left" aria-hidden="true">S-Log3 Flat</span>
          <span class="lab-badge lab-badge--right tabular" data-lab-brand-badge="true" aria-hidden="true">
            ${esc(activeWorld.name)} · ${activeWorld.lightingKelvin}K
          </span>
          <div class="lab-divider" data-lab-divider="true" style="left:${(currentGradeSplit * 100).toFixed(2)}%">
            <button
              type="button"
              class="lab-handle"
              data-lab-handle="true"
              role="slider"
              aria-label="Compare S-Log3 and graded look"
              aria-valuemin="5"
              aria-valuemax="95"
              aria-valuenow="${splitPct}"
              aria-valuetext="${splitPct} percent graded reveal"
            >
              ||
            </button>
          </div>
        </div>

        <div class="lab-dock">
          <div class="lab-brands">
            <div class="word-tabs" role="tablist" aria-label="Brand visual worlds">
              ${brandTabsHtml}
            </div>
            <div
              class="brand-panel"
              role="tabpanel"
              data-brand-world-panel="true"
              data-active-brand="${esc(activeWorld.id)}"
            >
              ${renderBrandPanelHtml(activeWorld)}
            </div>
          </div>

          <div class="lab-controls">
            <div class="faders">
              <div class="fader-row">
                <div class="fader-row__head">
                  <label class="fader-label" for="grade-temp">Kelvin Shift</label>
                  <output class="fader-val tabular" for="grade-temp" data-grade-val="temperatureOffset">${esc(formatKelvinOffset(initialState.gradeAdjustments.temperatureOffset))}</output>
                </div>
                <input
                  id="grade-temp"
                  type="range"
                  class="fader-range"
                  data-grade-fader="temperatureOffset"
                  min="-1200"
                  max="1200"
                  step="50"
                  value="${initialState.gradeAdjustments.temperatureOffset}"
                  style="--pct:${tempPct}"
                />
              </div>

              <div class="fader-row">
                <div class="fader-row__head">
                  <label class="fader-label" for="grade-halation">Halation</label>
                  <output class="fader-val tabular" for="grade-halation" data-grade-val="halation">${initialState.gradeAdjustments.halation.toFixed(2)}</output>
                </div>
                <input
                  id="grade-halation"
                  type="range"
                  class="fader-range"
                  data-grade-fader="halation"
                  min="0"
                  max="1"
                  step="0.02"
                  value="${initialState.gradeAdjustments.halation}"
                  style="--pct:${halPct}"
                />
              </div>

              <div class="fader-row">
                <div class="fader-row__head">
                  <label class="fader-label" for="grade-grain">35mm Grain</label>
                  <output class="fader-val tabular" for="grade-grain" data-grade-val="grain">${initialState.gradeAdjustments.grain.toFixed(2)}</output>
                </div>
                <input
                  id="grade-grain"
                  type="range"
                  class="fader-range"
                  data-grade-fader="grain"
                  min="0"
                  max="1"
                  step="0.02"
                  value="${initialState.gradeAdjustments.grain}"
                  style="--pct:${grainPct}"
                />
              </div>

              <div class="fader-row">
                <div class="fader-row__head">
                  <label class="fader-label" for="grade-intensity">Look Mix</label>
                  <output class="fader-val tabular" for="grade-intensity" data-grade-val="intensity">${Math.round(initialState.gradeAdjustments.intensity * 100)}%</output>
                </div>
                <input
                  id="grade-intensity"
                  type="range"
                  class="fader-range"
                  data-grade-fader="intensity"
                  min="0"
                  max="1"
                  step="0.02"
                  value="${initialState.gradeAdjustments.intensity}"
                  style="--pct:${mixPct}"
                />
              </div>
            </div>

            <div class="curve-box" data-tone-curve-host="true"></div>
          </div>
        </div>
      </section>

      <section id="optical-bench" class="sec sec-bench" aria-labelledby="optical-bench-heading">
        <div class="sec-head">
          <div class="sec-head__left">
            <h2 id="optical-bench-heading" class="sec-title">Optical shader bench</h2>
          </div>
          <p class="sec-lead">
            Live WebGL2 studies exploring fluted refraction, anamorphic halation, iris reflections, and celluloid grain.
          </p>
        </div>

        <div class="bench-stage crop-frame">
          ${CROP_MARKS}
          <canvas
            class="bench-canvas"
            data-optical-canvas="true"
            aria-label="Interactive WebGL2 optical shader bench"
          ></canvas>
        </div>

        <div class="bench-dock">
          <div class="bench-presets">
            <div class="word-tabs" role="tablist" aria-label="Optical shader presets">
              ${opticalPresetButtonsHtml}
            </div>
            <p class="bench-caption" data-optical-caption="true">${esc(activeOpticalPreset.caption)}</p>
          </div>

          <div class="bench-faders faders">
            ${opticalFadersHtml}
          </div>
        </div>
      </section>

      <section id="pipeline" class="sec sec-pipeline" aria-labelledby="pipeline-heading">
        <div class="sec-head">
          <div class="sec-head__left">
            <h2 id="pipeline-heading" class="sec-title">Six-stage production pipeline</h2>
          </div>
          <p class="sec-lead">
            Each stage clears explicit visual and technical checks before production moves forward.
          </p>
        </div>

        <div class="pipeline-grid">
          ${pipelineHtml}
        </div>
      </section>

      <section id="stack" class="sec sec-stack" aria-labelledby="stack-heading">
        <div class="sec-head">
          <div class="sec-head__left">
            <h2 id="stack-heading" class="sec-title">Craft, gear and engineering stack</h2>
          </div>
          <p class="sec-lead">
            Cinema capture and node-based grading run beside local Python scripts and GPU video pipelines.
          </p>
        </div>

        <div class="stack-grid">
          ${stackHtml}
        </div>
      </section>

      <section id="career" class="sec sec-career" aria-labelledby="career-heading">
        <div class="sec-head">
          <div class="sec-head__left">
            <h2 id="career-heading" class="sec-title">Career timeline and contact</h2>
          </div>
          <p class="sec-lead">
            Ten years in commercial film production, lighting supervision, and local creative automation.
          </p>
        </div>

        <div class="career-grid">
          <div class="timeline" aria-label="Career history">
            ${timelineHtml}
          </div>

          <aside class="contact-block" aria-label="Direct contact">
            <p class="contact-block__status">${esc(data.profile.availability)}</p>
            <p class="contact-block__loc">${esc(data.profile.location)}</p>

            <a class="contact-block__email" href="mailto:${esc(data.profile.email)}">
              ${esc(data.profile.email)}
            </a>

            <div class="contact-block__actions">
              <a class="btn-primary" href="mailto:${esc(data.profile.email)}">Send an email</a>
              <button type="button" class="btn-ghost" data-copy-email="true">Copy email</button>
            </div>
            <p class="sr-only" role="status" aria-live="polite" data-copy-status="true"></p>

            <div class="contact-block__links">
              <a
                class="link-quiet"
                href="${esc(data.profile.github)}"
                target="_blank"
                rel="noopener noreferrer"
              >
                GitHub (${esc(data.profile.github.replace('https://github.com/', '@'))})
              </a>
            </div>

            <p class="contact-block__note">
              Showreel links and additional social profiles are shared directly on request.
            </p>
          </aside>
        </div>
      </section>
    </main>

    <footer class="site-footer">
      <div class="site-footer__inner">
        <span>&copy; 2026 ${esc(data.profile.fullName)}</span>
        <span>${esc(data.profile.location)}</span>
        <span class="site-footer__hint">Press T for theme</span>
        <a class="link-quiet" href="#hero">Back to top</a>
      </div>
    </footer>
  `;

  const heroCanvas = root.querySelector<HTMLCanvasElement>('[data-hero-canvas]');
  const gradeCanvas = root.querySelector<HTMLCanvasElement>('[data-grade-canvas]');
  const opticalCanvas = root.querySelector<HTMLCanvasElement>('[data-optical-canvas]');
  const toneCurveHost = root.querySelector<HTMLElement>('[data-tone-curve-host]');

  if (!heroCanvas || !gradeCanvas || !opticalCanvas || !toneCurveHost) {
    throw new Error('Required interactive mount points failed to render.');
  }

  const themeToggle = root.querySelector<HTMLButtonElement>('[data-theme-toggle]');
  const heroReadout = root.querySelector<HTMLElement>('[data-hero-readout]');
  const worksContainer = root.querySelector<HTMLElement>('[data-works-container]');
  const worksVisual = root.querySelector<HTMLElement>('.works-visual');
  const worksIndex = root.querySelector<HTMLElement>('.works-index');
  const labStage = root.querySelector<HTMLElement>('[data-lab-stage]');
  const labDivider = root.querySelector<HTMLElement>('[data-lab-divider]');
  const labHandle = root.querySelector<HTMLButtonElement>('[data-lab-handle]');
  const labBrandBadge = root.querySelector<HTMLElement>('[data-lab-brand-badge]');
  const brandPanel = root.querySelector<HTMLElement>('[data-brand-world-panel]');
  const opticalCaption = root.querySelector<HTMLElement>('[data-optical-caption]');
  const copyBtn = root.querySelector<HTMLButtonElement>('[data-copy-email]');
  const copyStatus = root.querySelector<HTMLElement>('[data-copy-status]');

  function bindImageFallbacks(scope: ParentNode): void {
    scope.querySelectorAll<HTMLImageElement>('img').forEach((img) => {
      img.addEventListener('error', () => {
        img.style.display = 'none';
      });
    });
  }

  bindImageFallbacks(root);

  themeToggle?.addEventListener('click', () => callbacks.onToggleTheme());

  root.querySelectorAll<HTMLButtonElement>('[data-work-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.workView;
      if (mode === 'visual' || mode === 'index') {
        callbacks.onSelectWorkView(mode);
      }
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-work-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const filter = btn.dataset.workFilter;
      if (filter) {
        callbacks.onSelectWorkFilter(filter);
      }
    });
  });

  root.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    const trigger = target?.closest<HTMLElement>('[data-project-open]');
    if (!trigger) return;
    const projectId = trigger.dataset.projectOpen;
    if (projectId) {
      callbacks.onOpenProject(projectId, trigger);
    }
  });

  const brandTabButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-brand-world]'));
  brandTabButtons.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      const brandId = btn.dataset.brandWorld;
      if (brandId) {
        callbacks.onSelectBrandWorld(brandId);
      }
    });
    btn.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 1 : -1;
      const nextBtn = brandTabButtons[(idx + delta + brandTabButtons.length) % brandTabButtons.length];
      if (!nextBtn) return;
      nextBtn.focus();
      const brandId = nextBtn.dataset.brandWorld;
      if (brandId) callbacks.onSelectBrandWorld(brandId);
    });
  });

  let draggingSplit = false;
  let splitPointerId: number | null = null;

  function updateSplitFromClientX(clientX: number): void {
    if (!labStage) return;
    const rect = labStage.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = clamp((clientX - rect.left) / rect.width, 0.05, 0.95);
    callbacks.onGradeSplitChange(Math.round(ratio * 1000) / 1000);
  }

  if (labStage) {
    labStage.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      draggingSplit = true;
      splitPointerId = event.pointerId;
      try {
        labStage.setPointerCapture(event.pointerId);
      } catch {
        // Ignore synthetic events
      }
      updateSplitFromClientX(event.clientX);
    });

    labStage.addEventListener('pointermove', (event) => {
      if (!draggingSplit || splitPointerId !== event.pointerId) return;
      updateSplitFromClientX(event.clientX);
    });

    const endSplitDrag = (event: PointerEvent): void => {
      if (splitPointerId !== event.pointerId) return;
      draggingSplit = false;
      splitPointerId = null;
      try {
        if (labStage.hasPointerCapture(event.pointerId)) {
          labStage.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore
      }
    };

    labStage.addEventListener('pointerup', endSplitDrag);
    labStage.addEventListener('pointercancel', endSplitDrag);
  }

  labHandle?.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 0.1 : 0.02;
    let next: number | null = null;
    if (event.key === 'ArrowLeft') {
      next = clamp(currentGradeSplit - step, 0.05, 0.95);
    } else if (event.key === 'ArrowRight') {
      next = clamp(currentGradeSplit + step, 0.05, 0.95);
    } else if (event.key === 'Home') {
      next = 0.05;
    } else if (event.key === 'End') {
      next = 0.95;
    }
    if (next !== null) {
      event.preventDefault();
      callbacks.onGradeSplitChange(Math.round(next * 1000) / 1000);
    }
  });

  root.querySelectorAll<HTMLInputElement>('[data-grade-fader]').forEach((input) => {
    input.addEventListener('input', () => {
      const key = input.dataset.gradeFader;
      const value = Number.parseFloat(input.value);
      if (Number.isNaN(value)) return;
      if (
        key === 'temperatureOffset' ||
        key === 'halation' ||
        key === 'grain' ||
        key === 'intensity'
      ) {
        callbacks.onGradeAdjustChange({ [key]: value });
      }
    });
  });

  const opticalTabButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-optical-preset]'));
  opticalTabButtons.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      const presetId = btn.dataset.opticalPreset as OpticalBenchPreset['id'] | undefined;
      if (presetId) {
        callbacks.onSelectOpticalPreset(presetId);
      }
    });
    btn.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 1 : -1;
      const nextBtn = opticalTabButtons[(idx + delta + opticalTabButtons.length) % opticalTabButtons.length];
      if (!nextBtn) return;
      nextBtn.focus();
      const presetId = nextBtn.dataset.opticalPreset as OpticalBenchPreset['id'] | undefined;
      if (presetId) callbacks.onSelectOpticalPreset(presetId);
    });
  });

  root.querySelectorAll<HTMLInputElement>('[data-optical-fader]').forEach((input) => {
    input.addEventListener('input', () => {
      const key = input.dataset.opticalFader;
      const value = Number.parseFloat(input.value);
      if (Number.isNaN(value)) return;
      if (key === 'paramA' || key === 'paramB' || key === 'paramC') {
        callbacks.onOpticalParamChange(key, value);
      }
    });
  });

  copyBtn?.addEventListener('click', () => callbacks.onCopyEmail());

  function rerenderWorks(): void {
    const filtered = data.works.filter((work) => matchesWorkFilter(work, currentFilter));
    if (worksVisual) {
      worksVisual.innerHTML = renderVisualWorksHtml(filtered);
      bindImageFallbacks(worksVisual);
    }
    if (worksIndex) {
      worksIndex.innerHTML = renderIndexWorksHtml(filtered);
    }
  }

  function syncOpticalFaderOutputs(
    preset: OpticalBenchPreset,
    params: { paramA: number; paramB: number; paramC: number },
  ): void {
    for (const spec of preset.params) {
      const val = params[spec.key];
      const input = root.querySelector<HTMLInputElement>(`[data-optical-fader="${spec.key}"]`);
      const output = root.querySelector<HTMLElement>(`[data-optical-val="${spec.key}"]`);
      if (input) {
        input.value = String(val);
        input.style.setProperty('--pct', rangePct(val, spec.min, spec.max));
      }
      if (output) {
        output.textContent = formatOpticalParam(spec, val);
      }
    }
  }

  return {
    heroCanvas,
    gradeCanvas,
    opticalCanvas,
    toneCurveHost,

    updateTheme(theme: ThemeMode): void {
      if (!themeToggle) return;
      themeToggle.setAttribute('aria-pressed', theme === 'light' ? 'true' : 'false');
      themeToggle.setAttribute(
        'aria-label',
        theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
      );
    },

    updateWorkView(mode: WorkViewMode): void {
      currentWorkView = mode;
      if (worksContainer) {
        worksContainer.dataset.mode = mode;
        worksContainer.dataset.view = mode;
      }
      if (worksVisual) {
        worksVisual.hidden = mode !== 'visual';
      }
      if (worksIndex) {
        worksIndex.hidden = mode !== 'index';
      }
      root.querySelectorAll<HTMLButtonElement>('[data-work-view]').forEach((btn) => {
        const active = btn.dataset.workView === mode;
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.dataset.active = active ? 'true' : 'false';
      });
    },

    updateWorkFilter(category: string): void {
      currentFilter = category;
      root.querySelectorAll<HTMLButtonElement>('[data-work-filter]').forEach((btn) => {
        const active = btn.dataset.workFilter === category;
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.dataset.active = active ? 'true' : 'false';
      });
      rerenderWorks();
    },

    updateBrandWorld(world: BrandWorld): void {
      currentBrand = world;
      brandTabButtons.forEach((btn) => {
        const active = btn.dataset.brandWorld === world.id;
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        btn.dataset.active = active ? 'true' : 'false';
      });

      if (brandPanel) {
        brandPanel.dataset.activeBrand = world.id;
        brandPanel.innerHTML = renderBrandPanelHtml(world);
      }
      if (labBrandBadge) {
        labBrandBadge.textContent = `${world.name} · ${world.lightingKelvin}K`;
      }
    },

    updateGradeSplit(ratio: number): void {
      currentGradeSplit = clamp(ratio, 0.05, 0.95);
      const pct = Math.round(currentGradeSplit * 100);
      if (labDivider) {
        labDivider.style.left = `${(currentGradeSplit * 100).toFixed(2)}%`;
      }
      if (labHandle) {
        labHandle.setAttribute('aria-valuenow', String(pct));
        labHandle.setAttribute('aria-valuetext', `${pct} percent graded reveal`);
      }
    },

    updateGradeAdjustments(adj: GradeLookAdjustments): void {
      const tempInput = root.querySelector<HTMLInputElement>('[data-grade-fader="temperatureOffset"]');
      const tempOut = root.querySelector<HTMLElement>('[data-grade-val="temperatureOffset"]');
      if (tempInput) {
        tempInput.value = String(adj.temperatureOffset);
        tempInput.style.setProperty('--pct', rangePct(adj.temperatureOffset, -1200, 1200));
      }
      if (tempOut) tempOut.textContent = formatKelvinOffset(adj.temperatureOffset);

      const halInput = root.querySelector<HTMLInputElement>('[data-grade-fader="halation"]');
      const halOut = root.querySelector<HTMLElement>('[data-grade-val="halation"]');
      if (halInput) {
        halInput.value = String(adj.halation);
        halInput.style.setProperty('--pct', rangePct(adj.halation, 0, 1));
      }
      if (halOut) halOut.textContent = adj.halation.toFixed(2);

      const grainInput = root.querySelector<HTMLInputElement>('[data-grade-fader="grain"]');
      const grainOut = root.querySelector<HTMLElement>('[data-grade-val="grain"]');
      if (grainInput) {
        grainInput.value = String(adj.grain);
        grainInput.style.setProperty('--pct', rangePct(adj.grain, 0, 1));
      }
      if (grainOut) grainOut.textContent = adj.grain.toFixed(2);

      const mixInput = root.querySelector<HTMLInputElement>('[data-grade-fader="intensity"]');
      const mixOut = root.querySelector<HTMLElement>('[data-grade-val="intensity"]');
      if (mixInput) {
        mixInput.value = String(adj.intensity);
        mixInput.style.setProperty('--pct', rangePct(adj.intensity, 0, 1));
      }
      if (mixOut) mixOut.textContent = `${Math.round(adj.intensity * 100)}%`;

      if (labBrandBadge) {
        const effectiveKelvin = Math.max(
          2200,
          Math.round(currentBrand.lightingKelvin + adj.temperatureOffset),
        );
        labBrandBadge.textContent = `${currentBrand.name} · ${effectiveKelvin}K`;
      }
    },

    updateOpticalPreset(
      preset: OpticalBenchPreset,
      params: { paramA: number; paramB: number; paramC: number },
    ): void {
      opticalTabButtons.forEach((btn) => {
        const active = btn.dataset.opticalPreset === preset.id;
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        btn.dataset.active = active ? 'true' : 'false';
      });
      if (opticalCaption) {
        opticalCaption.textContent = preset.caption;
      }
      for (const spec of preset.params) {
        const label = root.querySelector<HTMLElement>(`[data-optical-label="${spec.key}"]`);
        const input = root.querySelector<HTMLInputElement>(`[data-optical-fader="${spec.key}"]`);
        if (label) label.textContent = spec.label;
        if (input) {
          input.min = String(spec.min);
          input.max = String(spec.max);
          input.step = String(spec.step);
        }
      }
      syncOpticalFaderOutputs(preset, params);
    },

    updateOpticalParams(
      preset: OpticalBenchPreset,
      params: { paramA: number; paramB: number; paramC: number },
    ): void {
      syncOpticalFaderOutputs(preset, params);
    },

    updateHeroReadout(readout: HeroOpticalReadout): void {
      if (!heroReadout) return;
      const sx =
        readout.offsetX >= 0 ? `+${readout.offsetX.toFixed(2)}` : readout.offsetX.toFixed(2);
      const sy =
        readout.offsetY >= 0 ? `+${readout.offsetY.toFixed(2)}` : readout.offsetY.toFixed(2);
      const compact = window.innerWidth <= 640;
      if (compact) {
        heroReadout.textContent = readout.dragging
          ? `IOR ${readout.ior.toFixed(2)} · ${sx}, ${sy}`
          : `IOR ${readout.ior.toFixed(2)} · Drag prism`;
        return;
      }
      const modeText = readout.dragging
        ? `Dragging (${sx}, ${sy})`
        : `Axis ${sx}, ${sy} · Drag prism`;
      heroReadout.textContent = `Anamorphic 2x · IOR ${readout.ior.toFixed(2)} · ${modeText}`;
    },

    setCopyFeedback(copied: boolean): void {
      if (copyBtn) {
        copyBtn.textContent = copied ? 'Copied' : 'Copy email';
        copyBtn.dataset.copied = copied ? 'true' : 'false';
      }
      if (copyStatus) {
        copyStatus.textContent = copied ? 'Email address copied.' : '';
      }
    },
  };
}
