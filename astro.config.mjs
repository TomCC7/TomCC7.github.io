import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import svelte from '@astrojs/svelte';


import generateLlmsTxt from './plugins/astro/generate-llms-txt.mjs';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkFootnotes from 'remark-footnotes';
import rehypeSlug from 'rehype-slug';
import rehypeAutolinkHeadings from 'rehype-autolink-headings';
import rehypeCitation from 'rehype-citation';
import rehypeCodeCopy from './plugins/rehype/code-copy.mjs';
import { headingAnchorOptions } from './plugins/rehype/heading-anchors.mjs';
import rehypeReferencesAndFootnotes from './plugins/rehype/post-citation.mjs';
import remarkIgnoreCitationsInCode from './plugins/remark/ignore-citations-in-code.mjs';
import remarkUnwrapCitationLinks from './plugins/remark/unwrap-citation-links.mjs';
import remarkDirective from 'remark-directive';
import remarkOutputContainer from './plugins/remark/output-container.mjs';
import rehypeRestoreAtInCode from './plugins/rehype/restore-at-in-code.mjs';
import rehypeSelectableProse from './plugins/rehype/selectable-prose.mjs';
import rehypeWrapTables from './plugins/rehype/wrap-tables.mjs';
import rehypeWrapOutput from './plugins/rehype/wrap-outputs.mjs';
// Built-in Shiki (dual themes) — no rehype-pretty-code

// Plugins moved to app/plugins/*

// Auto-detect HF Space URL for SEO (og:image needs absolute URLs)
const spaceId = process.env.SPACE_ID; // e.g. "tfrere/research-article-template"
const siteUrl = spaceId
  ? `https://${spaceId.replace('/', '-').toLowerCase()}.hf.space`
  : undefined;

export default defineConfig({
  site: process.env.SITE_URL || siteUrl || 'https://tomcc7.github.io',
  output: 'static',
  vite: {
    plugins: [{
      name: 'skip-dependency-prebundling-during-astro-build-sync',
      configResolved: {
        order: 'post',
        handler(config) {
          // Astro closes its temporary content-sync server before prebundling can finish.
          if (config.command === 'serve' && config.server.middlewareMode && config.server.ws === false) {
            config.optimizeDeps.noDiscovery = true;
            config.optimizeDeps.include = [];
          }
        },
      },
    }],
  },
  integrations: [

    mdx(),
    svelte(),
    // Sitemap is generated alongside legacy aliases, using final output paths.
    generateLlmsTxt(),
    // Precompress output with Gzip only (Brotli disabled due to server module mismatch)

  ],
  devToolbar: {
    enabled: false
  },
  markdown: {
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark'
      },
      defaultColor: false,
      wrap: false,
      langAlias: {
        // Map MDX fences to TSX for better JSX tokenization
        mdx: 'tsx'
      }
    },
    remarkPlugins: [
      remarkUnwrapCitationLinks,
      remarkIgnoreCitationsInCode,
      remarkMath,
      [remarkFootnotes, { inlineNotes: true }],
      remarkDirective,
      remarkOutputContainer
    ],
    rehypePlugins: [
      rehypeSlug,
      [rehypeAutolinkHeadings, headingAnchorOptions],
      [rehypeKatex, {
        output: 'html', trust: false, strict: 'error',
      }],
      [rehypeCitation, {
        bibliography: 'src/content/bibliography.bib',
        linkCitations: true,
        csl: "apa",
        noCite: false,
        suppressBibliography: false,
      }],
      rehypeReferencesAndFootnotes,
      rehypeRestoreAtInCode,
      rehypeCodeCopy,
      rehypeWrapOutput,
      rehypeWrapTables,
      rehypeSelectableProse
    ]
  }
});


