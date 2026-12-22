// CineForge v19d: ghost check at cuts (FAILURE_MODES 207, 217). A frame is an average of temporal sub-samples across the shutter;
// if anything the character draws (hair, skirt, limbs) differs a lot between those sub-samples, the frame shows a double
// exposure. For the first and last frame of every shot, evaluates N sub-sample times exactly as renderAt does and reports the
// largest jump of any girl vertex (relative to her root) between consecutive sub-samples, against the same measure mid-shot.
// usage: node tools/ghostcheck.mjs scenes/flower [N=6]
import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import path from 'node:path';
import { serve } from './server.mjs';
const [dir, nArg] = process.argv.slice(2); const N = +(nArg || 6);
const root = path.resolve(import.meta.dirname, '..'); const { srv, port } = await serve(root);
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader']);
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
await page.goto(`http://127.0.0.1:${port}/${path.relative(root, path.resolve(dir))}/index.html?capture=1&nobatch=1&w=320&h=180`);
await page.waitForFunction(() => window.FILM && window.FILM.debug, null, { timeout: 900000 });
const rows = await page.evaluate((N) => { const F = window.FILM; const G = F.debug.girl(); const fps = F.fps; const out = [];
  const meshes = []; G.root.traverse((o) => { if (o.isMesh && o.geometry.attributes.position.count > 50) meshes.push(o); });
  const snap = () => { G.root.updateMatrixWorld(true); const r = G.root.position; const arr = []; const V = r.constructor; const v = new V();
    for (const m of meshes) { const p = m.geometry.attributes.position; const step = Math.max(1, Math.floor(p.count / 400)); for (let i = 0; i < p.count; i += step) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).sub(r); arr.push(v.x, v.y, v.z); } } return arr; };
  const spread = (f, s) => { const t = f / fps, sh = (s.shutter || 0.5) / fps; let prev = null, worst = 0;
    for (let i = 0; i < N; i++) { const ti = Math.min(Math.max(t + ((i + 0.5) / N - 0.5) * sh, s.start + 1e-4), s.start + s.dur - 1e-4); F.evaluate(ti); const a = snap();
      if (prev && prev.length === a.length) for (let k = 0; k < a.length; k += 3) worst = Math.max(worst, Math.hypot(a[k] - prev[k], a[k + 1] - prev[k + 1], a[k + 2] - prev[k + 2])); prev = a; }
    return worst; };
  for (const s of F.shots) { const f0 = Math.ceil(s.start * fps - 1e-6), f1 = Math.ceil((s.start + s.dur) * fps - 1e-6) - 1, fm = Math.round((f0 + f1) / 2);
    const a = spread(f0, s), m = spread(fm, s), b = spread(f1, s);
    out.push(`${s.name.padEnd(10)} first f${f0} ${(a * 100).toFixed(1)} cm   mid ${(m * 100).toFixed(1)} cm   last f${f1} ${(b * 100).toFixed(1)} cm${Math.max(a, b) > Math.max(0.03, 2.5 * m) ? '   <-- GHOST' : ''}`); }
  return out; }, N);
console.log(rows.join('\n')); await browser.close(); srv.close();
