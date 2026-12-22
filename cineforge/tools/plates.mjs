// Inspection plates: render stills from custom static cameras inside an existing shot's lighting and sets.
//   node tools/plates.mjs <scene-dir> <plates.json> <outDir> [--w 1600 --h 900 --samples 4]
//   plates.json: [{ "name": "dash_driver", "t": 8.0, "pos": [x,y,z], "look": [x,y,z], "lens": 30, "aperture": 0 }, ...]
// A plate keeps the shot that owns time t (sets, lights, exposure, world state at t) and only swaps its camera.
import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { serve } from './server.mjs';

const args = process.argv.slice(2); const [sceneDir, platesFile, outDir] = args;
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const W = +opt('w', 1600), H = +opt('h', 900), SAMPLES = +opt('samples', 4);
const plates = JSON.parse(fs.readFileSync(platesFile, 'utf8')); fs.mkdirSync(outDir, { recursive: true });
const root = path.resolve(import.meta.dirname, '..');
const { srv, port } = await serve(root);
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-watchdog']);
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('[page error]', e.message));
page.on('console', (m) => { const t = m.text(); if (/error|Error/.test(t) && !/GPU stall/.test(t)) console.log('[page]', t.slice(0, 300)); });
const init = opt('init', null); if (init) await page.addInitScript(init);
await page.goto(`http://127.0.0.1:${port}/${path.relative(root, path.resolve(sceneDir))}/index.html?capture=1&w=${W}&h=${H}`);
await page.waitForFunction(() => window.CF && window.CF.ready, null, { timeout: 900000 });
for (const p of plates) {
  const t0 = Date.now();
  const d = await page.evaluate(([p, n]) => {
    const F = window.FILM; const s = F.shotAt(p.t); const keep = { cam: s.cam, samples: s.samples, handheld: s.handheld, shutter: s.shutter, breathe: s.breathe };
    const V = F.stage.camera.position.constructor; s.cam = () => ({ pos: new V(...p.pos), look: new V(...p.look), lens: p.lens || 30, roll: 0, aperture: p.aperture || 0, focus: Math.hypot(p.pos[0] - p.look[0], p.pos[1] - p.look[1], p.pos[2] - p.look[2]) });
    s.samples = n; s.handheld = 0; s.shutter = 0; s.breathe = 0;
    try { if (p.eval) (0, eval)(p.eval); F.renderAt(p.t); return F.stage.renderer.domElement.toDataURL('image/jpeg', 0.92); }
    finally { Object.assign(s, keep); }
  }, [p, SAMPLES]);
  const f = path.join(outDir, `${p.name}.jpg`); fs.writeFileSync(f, Buffer.from(d.split(',')[1], 'base64')); console.log('plate', f, Date.now() - t0, 'ms');
}
await browser.close(); srv.close();
