// Probe one frame time under variants (sN = N samples, hide:<name> = hide a named object): render ms, context loss, mean brightness.
//   node tools/probe.mjs <t> s1 s4 hide:dust
import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const { serve } = await import('./server.mjs');
const { srv, port } = await serve(root);
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']);
const page = await browser.newPage({ viewport: { width: +(process.env.W||480), height: +(process.env.H||270) } });
page.on('pageerror', (e) => console.log('[page error]', e.message));
page.on('console', (m) => { const t = m.text(); if (!/GPU stall|404/.test(t)) console.log('[page]', t.slice(0, 200)); });
await page.goto(`http://127.0.0.1:${port}/scenes/ignition/index.html?capture=1&w=${process.env.W||480}&h=${process.env.H||270}`);
await page.waitForFunction(() => window.CF && window.CF.ready, null, { timeout: 900000 });
const times = String(process.argv[2]).split(',').map(Number); const variants = process.argv.slice(3);
for (const t of times) for (const v of variants) {
  const r = await page.evaluate(([t, v]) => {
    const F = window.FILM; const s = F.shotAt(t); const keep = s.samples; const hide = [];
    if (v.startsWith('s')) s.samples = +v.slice(1);
    if (v.startsWith('js:')) { s.samples = 2; (0, eval)(v.slice(3)); }
    if (v.startsWith('hide:')) { s.samples = 2; const nms = v.slice(5).split('+'); F.stage.scene.traverse((o) => { if (nms.includes(o.name) && o.visible) { o.visible = false; hide.push(o); } }); }
    const t0 = performance.now(); F.renderAt(t); const ms = performance.now() - t0;
    const gl = F.stage.renderer.getContext(); const lost = gl.isContextLost();
    const c = document.createElement('canvas'); c.width = 48; c.height = 27; const x = c.getContext('2d'); x.drawImage(F.stage.renderer.domElement, 0, 0, 48, 27);
    const d = x.getImageData(0, 0, 48, 27).data; let sum = 0, nan = 0; for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
    // post chain scan: any non-finite uniform in a stage pass (DOF, bloom, AO, air, grade)
    const bad = []; const nf = (v) => v == null ? false : typeof v === 'number' ? !Number.isFinite(v) : (v.isVector2 || v.isVector3 || v.isVector4 || v.isColor) ? Object.values(v).some((x) => typeof x === 'number' && !Number.isFinite(x)) : (v.isMatrix4 || v.isMatrix3) ? v.elements.some((x) => !Number.isFinite(x)) : Array.isArray(v) ? v.some(nf) : false;
    const seen = new Set(); const visit = (obj, label, depth) => { if (!obj || typeof obj !== 'object' || seen.has(obj) || depth > 3) return; seen.add(obj);
      const U = obj.uniforms || (obj.material && obj.material.uniforms); if (U) for (const [k, u] of Object.entries(U)) if (u && nf(u.value)) bad.push(label + '.' + k + '=' + String(u.value));
      if (obj.isObject3D || obj.isTexture || obj.isWebGLRenderTarget || obj.isWebGLRenderer) return;
      for (const [k, o] of Object.entries(obj)) if (o && typeof o === 'object') visit(o, label + '.' + k, depth + 1); };
    visit(F.stage, 'stage', 0);
    // HDR targets: count non-finite / overflowing pixels (one NaN or Inf pixel spreads through bloom and blacks the frame)
    const h2f = (h) => { const e = (h >> 10) & 31, m = h & 1023, sg = h >> 15 ? -1 : 1; return e === 31 ? (m ? NaN : sg * Infinity) : e === 0 ? sg * m * 2 ** -24 : sg * (1 + m / 1024) * 2 ** (e - 15); };
    const scanRT = (rt, label) => { if (!rt) return; const W = rt.width, H = rt.height; const buf = new Uint16Array(W * H * 4);
      try { F.stage.renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf); } catch (e) { bad.push(label + ': read failed ' + e.message); return; }
      let nan = 0, inf = 0, mx = 0, first = null; for (let i = 0; i < buf.length; i++) { if ((i & 3) === 3) continue; const v = h2f(buf[i]); if (Number.isNaN(v)) { nan++; first = first || [(i >> 2) % W, Math.floor((i >> 2) / W)]; } else if (!Number.isFinite(v)) { inf++; first = first || [(i >> 2) % W, Math.floor((i >> 2) / W)]; } else if (v > mx) mx = v; }
      bad.push(`${label}: nan=${nan} inf=${inf} max=${mx.toFixed(1)} first=${first}`); };
    const flagRT = (tex, label) => { // NaN/Inf/overflow map of an HDR texture via an 8-bit flag pass
      const st = F.stage, r = st.renderer, SM = st.accQuad.material.constructor, RT = st.accRT.constructor, Q = st.accQuad.constructor;
      const W = st.accRT.width, H = st.accRT.height; const out = new RT(W, H); const q = new Q(new SM({ uniforms: { t: { value: tex } }, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
        fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main(){ vec3 c=texture2D(t,vUv).rgb; bool n=any(isnan(c)); bool i=any(isinf(c)); float m=max(c.r,max(c.g,c.b)); gl_FragColor=vec4(n?1.:0., i?1.:0., clamp(m/64.,0.,1.), 1.); }' }));
      r.setRenderTarget(out); q.render(r); const px = new Uint8Array(W * H * 4); r.readRenderTargetPixels(out, 0, 0, W, H, px); r.setRenderTarget(null);
      let nan = 0, inf = 0, hot = 0, mx = 0, first = null; for (let i = 0; i < W * H; i++) { const a = px[i * 4], b = px[i * 4 + 1], m = px[i * 4 + 2]; if (a > 127) { nan++; first = first || [i % W, Math.floor(i / W)]; } if (b > 127) { inf++; first = first || [i % W, Math.floor(i / W)]; } if (m > 250) hot++; mx = Math.max(mx, m); }
      bad.push(`${label}: nan=${nan} inf=${inf} >64:${hot} max/64=${(mx / 255).toFixed(2)} first(x,y from bottom)=${first}`); out.dispose(); q.dispose(); };
    if (v.includes('rt')) { flagRT(F.stage.sceneRT.texture, 'sceneRT'); flagRT(F.stage.accRT.texture, 'accRT'); }
    F.stage.scene.traverse((o) => { if (o.matrixWorld.elements.some((x) => !Number.isFinite(x))) bad.push('matrix:' + (o.parent ? o.parent.name + '/' : '') + (o.name || o.type));
      if (o.isLight && (!Number.isFinite(o.intensity) || nf(o.color))) bad.push('light:' + o.name);
      const m = o.material; if (m && m.uniforms) for (const [k, u] of Object.entries(m.uniforms)) if (u && nf(u.value)) bad.push('u:' + (o.name || o.type) + '.' + k); });
    s.samples = keep; hide.forEach((o) => (o.visible = true));
    return { t, v, ms: Math.round(ms), lost, mean: (sum / (48 * 27 * 3)).toFixed(1), stats: JSON.stringify(F.stats || {}).slice(0, 120), bad: bad.slice(0, 12) };
  }, [t, v]);
  console.log(JSON.stringify(r));
}
await browser.close(); srv.close();
