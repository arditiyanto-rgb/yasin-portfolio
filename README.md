# Yasin Portfolio

Portfolio website for Muhammad Yassin Arditiyanto (Yasin), Videographer Supervisor and Creative Systems Builder in Greater Jakarta, Indonesia.

The visual system, token discipline, and custom WebGL2 optical shaders draw inspiration from the precision browser-canvas craft of [bleed.build](https://bleed.build/).

## Architecture

- Zero runtime dependencies. Built with Vite 6, strict TypeScript, handwritten modular CSS, and three pure WebGL2/GLSL shader engines with graceful Canvas 2D fallback.
- Self-hosted SIL OFL 1.1 variable typography (`InterVariable.woff2` and `JetBrainsMono-Variable.woff2`) with metric-matched fallback to prevent layout shift.
- Dual dark (`#0c0c0d`) and archival paper light (`#f6f5f2`) themes with inline FOUC prevention and `localStorage` persistence.

## Interactive Sections

1. **Optical Hero**: Monumental `YASIN` wordmark paired with a draggable anamorphic crimson glass prism running a 2D SOR Poisson membrane solver, 12-sample spectral Snell dispersion, Beer-Lambert dye absorption, dual softbox Fresnel reflections, 4-ray photon-mapped caustics, and Felzenszwalb-Huttenlocher EDT capillary ink bleed.
2. **Selected Works**: Editorial `Visual` gallery with asymmetric scale rhythm and `Index` tabular production ledger, category filters, and an accessible Case Study modal with focus trap and keyboard return.
3. **Color Discipline Deep Dive**: Technical breakdown of 10-bit 4:2:2 S-Log3 / Apple Log 2 capture, DaVinci Resolve Studio 20 CST node trees, and local automated QA.
4. **Darkroom Color-Grade Lab**: Real-time WebGL2 split-screen comparing flat 10-bit S-Log3 capture against six verified brand visual worlds (Breville, Bose, Swisse, Buds Organics, Hokee, Byonic Beauty), with live Kelvin, Halation, 35mm Grain, Look Mix faders, an interactive monotone cubic SVG Tone Curve, and a live 32-bin luminance histogram.
5. **Optical Shader Bench**: Four live WebGL2 optical texture studies (`Chromatic Glass`, `Anamorphic Halation`, `Liquid Aperture`, `Celluloid Grain`) with hairline parameter sliders.
6. **Six-Stage Production Pipeline**: End-to-end commercial film and local AI previz/QA workflow.
7. **Craft, Gear and Engineering Stack**: Cinema capture, visual direction, and local Python/FFmpeg/SQLite tooling.
8. **Career Timeline and Contact**: Chronological production history (2016 to present) and direct inquiry links.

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

`npm run verify` runs `tsc --noEmit`, builds `dist/`, audits every asset reference, serves the bundle under the GitHub Pages subpath `/yasin-portfolio/`, and drives headless Chrome over CDP to check console/network errors, horizontal overflow (`1440`, `1024`, `390`), live WebGL pixel output, theme persistence, interactive toggles, modal focus return, and `prefers-reduced-motion`.

## Deployment

Pushing to `main` triggers `.github/workflows/deploy.yml` to build and deploy `dist/` to GitHub Pages.

## License

Code is licensed under the [MIT License](LICENSE). Bundled `Inter` and `JetBrains Mono` variable fonts are licensed under the SIL Open Font License 1.1 (`public/fonts/OFL.txt`).
