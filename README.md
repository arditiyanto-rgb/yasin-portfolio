# Yasin Portfolio

Portfolio website for Muhammad Yassin Arditiyanto (Yassin), Videographer Supervisor and Commercial Video Editor in Greater Jakarta, Indonesia.

The visual system, token discipline, typography, and three WebGL2 optical engines are built directly on the editorial precision of [bleed.build](https://bleed.build/).

## Architecture

- Zero runtime dependencies. Built with Vite 6, strict TypeScript, modular CSS, and three WebGL2/GLSL engines with graceful fallback (`bleed-hero.ts`, `bleed-darkroom.ts`, `bleed-bench.ts`).
- 100% self-hosted SIL OFL 1.1 `Inter Variable` typography (`InterVariable.woff2`) with fractional weights (`480`, `540`, `560`, `640`), `tabular-nums`, and metric-matched fallback.
- Zero top navbar; floating top-right `mix-blend-mode: difference` half-moon theme toggle paired with dark (`#0c0c0d`) and archival paper light (`#f6f5f2`) themes.
- Strict power and accessibility discipline: `0 rAF/sec` offscreen at footer via `IntersectionObserver`, `prefers-reduced-motion` static-frame support, and full keyboard navigation.

## Page Flow

1. **Edge-to-Edge Bleed Hero**: Monumental `Yassin` wordmark paired with a draggable sculpted optical aperture lens running a 2D SOR Poisson membrane solver, 12-sample spectral Snell dispersion, Beer-Lambert crimson absorption, photon-mapped caustics, and Felzenszwalb-Huttenlocher EDT capillary ink bleed, followed by the lead bar and optically balanced 6-brand monochrome strip.
2. **Selected Works**: Six published YouTube commercials (`Bose`, `Breville`, `Swisse`, `Buds Organics`) framed as full-width 20/55/20 cinema triptychs with `-19px` print-press crop marks, official monochrome brand logos, and a click-to-play `youtube-nocookie.com` cinema lightbox.
3. **Cinema Darkroom**: Real-time 2-pass WebGL2 split-screen comparing flat Sony S-Log3 against graded output across six brand plates, with seven stackable GPU switches (`Curves`, `Halation`, `Chromatic`, `Fluted Glass`, `Duotone`, `Halftone`, `Grain`) and a live interactive 280x200 SVG Bezier tone curve + 70-bin luminance histogram.
4. **Optical Shader Workbench**: Full-bleed WebGL2 shader stage (`Chromatic Glass`, `Liquid Metal`, `Ripple`, `Neuro Noise`, `God Rays`) paired with three hairline range dials.
5. **About, Brand Wall & Experience**: Balanced studio portrait, concise editorial statement, 3x2 monochrome brand wall, craft spec, and 3x2 hairline experience grid.
6. **Footer**: Minimalist plain white rounded-square mark, contact links, and theme toggle.

## Local Development

```bash
npm install
npm run dev
```

## Build and Verification

```bash
npm run typecheck
npm run build
npm run verify
```

`npm run verify` runs `tsc --noEmit`, builds `dist/`, audits every asset reference and bundle text, serves `dist/` under `/yasin-portfolio/`, and drives headless Chrome over CDP to verify zero console/page/network errors, zero horizontal overflow across `1440`/`1024`/`390`/`320` dark and light, all three live WebGL2 engines, `0 rAF/sec` offscreen, Darkroom and Shader Bench interactivity, Bose modal focus and Escape teardown, theme persistence, and `prefers-reduced-motion`.

## Deployment

Pushing to `main` triggers `.github/workflows/deploy.yml` to build and deploy `dist/` to GitHub Pages.

## License

Code is licensed under the [MIT License](LICENSE). Bundled `Inter` variable font is licensed under the SIL Open Font License 1.1 (`public/fonts/OFL.txt`).
