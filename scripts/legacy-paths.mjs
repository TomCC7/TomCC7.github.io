import { mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
const out = new URL('../dist/', import.meta.url);
// Directory-format routes are canonical; preserve exact Jekyll redirect and publication filenames.
export const aliases = {
  '/about/': '/', '/about.html': '/', '/resume.html': '/cv/', '/resume/': '/cv/',
  '/md/': '/markdown/', '/markdown.html': '/markdown/', '/nmp/': '/non-menu-page/', '/nmp.html': '/non-menu-page/',
  '/wordpress/blog-posts/': '/year-archive/',
  '/publication/2024-02-13-sparrows.html': '/publication/2024-02-13-sparrows/',
  '/publication/2023-01-30-armour.html': '/publication/2023-01-30-armour/',
};
const tmp = new URL('talkmap.html/', out);
const html = await readFile(new URL('index.html', tmp));
await rm(tmp, { recursive: true });
await writeFile(new URL('talkmap.html', out), html);
for (const [from, to] of Object.entries(aliases)) {
  const file = from.slice(1) + (from.endsWith('/') ? 'index.html' : '');
  await mkdir(new URL(dirname(file) + '/', out), {recursive: true});
  await writeFile(new URL(file, out), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex"><link rel="canonical" href="${to}"><meta http-equiv="refresh" content="0;url=${to}"><title>Moved</title><p>This page moved to <a href="${to}">${to}</a>.</p></html>`);
}
const canonical = [];
for (const file of await readdir(out, {recursive: true})) {
  if (!(file.endsWith('/index.html') || ['index.html','talkmap.html'].includes(file))) continue;
  const source = await readFile(new URL(file, out), 'utf8');
  const link = source.match(/<link rel="canonical" href="(https?:[^"\s]+)"/);
  if (link) canonical.push(link[1]);
}
await writeFile(new URL('sitemap.xml', out), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + canonical.sort().map(link => `  <url><loc>${link}</loc></url>`).join('\n') + '\n</urlset>\n');
