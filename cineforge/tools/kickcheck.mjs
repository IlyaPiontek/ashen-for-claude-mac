// CineForge v19d: measured contact for the pebble kick (FAILURE_MODES 205): the toe of each foot vs the pebble, frame by frame.
// usage: node tools/kickcheck.mjs scenes/flower T0 T1 [step]   (story = film time before the first slow-motion window)
import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import path from 'node:path';
import { serve } from './server.mjs';
const [dir, a, b, st] = process.argv.slice(2);
const root = path.resolve(import.meta.dirname, '..'); const { srv, port } = await serve(root);
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader']);
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
await page.goto(`http://127.0.0.1:${port}/${path.relative(root, path.resolve(dir))}/index.html?capture=1&nobatch=1&w=320&h=180`);
await page.waitForFunction(() => window.FILM && window.FILM.debug, null, { timeout: 900000 });
const rows = await page.evaluate(([a, b, st]) => { const F = window.FILM; const G = F.debug.girl(); const pb = F.debug.pebble(); const out = [];
  for (let t = a; t <= b + 1e-9; t += st) { F.evaluate(t); G.root.updateMatrixWorld(true);
    const toe = (L) => { let m = null; L.ft.traverse((o) => { if (!m && o.isMesh) m = o; }); const g = m.geometry.attributes.position; const V = pb.position.constructor; let best = null, bz = -1e9; for (let i = 0; i < g.count; i++) { const z = g.getZ(i); if (z > bz) { bz = z; best = i; } } return new V().fromBufferAttribute(g, best).applyMatrix4(m.matrixWorld); };
    const p = pb.position; const R = toe(G.legs.R), L = toe(G.legs.L);
    out.push(`t ${t.toFixed(3)}  pebble ${p.x.toFixed(3)} ${p.y.toFixed(3)} ${p.z.toFixed(3)}  R toe ${R.x.toFixed(3)} ${R.y.toFixed(3)} ${R.z.toFixed(3)} gap ${(R.distanceTo(p) * 100).toFixed(1)} cm  L toe gap ${(L.distanceTo(p) * 100).toFixed(1)} cm`); }
  return out; }, [+a, +b, +(st || 1 / 60)]);
console.log(rows.join('\n')); await browser.close(); srv.close();
