import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, stat, readdir, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const evidence = join(root, 'preview-shots');
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.pdf': 'application/pdf', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.xml': 'application/xml', '.ico': 'image/x-icon',
};

const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    let file = resolve(dist, '.' + pathname);
    if (!file.startsWith(dist + '/') && file !== dist) throw Error('invalid path');
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' }).end(await readFile(join(dist, '404.html')));
  }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const article = '/projects/superreach/';
const report = { base, engine: 'headless Chromium', matrix: [], routeAudit: [], assetAudit: {}, interactions: {}, sandbox: {}, problems: [] };
const layouts = { desktop: { width: 1440, height: 1000 }, mobile: { width: 390, height: 844 } };
const routes = ['/', '/projects/', '/publications/', article, '/projects/teleop-xr/'];
const names = {
  'desktop-light:/': 'home-light',
  'desktop-dark:/': 'home-dark',
  'desktop-light:/projects/': 'projects-light',
  'desktop-light:/projects/superreach/': 'superreach-article-light',
  'desktop-dark:/projects/superreach/': 'superreach-article-dark',
  'mobile-light:/projects/superreach/': 'superreach-mobile',
  'mobile-dark:/projects/superreach/': 'superreach-mobile-dark',
};

const INTERNAL_WORDING_RE = /\b(?:N81|N64|N53|N54|N79|N80|e6_submm|ARA)\b|Stage [12]|promotion gates?|pinned receipt/i;

let browser;
await mkdir(evidence, { recursive: true });
try {
  const options = { headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };
  if (process.env.CHROMIUM_PATH) options.executablePath = process.env.CHROMIUM_PATH;
  browser = await chromium.launch(options);
  report.version = browser.version();
  const canonical = new Set();
  const links = new Set(['/files/resume.pdf', '/files/resume_su24.pdf', '/talkmap/map.html', '/sitemap.xml', '/llms.txt']);
  const files = (await readdir(dist, { recursive: true })).filter(x => x.endsWith('.html'));
  for (const file of files.sort()) {
    const text = await readFile(join(dist, file), 'utf8');
    const route = '/' + file.replace(/(^|\/)index\.html$/, '$1');
    const res = await fetch(base + route);
    assert.equal(res.status, 200, route);
    const isAlias = text.includes('http-equiv="refresh"');
    const layout = text.includes('class="site-mast"');
    const aliasTo = isAlias ? text.match(/content="0;url=([^"]+)/)?.[1] : undefined;
    if (layout) canonical.add(route);
    report.routeAudit.push({ route, status: res.status, layout, aliasTo });
    for (const [, addr] of text.matchAll(/\b(?:href|src)=["'](\/(?!\/)[^"'?#]*)/g)) links.add(addr);
  }
  for (const url of links) {
    const r = await fetch(base + url);
    report.assetAudit[url] = r.status;
    if (!r.ok) report.problems.push(`Broken local link: ${url} (${r.status})`);
    await r.arrayBuffer();
  }
  report.canonicalRouteCount = canonical.size;

  for (const [device, viewport] of Object.entries(layouts)) {
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport, colorScheme: theme, isMobile: device === 'mobile', hasTouch: device === 'mobile', reducedMotion: 'reduce' });
      const page = await context.newPage();
      const errors = [];
      page.on('response', res => { if (res.url().startsWith(base) && res.status() >= 400) errors.push(`${res.status()} ${res.url()}`); });
      page.on('requestfailed', req => { if (req.url().startsWith(base)) errors.push(`${req.failure()?.errorText} ${req.url()}`); });
      page.on('pageerror', error => { if (!error.stack?.includes('.hf.space')) errors.push(error.message); });
      page.on('console', msg => { if (msg.type() === 'error' && msg.location().url.startsWith(base)) errors.push(msg.text()); });

      for (const route of routes) {
        errors.length = 0;
        const res = await page.goto(base + route, { waitUntil: 'domcontentloaded' });
        await page.locator('h1').first().waitFor();
        const state = await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all([...document.images].map(img => { img.loading = 'eager'; return img.decode().catch(() => {}); }));
          const dt = document.documentElement;
          return {
            theme: dt.dataset.theme,
            clientWidth: dt.clientWidth,
            scrollWidth: Math.max(dt.scrollWidth, document.body.scrollWidth),
            font: getComputedStyle(document.body).fontFamily,
            sourceSansLoaded: [...document.fonts].some(f => f.family.replaceAll('"', '') === 'Source Sans Pro' && f.status === 'loaded'),
            images: [...document.images].map(i => ({ src: i.getAttribute('src'), naturalWidth: i.naturalWidth })),
            viewportBg: getComputedStyle(dt).backgroundColor,
            overflowElements: Math.max(dt.scrollWidth, document.body.scrollWidth) > dt.clientWidth
              ? [...document.querySelectorAll('body *')].filter(e => !e.closest('.table-scroll') && e.getBoundingClientRect().right > dt.clientWidth + 1).slice(0, 30).map(e => [e.tagName, e.id, String(e.className).slice(0, 70), e.getBoundingClientRect().right])
              : [],
            tocPosition: document.querySelector('#toc') ? getComputedStyle(document.querySelector('#toc')).position : undefined,
          };
        });
        report.matrix.push({ device, viewport, route, status: res.status(), ...state, errors: [...errors] });
        const name = names[`${device}-${theme}:${route}`];
        if (name) await page.screenshot({ path: join(evidence, `${name}.png`), animations: 'disabled', timeout: 10000 });
        assert.equal(res.status(), 200, route);
        assert.equal(state.theme, theme, route);
        assert.equal(state.clientWidth, viewport.width, route);
        assert.equal(state.scrollWidth, state.clientWidth, `${theme} ${device} ${route} horizontal overflow`);
        assert.ok(state.sourceSansLoaded, `Source Sans Pro failed: ${route}`);
        assert.ok(state.images.every(i => i.naturalWidth > 0), `Broken image: ${route}`);
        assert.deepEqual(errors, [], route);

        if (route === '/projects/' || route === '/') {
          const pageText = await page.locator('main').innerText();
          assert.doesNotMatch(pageText, INTERNAL_WORDING_RE, `Internal wording on ${route}`);
        }

        if (route === article) {
          // Verify minimal embedded sandbox iframe attribute and links
          const iframe = page.locator('#live-sandbox-frame');
          assert.equal(await iframe.getAttribute('src'), 'https://playercc7-superreach.static.hf.space/index.html?embed=1');
          await page.locator('.sandbox-actions a[href="https://playercc7-superreach.static.hf.space/index.html"]').waitFor({ state: 'attached' });
          await page.locator('.sandbox-actions a[href="https://github.com/TomCC7/superreach"]').waitFor({ state: 'attached' });

          // Verify deleted legacy images are absent and architecture.png is present
          const imgSrcs = state.images.map(i => i.src);
          assert.ok(!imgSrcs.some(s => s?.includes('sandbox-openyam-workstation.png')), 'sandbox-openyam-workstation.png should be deleted');
          assert.ok(!imgSrcs.some(s => s?.includes('sandbox-metal.png')), 'sandbox-metal.png should be deleted');
          assert.ok(!imgSrcs.some(s => s?.includes('browser-dataflow.svg')), 'browser-dataflow.svg should be deleted');
          assert.ok(imgSrcs.some(s => s?.includes('architecture.png')), 'architecture.png should be present');
          assert.equal(await page.locator('main figure').count(), 1);
          assert.equal(await page.locator('main table').count(), 2);

          const sectionIds = ['#problem-model-mismatch-and-unit-to-unit-variation', '#method', '#simulation-results'];
          for (const hash of sectionIds) await page.locator(`#toc a[href="${hash}"]`).waitFor({ state: 'attached' });
          report.matrix.at(-1).superreach = { sectionIds, iframeSrc: await iframe.getAttribute('src') };

          const lede = page.locator('main .lede');
          assert.match(await lede.innerText(), /421\.83 to 18\.93 mm.*107\.53 to 28\.10 mm/);

          const text = await page.locator('main').innerText();
          assert.doesNotMatch(text, INTERNAL_WORDING_RE, 'Internal lab wording found in article');
          assert.match(text, /OpenYAM\s+40 ms\s+7\.97 mm\s+1\.36 mm\s+0\.49 mm/);
          assert.match(text, /Metal Arm\s+40 ms\s+7\.38 mm\s+1\.26 mm\s+0\.72 mm/);
          assert.match(text, /571 \/ 576.*567 \/ 576/s);
          assert.match(text, /260 \/ 262/);
          assert.match(text, /2\.48 mm/);

          // Verify collapsible details opens cleanly
          const details = page.locator('main details.sr-details');
          assert.equal(await details.count(), 1);
          await details.locator('summary').click();
          assert.equal(await details.getAttribute('open'), '');

          if (device === 'mobile') {
            await page.locator('#method').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
            await page.waitForFunction(() => document.documentElement.classList.contains('toc-topbar-visible'));
            await page.locator('[data-toc-open]').click();
            assert.equal(await page.locator('[data-toc-open]').getAttribute('aria-expanded'), 'true');
          } else {
            await page.locator('#method').evaluate(el => el.scrollIntoView());
            assert.equal(state.tocPosition, 'sticky');
            await page.waitForFunction(() => document.querySelector('#toc .toc-sec.is-active > a')?.getAttribute('href') === '#method');
          }
          await page.locator('#toc a[href="#simulation-results"]').click();
          await page.waitForFunction(() => location.hash === '#simulation-results' && document.querySelector('#simulation-results').getBoundingClientRect().top < innerHeight && document.querySelector('#toc .toc-sec.is-active > a')?.getAttribute('href') === '#simulation-results');
          report.interactions[`${device}-${theme}-toc`] = {
            hash: new URL(page.url()).hash,
            active: await page.locator('#toc li.is-active > a').getAttribute('href'),
            citation: await page.locator('footer .citation.long').textContent(),
          };
          if (device === 'desktop' && theme === 'dark') {
            await page.screenshot({ path: join(evidence, 'superreach-results-dark.png'), animations: 'disabled' });
          }
        }
      }

      await page.goto(base);
      await page.locator('#theme-toggle').click();
      const alternate = theme === 'light' ? 'dark' : 'light';
      await page.waitForFunction(t => document.documentElement.dataset.theme === t, alternate);
      await Promise.all([page.waitForURL('**/projects/'), page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Projects' }).click()]);
      assert.equal(await page.locator('html').getAttribute('data-theme'), alternate);
      await page.reload();
      assert.equal(await page.evaluate(() => localStorage.getItem('theme')), alternate);
      assert.equal(await page.locator('html').getAttribute('data-theme'), alternate);
      report.interactions[`${device}-${theme}-theme`] = { system: theme, toggled: alternate, persistedThroughNavigationAndReload: true };
      await context.close();
    }
  }

  // Best-effort check of cross-origin HF sandbox iframe (do not fail local build if remote ?embed=1 isn't live yet)
  await browser.close();
  browser = await chromium.launch(options);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const externalIssues = new Set();
  page.on('response', r => { if (!r.url().startsWith(base) && r.status() >= 400) externalIssues.add(`${r.status()} ${r.url()}`); });
  page.on('requestfailed', r => { if (!r.url().startsWith(base)) externalIssues.add(`${r.failure()?.errorText} ${r.url()}`); });
  page.on('console', m => { if (m.type() === 'error') externalIssues.add(m.text()); });
  try {
    await page.goto(base + article, { waitUntil: 'domcontentloaded' });
    const iframe = page.locator('#live-sandbox-frame');
    const iframeSrc = await iframe.getAttribute('src');
    assert.equal(iframeSrc, 'https://playercc7-superreach.static.hf.space/index.html?embed=1');
    await iframe.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const inner = await (await iframe.elementHandle()).contentFrame();
    await inner.waitForFunction(() => window.demo?.ready && demo.state?.tick > 10 && demo.renderFrames > 2, null, { timeout: 25000 });
    const sample = await inner.evaluate(() => ({ tick: demo.state.tick, checkpoint: demo.state.checkpoint, errors: [...(window.browserErrors || []), ...(demo.errors || [])] }));
    report.sandbox = { status: 'ready', url: inner.url(), iframeSrc, sample, externalIssues: [...externalIssues] };
    await iframe.screenshot({ path: join(evidence, 'superreach-sandbox-live.png'), timeout: 15000 });
  } catch (ex) {
    report.sandbox = { status: 'remote-not-verified', note: 'Local iframe attribute verified; cross-origin HF frame did not finish boot within timeout', error: ex.message, externalIssues: [...externalIssues] };
  }
} catch (e) {
  report.problems.push(e.stack || String(e));
} finally {
  await browser?.close();
  await new Promise(r => server.close(r));
  report.serverStopped = !server.listening;
  await writeFile(join(evidence, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ version: report.version, matrix: report.matrix.length, routes: report.routeAudit.length, localLinks: Object.keys(report.assetAudit).length, problems: report.problems, sandbox: report.sandbox, serverStopped: report.serverStopped }));
}
if (report.problems.length) process.exitCode = 1;
