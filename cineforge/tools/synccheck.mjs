#!/usr/bin/env node
// CineForge v24 sync check (the producer: "a perfect sync between the soundtrack and the movements of the camera and the cuts").
// Reads the film's beat clock (scenes/<film>/beats.js: BT, FPS, CUTS, ACCENTS) and its cue sheet (render.mjs --cues), and checks
//  1. every cut's first frame is the frame nearest its beat (|frame time - beat| <= half a frame),
//  2. every cut in the built film (cues.json shots) matches beats.js,
//  3. every sync-tagged cue (hits, arrivals, releases, the shatter, ...) sits on the beat grid (quarter beats) within one frame,
//  4. every structural accent in ACCENTS >= 0.7 has a cut or a sync cue within one frame (nothing big in the music goes unanswered).
// usage: node tools/synccheck.mjs scenes/<film> [--cues scenes/<film>/out/cues.json] [--grid 0.25] [--tol 0.0334]
// Failure lines start with "SYNC FAIL"; the last line is "sync: N fail".
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const args = process.argv.slice(2); const scene = args.find((a) => !a.startsWith('--')); if (!scene) { console.log('usage: node tools/synccheck.mjs scenes/<film> [--cues file]'); process.exit(2); }
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const B = await import(pathToFileURL(path.resolve(scene, 'beats.js')).href);
const FPS = B.FPS || 30, frame = 1 / FPS; const tol = Number(opt('tol', frame + 1e-4)); const grid = Number(opt('grid', 0.25));
const beatOf = (t) => (t - B.BT(0)) / (B.BT(1) - B.BT(0));
let fails = 0; const fail = (m) => { fails++; console.log('SYNC FAIL ' + m); };
const ms = (s) => (s * 1000).toFixed(1) + ' ms';
// 1. cuts
for (const [name, b] of B.CUTS) { if (b === 0) continue; const f0 = Math.ceil(B.START[name] * FPS - 1e-9); const err = f0 / FPS - B.BT(b);
  if (Math.abs(err) > frame / 2 + 1e-6) fail(`cut ${name} b${b}: first frame ${f0} is ${ms(err)} off the beat`); else console.log(`cut  ${name.padEnd(9)} b${String(b).padEnd(5)} frame ${String(f0).padStart(4)}  ${ms(err)}`); }
// 2. the built film's shots
const cuesPath = opt('cues', path.join(scene, 'out', 'cues.json'));
let sheet = null; try { sheet = JSON.parse(fs.readFileSync(cuesPath, 'utf8')); } catch (e) { console.log(`(no cue sheet at ${cuesPath}: run node tools/render.mjs ${scene} --cues)`); }
if (sheet) {
  for (const s of sheet.shots || []) { const c = B.CUTS.find(([n]) => n === s.name); if (!c) { fail(`shot ${s.name} not in beats.js`); continue; } if (Math.abs(s.start - B.START[s.name]) > 1e-4) fail(`shot ${s.name} starts at ${s.start.toFixed(4)} in the film, ${B.START[s.name].toFixed(4)} in beats.js`); }
  // 3. sync cues on the grid
  // v25: a film names its own beat-locked cue types (beats.js SYNC_CUES); ASHEN's list is the default
  const SYNC = new Set(B.SYNC_CUES || ['pass', 'braam', 'warpIn', 'warpOut', 'burn', 'release', 'punch', 'shatter', 'alarm', 'shine', 'dateIn', 'dateShatter', 'endFlash', 'logoPass', 'crest', 'scan', 'wheel', 'dateCrack', 'crack', 'creak', 'tremor', 'charge', 'strafe', 'glint', 'shock', 'flyby', 'dateLand']);
  let n = 0; for (const c of sheet.cues || []) { if (!SYNC.has(c.type)) continue; n++; const b = beatOf(c.t); const g = Math.round(b / grid) * grid; const err = c.t - B.BT(g);
    if (Math.abs(err) > tol) fail(`cue ${c.type} at ${c.t.toFixed(3)} s (b${b.toFixed(2)}): ${ms(err)} off the grid (b${g})`); }
  console.log(`cues: ${n} sync cues checked on a ${grid}-beat grid, tolerance ${ms(tol)}`);
  // 4. big accents answered
  const events = [...B.CUTS.map(([, b]) => B.BT(b)), ...(sheet.cues || []).filter((c) => SYNC.has(c.type)).map((c) => c.t)];
  const pulsed = (sheet.cues || []).filter((c) => (B.PULSED || []).includes(c.type) && c.until > c.t);   /* intervals the film flares on every accent */
  for (const [b, k] of B.ACCENTS || []) { if (k < 0.7) continue; const t = B.BT(b); const d = Math.min(...events.map((e) => Math.abs(e - t)));
    if (d <= tol) continue; const p = pulsed.find((c) => t >= c.t && t <= c.until);
    if (p) { console.log(`accent b${b} (${k}): answered by the ${p.type} pulse (${p.t.toFixed(2)}-${p.until.toFixed(2)} s)`); continue; }
    fail(`accent b${b} (strength ${k}) has no cut or sync cue within a frame (nearest ${ms(d)})`); }
}
console.log(`sync: ${fails} fail`);
process.exit(fails ? 1 : 0);
