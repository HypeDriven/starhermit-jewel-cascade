import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
const dir = resolve('.');
const out = resolve('out/playtest/phone'); mkdirSync(out, { recursive: true });
let req;
for (const r of [dir, resolve(dir, '..'), ...readdirSync(resolve(dir, '..')).map((d) => resolve(dir, '..', d))]) {
  const p = join(r, 'node_modules', 'playwright-core');
  if (existsSync(p)) { req = createRequire(join(r, 'package.json'))('playwright-core'); break; }
}
const { chromium } = req ? req : (await import('playwright-core')).default;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary' };
const server = createServer((rq, res) => {
  const path = normalize(decodeURIComponent(new URL(rq.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  if (path === 'api/v1/time') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ serverTime: Date.now(), serverTimeIso: new Date().toISOString() })); return; }
  const parts = path.split('/');
  const file = join(dir, path);
  if (parts.some((p) => p.startsWith('.') || p === '..') || ['tests', 'tools', 'node_modules', 'out'].includes(parts[0]) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { launchChrome } = await import('/home/albert/games/tools/gpu-chrome.mjs');
let browser, gpu, close;
if (!process.env.NOOWN) {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  close = () => browser.close(); gpu = 'own';
} else ({ browser, gpu, close } = await launchChrome(chromium));
console.log('gpu', gpu);
const W = 390, H = 844;
const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text()); });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => ['running', 'error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 90000 });
await page.waitForTimeout(3000); await page.mouse.click(4, 4); await page.waitForTimeout(1500);
let n = 0;
const shot = async (tag = '') => { for (let k = 0; k < 2; k++) { try { await page.screenshot({ path: join(out, String(n).padStart(2, '0') + '.png'), timeout: 40000 }); break; } catch (e) { console.log('shot retry'); } } n++; console.log('shot', n - 1, tag); };
const tap = async (x, y) => { await page.touchscreen.tap(x, y); await page.waitForTimeout(900); };
const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(700); };


const items = () => page.evaluate(() => [...document.querySelectorAll('#starhermit-access button, #starhermit-access [role]')].filter(e=>e.getBoundingClientRect().width>0).map(e => { const r=e.getBoundingClientRect(); return { t:(e.getAttribute('aria-label')||e.textContent||'').trim(), x:r.x+r.width/2, y:r.y+r.height/2, role:e.getAttribute('role')||e.tagName }; }));
const dump = async (t, max = 60) => { const d = await items(); console.log('DUMP', t, d.length); for (const e of d.slice(0, max)) console.log('  ', e.role, '|', e.t.slice(0, 70), '|', Math.round(e.x), Math.round(e.y)); };
const settle = async () => { let prev = ''; for (let i = 0; i < 12; i++) { const d = JSON.stringify((await items()).map((e) => [e.t, Math.round(e.x), Math.round(e.y)])); if (d === prev) return; prev = d; await page.waitForTimeout(500); } };
const click = async (re, wait = 1500) => { await settle(); const d = await items(); const e = d.find((q) => q.role !== 'DIV' && re.test(q.t) && q.y > 0 && q.y < 844); if (!e) { console.log('NOT FOUND', re); return false; } await page.touchscreen.tap(e.x, e.y); await page.waitForTimeout(wait); return true; };
const has = async (re) => (await items()).some((e) => re.test(e.t));
const press = (k, w = 2000) => page.keyboard.press(k).then(() => page.waitForTimeout(w));
// tap a control; if it did not react (touch only focuses), Enter activates the focused one
const go = async (re, expect, tries = 3) => {
  for (let i = 0; i < tries; i++) {
    await click(re, 2500);
    await settle();
    if (await has(expect)) return true;
    await press('Enter', 2500); await settle();
    if (await has(expect)) return true;
  }
  console.log('GO FAILED', re, expect); return false;
};
const cells = async () => {
  const d = await items(); const g = {}; let w = 0, h = 0;
  for (const e of d) { const m = /^row (\d+) column (\d+): (.*)$/.exec(e.t); if (!m) continue; const r = +m[1] - 1, c = +m[2] - 1; g[r + ',' + c] = { r, c, what: m[3], x: e.x, y: e.y }; w = Math.max(w, c + 1); h = Math.max(h, r + 1); }
  return { g, w, h };
};
const COLORS = /^(\w+)(?:,|$| )/;
const colorOf = (cl) => { if (!cl) return null; if (/caged|frozen|crate|safe|brooch|empty/.test(cl.what)) return null; const m = /^([a-z]+)/.exec(cl.what); return m ? m[1] : null; };
const movable = (cl) => cl && !/caged|frozen|crate|safe|brooch|empty/.test(cl.what);
const matchAt = (col, w, h) => { for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { const k = col[r + ',' + c]; if (!k) continue; if (col[r + ',' + (c + 1)] === k && col[r + ',' + (c + 2)] === k) return true; if (col[(r + 1) + ',' + c] === k && col[(r + 2) + ',' + c] === k) return true; } return false; };
const findSwaps = ({ g, w, h }) => {
  const col = {}; for (const k in g) col[k] = movable(g[k]) ? colorOf(g[k]) : '#' + k;
  const out = [];
  for (const k in g) { const a = g[k]; if (!movable(a)) continue; for (const [dr, dc] of [[0, 1], [1, 0]]) { const b = g[(a.r + dr) + ',' + (a.c + dc)]; if (!movable(b)) continue; const c2 = { ...col }; const ka = a.r + ',' + a.c, kb = b.r + ',' + b.c; [c2[ka], c2[kb]] = [c2[kb], c2[ka]]; if (matchAt(c2, w, h)) out.push([a, b]); } }
  return out;
};
const endRe = /^(Next|Continue|Retry|Try again|Play again|Replay|Done|Results|Back to|Journey)/i;
const T0 = Date.now(); const late = () => Date.now() - T0 > 400000;
const playRound = async (label, { mode = 'best', maxMoves = 40 } = {}) => {
  let moves = 0, noSwap = 0;
  for (let it = 0; it < maxMoves + 10 && !late(); it++) {
    await settle();
    if (!(await has(/^row 1 column 1/))) {
      if (await has(/^Pause/) ) { await click(/^Board/, 2500); await settle(); }
      if (!(await has(/^row 1 column 1/))) { console.log('no board; ending round loop'); return moves; }
    }
    const cs = await cells();
    const sw = findSwaps(cs);
    if (!sw.length) { noSwap++; console.log('no swap found', noSwap); if (noSwap > 3) return moves; await click(/^Hint/, 1500); await page.waitForTimeout(3000); continue; }
    noSwap = 0;
    const [a, b] = mode === 'worst' ? sw[sw.length - 1] : sw[Math.floor(Math.random() * sw.length)];
    await page.touchscreen.tap(a.x, a.y); await page.waitForTimeout(700);
    await page.touchscreen.tap(b.x, b.y); moves++;
    await page.waitForTimeout(3500);
    if (moves % 3 === 1) await shot(label + ' move ' + moves);
    const d = await items();
    if (d.some((e) => endRe.test(e.t) && e.role === 'button' && e.y > 300)) { console.log('end buttons seen'); await shot(label + ' end'); return moves; }
  }
  return moves;
};
await shot('title');
await go(/^Journey/, /Gem hall/); await shot('journey');
await go(/^Stage 1$/, /^Start/); await shot('setup'); await dump('setup', 20);
await click(/^Start/, 8000); await shot('round'); await dump('round', 30);
await click(/^Board/, 3000); await shot('board'); await dump('board', 120);
const m1 = await playRound('s1'); console.log('moves', m1);
await shot('after round'); await dump('after round', 40);
await close(); server.close();
