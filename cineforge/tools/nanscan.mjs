// NaN scanner: renders time t once and reports every non-finite value in the scene graph that can black out a frame
// (object matrices, light colours/intensities, clip planes, shader uniforms, camera). One NaN in a light or uniform
// spreads through bloom and accumulation and turns the whole frame black.
//   node tools/nanscan.mjs <scene-dir> <t> [<t> ...]
import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import path from 'node:path';
import { serve } from './server.mjs';

const args = process.argv.slice(2); const sceneDir = args[0]; const times = args.slice(1).map(Number);
const root = path.resolve(import.meta.dirname, '..');
const { srv, port } = await serve(root);
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']);
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
page.on('pageerror', (e) => console.log('[page error]', e.message));
await page.goto(`http://127.0.0.1:${port}/${path.relative(root, path.resolve(sceneDir))}/index.html?capture=1&w=320&h=180`);
await page.waitForFunction(() => window.CF && window.CF.ready, null, { timeout: 900000 });
for (const t of times) {
  const out = await page.evaluate((t) => {
    const F = window.FILM; const s = F.shotAt(t); const keep = s.samples; s.samples = 1;
    try { F.renderAt(t); } finally { s.samples = keep; }
    const bad = []; const fin = (v) => (typeof v === 'number' ? Number.isFinite(v) : true);
    const chkArr = (a) => a && a.some && a.some((v) => typeof v === 'number' && !Number.isFinite(v));
    const name = (o) => { const p = []; for (let x = o; x; x = x.parent) p.unshift(x.name || x.type); return p.slice(-4).join('/'); };
    const chkVal = (v) => {
      if (v == null) return false; if (typeof v === 'number') return !Number.isFinite(v);
      if (v.isVector2 || v.isVector3 || v.isVector4 || v.isColor || v.isQuaternion) return Object.values(v).some((x) => typeof x === 'number' && !Number.isFinite(x));
      if (v.isMatrix3 || v.isMatrix4) return chkArr(v.elements);
      if (Array.isArray(v)) return v.some(chkVal);
      if (v.isPlane) return chkVal(v.normal) || !Number.isFinite(v.constant);
      return false;
    };
    const seenM = new Set();
    F.stage.scene.traverse((o) => {
      if (!o.visible) return;
      if (chkArr(o.matrixWorld.elements)) bad.push(['matrix', name(o)]);
      if (o.isLight && (chkVal(o.color) || !fin(o.intensity))) bad.push(['light', name(o), o.intensity]);
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of ms) {
        if (seenM.has(m)) continue; seenM.add(m);
        if (m.clippingPlanes && m.clippingPlanes.some(chkVal)) bad.push(['clip', name(o), m.name]);
        if (m.uniforms) for (const [k, u] of Object.entries(m.uniforms)) if (chkVal(u.value)) bad.push(['uniform', name(o), k]);
        for (const k of ['opacity', 'emissiveIntensity', 'envMapIntensity', 'roughness', 'metalness']) if (!fin(m[k])) bad.push(['mat', name(o), k, m[k]]);
        if (chkVal(m.color) || chkVal(m.emissive)) bad.push(['matcol', name(o), m.name]);
      }
      if (o.isInstancedMesh && chkArr(Array.from(o.instanceMatrix.array))) bad.push(['instances', name(o)]);
    });
    const cam = F.stage.camera; if (chkArr(cam.matrixWorld.elements) || chkArr(cam.projectionMatrix.elements)) bad.push(['camera']);
    const air = F.stage.air && F.stage.air.uniforms; if (air) for (const [k, u] of Object.entries(air)) if (chkVal(u.value)) bad.push(['air', k]);
    const px = new Uint8Array(4); const gl = F.stage.renderer.getContext(); gl.readPixels(160, 90, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return { shot: s.name, bad: bad.slice(0, 40), n: bad.length, px: Array.from(px) };
  }, t);
  console.log(`t=${t} shot=${out.shot} centre=${out.px} non-finite=${out.n}`); for (const b of out.bad) console.log('   ', JSON.stringify(b));
}
await browser.close(); srv.close();
