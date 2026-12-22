// CineForge v19d: measured modesty check for a skirted character (FAILURE_MODES 201, 208).
// For every frame of the film: fit a plane to the skirt's hem ring; if the lens is on the open side of that plane, cast rays
// from the lens to points under the skirt (pelvis, the tops of both thighs). A ray that crosses the plane INSIDE the hem
// polygon and lands in the frame means the lens is looking up into the dress. Prints the runs of flagged frames per shot
// with how far below the hem the lens sits and how far into the opening the worst ray goes.
// usage: node tools/lenscheck.mjs scenes/flower [step=1] [f0] [f1]
import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import path from 'node:path';
import { serve } from './server.mjs';
const args = process.argv.slice(2); const step = +(args[1] || 1);
const root = path.resolve(import.meta.dirname, '..'); const { srv, port } = await serve(root);
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader']);
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
await page.goto(`http://127.0.0.1:${port}/${path.relative(root, path.resolve(args[0]))}/index.html?capture=1&nobatch=1&w=320&h=180`);
await page.waitForFunction(() => window.FILM && window.FILM.debug, null, { timeout: 900000 });
const res = await page.evaluate(async ([step, a0, a1]) => {
  const F = window.FILM; const fps = F.fps || 30; const G = F.debug.girl(); const cam = F.stage.camera; const V = cam.position.constructor;
  const n = Math.round(F.duration * fps); const f0 = a0 ?? 0, f1 = a1 ?? n; const out = [];
  const UNDER = [[0, -0.035, 0], [0.045, -0.075, 0.01], [-0.045, -0.075, 0.01], [0, -0.06, 0.035]]; // hips space: pelvis bottom, thigh tops, front
  for (let f = f0; f < f1; f += step) {
    const t = f / fps; F.evaluate(t); G.root.updateMatrixWorld(true); cam.updateMatrixWorld(true);
    const sk = G.skirt; const pa = sk.geometry.attributes.position; const ns = sk.seg + 1; const base = sk.rings * ns; const mw = sk.mesh.matrixWorld;
    const ring = []; for (let i = 0; i < sk.seg; i++) ring.push(new V().fromBufferAttribute(pa, base + i).applyMatrix4(mw));
    const top = new V(); for (let i = 0; i < sk.seg; i++) top.add(new V().fromBufferAttribute(pa, i).applyMatrix4(mw)); top.multiplyScalar(1 / sk.seg);
    const c = new V(); ring.forEach((p) => c.add(p)); c.multiplyScalar(1 / ring.length);
    const nrm = new V(); for (let i = 0; i < ring.length; i++) { const a = ring[i].clone().sub(c), b = ring[(i + 1) % ring.length].clone().sub(c); nrm.add(a.cross(b)); } nrm.normalize();
    if (nrm.dot(top.clone().sub(c)) < 0) nrm.negate(); // points from the hem toward the waist
    const C = cam.position; const below = nrm.dot(C.clone().sub(c)); if (below >= 0) continue; // lens on the closed side
    const ux = ring[0].clone().sub(c); ux.addScaledVector(nrm, -ux.dot(nrm)).normalize(); const uy = nrm.clone().cross(ux);
    const poly = ring.map((p) => [p.clone().sub(c).dot(ux), p.clone().sub(c).dot(uy)]);
    const inside = (x, y) => { let k = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) k = !k; } return k; };
    const R = Math.sqrt(poly.reduce((s, [x, y]) => s + x * x + y * y, 0) / poly.length);
    let worst = 0, hits = 0;
    for (const u of UNDER) { const X = new V(...u).applyMatrix4(G.hips.matrixWorld); const nd = X.clone().project(cam); if (nd.z > 1 || Math.abs(nd.x) > 1 || Math.abs(nd.y) > 1) continue;
      const d = X.clone().sub(C); const den = nrm.dot(d); if (Math.abs(den) < 1e-6) continue; const s = nrm.dot(c.clone().sub(C)) / den; if (s <= 0 || s >= 1) continue;
      const P = C.clone().addScaledVector(d, s).sub(c); const px = P.dot(ux), py = P.dot(uy); if (!inside(px, py)) continue;
      hits++; worst = Math.max(worst, 1 - Math.hypot(px, py) / R); }
    if (hits) out.push({ f, below: +(-below * 100).toFixed(1), depth: +worst.toFixed(2), hits, dist: +C.distanceTo(c).toFixed(2) });
  }
  return { shots: F.shots.map((s) => [s.name, Math.round(s.start * fps)]), out };
}, [step, args[2] ? +args[2] : null, args[3] ? +args[3] : null]);
const shotOf = (f) => { let nm = res.shots[0][0]; for (const [s, a] of res.shots) if (f >= a) nm = s; return nm; };
const runs = []; for (const r of res.out) { const L = runs[runs.length - 1]; if (L && r.f - L.f1 <= step && shotOf(r.f) === L.shot) { L.f1 = r.f; L.n++; L.worst = Math.max(L.worst, r.depth); L.below = Math.max(L.below, r.below); L.hits = Math.max(L.hits, r.hits); } else runs.push({ shot: shotOf(r.f), f0: r.f, f1: r.f, n: 1, worst: r.depth, below: r.below, hits: r.hits, dist: r.dist }); }
console.log(runs.length ? runs.map((r) => `${r.shot.padEnd(10)} f${r.f0}-f${r.f1} (${r.n} checked)  lens ${r.below} cm under the hem plane at ${r.dist} m, rays into the opening ${r.hits}/4, deepest ${r.worst}`).join('\n') : 'clean: the lens never looks up into the skirt');
await browser.close(); srv.close();
