// CineForge v14: render chosen times before and after static batching in ONE scene load; prints draw calls, shader
// programs, ms and the batching stats, saves PNG pairs for a pixel diff (python3 tools/batchcheck.py <out>).
//   node tools/batchcheck.mjs <scene-dir> --t 14,40.5 --w 480 --h 270 --out dir [--stats-only]
import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { serve } from './server.mjs';
const args = process.argv.slice(2); const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const W = +opt('w', 480), H = +opt('h', 270), OUT = path.resolve(opt('out', 'batchcheck')); const times = String(opt('t', '14')).split(',').map(Number); const statsOnly = args.includes('--stats-only'); const mode = opt('mode', 'both'); // both: one load, batch in between; before|after: separate loads (less GPU memory)
fs.mkdirSync(OUT, { recursive: true });
const root = path.resolve(import.meta.dirname, '..'); const { srv, port } = await serve(root);
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-watchdog']);
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('[page error]', e.message)); page.on('console', (m) => { const t = m.text(); if (/^(batch|BC)/.test(t) || m.type() === 'error' || m.type() === 'warning') console.log(m.type(), t.slice(0, 300)); });
await page.goto(`http://127.0.0.1:${port}/${path.relative(root, path.resolve(args[0]))}/index.html?capture=1${mode === 'after' ? '' : '&nobatch=1'}${opt('q', '')}&w=${W}&h=${H}`);
await page.waitForFunction(() => window.CF && window.CF.ready, null, { timeout: 900000 });
const shoot = async (label) => { if (statsOnly) return; for (const t of times) {
  const r = await page.evaluate((t) => { const F = window.FILM, R = F.stage.renderer; R.info.autoReset = false; R.info.reset(); const t0 = performance.now(); CF.render(t); const ms = performance.now() - t0;
    return { t, shot: F.shotAt(t).name, calls: R.info.render.calls, tris: R.info.render.triangles, programs: R.info.programs.length, ms: Math.round(ms), lost: R.getContext().isContextLost(), geos: R.info.memory.geometries, texs: R.info.memory.textures, heapMB: Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6), png: R.domElement.toDataURL('image/png') }; }, t);
  fs.writeFileSync(path.join(OUT, `${label}${opt('tag', '')}_t${t.toFixed(2)}.png`), Buffer.from(r.png.split(',')[1], 'base64')); delete r.png; console.log('BC', label, JSON.stringify(r)); } };
if (mode === 'before' || mode === 'after') await shoot(mode);
else { await shoot('before');
  const st = await page.evaluate(async () => { const { freezeFilm } = await import('/engine/batch.js'); return freezeFilm(window.FILM, { log: (...a) => console.log(...a) }); });
  console.log('BC stats', JSON.stringify(st));
  await shoot('after'); }
await browser.close(); srv.close();
