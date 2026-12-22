// CineForge v14: CPU cost of evaluating the film (animation, IK, rigs) per shot, without rendering
import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import path from 'node:path';
import { serve } from './server.mjs';
const args = process.argv.slice(2);
const root = path.resolve(import.meta.dirname, '..'); const { srv, port } = await serve(root);
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader']);
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
await page.goto(`http://127.0.0.1:${port}/${path.relative(root, path.resolve(args[0]))}/index.html?capture=1&nobatch=1&w=320&h=180`);
await page.waitForFunction(() => window.CF && window.CF.ready, null, { timeout: 900000 });
const r = await page.evaluate(() => { const F = window.FILM; const out = [];
  for (const s of F.shots) { const n = Math.max(3, Math.round(s.dur * 30 / 4)); const t0 = performance.now(); for (let i = 0; i < n; i++) F.evaluate(s.start + (i + 0.5) / n * s.dur); out.push([s.name, +((performance.now() - t0) / n).toFixed(1)]); }
  return out; });
console.log(r.map(([n, ms]) => `${n}:${ms}`).join('  '));
await browser.close(); srv.close();
