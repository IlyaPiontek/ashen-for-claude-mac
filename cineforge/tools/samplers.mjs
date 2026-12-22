// Sampler budget: renders frame t, then lists every compiled program's texture-unit use against a 16-unit budget
// (Apple GPUs through ANGLE/Metal give a fragment shader 16 texture units; SwiftShader gives more, so an over-budget
// material renders locally and silently vanishes on the Mac). Also lists the shadow-casting lights in view.
//   node tools/samplers.mjs <scene-dir> t1,t2,...
import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import path from 'node:path';
import { serve } from './server.mjs';
const [sceneDir, ts] = process.argv.slice(2); const times = String(ts).split(',').map(Number);
const root = path.resolve(import.meta.dirname, '..');
const { srv, port } = await serve(root);
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']);
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
page.on('pageerror', (e) => console.log('[page error]', e.message));
await page.goto(`http://127.0.0.1:${port}/${path.relative(root, path.resolve(sceneDir))}/index.html?capture=1&w=320&h=180`);
await page.waitForFunction(() => window.CF && window.CF.ready, null, { timeout: 900000 });
for (const t of times) {
  const out = await page.evaluate((t) => {
    const F = window.FILM; const s = F.shotAt(t); const k = s.samples; s.samples = 1; try { F.renderAt(t); } finally { s.samples = k; }
    const r = F.stage.renderer, gl = r.getContext(); const S = new Set([gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_3D, gl.SAMPLER_2D_ARRAY]);
    const progs = r.info.programs.map((p) => { const n = gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS); let c = 0; const names = [];
      for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(p.program, i); if (S.has(u.type)) { c += u.size; names.push(u.name.replace(/\[0\]$/, '') + (u.size > 1 ? `x${u.size}` : '')); } }
      return { name: p.name, c, names: names.join(' ') }; }).sort((a, b) => b.c - a.c);
    const lights = []; F.stage.scene.traverse((o) => { if (o.isLight && o.castShadow && o.visible) { let v = true; for (let q = o; q; q = q.parent) if (!q.visible) v = false; if (v) lights.push((o.name || o.type) + ':' + o.intensity.toFixed(1)); } });
    return { shot: s.name, max: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS), over: progs.filter((p) => p.c > 16).length, top: progs.slice(0, 6), lights };
  }, t);
  console.log(`t=${t} shot=${out.shot} unitsHere=${out.max} programsOver16=${out.over} shadowLights=${out.lights.length}: ${out.lights.join(', ')}`);
  for (const p of out.top) console.log(`   ${p.c} ${p.name}: ${p.names}`);
}
await browser.close(); srv.close();
