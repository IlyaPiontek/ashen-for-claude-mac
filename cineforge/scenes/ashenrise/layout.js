// ASHEN RISING — the world: the wind, the light, the swell (CPU-exact, shared with engine/ocean.js), the fleet and the risen ship.
// Metres, y up, sea level y = 0. The fleet runs before a gale toward world -z; ships are built with the bow toward local -z, so a
// heading of 0 sails toward -z. Everything here is a constant or a pure function of (position, time).
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const G = 9.81;

// ---------------------------------------------------------------- the gale and the light
export const WIND_TO = V(0.22, 0, -1).normalize();       // the direction the wind blows toward (the fleet runs before it)
export const WIND_SPEED = 21;                            // m/s (Beaufort 8-9): streaks of foam, spray off the crests
// The storm's key: a pale break in the clouds low over the horizon ahead of the fleet (backlight: silver on the water, rims on the sails)
export const KEY_DIR = V(-0.18, 0.26, -0.95).normalize(); // toward the light
export const KEY_COLOR = 0xdfe6ee;

// ---------------------------------------------------------------- the swell (Gerstner): what the ships ride and the cameras clear
// A young storm sea: dominant waves ~100-140 m long, 4-6 m crest to trough; engine/ocean.js draws exactly these components
// (vertex displacement) and adds the shorter chop, ripples and foam on top (the ships ignore those). Each wave:
// dir = angle (rad) from WIND_TO, L = wavelength (m), A = amplitude (m), ph = phase (rad). The horizontal (choppy) displacement
// of wave i is CHOP / (k_i * N) along its direction, so the summed crests never loop (sum of k_i Q_i A_i = CHOP <= 1).
export const CHOP = 0.78;
export const SWELL = [
  { dir: 0.0, L: 140, A: 1.55, ph: 0.3 },
  { dir: 0.30, L: 105, A: 1.25, ph: 2.1 },
  { dir: -0.40, L: 82, A: 0.95, ph: 4.4 },
  { dir: 0.66, L: 60, A: 0.62, ph: 1.2 },
  { dir: -0.14, L: 46, A: 0.48, ph: 5.3 },
  { dir: -0.79, L: 34, A: 0.33, ph: 3.0 },
  { dir: 0.49, L: 25, A: 0.24, ph: 0.8 },
  { dir: -0.54, L: 18, A: 0.16, ph: 2.6 },
].map((w) => {
  const c = Math.cos(w.dir), s = Math.sin(w.dir); const dx = WIND_TO.x * c - WIND_TO.z * s, dz = WIND_TO.x * s + WIND_TO.z * c;
  const k = (2 * Math.PI) / w.L; return Object.assign({}, w, { dx, dz, k, w: Math.sqrt(G * k) });
});
const NW = SWELL.length;
// The opening's HERO WAVE (Fable r0: "a wall of water"): one extra Gerstner component, 64 m long and 6.5 m in amplitude (13 m crest to
// trough), confined to a patch round the opening lens and to the first seconds (gone by t = 8 s). The opening camera rides its trough
// at the wave's phase speed, so the crest stays 32 m ahead (cams.js storm). engine/ocean.js takes it through layout.swellDisp.
// Envelope e = time(t) * exp(-(a/SA)^2 - (c/SC)^2), a and c = along/across the wind from (cx, cz); the term is scaled by e.
export const HERO = (() => {
  const L = 64, k = (2 * Math.PI) / L, w = Math.sqrt(G * k), c = w / k; const D = [WIND_TO.x, WIND_TO.z];
  const x0 = -40, z0 = 230;                           /* the opening lens at t = 0, in the trough */
  const ph = -Math.PI / 2 - k * (D[0] * x0 + D[1] * z0);   /* sin(theta) = -1 at the lens */
  return { L, k, w, c, A: 6.5, chop: 0.22, dx: D[0], dz: D[1], ph, x0, z0, cx: x0 + D[0] * 30, cz: z0 + D[1] * 30, SA: 110, SC: 70, t0: 5.0, t1: 8.0 };
})();
export function heroEnv(x0, z0, t) {
  const H = HERO; if (t >= H.t1) return 0; const u = t <= H.t0 ? 0 : (t - H.t0) / (H.t1 - H.t0); const et = 1 - u * u * (3 - 2 * u);
  const ax = x0 - H.cx, az = z0 - H.cz; const a = ax * H.dx + az * H.dz, c = -ax * H.dz + az * H.dx; return et * Math.exp(-(a / H.SA) * (a / H.SA) - (c / H.SC) * (c / H.SC));
}
// Gerstner displacement at the rest point (x0, z0): [dx, dy, dz]
export function swellDisp(x0, z0, t, out = [0, 0, 0]) {
  let X = 0, Y = 0, Z = 0;
  for (let i = 0; i < NW; i++) { const W = SWELL[i]; const th = W.k * (W.dx * x0 + W.dz * z0) - W.w * t + W.ph; const c = Math.cos(th), s = Math.sin(th); const q = CHOP / (W.k * NW);
    X += q * W.dx * c; Z += q * W.dz * c; Y += W.A * s; }
  const e = heroEnv(x0, z0, t);
  if (e > 1e-4) { const H = HERO; const th = H.k * (H.dx * x0 + H.dz * z0) - H.w * t + H.ph; const c = Math.cos(th), s = Math.sin(th); const q = H.chop / H.k;
    X += e * q * H.dx * c; Z += e * q * H.dz * c; Y += e * H.A * s; }
  out[0] = X; out[1] = Y; out[2] = Z; return out;
}
// the surface height at the world point (x, z): invert the horizontal displacement (fixed point, 8 steps: < 3 mm even under the hero crest)
const _d = [0, 0, 0];
export function swellHeight(x, z, t) {
  let x0 = x, z0 = z;
  for (let it = 0; it < 8; it++) { swellDisp(x0, z0, t, _d); x0 = x - _d[0]; z0 = z - _d[2]; }
  swellDisp(x0, z0, t, _d); return _d[1];
}
// the surface normal at the world point (x, z) (analytic Gerstner normal at the inverted rest point)
export function swellNormal(x, z, t, out = V()) {
  let x0 = x, z0 = z;
  for (let it = 0; it < 8; it++) { swellDisp(x0, z0, t, _d); x0 = x - _d[0]; z0 = z - _d[2]; }
  let nx = 0, ny = 1, nz = 0;
  for (let i = 0; i < NW; i++) { const W = SWELL[i]; const th = W.k * (W.dx * x0 + W.dz * z0) - W.w * t + W.ph; const c = Math.cos(th), s = Math.sin(th); const q = CHOP / (W.k * NW);
    const wa = W.k * W.A; nx -= W.dx * wa * c; nz -= W.dz * wa * c; ny -= q * W.k * s; }
  const e = heroEnv(x0, z0, t);
  if (e > 1e-4) { const H = HERO; const th = H.k * (H.dx * x0 + H.dz * z0) - H.w * t + H.ph; const c = Math.cos(th), s = Math.sin(th);
    const wa = e * H.k * H.A; nx -= H.dx * wa * c; nz -= H.dz * wa * c; ny -= e * H.chop * s; }
  return out.set(nx, ny, nz).normalize();
}
// mean height over a ship's footprint: the heave a hull of this length actually follows (a low-pass: no state, pure in t)
export function hullFrame(x, z, heading, len, beam, t) {
  const fx = -Math.sin(heading), fz = -Math.cos(heading);     // bow direction (heading 0 = toward -z)
  const rx = -fz, rz = fx;                                     // starboard
  const hb = swellHeight(x + fx * len * 0.42, z + fz * len * 0.42, t), hs = swellHeight(x - fx * len * 0.42, z - fz * len * 0.42, t);
  const hp = swellHeight(x - rx * beam * 0.55, z - rz * beam * 0.55, t), hr = swellHeight(x + rx * beam * 0.55, z + rz * beam * 0.55, t);
  const hc = swellHeight(x, z, t), hbq = swellHeight(x + fx * len * 0.2, z + fz * len * 0.2, t), hsq = swellHeight(x - fx * len * 0.2, z - fz * len * 0.2, t);
  const heave = 0.25 * hc + 0.15 * (hb + hs) + 0.15 * (hbq + hsq) + 0.075 * (hp + hr);
  const pitch = Math.atan2(hb - hs, len * 0.84);               // bow up = positive
  const roll = Math.atan2(hp - hr, beam * 1.1);                // port up = positive
  return { heave, pitch, roll };
}

// ---------------------------------------------------------------- the fleet: 22 galleons running before the gale
// Fleet frame: positions at t = 0; every ship sails at its speed along its heading (small course wander in choreo.js).
// F0 is the lead ship the early close shots ride with. v1b (Fable r0): the formation tightened to 0.75 (2-3 ship lengths apart); F1
// sails abeam of F0, 72 m to port, so the albatross can thread the gap between their rigs.
export const FLEET_SPEED = 5.6;   // m/s (11 knots)
export const FLEET = [
  [0, 0], [-96, -14], [112, -84], [-205, -150], [222, -168], [-40, -232], [64, -300], [-312, -258], [334, -292], [-152, -382], [172, -420],
  [-2, -486], [-424, -424], [432, -472], [-262, -560], [284, -604], [-84, -684], [122, -726], [-506, -640], [522, -702], [-322, -806], [352, -852],
].map(([x, z], i) => ({ i, x0: x * 0.75, z0: z * 0.75, speed: FLEET_SPEED * (0.94 + 0.12 * ((i * 0.618) % 1)), heading: 0.05 * Math.sin(i * 2.3), scale: 0.9 + 0.2 * ((i * 0.37) % 1), seed: 11 + i * 7 }));
export const SHIP_LEN = 46, SHIP_BEAM = 12.5, SHIP_DRAFT = 4.8, SHIP_MAST = 44;   // a fleet galleon at scale 1 (hull length, beam, draft, main truck above the waterline)

// ---------------------------------------------------------------- the risen ship: the fleet's own class, older, larger, weathered
export const ASH = { scale: 1.45, len: SHIP_LEN * 1.45, beam: SHIP_BEAM * 1.45, draft: SHIP_DRAFT * 1.45, mast: SHIP_MAST * 1.45, heading: 0.0 };
// Where it breaks the surface, and when (beats): beside F11 as the fleet passes. RISE_REL is in F11's frame on her course at b80
// (x to starboard, z astern, metres); choreo.js turns it into the world point RISE. She is the ship thrown aside (v1b, Fable round 0).
export const RISE_REL = { ship: 11, x: 50, z: 25 };   /* v1c (Fable r0b): 25 m astern of her centre, so the shadow can slide in slower (14 m/s) */
export const RISE_BEATS = { approach: 64, tips: 76, erupt: 80, top: 82.5, slam: 86, settle: 92 };
