// CineForge pick: what is at this pixel? Load a scene, render time t, raycast normalised screen points and print the
// hit object with its ancestry and material. For "what is that black box?" questions (FAILURE_MODES 3, 36).
//   node tools/pick.mjs <scene-dir> --t 77.94 --at "0.43,0.3;0.5,0.5" [--w 800 --h 450]   (x, y in 0..1 from the top left)
import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import path from 'node:path';
import { serve } from './server.mjs';
const args = process.argv.slice(2); const sceneDir = args[0]; const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const W = +opt('w', 800), H = +opt('h', 450), t = +opt('t', 0); const pts = opt('at', '0.5,0.5').split(';').map((p) => p.split(',').map(Number));
const root = path.resolve(import.meta.dirname, '..'); const { srv, port } = await serve(root);
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']);
const page = await browser.newPage({ viewport: { width: W, height: H } }); page.on('pageerror', (e) => console.log('[page error]', e.message));
await page.goto(`http://127.0.0.1:${port}/${path.relative(root, path.resolve(sceneDir))}/index.html?capture=1&w=${W}&h=${H}`);
await page.waitForFunction(() => window.CF && window.CF.ready, null, { timeout: 240000 });
const res = await page.evaluate(async ([t, pts]) => { CF.render(t); const THREE = window.THREE || (await import('three')); const st = window.FILM.stage; const cam = st.camera; const rc = new THREE.Raycaster();
  return pts.map(([x, y]) => { rc.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), cam); const hits = rc.intersectObjects(st.scene.children, true).filter((h) => h.object.visible && h.object.layers.mask);
    return hits.slice(0, 3).map((h) => { const chain = []; let o = h.object; while (o) { chain.push(o.name || o.type); o = o.parent; } const m = h.object.material; return { d: +h.distance.toFixed(2), chain: chain.join(' < '), mat: m && (m.name || m.type), color: m && m.color && m.color.getHexString(), metal: m && m.metalness }; }); }); }, [t, pts]);
res.forEach((r, i) => console.log('pt', i, r.map((h) => `${h.d}m ${h.chain} [${h.mat} #${h.color}]`).join('  ||  '))); await browser.close(); srv.close();
