# Che Chen — personal site

Static Astro site based on [Hugging Face’s research article template](https://huggingface.co/spaces/tfrere/research-article-template), adapted from the local `superreach/playbook` reference. See `UPSTREAM.md` and `LICENSE` for upstream provenance and license.

```sh
npm ci
npm run build   # writes dist/
npm run preview -- --host 127.0.0.1
```

Build for an origin root. Set `SITE_URL` before building to change canonical URLs; the default is `https://tomcc7.github.io`. No Jekyll runtime is required. Public files live under `public/`; exact Jekyll-era `.html` aliases are written into `dist/` after the Astro build.

- `src/content/site/` — project/publication metadata, abstracts and legacy page copy.
- `src/content/superreach/article.mdx` — full English SuperReach article. Static figures are in `public/images/superreach/`; interactive SVG chart data is in `src/data/superreach/`.
- `src/content/holoreach/article.html` — body from the finalized English v13 export. Its bundled Three.js renderer (with MIT notice) and byte-identical unpacked replay data are in `public/holoreach/`. The replays work without a live Space connection. Before publishing, confirm redistribution terms for the source motion and the derived Unitree and Galaxea meshes.
- `src/layouts/ResearchArticle.astro` — shared hero, metadata, TOC and citation components. The live sandboxes load their respective third-party Hugging Face Spaces at the direct `index.html` URLs.

To reproduce the Chromium verification, run `npx playwright install chromium` or point `CHROMIUM_PATH` to an existing Chromium executable, then run `npm test` after building. The test starts and stops its own loopback HTTP server and writes screenshots and a JSON report in `preview-shots/`. The embedded sandbox check uses the live network; the site and its local assets do not require external requests to render.

To verify HoloReach after building, run `node scripts/verify-holoreach.mjs`. It checks the article and all replays in desktop/mobile light/dark separately from the real embedded Space (which requires network access), and writes evidence to `preview-shots/holoreach/`.

Run `CUDA_VISIBLE_DEVICES= node scripts/verify-superreach-charts.mjs` after building for the chart-only desktop/mobile light/dark test. This test blocks third-party requests and writes screenshots and a receipt to `preview-shots/charts/` by default.

The chart datasets are checked in, so the site build does not require the source recordings or benchmark logs. To regenerate them from the local research artifacts, run:

```sh
CUDA_VISIBLE_DEVICES= uv run --no-project --with mcap --with lz4 --with zstandard \
  python scripts/export-superreach-charts.py /path/to/openyam-superreach-smooth
```
