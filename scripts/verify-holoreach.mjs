import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const out = resolve(process.env.HOLOREACH_EVIDENCE || 'preview-shots/holoreach');
const route = '/projects/holoreach/';
const sandbox = 'https://playercc7-holoreach.static.hf.space/index.html';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    const file = join(dist, path, path.endsWith('/') ? 'index.html' : '');
    res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream' }).end(await readFile(file));
  } catch {
    if (!res.headersSent) res.writeHead(404).end();
    else res.destroy();
  }
});
await mkdir(out, { recursive: true });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const report = { local: [], live: null };
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  report.browser = browser.version();
  for (const width of [1280, 390]) for (const colorScheme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, isMobile: width === 390, hasTouch: width === 390, colorScheme, reducedMotion: 'reduce' });
    const errors = [];
    // Validate the article independently of the external runtime. A separate pass below uses the real live iframe.
    await page.route(sandbox, r => r.fulfill({ body: '<!doctype html><title>Live iframe checked separately</title>', contentType: 'text/html' }));
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('response', r => { if (r.status() >= 400 && r.url().startsWith(base)) errors.push(`${r.status()} ${r.url()}`); });
    page.on('requestfailed', r => { if (r.url().startsWith(base)) errors.push(`${r.failure()?.errorText} ${r.url()}`); });
    for (const listing of ['/', '/projects/']) {
      assert.equal((await page.goto(base + listing)).status(), 200);
      const card = page.locator('.site-card').filter({ has: page.getByRole('heading', { name: 'HoloReach', exact: true }) });
      assert.equal(await card.getByRole('heading').getByRole('link').getAttribute('href'), route);
      assert.ok(await card.locator('img').evaluate(async img => { await img.decode(); return img.naturalWidth > 0; }));
      for (const url of ['https://github.com/TomCC7/holoreach', 'https://huggingface.co/playercc7/holoreach', 'https://huggingface.co/spaces/playercc7/holoreach']) assert.equal(await card.locator(`a[href="${url}"]`).count(), 1);
    }
    await page.getByRole('link', { name: 'HoloReach', exact: true }).click();
    await page.waitForURL(`**${route}`);
    assert.equal(await page.locator('h1').innerText(), 'HoloReach: Whole-Body Control with Partially Specified URR Targets');
    assert.equal(await page.locator('html').getAttribute('data-theme'), colorScheme);
    assert.equal(await page.locator('#live-sandbox-frame').getAttribute('src'), sandbox);
    assert.equal(await page.locator('main figure').count(), 5);
    await page.locator('main figure .hr-arch-title').waitFor();
    assert.match(await page.locator('#benchmark-table + thead + tbody').innerText(), /Overall\s+28\s+28\/28\s+0\s+6\.91 mm\s+2\.34°/);
    assert.equal(await page.locator('main #references + ol li').count(), 6);
    await page.waitForFunction(() => document.querySelectorAll('[data-widget][data-state="ready"]').length === 3, null, { timeout: 45000 });
    const overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth);
    assert.equal(overflow, 0);
    await page.screenshot({ path: join(out, `${width}-${colorScheme}-hero.png`) });
    // Screenshot each canvas and reject flat fills; dimensions alone do not prove the scene painted.
    const canvases = page.locator('main canvas');
    const n = await canvases.count();
    assert.ok(n >= 5);
    for (let i = 0; i < n; i++) {
      const png = await canvases.nth(i).screenshot();
      const colors = await page.evaluate(async src => {
        const img = new Image(); img.src = `data:image/png;base64,${src}`; await img.decode();
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.drawImage(img, 0, 0, 120, 90);
        const rgba = ctx.getImageData(0, 0, 120, 90).data;
        const colors = new Set();
        for (let i = 0; i < rgba.length; i += 4) colors.add(rgba[i] * 65536 + rgba[i+1] * 256 + rgba[i+2]);
        return colors.size;
      }, png.toString('base64'));
      assert.ok(colors > 10, `Flat canvas ${i}: ${colors} colors`);
    }
    const cases = page.locator('[data-widget="case-studies"]');
    const tabs = cases.getByRole('tab');
    assert.equal(await tabs.count(), 6);
    const samples = [];
    const expected = { cushion: [425, 2], basket: [425, 2], shelf: [425, 6], 'shelf-base': [425, 3], figure8: [1000, 2], reversal: [426, 2] };
    for (const tab of await tabs.all()) {
      const key = await tab.getAttribute('data-case');
      const [tick, sites] = expected[key];
      await tab.click();
      assert.equal(await tab.getAttribute('aria-selected'), 'true');
      const scrub = cases.getByRole('slider');
      await scrub.scrollIntoViewIfNeeded();
      await scrub.focus(); await scrub.press('End');
      await page.waitForFunction(({ tick, sites }) => {
        const widget = document.querySelector('[data-widget="case-studies"]');
        return +widget.dataset.tick === tick && +widget.dataset.goalCount === sites;
      }, { tick, sites }, { timeout: 7000 });
      const sample = await cases.evaluate(el => ({ tick: +el.dataset.tick, sites: +el.dataset.goalCount, text: el.innerText }));
      assert.ok(sample.tick > 0);
      assert.match(sample.text, /Final \d+\.\d+ mm/);
      assert.doesNotMatch(sample.text, /NaN|Infinity/);
      samples.push({ name: await tab.innerText(), tick: sample.tick, sites: sample.sites });
    }
    assert.deepEqual([...new Set(samples.map(s => s.sites))].sort(), [2, 3, 6]);
    await cases.screenshot({ path: join(out, `${width}-${colorScheme}-case.png`) });
    if (width === 390) {
      await page.locator('[data-toc-open]').click();
      assert.equal(await page.locator('[data-toc-open]').getAttribute('aria-expanded'), 'true');
    }
    await page.locator('#toc a[href="#training"]').click();
    await page.waitForFunction(() => location.hash === '#training' && document.querySelector('#training').getBoundingClientRect().top < innerHeight, null, { timeout: 5000 });
    const panel = page.locator('[data-widget]').first();
    const before = await panel.evaluate(el => getComputedStyle(el).colorScheme);
    await page.locator('#theme-toggle').click();
    const alternate = colorScheme === 'light' ? 'dark' : 'light';
    assert.equal(before, colorScheme);
    await page.waitForFunction(theme => document.documentElement.dataset.theme === theme && [...document.querySelectorAll('[data-widget]')].every(el => getComputedStyle(el).colorScheme === theme), alternate);
    assert.deepEqual(errors, []);
    report.local.push({ width, colorScheme, canvases: n, overflow, samples });
    await page.close();
    console.log(`Passed ${width}px ${colorScheme}: ${n} canvases, six case tabs`);
  }

  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const liveErrors = [];
  page.on('pageerror', e => liveErrors.push(e.message));
  page.on('response', r => { if (r.url().startsWith(new URL(sandbox).origin) && r.status() >= 400) liveErrors.push(`${r.status()} ${r.url()}`); });
  page.on('console', m => { if (m.type() === 'error') liveErrors.push(m.text()); });
  await page.goto(base + route, { waitUntil: 'domcontentloaded' });
  const iframe = page.locator('#live-sandbox-frame');
  assert.equal(await iframe.getAttribute('src'), sandbox);
  await page.mouse.wheel(0, 450);
  await iframe.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const box = await iframe.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const frame = await (await iframe.elementHandle()).contentFrame();
  await frame.waitForFunction(() => window.demo?.ready && demo.state?.tick > 10 && demo.rendered > 2, null, { timeout: 75000 });
  assert.equal(frame.url(), sandbox);
  const nextMode = await frame.evaluate(() => demo.state.mode === 'full' ? 'partial' : 'full');
  await frame.locator('#mode').selectOption(nextMode);
  await frame.waitForFunction(mode => demo.state.mode === mode, nextMode);
  await frame.getByRole('button', { name: 'Pause', exact: true }).click();
  await frame.waitForFunction(() => !demo.state.running);
  const stopped = await frame.evaluate(() => demo.state.tick);
  await frame.getByRole('button', { name: 'Resume', exact: true }).click();
  await frame.waitForFunction(tick => demo.state.running && demo.state.tick > tick + 5, stopped);
  const sample = await frame.evaluate(() => ({ mode: demo.state.mode, checkpoint: demo.state.checkpoint, tick: demo.state.tick, rendered: demo.rendered, errors: demo.errors, wristErrors: demo.state.error }));
  assert.deepEqual([...liveErrors, ...sample.errors], []);
  assert.ok(sample.wristErrors.every(Number.isFinite));
  report.live = { url: frame.url(), ...sample };
  await iframe.screenshot({ path: join(out, 'live-sandbox.png') });
  console.log('Passed live HF sandbox:', report.live);
} catch (error) {
  report.error = error.stack;
  throw error;
} finally {
  await browser?.close();
  await new Promise(r => server.close(r));
  await writeFile(join(out, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
}
