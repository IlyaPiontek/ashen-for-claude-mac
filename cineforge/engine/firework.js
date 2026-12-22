// CineForge — staged fireworks at any scale (v21). Generalised from SLAY RIDE's candy firework (a flash, the main peony, twin gold
// willows, a ring, small peonies, a strobe glitter rain, each stage one beat after the last), but every length is in units of
// `scale`: scale 1 is the ROOM show (a main burst radius of ~0.9 m inside a 3 x 3.3 x 2.5 m room), SLAY RIDE's sky show is ~80.
//
// Everything is a pure function of `age` (seconds since the burst): no state, no clock, every frame renders identically in isolation.
// The show is drawn into engine/fx.js Sprites (additive round points and streaks):
//   fireworkShow(sprites, { center, age, scale, beat, stages, palettes, basis, seed, gravity, glitter, cam, density, sparkGain })
//   fireworkFlash(age, { stages, palettes, beat }) -> { I, col }   light the room in the burst's colour (I ~ 0..2, col is a unit-ish rgb)
//   fireworkStats(opts) -> { peak, peakAge, stages: [{ kind, peak }] }   the sprite budget, measured by running the show
//   DEFAULT_ROOM_STAGES, DEFAULT_PALETTES, paletteFromHex
// `sprites` is one Sprites (everything in it) or { sparks, glow }: a second Sprites with a higher falloff (4+) for the flash, so
// the flash is a soft halo and not a disc with a rim (FAILURE_MODES 128).
//
// Stage = [beats after the burst, [side, up, fwd] offset (units of scale), stars, speed (units of scale per second), palette, kind, opts?]
// kinds: flash (halo + white-hot core), blast (a 3D starburst front, gone in ~0.45 s), peony (a sphere of stars with two shells,
//        a share of them turn to gold glitter and keep falling), willow (long gold trails that droop), ring (v21b: a 'saturn' / armillary
//        shell: two crossed rings at different tilts plus a small sphere of stars, near side bright and far side dim by the camera depth,
//        so it reads as a 3D shell from any camera; opts: view [side,up,fwd] the camera looks along, tilts [[deg off the view, deg round it],..], normals [[side,up,fwd],..], sphere share, depthGain),
//        strobe (twinkling glitter born over a few beats), confetti (coloured specks that
//        flutter down). Sparks fade out within ~0.3 m of `cam` so nothing blooms over the lens (FAILURE_MODES 105, 117, 128, 197).
// v21b: every spark is made vivid (chroma pushed up so HDR gain does not wash it to white-pink), and half the peony stars get a small
// hot core on top of the coloured streak, so a spark keeps a bright centre and a saturated body against a lit ceiling.
import * as THREE from 'three';
import { rng, smoothstep, TAU } from './math.js';

// ---------------------------------------------------------------------------------------------------- palettes
/** hex colours (sRGB) -> HDR linear rgb triples; gain may be one number or one per colour (blues and violets need more). */
export function paletteFromHex(list, gain = 2.2) {
  return list.map((h, i) => { const c = new THREE.Color(h); const g = Array.isArray(gain) ? gain[i % gain.length] : gain; return [c.r * g, c.g * g, c.b * g]; });
}
// Siyaya ring colours: blue, violet, magenta, coral-red, orange, gold, green, teal
const RING8 = ['#2f6bff', '#8a3dff', '#d63bd0', '#ff4a3c', '#ff8a2a', '#ffb81f', '#7ed957', '#1fc2b0'];
export const DEFAULT_PALETTES = {
  ring8: paletteFromHex(RING8, [5.2, 5.2, 3.2, 2.6, 2.4, 2.4, 2.6, 2.6]),
  gold: paletteFromHex(['#ffb347'], 3.0),
  white: [[3.2, 3.0, 2.7]],
  warm: paletteFromHex(['#ff4a3c', '#ff8a2a', '#ffb81f'], 2.6),
  cool: paletteFromHex(['#1fc2b0', '#8a3dff', '#2f6bff'], [2.6, 5.0, 5.0]),
  fresh: paletteFromHex(['#2f6bff', '#7ed957', '#1fc2b0', '#ffb81f'], [5.0, 2.6, 2.6, 2.4]),
};
const GOLD = [3.0, 1.9, 0.55];

// ---------------------------------------------------------------------------------------------------- the room show
export const DEFAULT_ROOM_STAGES = [
  [0, [0, 0, 0], 0, 0, 'white', 'flash'],                                           // beat 0: the white flash ...
  [0, [0, 0, 0], 90, 0.72, 'white', 'blast'],                                       // ... a 3D blast front ...
  [0, [0, 0, 0], 430, 2.15, 'ring8', 'peony', { glitterShare: 0.45 }],              // ... and a big candy peony in the ring colours
  [0, [0, 0, 0], 210, 1.3, 'ring8', 'confetti'],                                    // confetti-like coloured specks
  [1, [-0.52, 0.12, 0], 96, 1.15, 'gold', 'willow'], [1, [0.52, 0.1, 0], 96, 1.15, 'gold', 'willow'], // beat 1: twin gold willows
  [2, [0, 0.04, 0], 150, 1.65, 'ring8', 'ring'],                                    // beat 2: a 3D saturn shell (two crossed rings + a sphere), alternating colours
  [3, [-0.42, 0.34, 0], 120, 0.95, 'warm', 'peony'], [3, [0.44, 0.3, 0], 120, 0.95, 'cool', 'peony'], [3, [0.0, 0.56, 0], 120, 1.0, 'fresh', 'peony'], // beat 3: three small peonies ...
  [3, [0, 0.12, 0], 300, 0.0, 'gold', 'strobe', { spread: 3.0, R: 0.95 }],          // ... and a strobe glitter rain that keeps falling
];

const DEFAULT_BASIS = { side: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0), fwd: new THREE.Vector3(0, 0, -1) };

// ---------------------------------------------------------------------------------------------------- helpers
// position at time q after birth: launch velocity v0 with linear drag k and gravity g (terminal velocity g/k), the Emitter's formula
function kin(out, c, dx, dy, dz, sp, k, g, q) {
  const f = k > 0 ? (1 - Math.exp(-k * q)) / k : q; const gf = k > 0 ? (q - f) / k : 0.5 * q * q;
  out[0] = c[0] + dx * sp * f; out[1] = c[1] + dy * sp * f - g * gf; out[2] = c[2] + dz * sp * f; return out;
}
const LUM = [0.2126, 0.7152, 0.0722];
/** push the chroma of an HDR colour (keeps its luminance): s > 1 is more saturated, channels clamp at 0 */
function vivid(c, s = 1.35) { const L = c[0] * LUM[0] + c[1] * LUM[1] + c[2] * LUM[2]; return [Math.max(0, L + (c[0] - L) * s), Math.max(0, L + (c[1] - L) * s), Math.max(0, L + (c[2] - L) * s)]; }
/** a hot version of a colour: w of the way to a white-hot 3, times g */
function hot(c, w = 0.4, g = 1.0) { return [(c[0] + (3 - c[0]) * w) * g, (c[1] + (3 - c[1]) * w) * g, (c[2] + (3 - c[2]) * w) * g]; }
function lerpGold(c, w) { return [c[0] + (GOLD[0] - c[0]) * w, c[1] + (GOLD[1] - c[1]) * w, c[2] + (GOLD[2] - c[2]) * w]; }

/** Draw the show at `age`. Returns the number of sprites pushed. */
export function fireworkShow(sprites, o = {}) {
  const {
    center, age, scale = 1, beat = 0.5, stages = DEFAULT_ROOM_STAGES, palettes = DEFAULT_PALETTES, basis = DEFAULT_BASIS,
    seed = 1, gravity = 0.55, glitter = true, cam = null, density = 1, sparkGain = 1.8,
  } = o;
  if (!(age >= 0)) return 0;
  const S = sprites.sparks ? sprites.sparks : sprites, GL = sprites.glow ? sprites.glow : S;
  let count = 0;
  const camFade = (x, y, z, r = 0) => (cam ? smoothstep(0.1, 0.32, Math.hypot(x - cam.x, y - cam.y, z - cam.z) - r) : 1);
  const spark = (H, T, size, c, k, mul) => { // one spark: fades near the camera, scales its colour and alpha by k
    const f = Math.min(camFade(H[0], H[1], H[2]), camFade(T[0], T[1], T[2])); if (f <= 0.002) return; const kk = k * f; if (kk <= 0.002) return;
    const gm = kk * mul * sparkGain; S.push(H[0], H[1], H[2], T[0], T[1], T[2], size, c[0] * gm, c[1] * gm, c[2] * gm, kk); count++;
  };
  const glow = (c0, size, c, k, mul = 1) => {
    const f = camFade(c0[0], c0[1], c0[2], size); const kk = k * f; if (kk <= 0.002) return;
    GL.push(c0[0], c0[1], c0[2], c0[0], c0[1], c0[2], size, c[0] * kk * mul, c[1] * kk * mul, c[2] * kk * mul, Math.min(1, kk)); count++;
  };
  const C = [center.x, center.y, center.z];
  const g0 = gravity * scale;
  const H = [0, 0, 0], M = [0, 0, 0], T = [0, 0, 0];

  stages.forEach((st, si) => {
    const [db, off, n0, sp0, palName, kind, so = {}] = st;
    const ag = age - db * beat; if (ag < 0) return;
    const P = (palettes[palName] || palettes.white || [[3, 3, 3]]).map((c) => vivid(c, palName === 'gold' ? 1.1 : 1.35));
    const c0 = [C[0] + (basis.side.x * off[0] + basis.up.x * off[1] + basis.fwd.x * off[2]) * scale,
      C[1] + (basis.side.y * off[0] + basis.up.y * off[1] + basis.fwd.y * off[2]) * scale,
      C[2] + (basis.side.z * off[0] + basis.up.z * off[1] + basis.fwd.z * off[2]) * scale];
    const n = Math.max(0, Math.round(n0 * density));
    const sd = seed * 7 + si * 7777;

    if (kind === 'flash') { // a rimless halo that grows from nothing, plus a short white-hot core
      if (ag < 0.7) { const k = Math.exp(-ag / 0.15); glow(c0, (0.1 + 0.9 * ag) * scale, [1.3, 1.15, 1.05], k, 1); const c = Math.exp(-ag / 0.05); glow(c0, (0.03 + 0.2 * ag) * scale, [4, 3.8, 3.5], c, 1); }
      return;
    }
    if (ag < 0.3 && kind !== 'strobe' && kind !== 'confetti') { const k = 3 * Math.exp(-ag / 0.1) * (db === 0 ? 0 : 1); if (k > 0.01) glow(c0, 0.1 * scale, P[0], k * 0.16, 1); } // each later shell's burst flash

    if (kind === 'blast') { // a 3D starburst that lives 0.45 s
      if (ag > 0.45) return; const k = 0.8 * Math.exp(-ag / 0.12); const R = sp0 * scale * (1 - Math.exp(-ag * 7));
      for (let i = 0; i < n; i++) { const r = rng(sd + i * 13); const th = r() * TAU, u = r() * 2 - 1, s = Math.sqrt(1 - u * u); const dx = s * Math.cos(th), dy = u, dz = s * Math.sin(th); const rr = R * (0.8 + 0.3 * r());
        H[0] = c0[0] + dx * rr; H[1] = c0[1] + dy * rr; H[2] = c0[2] + dz * rr; T[0] = c0[0] + dx * rr * 0.55; T[1] = c0[1] + dy * rr * 0.55; T[2] = c0[2] + dz * rr * 0.55;
        spark(H, T, 0.0075 * scale, P[i % P.length], k, 1.0); }
      return;
    }

    if (kind === 'peony') {
      const share = glitter ? (so.glitterShare ?? 0.15) : 0; const drag = so.drag ?? 2.4; const size = (so.size ?? 0.0085) * scale; const gi = 2.39996323;
      for (let i = 0; i < n; i++) {
        const r = rng(sd + i * 31); const u = 1 - 2 * (i + 0.5) / n, th = i * gi + r() * 0.25, s = Math.sqrt(Math.max(0, 1 - u * u));
        const dx = s * Math.cos(th), dy = u, dz = s * Math.sin(th);
        const glit = r() < share; const life = glit ? 3.5 + r() * 1.1 : 2.1 + r() * 1.0; if (ag > life) continue;
        const sp = sp0 * scale * (r() < 0.42 ? 0.6 : 1) * (0.93 + 0.1 * r());
        const a01 = ag / life; const tw = 0.78 + 0.22 * Math.sin(ag * 31 + i * 1.7);
        kin(H, c0, dx, dy, dz, sp, drag, g0, ag); kin(M, c0, dx, dy, dz, sp, drag, g0, Math.max(0, ag - 0.04)); kin(T, c0, dx, dy, dz, sp, drag, g0, Math.max(0, ag - 0.18));
        let c = P[Math.floor(r() * P.length)]; let k = Math.pow(1 - a01, 1.1) * tw;
        if (glit) { c = lerpGold(c, smoothstep(0.25, 0.55, a01)); k = Math.pow(1 - a01, 0.8) * (0.55 + 0.45 * Math.sin(ag * 40 + i * 2.9)) * smoothstep(0, 0.08, ag); }
        spark(H, M, size, c, k, 1.7); // the coloured streak (a 0.04 s head) ...
        if (i % 2 === 0 && k > 0.1) spark(H, H, size * 0.42, hot(c, 0.5, 1.0), k, 2.2); // ... a hot core on half the stars ...
        if (k > 0.12 && Math.hypot(T[0] - M[0], T[1] - M[1], T[2] - M[2]) > size * 1.5) spark(M, T, size * 0.8, c, k * 0.7, 0.75); // ... and the short fading velocity trail
      }
      return;
    }

    if (kind === 'willow') {
      const drag = so.drag ?? 1.15, gw = g0 * (so.droop ?? 2.2), size = (so.size ?? 0.0065) * scale;
      for (let i = 0; i < n; i++) {
        const r = rng(sd + i * 31); const u = 1 - 2 * (i + 0.5) / n, th = i * 2.39996323 + r() * 0.3, s = Math.sqrt(Math.max(0, 1 - u * u));
        const life = 2.5 + r() * 0.8; if (ag > life) continue; const sp = sp0 * scale * (0.85 + 0.2 * r()); const a01 = ag / life;
        kin(H, c0, s * Math.cos(th), u, s * Math.sin(th), sp, drag, gw, ag); kin(M, c0, s * Math.cos(th), u, s * Math.sin(th), sp, drag, gw, Math.max(0, ag - 0.05)); kin(T, c0, s * Math.cos(th), u, s * Math.sin(th), sp, drag, gw, Math.max(0, ag - 0.45));
        let k = Math.pow(1 - a01, 1.05) * (0.8 + 0.2 * Math.sin(ag * 27 + i)); const c = P[Math.floor(r() * P.length)];
        spark(H, M, size, c, k, 1.6); if (k > 0.1) spark(M, T, size * 0.85, c, k * 0.65, 0.55);
      }
      return;
    }

    if (kind === 'ring') { // a 'saturn' / armillary shell: crossed rings at different tilts + a small sphere, depth-sorted so it reads as volume
      const drag = so.drag ?? 2.4, size = (so.size ?? 0.0085) * scale; const segs = so.segments ?? 16;
      // ring planes: [side, up, fwd] normals. Default: built round an expected view direction `so.view` (the camera looks up and forward, so
      // [0, 0.5, 0.87] in side/up/fwd), one ring 70 deg off the view axis (a flat ellipse) and one 40 deg off (a rounder one), 100 deg apart round
      // it, so from that camera and its neighbours both read as ellipses that cross, never face-on (a hoop) or edge-on (a line).
      let nrm = so.normals;
      if (!nrm) {
        const vw = so.view ?? [0, 0.5, 0.87]; const vm = Math.hypot(...vw); const v = vw.map((x) => x / vm); const rr = [1, 0, 0]; const rd = rr[0] * v[0] + rr[1] * v[1] + rr[2] * v[2];
        const r1 = [rr[0] - v[0] * rd, rr[1] - v[1] * rd, rr[2] - v[2] * rd]; const rl = Math.hypot(...r1); const a1 = r1.map((x) => x / rl); const a2 = [v[1] * a1[2] - v[2] * a1[1], v[2] * a1[0] - v[0] * a1[2], v[0] * a1[1] - v[1] * a1[0]];
        nrm = (so.tilts ?? [[70, 12], [40, -88]]).map(([th, ph]) => { const t = th * Math.PI / 180, p = ph * Math.PI / 180; return [0, 1, 2].map((j) => Math.cos(t) * v[j] + Math.sin(t) * (Math.cos(p) * a1[j] + Math.sin(p) * a2[j])); });
      }
      nrm = nrm.map((v) => { const m = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / m, v[1] / m, v[2] / m]; });
      const sphereShare = so.sphere ?? 0.26, depthGain = so.depthGain ?? 0.6;
      const ws = (v) => new THREE.Vector3().addScaledVector(basis.side, v[0]).addScaledVector(basis.up, v[1]).addScaledVector(basis.fwd, v[2]); // [side, up, fwd] -> world
      const vd = cam ? new THREE.Vector3(c0[0] - cam.x, c0[1] - cam.y, c0[2] - cam.z).normalize() : basis.fwd.clone(); // camera -> shell: dot > 0 is the far side
      const ringR = sp0 * scale / drag; const rings = nrm.map((v) => { const nw = ws(v).normalize(); const e1 = new THREE.Vector3().crossVectors(nw, Math.abs(nw.y) < 0.9 ? basis.up : basis.side).normalize(); return { e1, e2: new THREE.Vector3().crossVectors(nw, e1).normalize(), nw }; });
      const nSph = Math.round(n * sphereShare), nRing = n - nSph, per = Math.max(1, Math.floor(nRing / rings.length));
      for (let i = 0; i < n; i++) {
        const r = rng(sd + i * 31); let dx, dy, dz, c, ringIdx = -1, ph = 0;
        if (i < nSph) { const u = 1 - 2 * (i + 0.5) / Math.max(1, nSph), th = i * 2.39996323 + r() * 0.3, sq = Math.sqrt(Math.max(0, 1 - u * u)); dx = sq * Math.cos(th); dy = u; dz = sq * Math.sin(th); c = P[Math.floor(r() * P.length)]; }
        else { const j = i - nSph; ringIdx = Math.min(rings.length - 1, Math.floor(j / per)); const jj = j - ringIdx * per; const th = jj / per * TAU + ringIdx * 0.7; const R = rings[ringIdx]; const off = (r() - 0.5) * 0.08;
          dx = R.e1.x * Math.cos(th) + R.e2.x * Math.sin(th) + R.nw.x * off; dy = R.e1.y * Math.cos(th) + R.e2.y * Math.sin(th) + R.nw.y * off; dz = R.e1.z * Math.cos(th) + R.e2.z * Math.sin(th) + R.nw.z * off;
          c = P[(Math.floor(jj / per * segs) * 3 + ringIdx * 4) % P.length]; ph = th; }
        const life = 2.2 + r() * 0.7; if (ag > life) continue; const sp = sp0 * scale * (ringIdx < 0 ? (0.3 + 0.35 * r()) : (0.97 + 0.06 * r())); const a01 = ag / life;
        kin(H, c0, dx, dy, dz, sp, drag, g0, ag); kin(M, c0, dx, dy, dz, sp, drag, g0, Math.max(0, ag - 0.04)); kin(T, c0, dx, dy, dz, sp, drag, g0, Math.max(0, ag - 0.12));
        const dep = Math.max(-1, Math.min(1, ((H[0] - c0[0]) * vd.x + (H[1] - c0[1]) * vd.y + (H[2] - c0[2]) * vd.z) / Math.max(1e-4, ringR * Math.min(1, 1 - Math.exp(-drag * ag) + 0.2)))); // -1 near, +1 far
        const dm = 1 - depthGain * dep; const k = Math.pow(1 - a01, 1.1) * (0.8 + 0.2 * Math.sin(ag * 33 + i * 2.1)) * dm * (ringIdx < 0 ? 0.8 : 1);
        const sz = size * (1 - 0.28 * dep);
        spark(H, M, sz, c, k, 1.8); if (i % 2 === 0 && k > 0.1) spark(H, H, sz * 0.42, hot(c, 0.5), k, 2.2); if (k > 0.12) spark(M, T, sz * 0.8, c, k * 0.7, 0.75);
      }
      return;
    }

    if (kind === 'strobe') {
      if (!glitter) return; const spread = (so.spread ?? 3) * beat, R = (so.R ?? 0.9) * scale, size = (so.size ?? 0.0058) * scale, drag = 1.7;
      for (let i = 0; i < n; i++) {
        const r = rng(sd + i * 31); const tb = r() * spread; const q = ag - tb; if (q < 0) continue; const life = 1.5 + r() * 1.0; if (q > life) continue;
        const u = r() * 2 - 1, th = r() * TAU, s = Math.sqrt(1 - u * u), rad = R * Math.cbrt(r()); const vx = (r() - 0.5) * 0.3, vy = (r() - 0.4) * 0.3, vz = (r() - 0.5) * 0.3;
        const p0 = [c0[0] + s * Math.cos(th) * rad, c0[1] + u * rad * 0.8, c0[2] + s * Math.sin(th) * rad];
        const mv = Math.hypot(vx, vy, vz) || 1;
        kin(H, p0, vx / mv, vy / mv, vz / mv, mv * scale, drag, g0, q); kin(T, p0, vx / mv, vy / mv, vz / mv, mv * scale, drag, g0, Math.max(0, q - 0.03));
        const a01 = q / life; const on = Math.sin(q * 34 + i * 2.3) > 0.15 ? 1.7 : 0.07; const k = on * smoothstep(0, 0.12, q) * Math.pow(1 - a01, 0.9);
        spark(H, T, size, GOLD, k, 0.9);
      }
      return;
    }

    if (kind === 'confetti') {
      const drag = so.drag ?? 3.2, gc = g0 * 0.55, size = (so.size ?? 0.011) * scale;
      for (let i = 0; i < n; i++) {
        const r = rng(sd + i * 31); const th = r() * TAU, u = r() * 2 - 1, s = Math.sqrt(1 - u * u); const life = 3.2 + r() * 1.2; if (ag > life) continue;
        const sp = sp0 * scale * (0.35 + 0.65 * r()); const ph = r() * TAU, w = 2 + 2 * r(), fr = 9 + 7 * r(); const a01 = ag / life;
        kin(H, c0, s * Math.cos(th), u, s * Math.sin(th), sp, drag, gc, ag); const sway = 0.035 * scale * Math.sin(ag * w + ph) * smoothstep(0.2, 1.0, ag);
        H[0] += sway * basis.side.x; H[1] += sway * 0.3; H[2] += sway * basis.side.z; /* flutter */
        T[0] = H[0] - 0.012 * scale * Math.cos(ph + ag * fr); T[1] = H[1] + 0.006 * scale * Math.sin(ph + ag * fr); T[2] = H[2];
        const flick = 0.25 + 0.75 * Math.pow(Math.abs(Math.sin(ag * fr + ph)), 1.5); const k = flick * Math.pow(1 - a01, 0.7) * smoothstep(0, 0.1, ag);
        spark(H, T, size, P[Math.floor(r() * P.length)], k, 0.75);
      }
      return;
    }
  });
  return count;
}

// ---------------------------------------------------------------------------------------------------- light
/** Light the room in the burst's colour: I ~ 0..2 (a white flash at the burst, then each shell adds a pulse), col is an rgb of max ~1. */
export function fireworkFlash(age, { stages = DEFAULT_ROOM_STAGES, palettes = DEFAULT_PALETTES, beat = 0.5 } = {}) {
  let I = 0; const col = [0, 0, 0];
  for (const st of stages) {
    const [db, , , , palName, kind] = st; const ag = age - db * beat; if (ag < 0) continue;
    const P = palettes[palName] || palettes.white; let m = [0, 0, 0]; for (const c of P) { m[0] += c[0]; m[1] += c[1]; m[2] += c[2]; } const mx = Math.max(m[0], m[1], m[2]) || 1; m = m.map((v) => v / mx);
    let k = 0;
    if (kind === 'flash') k = Math.exp(-ag / 0.22) * 1.0;
    else if (kind === 'strobe') k = 0.14 * smoothstep(0, 0.4, ag) * (1 - smoothstep(2.5, 5.0, ag));
    else if (kind === 'blast' || kind === 'confetti') k = 0;
    else if (db === 0) k = smoothstep(0.0, 0.12, ag) * Math.exp(-ag / 0.35) * 0.7;
    else if (ag < 1.6) k = Math.exp(-ag / 0.35) * (db === 0 ? 0.7 : 0.55);
    I += k; for (let j = 0; j < 3; j++) col[j] += m[j] * k;
  }
  if (I > 1e-5) for (let j = 0; j < 3; j++) col[j] /= I;
  return { I, col };
}

// ---------------------------------------------------------------------------------------------------- budget
/** Run the show at many ages into a counter and report the sprite budget: the peak overall and the peak of each stage. */
export function fireworkStats(opts = {}, { step = 0.05, maxAge = 9 } = {}) {
  let n = 0; const mock = { push() { n++; } }; const stages = opts.stages || DEFAULT_ROOM_STAGES;
  const run = (st, a) => { n = 0; fireworkShow(mock, { center: new THREE.Vector3(), ...opts, stages: st, age: a }); return n; };
  let peak = 0, peakAge = 0; const per = stages.map((s) => ({ kind: s[5], beat: s[0], stars: s[2], peak: 0 }));
  for (let a = 0; a <= maxAge; a += step) {
    const v = run(stages, a); if (v > peak) { peak = v; peakAge = a; }
    stages.forEach((s, i) => { const c = run([s], a); if (c > per[i].peak) per[i].peak = c; });
  }
  return { peak, peakAge: +peakAge.toFixed(2), stages: per };
}
