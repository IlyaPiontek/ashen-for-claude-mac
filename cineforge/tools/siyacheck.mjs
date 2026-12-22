// CineForge v21 (SIYAYA DIGITAL, Fable round 1): the film's measurable checks. Every number Fable could only eyeball is measured here
// from the posed scene (window.FILM), so the next film catches it before a review does.
//   node tools/siyacheck.mjs scenes/siya
// Each check prints one line that starts with PASS or FAIL (details on indented lines):
//   1 power_contact     right glove vs the power button's top at T_POWER +-0.05 s (gap <= 1.5 mm, nothing > 2 mm below)
//   2 trackpad_contact  glove vs the trackpad top over every swipe / tap beat +-0.12 s (gap <= 2 mm)
//   3 plane_screen      no plane vertex behind the page (signed distance along the page normal >= -2 mm) T_PLANE0 .. T_POP+0.3
//   4 plane_in_frame    share of frames with the plane's bbox centre inside NDC |x|<=0.85, |y|<=0.9, and its median width
//   5 face_visible      share of frames with the face in frame and facing the lens, per shot
//   6 glitter_yaw       max |d chairYaw / dt| over glitter and boom's last 0.5 s (<= 15 deg/s)
//   7 title_size        Siya's projected height on the title shot at 84.3 s (>= 18 % of the frame)
//   8 near_lens         any room tile / panel (inside: tile_* / panel_* holders) within 0.35 m of the lens (every 2nd frame)
// The preflight line:  siyacheck | node tools/siyacheck.mjs {scene} | ^FAIL
import path from 'node:path';
import { launchChrome } from './browser.mjs';
import { serve } from './server.mjs';

const args = process.argv.slice(2); const dir = args[0];
if (!dir) { console.log('usage: node tools/siyacheck.mjs scenes/siya'); process.exit(2); }
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null; const want = (n) => !only || only.includes(n);
const T0 = Date.now(); const lap = () => ((Date.now() - T0) / 1000).toFixed(0) + ' s';
const root = path.resolve(import.meta.dirname, '..'); const { srv, port } = await serve(root);
const b = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader']); const page = await b.newPage({ viewport: { width: 270, height: 480 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${port}/${path.relative(root, path.resolve(dir))}/index.html?capture=1&nobatch=1&w=270&h=480`);
await page.waitForFunction(() => window.FILM && window.FILM.debug && window.FILM.debug.siya, null, { timeout: 900000 });
console.error(`loaded after ${lap()}`);

// ---------------------------------------------------------------- the helpers, installed once in the page
await page.evaluate(async () => {
  const THREE = await import('three'); const F = window.FILM, D = F.debug; const fps = F.fps || 30;
  const V3 = THREE.Vector3, M4 = THREE.Matrix4;
  const S = D.siya(); const laptop = D.laptop; const planeObj = D.plane;
  const pose = (t) => { F.evaluate(t, Math.round(t * fps)); const st = F.stage; st.scene.updateMatrixWorld(true); st.camera.updateMatrixWorld(true); st.camera.updateProjectionMatrix(); st.camera.matrixWorldInverse.copy(st.camera.matrixWorld).invert(); };
  const shotOf = (t) => F.shotAt(t);
  const chainVisible = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  // vertices of a mesh in world space (skinned or not), subsampled to at most `max`
  const meshVerts = (mesh, max, out) => { const g = mesh.geometry; const n = g.attributes.position.count; const step = Math.max(1, Math.floor(n / max)); const v = new V3();
    for (let i = 0; i < n; i += step) { if (mesh.isSkinnedMesh) mesh.getVertexPosition(i, v); else v.fromBufferAttribute(g.attributes.position, i); v.applyMatrix4(mesh.matrixWorld); out.push(v.x, v.y, v.z); } return out; };
  const ndc = (p, cam) => { const q = p.clone().applyMatrix4(cam.matrixWorldInverse); const z = q.z; const r = p.clone().project(cam); return { x: r.x, y: r.y, front: z < 0, z }; };
  window.__SC = { THREE, F, D, S, laptop, planeObj, pose, shotOf, chainVisible, meshVerts, ndc, fps, V3, M4 };
});

const out = []; const say = (s) => { out.push(s); console.log(s); };
const mm = (m) => (m * 1000).toFixed(1);

// ---------------------------------------------------------------- 1 power_contact, 2 trackpad_contact
if (want('power_contact') || want('trackpad_contact')) {
  const r = await page.evaluate(() => {
    const { THREE, F, D, S, laptop, pose, V3, M4 } = window.__SC; const T = D.T; const res = {};
    const gloves = { R: S.gloveR, L: S.gloveL };
    // vertices of a glove in the local frame of an object (m, scaled back to world metres)
    const inLocal = (glove, obj, cb) => { const inv = new M4().copy(obj.matrixWorld).invert(); const sc = new V3().setFromMatrixScale(obj.matrixWorld).x; const v = new V3(); const n = glove.geometry.attributes.position.count;
      for (let i = 0; i < n; i++) { glove.getVertexPosition(i, v); v.applyMatrix4(glove.matrixWorld).applyMatrix4(inv); cb(v, sc); } };
    // power button
    const pb = laptop.powerButton; const cap = pb.children.find((o) => o.isMesh && o.geometry.type === 'LatheGeometry'); const glyph = pb.children.find((o) => o.isMesh && o !== cap);
    cap.geometry.computeBoundingBox(); const capBox = cap.geometry.boundingBox; const R = (capBox.max.x - capBox.min.x) / 2; const top = Math.max(capBox.max.y + cap.position.y, glyph ? glyph.position.y : -1);
    res.power = { R, top, rows: [] };
    for (const dt of [-0.05, -0.025, 0, 0.025, 0.05]) { pose(T.T_POWER + dt); pb.updateMatrixWorld(true); S.root.updateMatrixWorld(true);
      let low = Infinity, cnt = 0, near3 = Infinity, nearXZ = { d: Infinity, h: 0 };
      inLocal(S.gloveR, pb, (v, sc) => { const rr = Math.hypot(v.x, v.z); const h = (v.y - top) * sc; if (rr <= R) { cnt++; if (h < low) low = h; }
        const dr = Math.max(0, rr - R) * sc; const d3 = Math.hypot(dr, h); if (d3 < near3) near3 = d3; if (rr * sc < nearXZ.d) nearXZ = { d: rr * sc, h }; });
      res.power.rows.push({ dt, low: cnt ? low : null, cnt, button: pb.position.y, near3, nearXZ }); }
    // trackpad
    const tp = laptop.trackpad; tp.geometry.computeBoundingBox(); const tb = tp.geometry.boundingBox; res.pad = { top: tb.max.y, x: [tb.min.x, tb.max.x], z: [tb.min.z, tb.max.z], beats: [] };
    const BT = (n) => 0.0705 + n * 60 / 119.977;
    const beats = [...T.SWIPES.map((n) => ['swipe', n]), ...T.TAPS.map((n) => ['tap', n])];
    for (const [kind, n] of beats) { const t0 = BT(n); let best = { gap: Infinity }, pen = Infinity, hits = 0, steps = 0, near = Infinity;
      for (let k = -7; k <= 7; k++) { const t = t0 + k * (0.12 / 7); pose(t); tp.updateMatrixWorld(true); S.root.updateMatrixWorld(true); steps++;
        for (const side of ['R', 'L']) { let low = Infinity, cnt = 0;
          inLocal(gloves[side], tp, (v, sc) => { const dx = Math.max(tb.min.x - v.x, 0, v.x - tb.max.x), dz = Math.max(tb.min.z - v.z, 0, v.z - tb.max.z); const d3 = Math.hypot(dx, dz, v.y - tb.max.y) * sc; if (d3 < near) near = d3; if (v.x >= tb.min.x && v.x <= tb.max.x && v.z >= tb.min.z && v.z <= tb.max.z) { cnt++; const h = (v.y - tb.max.y) * sc; if (h < low) low = h; } });
          if (cnt) { hits++; if (low < best.gap) best = { gap: low, t, side, cnt }; if (low < pen) pen = low; } } }
      res.pad.beats.push({ kind, n, t0, gap: best.gap, at: best.t, side: best.side, pen, hits, steps, near }); }
    return res; });
  const p = r.power;
  const gap = Math.min(...p.rows.map((x) => (x.low === null ? Infinity : x.low))); const gapAt0 = p.rows.find((x) => x.dt === 0);
  const below = Math.max(...p.rows.map((x) => (x.low === null ? -Infinity : -x.low)));
  const noVert = p.rows.every((x) => x.low === null);
  // gap = height of the glove's lowest vertex inside the cap radius above the top (m); the best of the window is what counts
  const ok = !noVert && gap <= 0.0015 && below <= 0.002; const n0 = gapAt0.near3, nx = gapAt0.nearXZ;
  say(`${ok ? 'PASS' : 'FAIL'} power_contact  best gap ${noVert ? 'no glove vertex over the button' : mm(gap) + ' mm'} (at T_POWER ${gapAt0.low === null ? 'none' : mm(gapAt0.low) + ' mm'}), deepest vertex below the top ${noVert ? '-' : mm(Math.max(0, below)) + ' mm'}; cap R ${mm(p.R)} mm, top ${mm(p.top)} mm in button space`);
  say(`  at T_POWER: closest glove vertex to the cap's top ${mm(n0)} mm (3D); the vertex nearest the button axis is ${mm(nx.d)} mm off-axis and ${mm(nx.h)} mm above the top`);
  say('  rows (dt s: gap mm | glove verts over the button | button y): ' + p.rows.map((x) => `${x.dt >= 0 ? '+' : ''}${x.dt.toFixed(3)}: ${x.low === null ? 'none' : mm(x.low)} | ${x.cnt} | ${(x.button * 1000).toFixed(1)}`).join('  '));
  const bad = r.pad.beats.filter((x) => !(x.gap <= 0.002)); const worst = r.pad.beats.reduce((a, x) => (x.gap > a.gap || a.gap === undefined ? x : a), r.pad.beats[0]);
  const fin = r.pad.beats.filter((x) => isFinite(x.gap)); const mx = fin.length ? Math.max(...fin.map((x) => x.gap)) : Infinity;
  say(`${bad.length ? 'FAIL' : 'PASS'} trackpad_contact  ${r.pad.beats.length - bad.length}/${r.pad.beats.length} beats within 2 mm; worst gap ${isFinite(mx) ? mm(mx) + ' mm' : 'no glove vertex over the pad'}; pad ${mm(r.pad.x[1] - r.pad.x[0])} x ${mm(r.pad.z[1] - r.pad.z[0])} mm`);
  for (const x of r.pad.beats) { const flag = x.gap <= 0.002 ? 'ok  ' : 'FAIL'; if (flag === 'FAIL' || process.env.SIYA_VERBOSE) say(`  ${flag === 'FAIL' ? 'beat' : 'beat'} ${x.n} ${x.kind} t=${x.t0.toFixed(2)} gap ${isFinite(x.gap) ? mm(x.gap) + ' mm' : 'none over pad'}${x.side ? ' glove ' + x.side + ' @' + x.at.toFixed(2) : ''}${isFinite(x.pen) ? ', deepest ' + mm(x.pen) + ' mm' : ''}; closest approach to the pad rectangle ${mm(x.near)} mm`); }
  console.error(`1-2 done after ${lap()}`);
}

// ---------------------------------------------------------------- 3 plane_screen
if (want('plane_screen')) {
  const r = await page.evaluate(() => {
    const { F, D, planeObj, laptop, pose, meshVerts, V3 } = window.__SC; const T = D.T; const t0 = T.T_PLANE0, t1 = T.T_POP + 0.3; let worst = { d: Infinity, t: 0 }, frames = 0, vis = 0, behind = 0, inside = 0; const first = [];
    for (let f = Math.ceil(t0 * 30 - 1e-6); f / 30 <= t1 + 1e-9; f++) { const t = f / 30; pose(t); frames++; if (!planeObj.group.visible) continue; vis++;
      laptop.group.updateMatrixWorld(true); const R = laptop.screen.pageRect(); const pts = []; planeObj.group.traverse((o) => { if (o.isMesh && o.visible && o.geometry && o.geometry.attributes.position) meshVerts(o, 400, pts); });
      let low = Infinity; const q = new V3();
      for (let i = 0; i < pts.length; i += 3) { q.set(pts[i], pts[i + 1], pts[i + 2]).sub(R.center); const x = q.dot(R.right), y = q.dot(R.up), d = q.dot(R.normal);
        if (Math.abs(x) <= R.widthM / 2 && Math.abs(y) <= R.heightM / 2) { inside++; if (d < low) low = d; } }
      if (low < Infinity) { if (low < -0.002) { behind++; if (first.length < 6) first.push({ t, d: low }); } if (low < worst.d) worst = { d: low, t }; } }
    return { worst, frames, vis, behind, first, t0, t1 }; });
  const ok = r.worst.d >= -0.002 || !isFinite(r.worst.d);
  say(`${ok ? 'PASS' : 'FAIL'} plane_screen  worst depth ${isFinite(r.worst.d) ? mm(r.worst.d) + ' mm at t=' + r.worst.t.toFixed(2) : 'plane never over the page'} (negative = behind the page); ${r.behind}/${r.vis} visible frames in ${r.t0.toFixed(2)}-${r.t1.toFixed(2)} s have a vertex more than 2 mm behind${r.first.length ? ' (first: ' + r.first.map((x) => `t=${x.t.toFixed(2)} ${mm(x.d)} mm`).join(', ') + ')' : ''}`);
  console.error(`3 done after ${lap()}`);
}

// ---------------------------------------------------------------- the per-frame pass: plane_in_frame, face_visible, near_lens
let plane = {}, face = {}, near = [];
if (want('plane_in_frame') || want('face_visible') || want('near_lens')) {
  const names = await page.evaluate(() => window.__SC.F.shots.map((s) => ({ name: s.name, start: s.start, dur: s.dur })));
  for (const sh of names) {
    const r = await page.evaluate(([sh, doPlane, doFace, doNear]) => {
      const { F, D, S, planeObj, pose, meshVerts, ndc, THREE, V3, chainVisible } = window.__SC; const T = D.T; const cam = F.stage.camera; const shot = F.shots.find((s) => s.name === sh.name);
      const f0 = Math.ceil(sh.start * 30 - 1e-6), f1 = Math.ceil((sh.start + sh.dur) * 30 - 1e-6) - 1; const res = { frames: 0, plane: { n: 0, inFrame: 0, widths: [], vis: 0, from: null }, face: { n: 0, ok: 0, inFrame: 0, facing: 0 }, near: [] };
      const PLANE_SHOTS = { takeoff: T.T_PLANE0 + 0.2, burst: 0, chase: 0, topdown: 0, loop: 0, roll: 0, boom: 0 }; const inPlane = sh.name in PLANE_SHOTS; const tmin = PLANE_SHOTS[sh.name];
      const tiles = D.tiles(), panels = D.panels(); const insideHolders = D.inside.group.children.filter((o) => /^(tile|panel)_/.test(o.name));
      const nearest = {}; const sc = new V3(), nrm = new V3(), toCam = new V3(); const box = new THREE.Box3(), mb = new THREE.Box3();
      // the solid part only: meshes under the holder, not the aura's halo sprite or its light
      const solidBox = (g) => { box.makeEmpty(); g.traverse((o) => { if (!o.isMesh || o.isSprite || !o.visible || !o.geometry) return; for (let p = o; p && p !== g; p = p.parent) if (p.name === 'aura' || !p.visible) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); mb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); box.union(mb); }); return box; };
      for (let f = f0; f <= f1; f++) { const t = f / 30; pose(t); res.frames++;
        if (doFace) { const c = new V3(); S.screen.geometry.computeBoundingBox(); S.screen.geometry.boundingBox.getCenter(c); c.applyMatrix4(S.screen.matrixWorld);
          nrm.set(0, 0, 1).transformDirection(S.body.matrixWorld); toCam.copy(cam.position).sub(c).normalize(); const p = ndc(c, cam);
          const inF = p.front && Math.abs(p.x) <= 0.95 && Math.abs(p.y) <= 0.95; const fac = nrm.dot(toCam) > 0.35; res.face.n++; if (inF) res.face.inFrame++; if (fac) res.face.facing++; if (inF && fac) res.face.ok++; }
        if (doPlane && inPlane && t >= tmin - 1e-9 && !(sh.name === 'boom' && t >= T.T_BOOM)) { res.plane.n++; res.plane.from = res.plane.from ?? t;
          if (planeObj.group.visible) { res.plane.vis++; const pts = []; planeObj.group.traverse((o) => { if (o.isMesh && o.visible && o.geometry && o.geometry.attributes.position) meshVerts(o, 300, pts); });
            let x0 = 9, x1 = -9, y0 = 9, y1 = -9, any = false; const q = new V3();
            for (let i = 0; i < pts.length; i += 3) { q.set(pts[i], pts[i + 1], pts[i + 2]); const p = ndc(q, cam); if (!p.front) continue; any = true; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
            if (any) { const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; res.plane.widths.push((x1 - x0) / 2); if (Math.abs(cx) <= 0.85 && Math.abs(cy) <= 0.9) res.plane.inFrame++; } } }
        if (doNear && f % 2 === 0) { const objs = []; if (!shot.sets.includes('inside')) { tiles.forEach((g, i) => { if (g.visible) objs.push(['tile#' + i, g]); }); panels.forEach((g, i) => { if (g.visible) objs.push(['panel#' + i, g]); }); }
          else insideHolders.forEach((g) => { if (g.visible) objs.push([g.name, g]); });
          for (const [name, g] of objs) { const bx = solidBox(g); if (bx.isEmpty()) continue; const sz = bx.max.clone().sub(bx.min); if (Math.max(sz.x, sz.y, sz.z) < 0.03) continue; /* faded out near the lens (scaled to nothing) */ const d = bx.distanceToPoint(cam.position); if (!(name in nearest) || d < nearest[name].d) nearest[name] = { d, t }; } } }
      res.near = Object.entries(nearest).map(([name, v]) => ({ name, d: v.d, t: v.t })).sort((a, b) => a.d - b.d).slice(0, 3);
      return res; }, [sh, want('plane_in_frame'), want('face_visible'), want('near_lens')]);
    plane[sh.name] = r.plane; face[sh.name] = r.face; for (const n of r.near) near.push({ shot: sh.name, ...n });
    console.error(`  ${sh.name} done after ${lap()}`);
  }
}

// ---------------------------------------------------------------- 4 plane_in_frame
if (want('plane_in_frame')) {
  const med = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const rows = []; let fail = [];
  for (const [name, p] of Object.entries(plane)) { if (!p.n) { if (name === 'boom') rows.push(`${name.padEnd(8)} no frames (boom starts at T_BOOM; the check runs until T_BOOM)`); continue; }
    const share = p.inFrame / p.n, w = med(p.widths); rows.push(`${name.padEnd(8)} in frame ${(share * 100).toFixed(0).padStart(3)} % of ${p.n} frames (plane visible ${(p.vis / p.n * 100).toFixed(0)} %), median width ${(w * 100).toFixed(0)} % of the frame`);
    const need = { chase: 0.8, topdown: 0.8, loop: 0.8, roll: 0.8, takeoff: 0.6, burst: 0.6 }[name]; if (need && share < need) fail.push(`${name} ${(share * 100).toFixed(0)} % < ${need * 100} %`);
    if (name === 'loop' && w < 0.18) fail.push(`loop median width ${(w * 100).toFixed(0)} % < 18 %`); }
  say(`${fail.length ? 'FAIL' : 'PASS'} plane_in_frame  ${fail.length ? fail.join('; ') : 'chase, topdown, loop, roll >= 80 %, takeoff, burst >= 60 %, loop width >= 18 %'}`);
  rows.forEach((s) => say('  ' + s));
}

// ---------------------------------------------------------------- 5 face_visible
if (want('face_visible')) {
  const inside = ['tunnel', 'apps', 'apps2', 'platforms', 'ring']; let n = 0, ok = 0; const rows = [];
  for (const [name, p] of Object.entries(face)) { rows.push(`${name.padEnd(9)} ${(p.ok / p.n * 100).toFixed(0).padStart(3)} %  (in frame ${(p.inFrame / p.n * 100).toFixed(0).padStart(3)} %, facing the lens ${(p.facing / p.n * 100).toFixed(0).padStart(3)} %, ${p.n} frames)`); if (inside.includes(name)) { n += p.n; ok += p.ok; } }
  const share = n ? ok / n : 0;
  say(`${share >= 0.5 ? 'PASS' : 'FAIL'} face_visible  inside shots (${inside.join(', ')}) together ${(share * 100).toFixed(0)} % (need >= 50 %)`);
  rows.forEach((s) => say('  ' + s));
}

// ---------------------------------------------------------------- 6 glitter_yaw
if (want('glitter_yaw')) {
  const r = await page.evaluate(() => { const { F, D } = window.__SC; const g = F.shots.find((s) => s.name === 'glitter'), bm = F.shots.find((s) => s.name === 'boom'); const h = 1 / 60; const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const rate = (t) => Math.abs(wrap(D.chairYaw(t + h) - D.chairYaw(t - h)) / (2 * h)) * 180 / Math.PI; const scan = (a, b) => { let m = { v: 0, t: a }; for (let t = a; t <= b; t += 1 / 120) { const v = rate(t); if (v > m.v) m = { v, t }; } return m; };
    return { glitter: scan(g.start, g.start + g.dur), boom: scan(bm.start + bm.dur - 0.5, bm.start + bm.dur), g, bm: { start: bm.start, dur: bm.dur } }; });
  const worst = Math.max(r.glitter.v, r.boom.v);
  say(`${worst <= 15 ? 'PASS' : 'FAIL'} glitter_yaw  max |d chairYaw/dt| ${r.glitter.v.toFixed(1)} deg/s in glitter (@${r.glitter.t.toFixed(2)}), ${r.boom.v.toFixed(1)} deg/s in boom's last 0.5 s (@${r.boom.t.toFixed(2)}); limit 15`);
}

// ---------------------------------------------------------------- 7 title_size
if (want('title_size')) {
  const r = await page.evaluate(() => { const { F, S, pose, meshVerts, ndc, V3, chainVisible } = window.__SC; const t = 84.3; pose(t); const cam = F.stage.camera; const sh = F.shotAt(t);
    let y0 = 9, y1 = -9, x0 = 9, x1 = -9, meshes = 0, used = []; const q = new V3();
    S.root.traverse((o) => { if (!o.isMesh || !chainVisible(o) || !o.geometry.attributes.position) return; const m = o.material; if (m && (m.blending === 2 || (m.transparent && m.opacity < 0.3) || m.depthWrite === false)) return;
      meshes++; const pts = meshVerts(o, 2500, []); used.push(o.name || o.geometry.type);
      for (let i = 0; i < pts.length; i += 3) { q.set(pts[i], pts[i + 1], pts[i + 2]); const p = ndc(q, cam); if (!p.front) continue; y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); } });
    return { shot: sh.name, h: (y1 - y0) / 2, w: (x1 - x0) / 2, meshes, root: S.root.parent ? S.root.parent.name || 'set' : 'none' }; });
  say(`${r.h >= 0.18 ? 'PASS' : 'FAIL'} title_size  Siya is ${(r.h * 100).toFixed(1)} % of the frame height (width ${(r.w * 100).toFixed(1)} %) on '${r.shot}' at 84.3 s; need >= 18 % (${r.meshes} meshes measured)`);
}

// ---------------------------------------------------------------- 8 near_lens
if (want('near_lens')) {
  const bad = near.filter((n) => n.d < 0.35);
  say(`${bad.length ? 'FAIL' : 'PASS'} near_lens  closest tile / panel to the lens ${near.length ? Math.min(...near.map((n) => n.d)).toFixed(2) + ' m' : '-'}; ${bad.length} (shot, object) pair(s) closer than 0.35 m`);
  for (const n of bad.sort((a, c) => a.d - c.d)) say(`  ${n.shot} t=${n.t.toFixed(2)} ${n.name} ${n.d.toFixed(2)} m`);
  const close = near.filter((n) => n.d >= 0.35 && n.d < 0.6).sort((a, c) => a.d - c.d).slice(0, 5); if (close.length) say('  next closest: ' + close.map((n) => `${n.shot} ${n.name} ${n.d.toFixed(2)} m @${n.t.toFixed(2)}`).join('; '));
}

console.log(`siyacheck: ${out.filter((s) => /^PASS/.test(s)).length} PASS, ${out.filter((s) => /^FAIL/.test(s)).length} FAIL, run time ${lap()}`);
await b.close(); srv.close();
