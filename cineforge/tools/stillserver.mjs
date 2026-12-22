// CineForge v22: a still server. Loads the scene ONCE in one Chrome (on the Mac: the Metal GPU) and renders stills on
// request, so checking a camera or a pose costs a fraction of a second instead of a Chrome start plus a scene build (15-20 s)
// per still. It reloads the scene by itself when any .js under engine/ or the scene folder changed since the last load
// (after a git sync), so it never shows stale code.
//
//   node tools/stillserver.mjs scenes/<film> [--port 7777] [--w 960 --h 540] [--q "extra=page&query"]
//
// Then, from any shell on the same machine (Desktop Commander, a worker, a script):
//   curl -s 'http://127.0.0.1:7777/still?t=12.5,18&label=cam2'               -> JSON { files, ms } (JPEGs in out/stills/)
//   curl -s 'http://127.0.0.1:7777/still?t=12.5&v=<url-encoded js>&label=x'   JS runs in the page first (window.__tune hooks)
//   curl -s 'http://127.0.0.1:7777/sheet?t=4,9,14,22&label=plan'              stills + one contact sheet
//   curl -s 'http://127.0.0.1:7777/still?t=16.2&samples=8&label=final'       v25b: temporal samples as in the final render
// Samples: this page (index.html) sets no film.minSamples, so a shot without its own `samples` renders ONE temporal sample here,
// while the render page renders max(shot samples, meta.samples) (8; review 4). Fine for framing and poses, wrong for dither, grain
// and motion blur (FAILURE_MODES 353): pass samples=N (the film's meta.samples for the final's look). The JSON reports `samples`.
//   curl -s 'http://127.0.0.1:7777/reload'      curl -s 'http://127.0.0.1:7777/status'      curl -s 'http://127.0.0.1:7777/quit'
// Variants change page state; add &reset=1 to reload the scene before a request. Requests are served one at a time.
// One server per scene and size; run a second one on another port for a second worktree or size.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { serve } from './server.mjs';
import { launchChrome, gpuName } from './browser.mjs';

const args = process.argv.slice(2); const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const sceneDir = path.resolve(args[0] || ''); if (!fs.existsSync(path.join(sceneDir, 'film.js'))) { console.log('usage: node tools/stillserver.mjs scenes/<film> [--port 7777]'); process.exit(2); }
const root = path.resolve(import.meta.dirname, '..');
const W = +opt('w', 960), H = +opt('h', 540), PORT = +opt('port', 7777), EXTRA = opt('q', '');
const OUT = path.resolve(opt('out', path.join(sceneDir, 'out', 'stills'))); fs.mkdirSync(OUT, { recursive: true });
const rel = path.relative(root, sceneDir).split(path.sep).join('/');

// newest modification time of the code the scene runs (engine + scene folder), to reload after a sync
const codeStamp = () => { let m = 0; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
  if (e.name === 'out' || e.name === 'node_modules' || e.name.startsWith('.')) continue; const p = path.join(d, e.name);
  if (e.isDirectory()) walk(p); else if (/\.(js|mjs|glsl|json)$/.test(e.name)) m = Math.max(m, fs.statSync(p).mtimeMs); } };
  walk(path.join(root, 'engine')); walk(sceneDir); return m; };

const { srv: files, port: filePort } = await serve(root);
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-watchdog',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding']);
const page = await browser.newPage({ viewport: { width: W, height: H } });
const errors = []; page.on('pageerror', (e) => { errors.push(e.message); console.log('[page error]', e.message); });
let loadedAt = 0, stamp = 0, loads = 0, served = 0, gpu = '';
async function load() {
  const t0 = Date.now(); errors.length = 0; stamp = codeStamp();
  await page.goto(`http://127.0.0.1:${filePort}/${rel}/index.html?capture=1&w=${W}&h=${H}${EXTRA ? '&' + EXTRA : ''}`);
  await page.waitForFunction(() => window.CF && window.CF.ready, null, { timeout: 300000 });
  loadedAt = Date.now(); loads++; if (!gpu) gpu = await gpuName(page);
  console.log(`loaded ${rel} ${W}x${H} in ${Date.now() - t0} ms (${gpu})`); return Date.now() - t0;
}
await load();

let busy = Promise.resolve();  // one request at a time: the page renders one frame at a time anyway
const queue = (fn) => { const p = busy.then(fn, fn); busy = p.catch(() => {}); return p; };
async function stills(q) {
  const t0 = Date.now(); let reloadMs = 0;
  if (q.get('reset') === '1' || codeStamp() > stamp) reloadMs = await load();
  const times = (q.get('t') || '0').split(',').map(Number); const js = q.get('v') || ''; const label = (q.get('label') || 'still').replace(/[^\w.-]/g, '_');
  const out = [], samples = [];
  for (const t of times) {
    const [d, n] = await page.evaluate(([js, t, ns]) => { if (js) (0, eval)(js); const F = window.FILM, prev = F ? F.minSamples : undefined;
      if (F && ns) F.minSamples = ns; const sh = F ? F.shotAt(t) : null; const n = sh ? Math.max(sh.samples || 1, (F && F.minSamples) || 1) : 1;
      try { CF.render(t); } finally { if (F) F.minSamples = prev; } return [CF.grab(0.9), n]; }, [js, t, +(q.get('samples') || 0)]);
    const f = path.join(OUT, `${label}_t${t.toFixed(2)}.jpg`); fs.writeFileSync(f, Buffer.from(d.split(',')[1], 'base64')); out.push(f); samples.push(n); served++;
  }
  return { files: out, samples, ms: Date.now() - t0, reloadMs, errors: [...errors] };
}
async function sheet(q) {
  const r = await stills(q); const cols = +(q.get('cols') || Math.min(4, r.files.length));
  const d = await page.evaluate(async ({ imgs, cols }) => {  // tile in the page: no ffmpeg or PIL needed on the Mac
    const ims = await Promise.all(imgs.map((src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = src; })));
    const w = ims[0].width / 2, h = ims[0].height / 2, rows = Math.ceil(ims.length / cols); const c = document.createElement('canvas'); c.width = w * cols; c.height = h * rows;
    const g = c.getContext('2d'); ims.forEach((im, i) => g.drawImage(im, (i % cols) * w, Math.floor(i / cols) * h, w, h)); return c.toDataURL('image/jpeg', 0.85);
  }, { imgs: r.files.map((f) => 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64')), cols });
  const f = path.join(OUT, `${(q.get('label') || 'still').replace(/[^\w.-]/g, '_')}_sheet.jpg`); fs.writeFileSync(f, Buffer.from(d.split(',')[1], 'base64'));
  return { ...r, sheet: f };
}

const api = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj, null, 1) + '\n'); };
  try {
    if (u.pathname === '/still') return send(200, await queue(() => stills(u.searchParams)));
    if (u.pathname === '/sheet') return send(200, await queue(() => sheet(u.searchParams)));
    if (u.pathname === '/reload') return send(200, { reloadMs: await queue(load), errors });
    if (u.pathname === '/status') return send(200, { scene: rel, w: W, h: H, gpu, loads, served, loadedSecondsAgo: Math.round((Date.now() - loadedAt) / 1000), codeChanged: codeStamp() > stamp, out: OUT });
    if (u.pathname === '/quit') { send(200, { bye: true }); await browser.close(); files.close(); api.close(); return process.exit(0); }
    send(404, { routes: ['/still?t=..&v=..&label=..&reset=1', '/sheet?t=..', '/reload', '/status', '/quit'] });
  } catch (e) { send(500, { error: e.message, errors }); }
});
api.listen(PORT, '127.0.0.1', () => console.log(`still server for ${rel} on http://127.0.0.1:${PORT}  (/still?t=..  /sheet?t=..  /status  /reload  /quit)`));
