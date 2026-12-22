// ASHEN RISING — the cameras (17 shots; the animatic's cameras are the final ones). Each returns { pos, look, lens, roll, focus }.
// World: the fleet runs toward -z before the gale; ships are built bow toward local -z. Every move starts and lands on a beat
// (seg(t, b0, b1)); the drive's kicks bump the lens (pulse); spray hits, the eruption and the thunder shake it (quake). No lens ever
// goes below the swell (clearWater): it stays CLEAR m above the CPU surface at its own x, z.
// v1b (Fable round 0): a scripted hero wave opens the film; the lead ship's cutwater passes 3 m from a buoy lens on b12; the albatross
// threads the gap between two rigs; the armada pass skims the mastheads; a corkscrew descent onto F11's wake; the shadow slides in
// under her from straight above; the lens tracks behind it and tilts up to the ship it heads for; mast tips punch up past a low lens;
// the rise is two shots (the burst from the bow quarter, the slam with F11 thrown aside in the foreground); the flight seen down an
// 85 mm lens from ahead; a 270-degree orbit from her port quarter round the stern to her bow; the pull-back from one cut-out letter
// to both words, landing on the final chord, held.
import * as THREE from 'three';
import { BT, ACCENTS } from './beats.js';
import { swellHeight, HERO, WIND_TO } from './layout.js';
import { fleetAt, ashAt, birdAt, RISE_SHIP, ashPoint, ASH_TIPS } from './choreo.js';
import { clamp, lerp, smoothstep as ss, ease } from '../../engine/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const out = (pos, look, lens, o = {}) => Object.assign({ pos, look, lens, roll: 0, focus: pos.distanceTo(look), aperture: 0 }, o);
const io = ease.inOutSine, oc = ease.outCubic, ioc = ease.inOutCubic;
export const seg = (t, b0, b1) => clamp((t - BT(b0)) / (BT(b1) - BT(b0)));
const TAU = 2 * Math.PI;
const nz = (t, f, ph) => 0.62 * Math.sin(TAU * f * t + ph) + 0.38 * Math.sin(TAU * f * 1.37 * t + 2.1 * ph + 0.7);
// a ship-local point (bow toward local -z, starboard +x, up +y) to world (the full pose: heave, pitch, roll)
const shipX = (s) => (p) => p.clone().applyQuaternion(s.quat).add(s.pos);
// a point in the ship's yaw-only frame at sea level (a chase boat: the ship pitches, rolls and heaves in frame; the lens does not)
const yawX = (s) => (p) => p.clone().applyAxisAngle(V(0, 1, 0), s.heading).add(V(s.pos.x, 0, s.pos.z));
// keep a lens at least `clear` m above the water under it (the swell, plus a margin for the chop the ocean adds)
/* v25c (the producer: "the movement is not always fluid"): a smooth max, not a clamp: the hard clamp kinked the lens's height each time a crest
   passed under it (storm f75-78: 97 cm per frame^2) */
export function clearWater(p, t, clear = 1.2) { const f = swellHeight(p.x, p.z, t) + 0.6 + clear, k = 0.2, x = (p.y - f) / k; p.y = f + k * (x > 20 ? x : Math.log1p(Math.exp(x))); return p; }   /* softplus: smooth, and no lift once the lens is 0.6 m clear (the symmetric smooth max lifted the bow lens 35 cm into F0's rigging) */
const clearW = (o, t, clear = 1.2) => { clearWater(o.pos, t, clear); return o; };
// v25c: the swell under a riding lens, low-passed over +-12 m and +-0.15 s (a boat does not follow a crest's sharp peak)
const swellLP = (x, z, t) => { let s = 0, w = 0; for (const [dx, dz, dt, k] of [[0, 0, 0, 4], [6, 0, 0, 2], [-6, 0, 0, 2], [0, 6, 0, 2], [0, -6, 0, 2], [12, 0, 0, 1], [-12, 0, 0, 1], [0, 12, 0, 1], [0, -12, 0, 1], [0, 0, 0.15, 2], [0, 0, -0.15, 2]]) { s += k * swellHeight(x + dx, z + dz, t + dt); w += k; } return s / w; };
// the hits the lens takes: [beat, strength, decay s]
const EVENTS = [[0, 0.6, 0.5], [8, 0.9, 0.35], [10, 0.45, 0.25], [12, 1.1, 0.4], [32, 0.7, 0.4], [50, 0.7, 0.4], [64, 0.8, 0.6], [74, 0.2, 0.5], [76, 0.35, 0.5],
  [78, 0.45, 0.4], [80, 1.3, 0.7], [81, 0.6, 0.5], [84, 0.5, 0.4], [86, 1.0, 0.6], [92, 0.4, 0.35], [112, 0.5, 0.6]];
/* v25c: a hit's envelope rises over 0.14 s (C1, peak on the beat) instead of in one frame, then decays: the 1-frame attack read as a
   stutter on every hit and every accent */
const hitEnv = (dt, d) => { const s = dt + 0.07; return s <= 0 || s > 0.07 + 6 * d ? 0 : ss(0, 0.14, s) * Math.exp(-(s - 0.07) / d); };
export function quake(t) { let s = 0; for (const [b, a, d] of EVENTS) s += a * hitEnv(t - BT(b), d); return s; }
const UPV = V(0, 1, 0);
// shake (rad) and the kick bump: the look swings, the roll wobbles, the lens pushes in a few cm on each kick
function jolt(o, t, shake, kick, seed = 0) {
  if (!shake && !kick) return o;
  const d = o.look.clone().sub(o.pos); const dist = d.length(); d.divideScalar(dist);
  const r = d.clone().cross(UPV); if (r.lengthSq() < 1e-6) r.set(1, 0, 0); r.normalize(); const u = r.clone().cross(d);
  /* v25c: 2.2-3.4 Hz (harmonics up to 4.7 Hz), was 5.7-9.1 Hz (up to 12.5): above about 5 Hz a 30 fps shake strobes as jitter */
  const yaw = shake * nz(t, 2.9, seed), pit = shake * nz(t, 3.4, seed + 1.9) - 0.004 * kick;
  o.look = o.look.clone().addScaledVector(r, Math.tan(yaw) * dist).addScaledVector(u, Math.tan(pit) * dist);
  o.roll = (o.roll || 0) + 0.6 * shake * nz(t, 2.2, seed + 3.3) + 0.0025 * kick * Math.sin(seed * 7.1);
  o.pos = o.pos.clone().addScaledVector(d, 0.2 * kick); return o;
}
// v25c (Fable r4 3.2): a lens looking straight down shakes by moving, never by turning its look: jolt's 0.5 m look offset, 1.6 m off the
// nadir, spun the deep shot's frame up to 20 degrees per frame. pos and look move together (40 m per rad of shake), roll <= 0.2 degrees
function joltDown(o, t, shake, seed = 0) { if (!shake) return o; const m = 40 * shake; const off = V(m * nz(t, 2.9, seed), 0, m * nz(t, 3.4, seed + 1.9));
  o.pos = o.pos.clone().add(off); o.look = o.look.clone().add(off); o.roll = (o.roll || 0) + 0.3 * shake * nz(t, 2.2, seed + 3.3); return o; }
// a slow handheld drift (a camera boat in a seaway): metres, pure in t
const drift = (t, a = 1, seed = 0) => V(a * nz(t, 0.21, seed), 0.6 * a * nz(t, 0.27, seed + 2), a * nz(t, 0.18, seed + 4));
const SH = 0.016;
let KS0 = 3.0, KS1 = 7.6, LB0 = 0.2, LB1 = 1.0;   /* v25c (Fable r4 3.3): the surge over b3-7.6 and the look blended over most of it: the lens crossed the hero wave at 74 m/s and its look swung 170 m in 0.5 s (a 5-frame whip, 122 px/frame); now 29 px/frame and 6 px/frame^2 at most, the fleet revealed at b5.4 */ export function __stormKnobs(a, b, c, d) { KS0 = a; KS1 = b; LB0 = c; LB1 = d; }
const K = (t, b0 = 8, b1 = 62) => { let s = 0; for (const [b, k] of ACCENTS) if (b >= b0 && b <= b1) s += k * hitEnv(t - BT(b), 0.11); return s; };   /* the beat kicks, with the same smooth attack */
const beatOf = (t) => (t - BT(0)) / (BT(1) - BT(0));
// the roll that makes a world segment A->B read vertical on screen for a camera at pos looking at look
function rollUpright(pos, look, A, B) {
  const d = look.clone().sub(pos).normalize(); const r = d.clone().cross(UPV).normalize(); const u = r.clone().cross(d);
  const pa = A.clone().sub(pos), pb = B.clone().sub(pos); const sa = 1 / pa.dot(d), sb = 1 / pb.dot(d);
  return Math.atan2(pb.dot(r) * sb - pa.dot(r) * sa, pb.dot(u) * sb - pa.dot(u) * sa);
}
// galleon design numbers (fleet ship at scale 1): stem at the waterline, masts, decks, stern
export const G = { stemZ: -20.8, mastZ: { fore: -14.5, main: -1.0, miz: 11.5 }, truck: { fore: 37.7, main: 44.1, miz: 28.5 }, waist: 4.53, qd: 7.58, sternZ: 23.0 };
// the risen ship's lettering (local metres at ASH.scale; the galleon's anchors.letters): the two word centres, widths, heights
export const LETTERS = { ashen: { c: V(1.68, 36.06, -25.27), w: 16.0, h: 4.81 }, by: { c: V(5.25, 30.86, -25.23), w: 8.83, h: 2.14 }, span: [29.89, 38.55] };   /* galleon.js anchors.letters (pass 4: upright faces set glyph by glyph, the H|E gap on her centreline, "by Claude.ai" flush left under ASHEN and clear of x 0; true ink extents) */

// ---------------------------------------------------------------- the opening: the hero wave (layout.js HERO): the lens starts in its trough
export const STORM = { x: HERO.x0, z: HERO.z0, c: HERO.c };

export function addShots(film, shot, L) {
  const { SEA, HERO: HL, DECK, HIGH } = L;

  // 1 storm (b0-8): lightning on the boom; low in the trough of the hero wave, its 12 m wall fills the frame; the lens rides with the
  // wave (b0-3), then climbs its back (b3-6) and crests it on b6: the fleet appears over the ridge on the breath (b6-8)
  shot('storm', SEA, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const k = io(seg(t, KS0, KS1)), k2 = io(seg(t, 5.4, 8));   /* v25c: sine easing (the cubic's acceleration flips in one frame at its middle) */
    const xz = (tt) => { const kk = io(seg(tt, KS0, KS1)), kk2 = io(seg(tt, 5.4, 8)); const s = STORM.c * tt + 31 * kk + 10 * kk2;   /* along the wind: the crest is 32 m ahead at t = 0 */
      return [STORM.x + WIND_TO.x * s + 2 * Math.sin(0.6 * tt), STORM.z + WIND_TO.z * s]; };
    const [px, pz] = xz(t); const pos = V(px, 0, pz);
    pos.y = swellLP(px, pz, t) + lerp(1.3, 2.2, k) + 7.5 * k2;   /* v25c: the swell under the lens low-passed over +-12 m (riding the raw crest: 96 cm per frame^2 at its peak; now 35, the climb itself is the shot) */
    const crest = V(STORM.x + WIND_TO.x * (STORM.c * t + 32), 0, STORM.z + WIND_TO.z * (STORM.c * t + 32)); crest.y = swellHeight(crest.x, crest.z, t) + 2.5;
    const fleet = fleetAt(0, t).pos.clone().add(V(-25, 14, -60)); const look = crest.lerp(fleet, ss(LB0, LB1, k * 0.6 + k2 * 0.6));
    return jolt(clearW(out(pos, look, lerp(21, 28, k2), { roll: 0.05 * Math.sin(0.9 * t) - 0.04 + 0.06 * Math.sin(1.7 * t) * (1 - k) }), t), t, SH * quake(t) * 0.6, 0, 1); } });

  // 2 bow (b8-14): a buoy lens ahead and to starboard of the lead ship; her bow digs into the seas on b8 and b10 and comes on; on b12 the
  // cutwater passes 2.6 m from the lens and the bow wave throws it aside (it falls astern along her flank)
  shot('bow', SEA, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const s = fleetAt(0, t); const sc = s.scale; const Y = yawX(s); const b = beatOf(t);
    const b12 = 0.12 * Math.log1p(Math.exp((b - 12) / 0.12));   /* v25c: the bow wave's throw starts over ~4 frames (softplus), not in one: it snapped 9 % of the frame */
    const ahead = 1.4 + 20 * (1 - ss(8, 12, b)) - 2.8 * b12;           /* metres ahead of her waterline stem (her frame; the stem rakes 1.4 m forward at the lens height) */
    const lat = 3.1 + 6.6 * (1 - ss(8, 11.6, b)) + 7.2 * oc(clamp(b12 / 1.3));   /* clear of her spritsail's clew on the way in */
    const pos = Y(V(lat, 0, G.stemZ * sc - ahead)).add(drift(t, 0.3, 2)); pos.y = swellHeight(pos.x, pos.z, t) + 1.9;
    const look = shipX(s)(V(0.3 + 6.5 * ss(10.8, 12.6, b), lerp(6.5, 4.2, ss(8, 11.6, b)), G.stemZ * sc + lerp(2, 12, ss(10.5, 12.6, b)) + 16 * ss(12.6, 14, b)));
    return jolt(clearW(out(pos, look, 24, { roll: 0.05 * Math.sin(0.8 * t + 1) - 0.05 * oc(clamp(b12 / 1.3)) }), t), t, SH * quake(t) * 1.2, K(t), 2); } });

  // 3 rigging (b14-16): at the mainmast's foot looking up it: the mast stays upright in frame while the view turns slowly round it
  shot('rigging', DECK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const s = fleetAt(0, t); const X = shipX(s); const sc = s.scale;
    const a = lerp(-0.5, 0.15, io(u)); const pos = X(V(2.6 * Math.cos(a), G.waist + 1.5, G.mastZ.main + 2.6 * Math.sin(a)).multiplyScalar(sc));
    const foot = X(V(0, G.waist + 9, G.mastZ.main).multiplyScalar(sc)), top = X(V(0, G.truck.main, G.mastZ.main - 0.9).multiplyScalar(sc));
    const look = X(V(-0.8, 34, G.mastZ.main - 2.2).multiplyScalar(sc));
    const roll = -rollUpright(pos, look, foot, top) + lerp(-0.05, 0.05, u);
    return jolt(out(pos, look, 16, { roll }), t, SH * quake(t) * 0.5, K(t), 3); } });

  // 4 glide (b16-24): behind and beside the albatross as it threads the gap between the lead ship (right) and F1 (left); the lens slides
  // from its left quarter to its right, the bird ~9 m away (about 40 % of the frame), banking with it a little
  shot('glide', SEA, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const bd = birdAt(t); const fwd = bd.vel.clone().setY(0).normalize();
    const side = V(-fwd.z, 0, fwd.x).normalize(); const a = lerp(-0.22, 0.26, io(u));
    const off = fwd.clone().multiplyScalar(-Math.cos(a) * 7.2).addScaledVector(side, Math.sin(a) * 7.2).add(V(0, lerp(1.6, 0.9, u), 0));
    const pos = bd.pos.clone().add(off); const look = bd.pos.clone().addScaledVector(fwd, 12).add(V(0, 0.5, 0));
    return jolt(clearW(out(pos, look, lerp(27, 30, u), { roll: bd.bank * 0.3 }), t), t, SH * quake(t) * 0.3, K(t) * 0.5, 4); } });

  // 5 flank (b24-32): low at the waterline along F2's lee side as she heels toward the lens, racing from her quarter to her bow
  shot('flank', SEA, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const s = fleetAt(2, t); const Y = yawX(s); const k = io(seg(t, 24, 32)); const sc = s.scale;
    /* v25c (Fable r4): the lens rode 1.8 m over the raw swell (a crest 2-4 m away smeared 80-170 px: a dark dome at the bottom), and the
       look climbed to 7.5 m beside her, so the last 1.7 s lost the water: now 3.1 m over a low-passed swell, the look stays ahead and low */
    const pos = Y(V(11.5 * sc, 0, lerp(24, -11, k) * sc)); pos.y = swellLP(pos.x, pos.z, t) + 3.1;   /* r5 n3: ends beside her bow (was 6 m past the stem): her stem and waterline in frame to the cut */ const look = Y(V(1.5, lerp(5.0, 2.6, k), lerp(-6, -27, k) * sc - 16 * k));
    return jolt(clearW(out(pos, look, 20, { roll: s.roll * 0.35 }), t), t, SH * quake(t), K(t), 5); } });

  // 6 armada (b32-44): the hit: 60 m up, flying fast over the fleet's centre line, mastheads passing under the lens; the albatross
  // climbing below is overtaken; a slow tilt down to the ships ahead; lightning off to the right on b32
  shot('armada', HIGH, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const k = io(u);
    const pos = V(lerp(-46, -4, k), lerp(60, 67, k), lerp(-205, -400, k)).add(drift(t, 1.2, 6));   /* v1d: 32 m/s, not 44: fewer ships overtaken */
    const look = V(lerp(-10, 12, k) + 30 * (1 - k), lerp(18, 0, k), pos.z - lerp(190, 140, k));
    return jolt(out(pos, look, lerp(28, 26, k), { roll: lerp(0.04, -0.02, k) }), t, SH * quake(t) * 0.5, K(t) * 0.5, 6); } });

  // 7 stern (b44-48): behind the lead ship's stern gallery: carved windows lit warm, three lanterns swinging; a slow push in
  shot('stern', HL, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const s = fleetAt(0, t); const sc = s.scale; const Y = yawX(s);
    const pos = Y(V(lerp(-9, -6, u), lerp(9.5, 10.8, u), (G.sternZ + lerp(25, 17, io(u))) * sc)); const look = Y(V(0, 5.5 + 0.6 * s.pos.y, G.sternZ * sc));   /* v25c (Fable r4 M4): 3 m lower, so the churned wake and the quarter wash under her counter are in frame */
    return jolt(clearW(out(pos, look, 38, { roll: s.roll * 0.3 }), t), t, SH * quake(t) * 0.6, K(t), 7); } });

  // 8 deck (b48-52): eye height at the windward (port) rail of the waist, looking forward under the courses to the forecastle and the
  // bowsprit; the lens is gimballed (level), so when she buries her bow on b50 the forecastle drops away and the sea comes over it
  // (v1b: the quarterdeck eye height sat at the main course's foot: the sail filled the frame)
  shot('deck', DECK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const s = fleetAt(0, t); const X = shipX(s); const sc = s.scale;
    const pos = X(V(-3.6, G.waist + 1.2, lerp(1.5, 0.0, io(u))).multiplyScalar(sc));   /* v1f (Fable r1): 1.7 m inboard of the rail: the bulwark 11-15 % of the frame, not a blurred plane over 45 % */
    const yaw = s.heading + lerp(-0.04, 0.06, io(u)); const pitch = -0.02;
    const dir = V(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)); const look = pos.clone().addScaledVector(dir, 30);
    return jolt(out(pos, look, 19, { roll: -s.roll * 0.25 }), t, SH * (quake(t) + 0.1), K(t), 8); } });   /* v25c (Fable r4 3.4): a base shake of 0.1, not 0.3 */

  // 9 descent (b52-64): from 420 m over all 22 ships, a corkscrew down (200 degrees round) onto the water astern of F11 as the music
  // climbs to b60 and stops; the lens arrives looking down over her wake as the silence falls (b63)
  shot('descent', HIGH, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const k = io(seg(t, 52, 63.6));   /* v25c: sine easing (ioc's acceleration flipped 23 cm per frame^2 at its middle) */
    const P = fleetAt(RISE_SHIP, t); const Y = yawX(P); const C = Y(V(8, 0, 46));
    const th = lerp(-3.4, -0.05, k), R = lerp(330, 85, k), H = lerp(420, 125, k);   /* v1c: the corkscrew ends astern of F11, her bow up-frame as in deep; v1d (Fable r0c): ends high enough that the cut to deep is a decisive punch-in (x2.0) */
    const pos = C.clone().add(V(Math.sin(th) * R, H, Math.cos(th) * R));
    const fleetC = V(-20, 0, -400 - 5.6 * (t - BT(52))); const look = fleetC.lerp(C, ss(0.1, 0.85, k));
    return jolt(out(pos, look, lerp(20, 24, k), { roll: lerp(0.08, 0.0, k) }), t, SH * quake(t) * 0.4, K(t) * 0.4, 9); } });

  // 10 deep (b64-70): the deep hit: straight down from 78 m over F11's wake, her stern in the top third; lightning; a hull-shaped shadow
  // longer than she is slides in from the bottom of the frame and under her
  shot('deep', SEA, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const P = fleetAt(RISE_SHIP, t); const Y = yawX(P); const k = io(u);
    const pos = Y(V(9.5 - 1 * k, 0, 27.7 + 2 * k)); pos.y = lerp(86, 82, k); const look = Y(V(9.5 - 1 * k, 0, 27.7 + 2 * k - 1.6)); look.y = 0;   /* v1c: her stern at y ~0.15: 30 m of her in frame */
    return joltDown(out(pos, look, 24, { roll: 0.02 * Math.sin(0.5 * t) }), t, SH * quake(t) * 0.5, 10); } });

  // 11 dread (b70-76): 15 m up behind the shadow, pitched 43 degrees down, tracking it; over b72-75 the lens tilts up to F11, the ship
  // it is heading for (her hull whole, upper left) as the main truck slices up through the water ahead (b74, lower centre)
  shot('dread', SEA, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const a = ashAt(t); const P = fleetAt(RISE_SHIP, t); const k = io(seg(t, 72, 75));
    const pos = V(a.pos.x + 8, 0, a.pos.z + 24); pos.y = swellHeight(pos.x, pos.z, t) * 0.5 + lerp(24, 15, k);   /* v1f (Fable r1): higher over the shadow until the tilt, so her bow is in frame */
    const down = V(a.pos.x + 3, 0, a.pos.z + (-12));   /* v1f (Fable r1): down onto the shadow's front half, her bow at y ~0.5 */
    const tip = ashPoint(t, ASH_TIPS[1]); tip.y = 2; const up = P.pos.clone().add(V(0, 12, 0)).lerp(tip, 0.7);   /* F11 upper left, the main tip lower centre (search) */
    const look = down.lerp(up, k);
    return jolt(clearW(out(pos, look, lerp(24, 21, k), { roll: 0.03 * Math.sin(0.7 * t) }), t), t, SH * (quake(t) * 0.5 + 0.08), 0, 11); } });

  // 12 breach (b76-80): a low lens off her starboard bow, forward of the foremast, 25 m from the fore truck (v1c, Fable r0b): the fore
  // truck punches up on b76 and the fore topsail yard bursts out on b78 right of centre (v1d), the sea boiling white; it widens to
  // 18.5 mm and tilts up as the lettered sail rises (ASHEN <= 30 % of the width: the title keeps its payoff)
  shot('breach', SEA, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const a = ashAt(t); const Y = yawX(a); const k = io(u); const b = beatOf(t);
    const pos = Y(V(12 + 1.5 * k, 0, -40 - 2 * k)); pos.y = swellHeight(pos.x, pos.z, t) * 0.6 + 2.5 + 0.8 * k;
    const look = Y(V(6.5 + 7.75 * ss(79.1, 80, b), 0, -6)); look.y = 2 + 3 * ss(76, 78, b) + 11 * ss(78, 80, b);   /* v1f: the pan follows her up and keeps her bow stump out of the right edge (Fable r1) */   /* v1d: F11 kept wholly out of the right edge (Fable r0c) */
    return jolt(clearW(out(pos, look, lerp(24, 17, ss(77, 78.8, b)), { roll: 0.02 * Math.sin(1.3 * t) }), t), t, SH * (quake(t) + 0.14), 0, 12); } });   /* v1d: widens as the lettered sail rises (ASHEN <= 30 %: the title keeps its payoff) */

  // 13 rise1 (b80-84): the full orchestra: off her port bow 74 m out and 2.5 m up, 19 mm, tilted up: the bow bursts out on b80 and climbs
  // to 27 degrees bow-up, the forefoot clear, water pouring off; the surge shoves the lens back and it booms up 10 m
  shot('rise1', SEA, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const a = ashAt(t); const Y = yawX(a); const k = oc(seg(t, 80, 84));
    const pos = Y(V(lerp(-20, -24, k), 0, lerp(-58, -66, k))); pos.y = swellHeight(pos.x, pos.z, t) * 0.5 + lerp(2.5, 12.5, k);
    const look = ashPoint(t, V(0, 0, -14)).setY(lerp(16, 30, k));
    return jolt(clearW(out(pos, look, 18), t), t, SH * quake(t) * lerp(1, 0.18, ss(80.2, 80.5, beatOf(t))), 0, 13); } });   /* v1f (Fable r1): the hit lands on b80, then the lens steadies (<= 0.004 rad after b80.5) so she reads sharp */

  // 14 rise2 (b84-88): three-quarter from beyond F11, 35 mm: F11 thrown over in the right foreground, the risen ship hangs bow-up on the
  // left and slams down on b86, the white wall racing out (tools search: her bow clear of F11's rig b84-88)
  shot('rise2', SEA, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const a = ashAt(t); const Ya = yawX(a); const k = io(u);
    const pos = Ya(V(-72 + 4 * k, 0, -82 - 3 * k)); pos.y = swellHeight(pos.x, pos.z, t) * 0.5 + 8 + 1.5 * k;
    const look = ashPoint(t, V(-16, 0, -6)).setY(lerp(22, 20, k));   /* v1d (Fable r0c): ASHEN's top <= 0.85 through the slam */
    return jolt(clearW(out(pos, look, 35), t), t, SH * quake(t) * 0.4, 0, 14); } });   /* v25b (Fable r2): half the shake on the 35 mm lens: the slam reads through her own motion, not a blurred lens */

  // 15 flee (b88-94): 380 m ahead looking back down an 85 mm lens: the risen ship bow-on, looming, ASHEN reading on her fore topsail;
  // F11 heels away to the right and swings out of frame; a slow push
  shot('flee', HL, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const a = ashAt(t); const k = io(u);
    const pos = V(a.pos.x + lerp(14, 10, k), 0, a.pos.z - lerp(392, 362, k)).add(drift(t, 1.0, 14)); pos.y = swellHeight(pos.x, pos.z, t) * 0.3 + 18;
    const look = V(a.pos.x - lerp(16, 10, k), lerp(30, 29, k), a.pos.z);
    return jolt(clearW(out(pos, look, lerp(85, 92, k), { roll: 0.01 * Math.sin(0.6 * t) }), t), t, SH * quake(t) * 0.25, K(t, 80, 112) * 0.3, 15); } });

  // 16 orbit (b94-108): 270 degrees round her: from her port quarter low (4 m), round the stern and up her starboard side to the bow, rising
  // to 35 m at 90-92 m, 24 -> 22 mm, landing on her whole bow and rig, trucks to stem head (the letters stay small: the title frame is
  // the next shot's)
  shot('orbit', HL, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const a = ashAt(t); const k = io(seg(t, 94, 108)); const Y = yawX(a);
    const th = lerp(-1.83, -6.545, k); const R = lerp(90, 92, k); const h = lerp(4, 35, ss(0.15, 1, k));
    const pos = Y(V(Math.sin(th) * R, 0, -Math.cos(th) * R)); pos.y = h + swellHeight(pos.x, pos.z, t) * 0.3 * (1 - k);
    const look = ashPoint(t, V(0, lerp(26, 30, ss(0.3, 1, k)), lerp(0, -8, ss(0.5, 1, k))));   /* v1d (Fable r0c): the whole ship, trucks to stem head inside 0.9, the letters small until the sails shot */
    return jolt(clearW(out(pos, look, lerp(24, 22, k)), t, 3), t, SH * quake(t) * 0.5, K(t, 80, 112) * 0.4, 16); } });

  // 17 sails (b108-117): tight on the A of ASHEN with the storm sky through the cut, the pull-back lands on the final chord (b112) with
  // both words whole (ASHEN ~half the frame width), the lightning behind them; held with a slow drift to the end; the albatross crosses
  shot('sails', HL, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const a = ashAt(t); const X = shipX(a); const k = ioc(seg(t, 108, 112)), h = io(seg(t, 112, 117));
    const A = LETTERS.ashen, S = LETTERS.span; const mid = V(-0.0, (S[0] + S[1]) / 2, A.c.z);
    /* the distance that makes ASHEN 65 % of the frame width at 34 mm, or more if both words would not sit inside |y| <= 0.85 */
    const d = Math.max(A.w / (0.65 * 1.0588), ((S[1] - S[0]) / 2 + 0.3) / (0.85 * 0.2978));
    const letterA = A.c.clone().add(V(A.w * 0.4, 0, 0));                       /* the A: the word's left end seen from ahead (+x) */
    /* v1d (Fable r0c): the hold sits on her centreline (x 0), so the foremast, the stays and the bowsprit all fall on one vertical line,
       which galleon.js keeps in the gaps between letters: no rigging inside any glyph. The hold drifts in y and z only (a slow push-in) */
    /* v1e (galleon pass 4): the lens 5.3 m below the words' middle, about 1 m under line 2's ink, so both lines show storm sky
       through their holes (contrast), still on her centreline; it aims at the words' block (ASHEN's centre, x 1.68), not at x 0 */
    const aim = V(A.c.x, (S[0] + S[1]) / 2, A.c.z);
    const p0 = letterA.clone().add(V(0.4, -0.6, -6.0)), p1 = mid.clone().add(V(0, -5.3, -d));
    const lp = p0.clone().lerp(p1, k).add(V(0, 0, 0.6 * h));
    const lk = letterA.clone().add(V(0, 0.8, 3)).lerp(aim.clone().add(V(0, 0, 1)), k).add(V(0, 0.15 * h, 0));
    return jolt(clearW(out(X(lp), X(lk), lerp(30, 34, k)), t, 3), t, SH * quake(t) * 0.35, 0, 17); } });
}
