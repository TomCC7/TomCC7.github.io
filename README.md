# Che Chen — personal site

Static Astro site based on [Hugging Face’s research article template](https://huggingface.co/spaces/tfrere/research-article-template), adapted from the local `superreach/playbook` reference. See `UPSTREAM.md` and `LICENSE` for upstream provenance and license.

```sh
npm ci
npm run build   # writes dist/
npm run preview -- --host 127.0.0.1
```

Build for an origin root. Set `SITE_URL` before building to change canonical URLs; the default is `https://tomcc7.github.io`. No Jekyll runtime is required. Public files live under `public/`; exact Jekyll-era `.html` aliases are written into `dist/` after the Astro build.

- `src/content/site/` — project/publication metadata, abstracts and legacy page copy.
- `src/content/article.mdx` — full English SuperReach article, migrated from the local personal-site working tree. The date reflects the source revision. Its figures are in `public/images/superreach/`.
- `src/layouts/ResearchArticle.astro` — upstream hero, metadata, TOC and citation components adapted to the shared site masthead and footer. The sandbox loads the live third-party Hugging Face Space at its direct `index.html` URL.

To reproduce the Chromium verification, run `npx playwright install chromium` or point `CHROMIUM_PATH` to an existing Chromium executable, then run `npm test` after building. The test starts and stops its own loopback HTTP server and writes screenshots and a JSON report in `preview-shots/`. The embedded sandbox check uses the live network; the site and its local assets do not require external requests to render.
