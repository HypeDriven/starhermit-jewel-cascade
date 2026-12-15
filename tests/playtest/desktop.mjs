import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
const dir = resolve('.');
const out = resolve('out/playtest/desktop'); mkdirSync(out, { recursive: true });
function findPW() {
  for (const r of [dir, resolve(dir, '..'), ...readdirSync(resolve(dir, '..')).map((d) => resolve(dir, '..', d))]) {
    const p = join(r, 'node_modules', 'playwright-core');
    if (existsSync(p)) return createRequire(join(r, 'package.json'))('playwright-core');
  } throw new Error('no playwright');
}
const { chromium } = findPW();
const types = { '.ts': 'text/plain', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const remoteIndex = join(dir, 'starhermit-remote.json');
const remote = existsSync(remoteIndex) ? Object.fromEntries(Object.entries(JSON.parse(readFileSync(remoteIndex, 'utf8')).files).map(([name, meta]) => [meta.sha256, name])) : {};
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  if (path === 'api/v1/time') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ serverTime: Date.now(), serverTimeIso: new Date().toISOString() })); return; }
  if (path.startsWith('_remote/')) { const name = remote[path.split('/').at(-1)]; const f = name && join(dir, name); if (!f || !existsSync(f)) { res.writeHead(404).end(); return; } res.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }).end(readFileSync(f)); return; }
  const parts = path.split('/');
  if (parts.some((p) => p.startsWith('.') || p === '..') || ['tests', 'tools', 'node_modules'].includes(parts[0])) { res.writeHead(404).end(); return; }
  const file = join(dir, path);
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
process.env.GPU_ADAPTER ||= 'AMD';
const { launchChrome } = await import('/home/albert/games/tools/gpu-chrome.mjs');
const { browser, gpu, close } = await launchChrome(chromium);
console.log('gpu', gpu);
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log('console', m.type(), m.text()); });
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('requestfailed', (r) => console.log('reqfail', r.url(), r.failure()?.errorText));
page.on('response', (r) => { if (r.status() >= 400) console.log('http', r.status(), r.url()); });
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => ['running', 'error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 90000 }).catch(() => {});
console.log('state', await page.evaluate(() => document.documentElement.dataset.starhermit), (await page.evaluate(() => document.body.innerText)).slice(0, 300));
await page.waitForTimeout(3000);
let n = 0;
const shot = async () => { await page.screenshot({ path: join(out, String(n++).padStart(2, '0') + '.png') }); };
const key = async (k, w = 350) => { await page.keyboard.down(k); await page.waitForTimeout(100); await page.keyboard.up(k); await page.waitForTimeout(w); };
await page.mouse.click(4, 4); await page.waitForTimeout(1500);
console.log('diag', JSON.stringify(await page.evaluate(() => ({ c: [...document.querySelectorAll('canvas')].map((c) => [c.width, c.height]), webgpu: !!navigator.gpu, vis: document.visibilityState }))));
await shot();
await key('Enter', 1200); await shot();           // modes
await key('Tab'); await key('Enter', 1500); await shot(); // journey
const dirs = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
async function play(moves) {
  for (let i = 0; i < moves; i++) {
    if (i % 5 === 0) { await key('KeyH', 300); }
    // hint then try random move
    for (let j = 0; j < 1 + (i % 3); j++) await key(dirs[Math.floor(Math.random() * 4)], 80);
    await key('Enter', 150); await key(dirs[Math.floor(Math.random() * 4)], 100); await key('Enter', 1500);
    if (i % 3 === 0) await shot();
  }
}
for (let stage = 0; stage < 3; stage++) {
  await key('Enter', 1500); await shot();          // pick stage / setup
  await key('Enter', 4500); await shot();          // start, countdown
  await play(stage === 1 ? 4 : 18);
  if (stage === 1) { await page.waitForTimeout(40000); } // idle to lose
  await shot();
  await key('Escape', 800); await shot();
  await key('Escape', 800);
  await page.waitForTimeout(3000); await shot();
  await key('Enter', 1500); await shot();
  await key('Escape', 1000); await shot();
  await key('ArrowRight', 500); await shot();
}
await close(); server.close();
