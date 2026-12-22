// Character close-up lab (v19b): renders the film's character at chosen times from cameras placed RELATIVE to her body,
// through the film's own lights, paint shading and watercolor post, and writes the views as one contact sheet.
//   node tools/girllab.mjs scenes/flower out.jpg '[{"t":3.0,"az":0,"el":10,"dist":1.2,"target":"head","lens":50}, ...]' [--w 640 --h 360]
// az: degrees around her (0 = in front of her face, 90 = her left side, 180 = behind), el: degrees up, dist: metres from the
// target; target: head | hips | feet | footL | handR | handL | knees. One Chrome, no batching, one temporal sample per view.
import { chromium } from 'playwright'; import { launchChrome } from './browser.mjs'; import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { serve } from './server.mjs';
const args = process.argv.slice(2); const [sceneDir, out, viewsJ] = args; const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const W = +opt('w', 640), H = +opt('h', 360); const views = JSON.parse(viewsJ);
const root = path.resolve(import.meta.dirname, '..'); const { srv, port } = await serve(root);
const b = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-watchdog']);
const p = await b.newPage({ viewport: { width: W, height: H } }); if (opt('init', null)) await p.addInitScript(opt('init', null)); p.on('pageerror', (e) => console.log('[page error]', e.message)); p.on('console', (m) => { const s = m.text(); if (!s.startsWith('batch')) console.log('[page]', s.slice(0, 300)); });
await p.goto(`http://127.0.0.1:${port}/${sceneDir}/index.html?capture&nobatch&w=${W}&h=${H}`); await p.waitForFunction(() => window.FILM, null, { timeout: 600000 });
const shots = [];
for (const v of views) {
  const d = await p.evaluate(async (v) => { const F = window.FILM, st = F.stage; const THREE = await import('three');
    const t = v.t; st.jitter(0, 1); F.evaluate(t, Math.round(t * F.fps)); const girl = st.scene.getObjectByName('girl'); const G = girl.userData.girl; girl.updateMatrixWorld(true);
    const bone = { head: G.hc, hips: G.hips, feet: null, footL: G.legs.L.an, footR: G.legs.R.an, handR: G.arms.R.wr, handL: G.arms.L.wr, knees: null }[v.target || 'head'];
    const tgt = new THREE.Vector3(); if (bone) bone.getWorldPosition(tgt); else if (v.target === 'knees') { const a = new THREE.Vector3(), c = new THREE.Vector3(); G.legs.L.kn.getWorldPosition(a); G.legs.R.kn.getWorldPosition(c); tgt.addVectors(a, c).multiplyScalar(0.5); }
    else { const a = new THREE.Vector3(), c = new THREE.Vector3(); G.legs.L.an.getWorldPosition(a); G.legs.R.an.getWorldPosition(c); tgt.addVectors(a, c).multiplyScalar(0.5); }
    if (v.dy) tgt.y += v.dy; if (v.js) (new Function('F', 'G', 'THREE', v.js))(F, G, THREE);
    const fwd = new THREE.Vector3(0, 0, 1).transformDirection(girl.matrixWorld); fwd.y = 0; fwd.normalize(); const left = new THREE.Vector3(0, 1, 0).cross(fwd).normalize();
    const az = (v.az || 0) * Math.PI / 180, el = (v.el || 0) * Math.PI / 180, dist = v.dist || 1.2;
    const dir = fwd.clone().multiplyScalar(Math.cos(az)).addScaledVector(left, Math.sin(az)).multiplyScalar(Math.cos(el)); dir.y = Math.sin(el);
    const cam = st.camera; cam.position.copy(tgt).addScaledVector(dir, dist); cam.up.set(0, 1, 0); cam.lookAt(tgt); cam.fov = 2 * Math.atan(12 / (v.lens || 50)) * 180 / Math.PI; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    if (v.wc) st.setWatercolor(v.wc); st.setMotionBlur(null); st.setDOF(dist, 0, 1); st.render(); if (v.wc) st.setWatercolor(window.__wc0 || { enabled: true, post: 0.38, levels: 6 }); return st.renderer.domElement.toDataURL('image/jpeg', 0.92); }, v);
  shots.push(d); process.stdout.write('.');
}
const tmp = fs.mkdtempSync('/tmp/glab'); shots.forEach((s, i) => fs.writeFileSync(`${tmp}/${String(i).padStart(2, '0')}.jpg`, Buffer.from(s.split(',')[1], 'base64')));
const cols = +opt('cols', Math.min(3, shots.length));
execFileSync('python3', ['-c', `import glob;from PIL import Image,ImageDraw;fs=sorted(glob.glob('${tmp}/*.jpg'));ims=[Image.open(f) for f in fs];w,h=ims[0].size;c=${cols};r=(len(ims)+c-1)//c;S=Image.new('RGB',(w*c,h*r),'white')
labels=${JSON.stringify(views.map((v) => `${v.t}s az${v.az || 0} el${v.el || 0} ${v.target || 'head'}`))}
for i,im in enumerate(ims):
  S.paste(im,((i%c)*w,(i//c)*h)); ImageDraw.Draw(S).text(((i%c)*w+6,(i//c)*h+4),labels[i],fill=(0,0,0))
S.save('${out}',quality=90)`]);
console.log('\nwrote', out); await b.close(); srv.close();
