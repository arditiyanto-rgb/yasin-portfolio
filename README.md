# Yassin Arditiyanto — Portfolio

<!-- Wave 3: Finalize copy, live URL, visual preview, and craft notes once Wave 2 lands. -->

## Overview

Personal portfolio for Yassin Arditiyanto (Yasin) — commercial cinematography, color & lighting direction, post-production, and AI creative systems.

Built as a lean zero-framework TypeScript + WebGL2 + handcrafted CSS static site inspired by darkroom precision instruments.

## Architecture

- `src/data/types.ts` — Core domain schemas and controller contracts.
- `src/data/portfolio.ts` — Public-safe portfolio profile, selected works, brand worlds, pipeline stages, stack, and career timeline.
- `src/engine/hero-shader.ts` — Real-time WebGL2 optical glass / typography hero renderer.
- `src/engine/grade-lab.ts` — Interactive WebGL2 lighting & color-grade preview engine.
- `src/ui/sections.ts` — Semantic 8-section editorial page renderer and interactive controls.
- `src/ui/modal.ts` — Accessible case-study modal with Escape dismissal and focus return.
- `src/styles/` — Modular CSS (`tokens.css`, `base.css`, `layout.css`, `components.css`).
- `scripts/verify-portfolio.mjs` — End-to-end build, asset integrity, and headless Chromium verification lever.

## Development

```bash
npm install
npm run dev
npm run typecheck
npm run build
npm run verify -- --shots tmp/verify-shots
```

## Verification Contracts

Interactive DOM hooks verified by `scripts/verify-portfolio.mjs`:

- Theme toggle: `[data-theme-toggle]` toggling `document.documentElement.dataset.theme` (`dark` | `light`) and persisting to `localStorage['yasin-theme']`.
- Work view switcher: `[data-work-view="visual"]` / `[data-work-view="index"]` controlling `[data-works-container]` `data-view`.
- Brand world switcher: `[data-brand-world="<id>"]` updating active state (`aria-selected="true"` / `data-active="true"`) and `[data-brand-world-panel]`.
- Case-study modal: `[data-project-open="<id>"]` opening `[data-case-modal][role="dialog"]`, closing via `Escape` and restoring focus to the trigger.

## Deployment

Static output in `dist/` builds with relative `./` paths (overridable via `BASE_PATH`) and deploys automatically to GitHub Pages via `.github/workflows/deploy.yml` on push to `main`.
