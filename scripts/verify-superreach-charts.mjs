import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';

const preview = process.env.CHART_PREVIEW_DIR || 'preview-shots/charts';
const receipt = process.env.CHART_RECEIPT || join(preview, 'verification.json');
await mkdir(preview, { recursive: true });
const dist = new URL('../dist/', import.meta.url);
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname.slice(1);
    const url = new URL(path.endsWith('/') || !path ? path + 'index.html' : path, dist);
    if (!url.href.startsWith(dist.href)) throw Error('Invalid path');
    const content = await readFile(url);
    res.writeHead(200, { 'Content-Type': mime[extname(url.pathname)] ?? 'application/octet-stream' }).end(content);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const report = { route: '/projects/superreach/', engine: 'headless Chromium', externalRequests: 'blocked (including unchanged remote sandbox)', matrix: {}, problems: [] };
let browser;

async function checkGeometry(chart, count) {
  assert.equal(await chart.locator('svg').count(), count);
  const geometry = await chart.locator('svg').evaluateAll(svgs => svgs.map(svg => ({
    width: svg.clientWidth,
    height: svg.clientHeight,
    marks: svg.querySelectorAll('.chart-bar[width]:not([width="0"]),.chart-line[d]:not([d=""])').length,
    clippedLabels: [...svg.querySelectorAll('text')].filter(text => {
      const r = text.getBoundingClientRect(), bounds = svg.getBoundingClientRect();
      return r.left < bounds.left - 1 || r.right > bounds.right + 1 || r.top < bounds.top - 1 || r.bottom > bounds.bottom + 1;
    }).map(el => el.textContent),
  })));
  assert.ok(geometry.every(g => g.width > 0 && g.height > 0 && g.marks > 0), JSON.stringify(geometry));
  assert.deepEqual(geometry.flatMap(g => g.clippedLabels), []);
  return geometry.map(g => g.marks);
}

try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH });
  report.version = browser.version();
  for (const [device, viewport] of Object.entries({ desktop: { width: 1440, height: 1000 }, mobile: { width: 390, height: 844 } })) {
    const mobile = device === 'mobile';
    for (const theme of ['light', 'dark']) {
      const result = report.matrix[`${device}_${theme}`] = { viewport, consoleErrors: [], pageErrors: [], failedLocalRequests: [], views: {}, screenshots: [] };
      const context = await browser.newContext({ viewport, colorScheme: theme, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
      await context.route('**/*', r => r.request().url().startsWith(origin + '/') ? r.continue() : r.abort());
      const page = await context.newPage();
      page.on('console', msg => {
        if (msg.type() === 'error' && !/ERR_BLOCKED_BY_CLIENT/.test(msg.text())) result.consoleErrors.push(msg.text());
      });
      page.on('pageerror', error => result.pageErrors.push(error.message));
      page.on('requestfailed', req => { if (req.url().startsWith(origin + '/')) result.failedLocalRequests.push(req.url()); });
      page.on('response', res => { if (res.url().startsWith(origin + '/') && res.status() >= 400) result.failedLocalRequests.push(`${res.status()} ${res.url()}`); });
      assert.equal((await page.goto(origin + report.route)).status(), 200);
      await page.waitForFunction(() => document.querySelectorAll('research-chart[data-ready="true"]').length === 3);
      await page.evaluate(() => document.fonts.ready);
      const readouts = chart => chart.locator('[data-readout]').textContent();
      const checkPage = async () => {
        const state = await page.evaluate(() => ({
          width: document.documentElement.clientWidth,
          overflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth,
          theme: document.documentElement.dataset.theme,
          fontLoaded: [...document.fonts].some(f => f.family.replaceAll('"', '') === 'Source Sans Pro' && f.status === 'loaded'),
        }));
        assert.deepEqual(state, { width: viewport.width, overflow: 0, theme, fontLoaded: true });
        return state;
      };
      result.page = await checkPage();
      const sweep = page.locator('#payload-sweep');
      const tracking = page.locator('#payload-tracking');
      const ablations = page.locator('#design-ablations');
      const press = async (chart, label) => {
        const button = chart.getByRole('button', { name: label, exact: true });
        await button.click();
        assert.equal(await button.getAttribute('aria-pressed'), 'true');
        assert.equal(await chart.locator('button[aria-pressed=true]').count(), 1);
        await checkPage();
      };
      const save = async (chart, name) => {
        const path = join(preview, `${name}-${theme}.png`);
        await chart.screenshot({ path, animations: 'disabled' });
        result.screenshots.push(path);
      };
      const inspect = async mark => mobile ? mark.tap() : mark.hover();
      result.views.summary = await checkGeometry(sweep, 3);
      const summaryMark = sweep.locator('.chart-panel').first().locator('.chart-row').last();
      await inspect(summaryMark);
      assert.match(await readouts(sweep), /1,000 g.*4\.65 mm.*5\.88 mm/);
      await save(sweep, mobile ? 'chart1-mobile' : 'chart1');
      await press(sweep, 'Waypoints');
      result.views.waypoints = await checkGeometry(sweep, 1);
      await sweep.locator('.chart-row').first().press('Enter');
      assert.match(await readouts(sweep), /Home.*0 g: 4\.01 mm/);
      assert.equal(await sweep.locator('.chart-row').count(), 7);
      await save(sweep, mobile ? 'chart1-waypoints-mobile' : 'chart1-waypoints');
      await press(sweep, 'Summary');

      const initial = await tracking.locator('.chart-line').first().getAttribute('d');
      for (const [payload, rms] of [['500 g', '0.0098'], ['1,000 g', '0.0100'], ['0 g', '0.0092']]) {
        await press(tracking, payload);
        assert.match(await readouts(tracking), new RegExp(`Hold velocity RMS: ${rms} rad/s · Tracking lag: ≈0 ms`));
        assert.equal((await tracking.locator('.chart-line').first().getAttribute('d')) === initial, payload === '0 g');
      }
      await tracking.locator('[data-task]').selectOption('Orbit');
      await tracking.locator('[data-axis]').selectOption('Z');
      assert.match(await tracking.locator('.chart-panel-title').first().textContent(), /· Z/);
      result.views.tracking = await checkGeometry(tracking, 2);
      const scrub = tracking.locator('[data-scrub]');
      await scrub.press('End');
      assert.equal(await scrub.inputValue(), '100');
      const hit = tracking.locator('.chart-trace-hit').first();
      await hit.scrollIntoViewIfNeeded();
      const box = await hit.boundingBox();
      if (mobile) await page.touchscreen.tap(box.x + box.width * .4, box.y + box.height / 2);
      else await page.mouse.move(box.x + box.width * .4, box.y + box.height / 2);
      assert.ok(Number(await scrub.inputValue()) > 30 && Number(await scrub.inputValue()) < 50);
      assert.match(await readouts(tracking), /Commanded.*Measured.*TCP error/);
      await save(tracking, mobile ? 'chart2-mobile' : 'chart2');

      result.views.delay = await checkGeometry(ablations, 1);
      assert.equal(await ablations.locator('.chart-onset').count(), 2);
      assert.match(await ablations.locator('.chart-note').first().textContent(), /36 ms.*none through 40 ms.*26 ms/);
      await inspect(ablations.locator('.chart-row').nth(2));
      assert.match(await readouts(ablations), /20 ms.*0\.760 mm.*1\.141 mm/);
      await save(ablations, mobile ? 'chart3-mobile' : 'chart3');
      await press(ablations, 'Smoothness regularization');
      result.views.smoothness = await checkGeometry(ablations, 3);
      await ablations.locator('.chart-row').nth(4).press('Space');
      assert.match(await readouts(ablations), /2\.68 mrad.*3\.14e-13 rad²/);
      await save(ablations, mobile ? 'chart3-smoothness-mobile' : 'chart3-smoothness');
      await press(ablations, 'Trajectory bank vs. random goals');
      result.views.goals = await checkGeometry(ablations, 2);
      await inspect(ablations.locator('.chart-row').last());
      assert.match(await readouts(ablations), /18\.05 mm.*22 ms/);
      await save(ablations, mobile ? 'chart3-goals-mobile' : 'chart3-goals');
      await press(ablations, 'Delay coverage');

      const bar = sweep.locator('.chart-bar').first();
      const paint = () => bar.evaluate(el => ({ fill: getComputedStyle(el).fill, surface: getComputedStyle(el.closest('research-chart')).backgroundColor }));
      const before = await paint();
      await page.locator('#theme-toggle').click();
      const after = await paint();
      assert.notEqual(before.fill, after.fill);
      assert.notEqual(before.surface, after.surface);
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme === 'light' ? 'dark' : 'light');
      result.themeToggle = { before, after };
      for (const errors of [result.consoleErrors, result.pageErrors, result.failedLocalRequests]) assert.deepEqual(errors, []);
      await context.close();
    }
  }
} catch (error) { report.problems.push(error.stack || String(error)); }
finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  report.serverStopped = !server.listening;
  await writeFile(receipt, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ version: report.version, views: Object.keys(report.matrix), problems: report.problems, serverStopped: report.serverStopped }));
}
if (report.problems.length) process.exitCode = 1;
