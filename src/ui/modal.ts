import type { ModalController, PublishedFilm } from '../data/types.ts';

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
 * Sleek Bleed Cinema Lightbox Modal.
 * Click-to-play youtube-nocookie.com embed with strict focus retention on [data-modal-close]
 * so Escape always closes immediately, tears down the iframe, and restores focus cleanly.
 */
export function createCinemaModal(host: HTMLElement): ModalController {
  const backdrop = document.createElement('div');
  backdrop.className = 'cinema-modal-backdrop';
  backdrop.hidden = true;
  backdrop.dataset.caseModalBackdrop = 'true';

  const dialog = document.createElement('div');
  dialog.className = 'cinema-modal bl-trim';
  dialog.dataset.caseModal = 'true';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'cinema-modal-title');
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

  function renderFilm(film: PublishedFilm): void {
    clearActiveEmbed();
    const youtubeId = YOUTUBE_ID_RE.test(film.youtubeId) ? film.youtubeId : null;

    dialog.innerHTML = `
      <span class="bl-crop bl-crop--tl" aria-hidden="true"></span>
      <span class="bl-crop bl-crop--tr" aria-hidden="true"></span>
      <span class="bl-crop bl-crop--bl" aria-hidden="true"></span>
      <span class="bl-crop bl-crop--br" aria-hidden="true"></span>

      <div class="cinema-modal__bar">
        <div class="cinema-modal__eyebrow tabular">
          <img
            class="bl-logo bl-work-logo bl-logo--${esc(film.brandId)}"
            src="${esc(film.logoSrc)}"
            alt="${esc(film.brand)}"
            decoding="async"
          />
          <span aria-hidden="true">·</span>
          <span>${esc(film.year)}</span>
        </div>
        <button
          type="button"
          class="cinema-modal__close"
          data-modal-close="true"
          aria-label="Close film modal"
        >
          Close
        </button>
      </div>

      <div class="cinema-modal__stage" data-modal-stage="true" data-playing="false">
        <img
          class="cinema-modal__poster"
          src="${esc(film.triptych.centerSrc)}"
          alt="${esc(film.triptych.centerAlt)}"
          decoding="async"
        />
        ${
          youtubeId
            ? `<button
                type="button"
                class="cinema-modal__play"
                data-modal-play="true"
                aria-label="Play ${esc(film.title)}"
              >
                <svg class="icon-play" viewBox="0 0 14 14" aria-hidden="true">
                  <polygon points="3,1.5 12.5,7 3,12.5" fill="currentColor" />
                </svg>
                <span>Play film</span>
              </button>`
            : ''
        }
      </div>

      <div class="cinema-modal__body">
        <h2 id="cinema-modal-title" class="cinema-modal__title">${esc(film.title)}</h2>
        <p class="cinema-modal__summary">${esc(film.summary)}</p>

        <dl class="cinema-modal__specs">
          <div class="cinema-modal__spec">
            <dt>Role</dt>
            <dd>${esc(film.role)}</dd>
          </div>
          <div class="cinema-modal__spec">
            <dt>Camera &amp; Color</dt>
            <dd class="tabular">${esc(film.cameraColorSpec)}</dd>
          </div>
          <div class="cinema-modal__spec">
            <dt>Watch</dt>
            <dd>
              <a
                class="cinema-modal__yt"
                href="${esc(film.youtubeUrl)}"
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>Watch on YouTube</span>
                <svg class="icon-ext" viewBox="0 0 14 14" aria-hidden="true">
                  <path d="M4.5 3.5H10.5V9.5M10.2 3.8L3.5 10.5" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="square" />
                </svg>
              </a>
            </dd>
          </div>
        </dl>
      </div>
    `;

    const playBtn = dialog.querySelector<HTMLButtonElement>('[data-modal-play]');
    const stage = dialog.querySelector<HTMLElement>('[data-modal-stage]');
    const closeBtn = dialog.querySelector<HTMLButtonElement>('[data-modal-close]');

    if (playBtn && stage && youtubeId) {
      playBtn.addEventListener('click', () => {
        const iframe = document.createElement('iframe');
        iframe.className = 'cinema-modal__iframe';
        iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(youtubeId)}?autoplay=1&rel=0`;
        iframe.title = `${film.title} commercial video`;
        iframe.setAttribute(
          'allow',
          'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
        );
        iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
        iframe.allowFullscreen = true;

        stage.innerHTML = '';
        stage.appendChild(iframe);
        stage.dataset.playing = 'true';

        // Keep focus on Close button so Escape always closes immediately
        (closeBtn ?? dialog).focus();
      });
    }

    closeBtn?.addEventListener('click', () => close());
  }

  function open(film: PublishedFilm, triggerEl?: HTMLElement | null): void {
    if (!openState) {
      lastTrigger =
        triggerEl ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      prevBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      document.body.classList.add('modal-open');
    }

    renderFilm(film);
    backdrop.hidden = false;
    openState = true;
    dialog.scrollTop = 0;

    const closeBtn = dialog.querySelector<HTMLButtonElement>('[data-modal-close]');
    (closeBtn ?? dialog).focus();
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
