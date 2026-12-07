# GitHub Pages deployment

The repository is standalone. `main` deploys through `.github/workflows/pages.yml`.

1. Enable GitHub Pages with **GitHub Actions** as the source.
2. Push to `main` or run **Publish Sombra Lab** manually.
3. Actions installs locked dependencies, tests, builds, and publishes `app/dist`.

The project base path is `/sombra-lab/`; use `VITE_BASE_PATH` for another repository name. The complete site is about 300 MB. Prepared data is stored in gzip files and decoded with `DecompressionStream` in the browser. HTTP-encoded gzip is also supported without double-decoding. PMTiles remains an ordinary binary archive for HTTP Range requests.

For local testing, run `npm --prefix app run dev`. For a production preview, run `VITE_BASE_PATH=/sombra-lab/ npm --prefix app run build` followed by `VITE_BASE_PATH=/sombra-lab/ npm --prefix app run preview -- --port 5182`.

Raw source downloads, caches, browser scenarios, outreach records, local environment files, and API keys are not included. Scenario and outreach changes remain in each visitor’s browser. Public datasets retain their attribution in the catalogue and map.
