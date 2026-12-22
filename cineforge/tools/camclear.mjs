// CineForge v21: camera clearance. A lens inside a character's head, a wall, a desk or a lamp gives a frame of flat colour or a
// blurred blob (FAILURE_MODES 88, 106, 163, 176, 230). The film exposes film.debug.colliders(t) -> [{ name, d(point) -> signed
// distance in metres }]; this samples every shot every 0.1 s (and its first and last frame), evaluates the film there, and
// reports the closest approach of the camera to each collider, and whether the line from the lens to the look target passes
// through the character when the target is something else (an over-the-shoulder shot that shows only the back of his head).
// A shot that frames the character on purpose with its look point beyond him (a chase camera) says los: false. A shot can say exterior: true (its lens is outside the room
// on purpose) and the 'room' collider is skipped for it.
//   node tools/camclear.mjs scenes/<film> [--min 0.03] [--step 0.1]
import path from 'node:path';
import { launchChrome } from './browser.mjs';
import { serve } from './server.mjs';
const args = process.argv.slice(2); const dir = args[0]; const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : +args[i + 1]; };
const MIN = opt('min', 0.03), STEP = opt('step', 0.1);
const root = path.resolve(import.meta.dirname, '..'); const { srv, port } = await serve(root);
const b = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader']); const page = await b.newPage({ viewport: { width: 270, height: 480 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${port}/${path.relative(root, path.resolve(dir))}/index.html?capture=1&nobatch=1&w=270&h=480`);
await page.waitForFunction(() => window.FILM && window.FILM.debug && window.FILM.debug.colliders, null, { timeout: 900000 });
const rows = await page.evaluate(([STEP]) => { const F = window.FILM; const out = [];
  for (const s of F.shots) { const n = Math.max(2, Math.ceil(s.dur / STEP)); const worst = {};
    for (let i = 0; i <= n; i++) { const t = s.start + 1e-3 + (s.dur - 2e-3) * (i / n); F.evaluate(t, Math.round(t * F.fps)); const cam = F.stage.camera.position.clone();
      const cols = F.debug.colliders(t);
      for (const c of cols) { if (s.exterior && c.name === 'room') continue; const d = c.d(cam); if (!(c.name in worst) || d < worst[c.name].d) worst[c.name] = { d, t }; }
      // line of sight: the segment from the lens to the shot's look target must not pass through the character, unless the
      // target is the character itself (FAILURE_MODES 234: the over-the-shoulder push that showed the back of his head)
      const lt = t - s.start; const look = s.cam(lt / s.dur, lt, { t, lt, u: lt / s.dur, shot: s, film: F, stage: F.stage }).look; const sy = cols.find((c) => c.name === 'siya');
      if (sy && look && s.los !== false && sy.d(look) > 0.12) { let block = 0; const P = cam.clone(); for (let k = 1; k < 24; k++) { P.copy(cam).lerp(look, k / 24); if (sy.d(P) < -0.02) block++; }
        const occ = block / 23; if (!('occl' in worst) || occ > worst.occl.v) worst.occl = { v: occ, t, d: occ > 0 ? -1 : 1 }; } }
    out.push({ shot: s.name, worst }); }
  return out; }, [STEP]);
let bad = 0;
for (const r of rows) { const parts = Object.entries(r.worst).map(([k, v]) => k === 'occl' ? `look-through-${(v.v * 100).toFixed(0)}% @${v.t.toFixed(2)}` : `${k} ${(v.d * 100).toFixed(1)} cm @${v.t.toFixed(2)}`); const clash = Object.entries(r.worst).filter(([k, v]) => (k === 'occl' ? v.v > 0 : v.d < MIN));
  if (clash.length) bad++; console.log(`${clash.length ? 'CLASH' : 'ok   '} ${r.shot.padEnd(10)} ${parts.join('  ')}`); }
console.log(`${rows.length} shots, ${bad} with a lens closer than ${MIN * 100} cm to something it must not enter`);
await b.close(); srv.close();
