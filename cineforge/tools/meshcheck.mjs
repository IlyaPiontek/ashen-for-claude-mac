// Winding gate (v19b, FAILURE_MODES 183): for every mesh of the girl, the share of triangles whose winding normal agrees with the
// stored normals ("agree") and points away from the mesh centre ("out"). Inside-out meshes show agree ~0 or out ~0.
//   node tools/meshcheck.mjs
import { chromium } from 'playwright'; import { launchChrome } from './browser.mjs'; import { serve } from './server.mjs';
const { srv, port } = await serve((await import('node:path')).resolve(import.meta.dirname, '..')); const b = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader']);
const p = await b.newPage({ viewport: { width: 320, height: 180 } }); p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto(`http://127.0.0.1:${port}/scenes/flower/index.html?capture&nobatch&w=320&h=180`); await p.waitForFunction(() => window.FILM, null, { timeout: 600000 });
const r = await p.evaluate(async () => { const THREE = await import('three'); const F = window.FILM; F.evaluate(8.0, 240); const girl = F.stage.scene.getObjectByName('girl'); girl.updateMatrixWorld(true);
  // for every mesh under the girl: fraction of triangles whose winding normal agrees with the stored vertex normals
  const out = []; const a = new THREE.Vector3(), bb = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
  girl.traverse((o) => { if (!o.isMesh || !o.geometry.attributes.normal) return; const g = o.geometry, P = g.attributes.position, N = g.attributes.normal; const I = g.index ? g.index.array : null; const nt = (I ? I.length : P.count) / 3; let agree = 0, tot = 0, outw = 0; g.computeBoundingBox(); const cen = g.boundingBox.getCenter(new THREE.Vector3());
    for (let t = 0; t < nt; t += Math.max(1, Math.floor(nt / 400))) { const i0 = I ? I[t * 3] : t * 3, i1 = I ? I[t * 3 + 1] : t * 3 + 1, i2 = I ? I[t * 3 + 2] : t * 3 + 2; a.fromBufferAttribute(P, i0); bb.fromBufferAttribute(P, i1); c.fromBufferAttribute(P, i2);
      n.subVectors(bb, a).cross(c.clone().sub(a)); if (n.lengthSq() < 1e-16) continue; m.fromBufferAttribute(N, i0).add(c.fromBufferAttribute(N, i1)).add(bb.fromBufferAttribute(N, i2)); if (n.dot(m) > 0) agree++; if (n.dot(a.clone().sub(cen)) > 0) outw++; tot++; }
    const det = o.matrixWorld.determinant(); out.push(`${(o.name || o.parent?.name || '?').slice(0, 12)} ${o.material.side === 2 ? 'DS' : o.material.side === 1 ? 'BS' : 'FS'} det${det > 0 ? '+' : '-'} tris${nt} agree ${tot ? (agree / tot).toFixed(2) : '-'} out ${tot ? (outw / tot).toFixed(2) : '-'}`); });
  return out; });
console.log(r.join('\n')); await b.close(); srv.close();
