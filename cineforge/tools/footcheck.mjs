// CineForge v19d: measured foot contact against a named prop (FAILURE_MODES 209): for each frame, every vertex of the foot
// mesh is tested against the prop with a downward and an upward ray; a vertex with the prop surface ABOVE it and the prop's
// underside below it is inside the prop. Reports the deepest penetration and the lowest clearance per frame.
// usage: node tools/footcheck.mjs scenes/flower OBJECTNAME F0 F1 [L|R|both]   (film frames, 30 fps)
import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import path from 'node:path';
import { serve } from './server.mjs';
const [dir, name, a, b, side = 'both'] = process.argv.slice(2);
const root = path.resolve(import.meta.dirname, '..'); const { srv, port } = await serve(root);
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader']);
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
await page.goto(`http://127.0.0.1:${port}/${path.relative(root, path.resolve(dir))}/index.html?capture=1&nobatch=1&w=320&h=180`);
await page.waitForFunction(() => window.FILM && window.FILM.debug, null, { timeout: 900000 });
const rows = await page.evaluate(async ([name, a, b, side]) => { const F = window.FILM; const G = F.debug.girl(); 
  const obj = F.stage.scene.getObjectByName(name); if (!obj) return ['no object ' + name];
  const meshes = []; obj.traverse((o) => { if (o.isMesh) { meshes.push(o); o.material = o.material.clone(); o.material.side = 2; } }); const out = []; /* DoubleSide: rays from inside must hit */
  const V = G.root.position.constructor; const rc = new F.debug.Raycaster(); const up = new V(0, 1, 0), dn = new V(0, -1, 0);
  for (let f = a; f <= b; f++) { F.evaluate(f / F.fps); F.stage.scene.updateMatrixWorld(true);
    let deep = 0, clear = 1e9;
    for (const sd of side === 'both' ? ['L', 'R'] : [side]) { let m = null; G.legs[sd].ft.traverse((o) => { if (!m && o.isMesh) m = o; }); const g = m.geometry.attributes.position;
      for (let i = 0; i < g.count; i += 3) { const p = new V().fromBufferAttribute(g, i).applyMatrix4(m.matrixWorld);
        rc.set(p, up); const hu = rc.intersectObjects(meshes, false)[0]; rc.set(p, dn); const hd = rc.intersectObjects(meshes, false)[0];
        if (hu && hu.face && hu.face.normal.clone().transformDirection(hu.object.matrixWorld).y > 0) deep = Math.max(deep, hu.distance); // inside: the surface above us faces up (we are under its top skin)
        else if (hd) clear = Math.min(clear, hd.distance); } }
    out.push(`f${f}  inside ${(deep * 100).toFixed(1)} cm  clearance ${clear > 1e8 ? '-' : (clear * 100).toFixed(1) + ' cm'}`); }
  return out; }, [name, +a, +b, side]);
console.log(rows.join('\n')); await browser.close(); srv.close();
