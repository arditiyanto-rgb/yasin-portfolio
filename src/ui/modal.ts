import type { ModalController, ProjectWork } from '../data/types.ts';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Accessible Case Study Modal Controller.
 * Guarantees role="dialog", Escape dismissal, backdrop click dismissal, and focus restoration.
 */
export function createCaseStudyModal(host: HTMLElement): ModalController {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.hidden = true;
  backdrop.dataset.caseModalBackdrop = 'true';

  const dialog = document.createElement('div');
  dialog.className = 'modal-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'case-modal-title');
  dialog.setAttribute('tabindex', '-1');
  dialog.dataset.caseModal = 'true';

  backdrop.appendChild(dialog);
  host.appendChild(backdrop);

  let openState = false;
  let lastTrigger: HTMLElement | null = null;

  function renderProject(project: ProjectWork): void {
    const deliverables = project.deliverables
      .map((item) => `<span class="tag">${escapeHtml(item)}</span>`)
      .join('');
    const tools = project.tools.map((item) => `<span class="tag">${escapeHtml(item)}</span>`).join('');
    const swatches = project.visualSpec.palette
      .map(
        (hex) =>
          `<span class="swatch"><span class="swatch__chip" style="background:${escapeHtml(hex)}"></span>${escapeHtml(hex)}</span>`,
      )
      .join('');

    dialog.innerHTML = `
      <div class="modal-dialog__head">
        <div>
          <p class="section__kicker">${escapeHtml(project.brand)} / ${escapeHtml(project.category)} / ${escapeHtml(project.year)}</p>
          <h2 id="case-modal-title" class="section__title">${escapeHtml(project.title)}</h2>
          <p class="section__lead">${escapeHtml(project.summary)}</p>
        </div>
        <button type="button" class="btn" data-case-modal-close="true" aria-label="Close case study">Close</button>
      </div>
      <div class="modal-dialog__grid">
        <div class="panel-card">
          <p class="section__kicker">Challenge</p>
          <p>${escapeHtml(project.challenge)}</p>
        </div>
        <div class="panel-card">
          <p class="section__kicker">Craft Approach</p>
          <p>${escapeHtml(project.craftApproach)}</p>
        </div>
        <div class="panel-card">
          <p class="section__kicker">Lighting &amp; Color (${project.visualSpec.lightingKelvin}K)</p>
          <p>${escapeHtml(project.lightingAndColor)}</p>
          <div class="swatch-row">${swatches}</div>
        </div>
        <div class="panel-card">
          <p class="section__kicker">Role &amp; Deliverables</p>
          <p>${escapeHtml(project.role)}</p>
          <div class="tag-list">${deliverables}</div>
          <p class="section__kicker" style="margin-top:12px;">Tools</p>
          <div class="tag-list">${tools}</div>
        </div>
      </div>
    `;

    const closeBtn = dialog.querySelector<HTMLButtonElement>('[data-case-modal-close]');
    closeBtn?.addEventListener('click', () => close());
  }

  function open(project: ProjectWork, triggerEl?: HTMLElement | null): void {
    lastTrigger = triggerEl ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    renderProject(project);
    backdrop.hidden = false;
    openState = true;
    document.body.classList.add('modal-open');

    const closeBtn = dialog.querySelector<HTMLButtonElement>('[data-case-modal-close]');
    if (closeBtn) {
      closeBtn.focus();
    } else {
      dialog.focus();
    }
  }

  function close(): void {
    if (!openState) return;
    backdrop.hidden = true;
    openState = false;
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
    if (event.key === 'Escape' && openState) {
      event.preventDefault();
      close();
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
