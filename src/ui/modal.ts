import type { ModalController, ProjectWork } from '../data/types.ts';

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{6,20}$/;

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Accessible Case Study Modal Controller.
 * Provides role="dialog", aria-modal="true", focus trap, Escape and backdrop dismissal,
 * clean body scroll locking, click-to-play YouTube commercial embeds (zero external traffic
 * until user clicks play), immediate iframe teardown on close, and exact focus restoration.
 */
export function createCaseStudyModal(host: HTMLElement): ModalController {
  const backdrop = document.createElement('div');
  backdrop.className = 'case-modal-backdrop';
  backdrop.hidden = true;
  backdrop.dataset.caseModalBackdrop = 'true';

  const dialog = document.createElement('div');
  dialog.className = 'case-modal';
  dialog.dataset.caseModal = 'true';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'case-modal-title');
  dialog.setAttribute('tabindex', '-1');

  backdrop.appendChild(dialog);
  host.appendChild(backdrop);

  let openState = false;
  let lastTrigger: HTMLElement | null = null;
  let prevBodyOverflow = '';

  function getFocusableElements(): HTMLElement[] {
    return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      (el) => !el.hasAttribute('disabled') && el.offsetParent !== null,
    );
  }

  function clearActiveEmbed(): void {
    dialog.querySelectorAll('iframe').forEach((frame) => {
      frame.src = 'about:blank';
      frame.remove();
    });
  }

  function renderProject(project: ProjectWork): void {
    clearActiveEmbed();

    const youtubeId =
      project.youtubeId && YOUTUBE_ID_RE.test(project.youtubeId) ? project.youtubeId : null;

    const swatchesHtml = project.visualSpec.palette
      .map(
        (hex) => `
          <span class="swatch">
            <span class="swatch__chip" style="background-color:${esc(hex)}"></span>
            <span class="swatch__hex">${esc(hex)}</span>
          </span>
        `,
      )
      .join('');

    const deliverablesHtml = project.deliverables
      .map((item) => `<li class="case-modal__list-item">${esc(item)}</li>`)
      .join('');

    const toolsHtml = project.tools
      .map((item) => `<li class="case-modal__list-item">${esc(item)}</li>`)
      .join('');

    const plateHtml = project.visualSpec.posterSrc
      ? `<img
          class="case-modal__img"
          src="${esc(project.visualSpec.posterSrc)}"
          alt="${esc(project.visualSpec.posterAlt)}"
          decoding="async"
        />`
      : `<div class="case-modal__plate-fallback">
          <span>${esc(project.brand)} · ${project.visualSpec.lightingKelvin}K · ${esc(project.visualSpec.mood)}</span>
        </div>`;

    const playButtonHtml = youtubeId
      ? `<button
          type="button"
          class="case-modal__play-btn"
          data-modal-play="true"
          aria-label="Play commercial: ${esc(project.title)}"
        >
          <svg class="play-icon" viewBox="0 0 14 14" aria-hidden="true">
            <polygon points="3,1.5 12.5,7 3,12.5" fill="currentColor" />
          </svg>
          <span>Play commercial</span>
        </button>`
      : '';

    const watchExternalHtml = project.videoUrl
      ? `<a
          class="btn-ghost case-modal__ext"
          href="${esc(project.videoUrl)}"
          target="_blank"
          rel="noopener noreferrer"
        >
          <span>Watch on YouTube</span>
          <svg class="ext-icon" viewBox="0 0 14 14" aria-hidden="true">
            <path d="M4.5 3.5H10.5V9.5M10.2 3.8L3.5 10.5" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="square" />
          </svg>
        </a>`
      : '';

    const provenanceHtml = project.visualSpec.provenanceNote
      ? `<p class="plate-note case-modal__provenance">${esc(project.visualSpec.provenanceNote)}</p>`
      : '';

    dialog.innerHTML = `
      <div class="case-modal__bar">
        <div class="case-modal__meta">
          <span>${esc(project.brand)}</span>
          <span class="tabular">${esc(project.year)}</span>
          <span class="tabular">${project.visualSpec.lightingKelvin}K</span>
          <span>${esc(project.role)}</span>
        </div>
        <div class="case-modal__bar-actions">
          ${watchExternalHtml}
          <button
            type="button"
            class="btn-ghost case-modal__close"
            data-modal-close="true"
            aria-label="Close case study"
          >
            Close
          </button>
        </div>
      </div>

      <div
        class="case-modal__media case-modal__plate crop-frame"
        data-playing="false"
        style="background-color:${esc(project.visualSpec.primaryColor)}"
      >
        <span class="crop-mark crop-mark--tl" aria-hidden="true"></span>
        <span class="crop-mark crop-mark--tr" aria-hidden="true"></span>
        <span class="crop-mark crop-mark--bl" aria-hidden="true"></span>
        <span class="crop-mark crop-mark--br" aria-hidden="true"></span>
        <div class="case-modal__stage" data-modal-stage="true">
          ${plateHtml}
          ${playButtonHtml}
        </div>
      </div>

      <header class="case-modal__header">
        <h2 id="case-modal-title" class="case-modal__title">${esc(project.title)}</h2>
        <p class="case-modal__summary">${esc(project.summary)}</p>
      </header>

      <div class="case-modal__specs">
        <div class="case-modal__columns">
          <div class="case-modal__block">
            <h3 class="case-modal__label">Project brief</h3>
            <p class="case-modal__text">${esc(project.challenge)}</p>
          </div>

          <div class="case-modal__block">
            <h3 class="case-modal__label">Craft approach</h3>
            <p class="case-modal__text">${esc(project.craftApproach)}</p>
          </div>
        </div>

        <div class="case-modal__block">
          <h3 class="case-modal__label">Lighting and color (${project.visualSpec.lightingKelvin}K · ${esc(project.visualSpec.mood)})</h3>
          <p class="case-modal__text">${esc(project.lightingAndColor)}</p>
          <div class="swatches">${swatchesHtml}</div>
        </div>

        <div class="case-modal__columns">
          <div class="case-modal__block">
            <h3 class="case-modal__label">Deliverables</h3>
            <ul class="case-modal__list">${deliverablesHtml}</ul>
          </div>
          <div class="case-modal__block">
            <h3 class="case-modal__label">Tools</h3>
            <ul class="case-modal__list">${toolsHtml}</ul>
          </div>
        </div>
      </div>

      ${provenanceHtml}
    `;

    const plateImg = dialog.querySelector<HTMLImageElement>('.case-modal__img');
    plateImg?.addEventListener('error', () => {
      plateImg.style.display = 'none';
    });

    const playBtn = dialog.querySelector<HTMLButtonElement>('[data-modal-play]');
    const mediaBox = dialog.querySelector<HTMLElement>('.case-modal__plate');
    const stage = dialog.querySelector<HTMLElement>('[data-modal-stage]');
    if (playBtn && stage && youtubeId) {
      playBtn.addEventListener('click', () => {
        const iframe = document.createElement('iframe');
        iframe.className = 'case-modal__iframe';
        iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(youtubeId)}?autoplay=1&rel=0`;
        iframe.title = `${project.title} commercial video`;
        iframe.setAttribute(
          'allow',
          'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
        );
        iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
        iframe.allowFullscreen = true;

        stage.innerHTML = '';
        stage.appendChild(iframe);
        if (mediaBox) {
          mediaBox.dataset.playing = 'true';
        }
        (dialog.querySelector<HTMLButtonElement>('[data-modal-close]') ?? dialog).focus();
      });
    }

    const closeBtn = dialog.querySelector<HTMLButtonElement>('[data-modal-close]');
    closeBtn?.addEventListener('click', () => close());
  }

  function open(project: ProjectWork, triggerEl?: HTMLElement | null): void {
    if (!openState) {
      lastTrigger =
        triggerEl ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      prevBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      document.body.classList.add('modal-open');
    }

    renderProject(project);
    backdrop.hidden = false;
    openState = true;
    dialog.scrollTop = 0;

    const closeBtn = dialog.querySelector<HTMLButtonElement>('[data-modal-close]');
    if (closeBtn) {
      closeBtn.focus();
    } else {
      dialog.focus();
    }
  }

  function close(): void {
    if (!openState) return;
    clearActiveEmbed();
    dialog.innerHTML = '';
    backdrop.hidden = true;
    openState = false;
    document.body.style.overflow = prevBodyOverflow;
    document.body.classList.remove('modal-open');

    if (lastTrigger && document.contains(lastTrigger)) {
      lastTrigger.focus();
    }
    lastTrigger = null;
  }

  const onBackdropClick = (event: MouseEvent): void => {
    if (event.target === backdrop) {
      close();
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!openState) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }

    if (event.key === 'Tab') {
      const focusables = getFocusableElements();
      if (focusables.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (!first || !last) return;

      if (event.shiftKey) {
        if (active === first || active === dialog || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  backdrop.addEventListener('click', onBackdropClick);
  document.addEventListener('keydown', onKeyDown);

  return {
    open,
    close,
    isOpen(): boolean {
      return openState;
    },
    destroy(): void {
      close();
      backdrop.removeEventListener('click', onBackdropClick);
      document.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
    },
  };
}
