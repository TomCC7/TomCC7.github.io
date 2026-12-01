import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, stat, readdir, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist'); const evidence = join(root, 'preview-shots');
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.pdf':'application/pdf','.woff2':'font/woff2','.ttf':'font/ttf','.xml':'application/xml','.ico':'image/x-icon'};
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    let file = resolve(dist, '.' + pathname);
    if (!file.startsWith(dist + '/') && file !== dist) throw Error('invalid path');
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    const data = await readFile(file);
    res.writeHead(200, {'Content-Type':types[extname(file)] || 'application/octet-stream'}).end(data);
  } catch { res.writeHead(404, {'Content-Type':'text/html; charset=utf-8'}).end(await readFile(join(dist,'404.html'))); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const article = '/projects/superreach/';
const report = {base, engine:'headless Chromium', matrix:[], routeAudit:[], assetAudit:{}, interactions:{}, sandbox:{}, problems:[]};
const layouts = {desktop:{width:1440,height:1000}, mobile:{width:390,height:844}};
const routes = ['/', '/projects/', '/publications/', article, '/projects/teleop-xr/'];
const names = {
  'desktop-light:/':'home-light', 'desktop-dark:/':'home-dark', 'desktop-light:/projects/':'projects-light',
  'desktop-light:/projects/superreach/':'superreach-article-light', 'desktop-dark:/projects/superreach/':'superreach-article-dark',
  'mobile-light:/projects/superreach/':'superreach-mobile', 'mobile-dark:/projects/superreach/':'superreach-mobile-dark',
};
let browser;
await mkdir(evidence,{recursive:true});
try {
  const options = {headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']};
  if (process.env.CHROMIUM_PATH) options.executablePath = process.env.CHROMIUM_PATH;
  browser = await chromium.launch(options);
  report.version = browser.version();
  const canonical = new Set();
  const links = new Set(['/files/resume.pdf','/files/resume_su24.pdf','/talkmap/map.html','/sitemap.xml','/llms.txt']);
  const files = (await readdir(dist, {recursive:true})).filter(x => x.endsWith('.html'));
  for (const file of files.sort()) {
    const text = await readFile(join(dist,file),'utf8');
    const route = '/' + file.replace(/(^|\/)index\.html$/, '$1');
    const res = await fetch(base + route);
    assert.equal(res.status, 200, route);
    const isAlias = text.includes('http-equiv="refresh"');
    const layout = text.includes('class="site-mast"');
    const aliasTo = isAlias ? text.match(/content="0;url=([^"]+)/)?.[1] : undefined;
    if (layout) canonical.add(route);
    report.routeAudit.push({route,status:res.status,layout,aliasTo});
    for (const [, addr] of text.matchAll(/\b(?:href|src)=["'](\/(?!\/)[^"'?#]*)/g)) links.add(addr);
  }
  for (const url of links) {
    const r = await fetch(base+url);
    report.assetAudit[url] = r.status;
    if (!r.ok) report.problems.push(`Broken local link: ${url} (${r.status})`);
    await r.arrayBuffer();
  }
  report.canonicalRouteCount = canonical.size;
  for (const [device, viewport] of Object.entries(layouts)) {
    for (const theme of ['light','dark']) {
      const context = await browser.newContext({viewport, colorScheme:theme, isMobile:device==='mobile', hasTouch:device==='mobile', reducedMotion:'reduce'});
      const page = await context.newPage();
      const errors = [];
      page.on('response', res => { if (res.url().startsWith(base) && res.status() >= 400) errors.push(`${res.status()} ${res.url()}`); });
      page.on('requestfailed', req => { if (req.url().startsWith(base)) errors.push(`${req.failure()?.errorText} ${req.url()}`); });
      page.on('pageerror', error => { if (!error.stack?.includes('.hf.space')) errors.push(error.message); });
      page.on('console', msg => { if (msg.type() === 'error' && msg.location().url.startsWith(base)) errors.push(msg.text()); });
      for (const route of routes) {
        errors.length=0;
        const res = await page.goto(base+route,{waitUntil:'domcontentloaded'});
        await page.locator('h1').first().waitFor();
        const state = await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all([...document.images].map(img => { img.loading = 'eager'; return img.decode().catch(() => {}); }));
          const dt = document.documentElement;
          return {theme:dt.dataset.theme, clientWidth:dt.clientWidth, scrollWidth:Math.max(dt.scrollWidth, document.body.scrollWidth),
            font:getComputedStyle(document.body).fontFamily, sourceSansLoaded: [...document.fonts].some(f=>f.family.replaceAll('"','') === 'Source Sans Pro' && f.status==='loaded'),
            images:[...document.images].map(i=>({src:i.getAttribute('src'),naturalWidth:i.naturalWidth})),
            viewportBg:getComputedStyle(dt).backgroundColor,
            overflowElements: Math.max(dt.scrollWidth, document.body.scrollWidth) > dt.clientWidth ? [...document.querySelectorAll('body *')].filter(e=>!e.closest('.table-scroll')&&e.getBoundingClientRect().right>dt.clientWidth+1).slice(0,30).map(e=>[e.tagName,e.id, String(e.className).slice(0,70),e.getBoundingClientRect().right]) : [],
            tocPosition:document.querySelector('#toc') ? getComputedStyle(document.querySelector('#toc')).position : undefined,
          };
        });
        report.matrix.push({device, viewport, route, status:res.status(), ...state, errors:[...errors]});
        const name = names[`${device}-${theme}:${route}`];
        if (name) await page.screenshot({path:join(evidence,`${name}.png`), animations:'disabled', timeout:10000});
        assert.equal(res.status(),200,route);
        assert.equal(state.theme,theme,route);
        assert.equal(state.clientWidth,viewport.width,route);
        assert.equal(state.scrollWidth,state.clientWidth,`${theme} ${device} ${route} horizontal overflow`);
        assert.ok(state.sourceSansLoaded,`Source Sans Pro failed: ${route}`);
        assert.ok(state.images.every(i=>i.naturalWidth>0),`Broken image: ${route}`);
        assert.deepEqual(errors,[],route);
        if (route === article) {
          const figureBackgrounds = await page.locator('main figure img[src$=".svg"]').evaluateAll(images => images.map(img => getComputedStyle(img).backgroundColor));
          assert.deepEqual(figureBackgrounds,Array(3).fill('rgb(255, 255, 255)'));
          assert.equal(await page.locator('main table').count(),7);
          assert.equal(await page.locator('main figure').count(),9);
          const payloadFigures = await page.locator('main figure img[src*="/n53-"]').evaluateAll(images =>
            images.map(img => ({src:img.getAttribute('src'), width:img.naturalWidth, height:img.naturalHeight})));
          assert.deepEqual(payloadFigures, [
            {src:'/images/superreach/n53-payload-accuracy-overview.png',width:3960,height:1350},
            {src:'/images/superreach/n53-dynamic-tracking-traces.png',width:3960,height:3060},
            {src:'/images/superreach/n53-static-waypoints-and-droop.png',width:3960,height:1440},
          ]);
          const n53Headings = await page.locator('main h2').filter({hasText:/^N(53|59)/}).evaluateAll(headings =>
            headings.map(heading => ({text:heading.textContent, hash:'#'+heading.id})));
          assert.deepEqual(n53Headings.map(h=>h.text), [
            'N53: Training for delayed feedback',
            'N53 on real OpenYAM: Zero-shot payload sweep',
            'N59–N61: Training without an offline trajectory bank',
          ]);
          for (const {hash} of n53Headings) await page.locator(`#toc a[href="${hash}"]`).waitFor({state:'attached'});
          report.matrix.at(-1).n53 = {payloadFigures, headings:n53Headings};
          for (const [index, section] of ['training','hardware','ablation'].entries()) {
            await page.locator(`main [id=${JSON.stringify(n53Headings[index].hash.slice(1))}]`).scrollIntoViewIfNeeded();
            await page.screenshot({path:join(evidence,`n53-${section}-${device}-${theme}.png`),animations:'disabled'});
          }
          assert.deepEqual(errors,[],route);
          const screenshot = page.locator('main img[src$="sandbox-openyam-workstation.png"]');
          assert.deepEqual(await screenshot.evaluate(async img=>{await img.decode();return [img.naturalWidth,img.naturalHeight];}),[1440,900]);
          const text = await page.locator('main').innerText();
          assert.match(text,/0\.095 mm/); assert.match(text,/0\.0% minimum peak torque margin/); assert.match(text,/Real-Hardware Evaluation/);
          await page.locator('#toc a[href="#results"]').waitFor({state:'attached'});
          if (device==='mobile') {
            await page.locator('#live-sandbox').evaluate(el=>el.scrollIntoView());
            await page.locator('[data-toc-open]').click();
            assert.equal(await page.locator('[data-toc-open]').getAttribute('aria-expanded'),'true');
          } else {
            await page.locator('#controller-design').evaluate(el=>el.scrollIntoView());
            assert.equal(state.tocPosition,'sticky');
            await page.waitForFunction(()=>document.querySelector('#toc .toc-sec.is-active > a')?.getAttribute('href')==='#controller-design');
          }
          await page.locator('#toc a[href="#results"]').click();
          await page.waitForFunction(()=>location.hash==='#results' && document.querySelector('#results').getBoundingClientRect().top < innerHeight && document.querySelector('#toc .toc-sec.is-active > a')?.getAttribute('href')==='#results');
          report.interactions[`${device}-${theme}-toc`] = {hash:new URL(page.url()).hash, active:await page.locator('#toc li.is-active > a').getAttribute('href'), citation:await page.locator('footer .citation.long').textContent()};
          if (device==='desktop'&&theme==='dark') await page.screenshot({path:join(evidence,'superreach-results-dark.png'),animations:'disabled'});
        }
      }
      await page.goto(base);
      await page.locator('#theme-toggle').click();
      const alternate = theme === 'light' ? 'dark' : 'light';
      await page.waitForFunction(t=>document.documentElement.dataset.theme===t, alternate);
      await Promise.all([page.waitForURL('**/projects/'),page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Projects'}).click()]);
      assert.equal(await page.locator('html').getAttribute('data-theme'),alternate);
      await page.reload();
      assert.equal(await page.evaluate(()=>localStorage.getItem('theme')),alternate);
      assert.equal(await page.locator('html').getAttribute('data-theme'),alternate);
      report.interactions[`${device}-${theme}-theme`] = {system:theme, toggled:alternate, persistedThroughNavigationAndReload:true};
      await context.close();
    }
  }
  // Use a fresh browser for the real cross-origin WebGL frame, separate from the matrix.
  await browser.close();
  browser = await chromium.launch(options);
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  const externalIssues = new Set();
  page.on('response', r => {if (!r.url().startsWith(base) && r.status()>=400) externalIssues.add(`${r.status()} ${r.url()}`)});
  page.on('requestfailed', r => {if (!r.url().startsWith(base)) externalIssues.add(`${r.failure()?.errorText} ${r.url()}`)});
  page.on('console', m => {if (m.type()==='error') externalIssues.add(m.text())});
  try {
    await page.goto(base + article, {waitUntil:'domcontentloaded'});
    await page.locator('img[src$="sandbox-openyam-workstation.png"]').scrollIntoViewIfNeeded();
    const iframe = page.locator('#live-sandbox-frame');
    await iframe.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await page.waitForFunction(()=>{const r=document.querySelector('#live-sandbox-frame').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;});
    const box = await iframe.boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    const inner = await (await iframe.elementHandle()).contentFrame();
    await inner.waitForFunction(()=>window.demo?.ready && demo.state?.tick > 10 && demo.renderFrames > 2,null,{timeout:30000});
    assert.equal(await inner.locator('#target-backend').inputValue(),'sim');
    await inner.locator('#preset').selectOption('reach');
    await inner.waitForFunction(()=>demo.state.preset==='reach' && !demo.state.trajectoryPlaying);
    await inner.locator('#trajectory-play').click();
    await inner.waitForFunction(()=>demo.state.trajectoryTime>.2);
    await inner.locator('#trajectory-pause').click();
    await inner.waitForFunction(()=>!demo.state.trajectoryPlaying);
    const paused = await inner.evaluate(()=>demo.state.trajectoryTime);
    await inner.locator('#trajectory-play').click();
    await inner.waitForFunction(t=>demo.state.trajectoryTime>t+.1,paused);
    const sample = await inner.evaluate(()=>({tick:demo.state.tick, checkpoint:demo.state.checkpoint, trajectoryTime:demo.state.trajectoryTime, errors:[...browserErrors,...demo.errors]}));
    assert.deepEqual([...externalIssues,...sample.errors],[]);
    report.sandbox = {status:'ready',url:inner.url(),sample,pauseResume:true,errors:[]};
    await iframe.screenshot({path:join(evidence,'superreach-sandbox-live.png'),timeout:15000});
  } catch (ex) {
    const frame = page.frames().find(f => f.url().includes('.hf.space'));
    const diagnostics = await frame?.evaluate(() => ({ status: document.querySelector('#status')?.textContent, engine:document.querySelector('#engine')?.textContent, button:document.querySelector('#run')?.textContent, browserErrors:window.browserErrors, module:document.querySelector('script[type=module]')?.src, resources:performance.getEntriesByType('resource').map(r=>r.name).slice(-15) })).catch(e=>({error:e.message}));
    report.sandbox = {status:'not verified', error:ex.message, frameUrls:page.frames().map(f=>f.url()), errors:[...externalIssues], diagnostics};
    report.problems.push(`Live sandbox: ${ex.message}`);
  }
} catch (e) { report.problems.push(e.stack || String(e)); }
finally {
  await browser?.close();
  await new Promise(r=>server.close(r));
  report.serverStopped = !server.listening;
  await writeFile(join(evidence,'verification.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({version:report.version, matrix:report.matrix.length, routes:report.routeAudit.length, localLinks:Object.keys(report.assetAudit).length, problems:report.problems, sandbox:report.sandbox, serverStopped:report.serverStopped}));
}
if (report.problems.length) process.exitCode = 1;
