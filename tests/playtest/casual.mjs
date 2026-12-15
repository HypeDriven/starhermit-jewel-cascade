// Casual 2-minute playtest via real mouse clicks. Env: PLAN (json steps) optional.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
const dir = resolve('.');
const out = resolve('out/playtest/casual'); mkdirSync(out, { recursive: true });
function findPlaywright() {
  const roots = [dir, resolve(dir, '..'), ...readdirSync(resolve(dir, '..')).map((d) => resolve(dir, '..', d))];
  for (const r of roots) { const p = join(r, 'node_modules', 'playwright-core'); if (existsSync(p)) return createRequire(join(r, 'package.json'))('playwright-core'); }
  throw new Error('playwright-core not found');
}
const { chromium } = findPlaywright();
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.ts': 'text/plain', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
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
const { launchChrome } = await import('/home/albert/games/tools/gpu-chrome.mjs');
const { browser, close } = await launchChrome(chromium);
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const problems = [];
page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
page.on('pageerror', (e) => problems.push('pageerror ' + e.message));
let n = 0;
const shot = async (tag = '') => { await page.screenshot({ path: join(out, String(n++).padStart(2, '0') + '.png') }); console.log('shot', n - 1, tag); };
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => ['running', 'error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 90000 });

const t0 = Date.now();
await page.mouse.click(4, 4);
const aria = async (tag) => { let t = ''; for (let i = 0; i < 6 && !t.includes('button'); i++) { t = await page.locator('body').ariaSnapshot().catch(e => 'err'); if (!t.includes('button')) await page.waitForTimeout(500); } console.log('=== ' + tag + ' @' + Math.round((Date.now() - t0) / 1000) + 's\n' + t); await shot(tag); return t; };
const key = async (k, w = 700) => { await page.keyboard.down(k); await page.waitForTimeout(100); await page.keyboard.up(k); await page.waitForTimeout(w); };
await aria('title');
const steps = JSON.parse(process.env.KEYS ?? '["Enter","Tab","Enter","Enter","Enter","wait","ArrowRight","Enter","ArrowDown","Enter","ArrowRight","Enter","ArrowLeft","Enter","wait"]');
for (const k of steps) { await key(k, k === 'wait' ? 3000 : 900); await aria('after ' + k); }
console.log('problems', problems);
await close(); server.close();
