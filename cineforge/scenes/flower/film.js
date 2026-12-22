// FLOWER SEASON — a CineForge film (v17). A little girl skips through a park with a poppy: birds land in the trees, a
// squirrel runs the picket fence, a young tree falls across the path and she jumps it, she climbs and rides the slide,
// spins on the merry-go-round, a gust lifts her off the seesaw, clouds pull across, and when she sits on the picnic
// blanket they part and the sun shines down on her. Watercolour look (engine/watercolor.js), every pixel computed.
//
// One clock: story beats live in choreo.js (T); every shot starts at a film time in CUT (seconds, snapped to the score's
// beats), set motions (tree, slide, merry-go-round, seesaw, clouds, wind) are functions of the same story time.
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { installPaintShading, addWatercolor } from '../../engine/watercolor.js';
import { daySky } from '../../engine/daysky.js';
import { buildPark, groundH, pathZ, SUN_DIR } from './park.js';
import { buildGirl, poseGirl, DIM } from './girl.js';
import { girlPose, T, TELEPORTS, merryAngle, merrySpeed, seesawTilt, gustAmt, fallT, SLIDE_RUN, onPath } from './choreo.js';
import { buildSlide, buildMerry, buildSeesaw, buildPicnic, buildFallTree, fallAngle, buildPebble, Puffs, Petals, SLIDE, MGR, SEESAW, PICNIC, FALL } from './props.js';
import { Bird, Squirrel } from './critters.js';
import { canvasTex } from '../../engine/textures.js';
import { timeWarp } from '../../engine/timewarp.js';
import { lerp, smoothstep, snoise1, TAU } from '../../engine/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const ss = smoothstep;
export const FPS = 30;
// ---------------------------------------------------------------- the cut (film seconds; snapped to the score once it exists)
export const SHOT_ORDER = ['sky', 'birds', 'skipWide', 'feet', 'squirrel', 'walkLook', 'tree', 'thud', 'jump', 'stumble', 'ladder', 'ladderTop', 'slideTop', 'slideDown', 'merryOn', 'merrySpin', 'seesawSit', 'gust', 'climbOff', 'clouds', 'sitDown', 'sunbreak', 'sunbeam', 'finale'];
// v18: one story clock with speed ramps (engine/timewarp.js): the leap, the slide and the gust run in slow motion; every
// other moment runs at real speed. Shots start at STORY times; CUT (film seconds) follows from the warp.
export const WARP = timeWarp([
  { s0: T.jump0 - 0.12, s1: T.jump1 + 0.05, rate: 0.3, ease: 0.3 },     // the leap and the clip: three times slower
  { s0: T.slide0 + 0.35, s1: T.slide0 + 2.1139, rate: 0.33, ease: 0.3 }, // the slide, while the camera circles her (v18b: long enough for a full 360; adds exactly one bar, 1.348 s)
  { s0: T.float0 + 0.1, s1: T.float1, rate: 0.75, ease: 0.4 },           // the gust: she hangs in the air
]);
export const STORY_CUT = { sky: 0, birds: 4.28, skipWide: 6.95, feet: 10.38, squirrel: 12.61, walkLook: 15.28, tree: 17.28, thud: 18.9, jump: 20.35, stumble: T.jump1, ladder: T.ladder0, ladderTop: 25.66, slideTop: T.top - 0.15, slideDown: T.slide0,
  merryOn: T.merry0, merrySpin: T.hopOn + 1.4, seesawSit: T.see0, gust: T.gust0 - 0.3, climbOff: T.land2 + 0.2, clouds: T.walk3, sitDown: T.sitB0, sunbreak: T.beam0 + 0.1, sunbeam: T.beam0 + 1.4, finale: T.beam0 + 4.6 };
// cuts that are not teleports land on the score's beats (film seconds; tools/score_flower.py prints the grid)
const BAR = 1.348; /* v18b: everything after the slide moved one bar later */
const ON_BEAT = { ladderTop: 28.293, slideTop: 30.315, slideDown: 31.665, merrySpin: 38.795 + BAR, climbOff: 46.11 + BAR, sitDown: 49.43 + BAR, sunbreak: 52.75 + BAR, sunbeam: 54.09 + BAR, finale: 56.77 + BAR };
export const CUT = Object.fromEntries(Object.entries(STORY_CUT).map(([k, v]) => [k, ON_BEAT[k] ?? Math.round(WARP.film(v) * 1000) / 1000]));
export const FILM_END = Math.round(WARP.film(T.end) * 100) / 100;
export const DUR = {}; SHOT_ORDER.forEach((n, i) => { DUR[n] = (i < SHOT_ORDER.length - 1 ? CUT[SHOT_ORDER[i + 1]] : FILM_END) - CUT[n]; });

// ---------------------------------------------------------------- weather on the story clock
const darkAmt = (t) => ss(T.off0, T.sitB0 + 0.6, t) * (1 - ss(T.beam0 + 2.5, T.beam0 + 4.3, t)); /* v19e: open by the finale's crane (it was grey again) */ /* v19b: overcast until the pool has reached her */ // the pool of light arrives first, the whole sky opens after            // clouds pull across ... part
const partAmt = (t) => ss(T.beam0 - 0.2, T.beam0 + 2.2, t);
// the sunbeam's pool: it comes in over the meadow from the south-west and settles on the blanket at beam0 + 2.4
const beamTarget = (t) => { const sw = ss(T.beam0 + 1.75, T.beam0 + 2.5, t); /* v19b (B8): it crosses the meadow during the sunbeam shot and reaches her at beam0 + 2.4 */ const x = PICNIC.x - 0.2 - 3.4 * (1 - sw), z = PICNIC.z + 1.6 * (1 - sw); return new THREE.Vector3(x, groundH(x, z), z); };
const windAt = (t) => 0.32 + 0.08 * snoise1(t * 0.4, 3) + 0.35 * darkAmt(t);
const windVec = (t) => { const w = V(0.92, 0, 0.38).multiplyScalar(0.9 + 2.2 * windAt(t) + 3.2 * gustAmt(t));
  // v19b (B7): on the spinning merry-go-round the air she feels pushes her hair OUTWARD (centrifugal lean of the mass)
  const sp = merrySpeed(t); if (sp > 0.01 && t > T.hopOn && t < T.see0) { const P = girlPose(t); const o = V(P.pos[0] - MGR.x, 0, P.pos[2] - MGR.z).normalize(); w.addScaledVector(o, 1.6 * sp); } return w; };

export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  installPaintShading(Object.assign({ lo: -0.22, hi: 0.44, core: 0.12 }, globalThis.__knobs?.paint)); /* v19: a wider, softer terminator: round forms model smoothly instead of two flat values */
  const stage = new Stage({ width, height, toneMapping: THREE.NeutralToneMapping, exposure: 1.0 });
  stage.camera.near = 0.02; stage.camera.far = 6000; stage.prevCam.near = 0.02; stage.prevCam.far = 6000;
  addWatercolor(stage, { radius: 4.5, sharp: 6, wobble: 1.15 }); stage.setWatercolor({ nearRadius: 1.6, nearZ: [2.2, 6.5], farRadius: 13, farZ: [8, 140], edge: 0.6, turb: 0.44, gran: 0.8, line: 0.18, lift: 0.28, post: 0.38, levels: 6, border: 30 }); /* v19: smoother washes (less posterised steps, a calmer wobble, softer pooled edges) so forms read fluid, not cut out */
  const film = new Film(stage, { fps: FPS });
  film.meta = { name: 'flowerseason', version: 'v1', title: 'FLOWER SEASON', samples: 6, mbps: 16, fixShots: ['jump', 'gust'], test: [20.0, 23.4] };
  film.mbPerSample = true; film.debug = { girl: () => G, pebble: () => pebble, Raycaster: THREE.Raycaster }; /* v19d: tools/lenscheck.mjs reads the skirt and hips */
  const world = new THREE.Group();
  const park = buildPark(); world.add(park.group);
  const sky = daySky({ sunDir: SUN_DIR.toArray(), zenith: [0.24, 0.48, 0.9], horizon: [0.84, 0.9, 0.96], cover: 0.34 }); world.add(sky);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02; sun.shadow.intensity = 0.5;
  world.add(sun, sun.target); const hemi = new THREE.HemisphereLight(globalThis.__knobs?.hemiSky ?? 0xc8ccff, globalThis.__knobs?.hemiGround ?? 0xd8d0b0, globalThis.__knobs?.hemiI ?? 2.05); /* cool violet-blue fill: shadows paint as cool washes */ world.add(hemi);
  const beam = new THREE.SpotLight(0xfff0c8, 0, 40, 0.095, 0.75, 0); /* v19b: a 1.7 m pool (2.9 m covered her and the whole frame before it 'arrived') */ beam.castShadow = false; world.add(beam, beam.target); // the finale's sunbeam pool (no shadow: texture-unit budget)
  // ---- props and animals
  const slide = buildSlide(), merry = buildMerry(), seesaw = buildSeesaw(), picnic = buildPicnic(); world.add(slide, merry, seesaw, picnic);
  const ftree = buildFallTree(); world.add(ftree.root);
  const pebble = buildPebble(); world.add(pebble);
  const puffs = new Puffs(900); world.add(puffs.mesh); const petals = new Petals(260); world.add(petals.mesh); const motes = new Petals(120); world.add(motes.mesh);
  const G = buildGirl(); world.add(G.root);
  const trees = park.trees; const perch = (i, k) => trees[i].userData.perchWorld[k].clone();
  const birds = [
    new Bird('robin', [{ t: 0, p: V(-60, 22, -30) }, { t: 4.5, p: perch(1, 0).add(V(-0.9, 1.0, -2.6)) }, { t: 4.98, p: perch(1, 0), yaw: -1.9 }, { t: 30, p: perch(1, 0), yaw: -1.9 }], { seed: 1, scale: 1.9 }), /* v19b (M5): it flies into frame over ~10 frames and lands 0.7 s into the shot */
    new Bird('tit', [{ t: 0.6, p: V(-55, 26, -18) }, { t: 5.15, p: perch(1, 1).add(V(-1.0, 1.2, -2.8)) }, { t: 5.65, p: perch(1, 1), yaw: -2.3 }, { t: 30, p: perch(1, 1), yaw: -2.3 }], { seed: 2, scale: 1.9 }), /* v18b: the two that land in the birds shot read at 3 m */
    new Bird('sparrow', [{ t: 0, p: V(-48, 18, -40) }, { t: 3.6, p: perch(2, 1), yaw: 0.4 }, { t: 8.6, p: perch(2, 1), yaw: 0.4 }, { t: 12, p: V(20, 25, -40) }], { seed: 3 }),
    new Bird('robin', [{ t: 0, p: perch(2, 0), yaw: 1 }, { t: 6.8, p: perch(2, 0), yaw: 1 }, { t: 10.5, p: V(30, 20, 30) }], { seed: 4 }),
    new Bird('tit', [{ t: 0, p: V(-20, 30, 20) }, { t: 4.4, p: V(-30, 14, -30) }], { seed: 5 }),
    new Bird('robin', [{ t: 0.4, p: V(-12, 4.5, -9) }, { t: 3.4, p: V(-29, 7.5, -3) }], { seed: 8 }), new Bird('sparrow', [{ t: 0.9, p: V(-11, 3.8, -10.5) }, { t: 3.9, p: V(-30, 6.5, -5) }], { seed: 9 }), new Bird('tit', [{ t: 1.5, p: V(-13, 5.5, -8) }, { t: 4.3, p: V(-31, 9, -2) }], { seed: 10 }),
    new Bird('sparrow', [{ t: T.beam0 - 1.2, p: V(70, 30, 40) }, { t: T.beam0 + 5.3, p: perch(8, 0), yaw: -1 }, { t: 80, p: perch(8, 0), yaw: -1 }], { seed: 6 }),
    new Bird('robin', [{ t: T.beam0 - 0.2, p: V(60, 34, -20) }, { t: T.beam0 + 6.0, p: perch(8, 1), yaw: 2 }, { t: 80, p: perch(8, 1), yaw: 2 }], { seed: 7 }),
  ]; birds.forEach((b) => world.add(b.obj));
  const rail = (x) => park.fence.railTop(x, 1);
  const squirrel = new Squirrel([{ t: 0, x: -11.7, act: 'stop', dir: -1 }, { t: 12.65, x: -11.7, act: 'run' }, { t: 13.4, x: -13.5, act: 'sit', look: 0.9, dir: -1 }, { t: 14.95, x: -13.5, act: 'run' }, /* v18b: darts back sooner */
    { t: 17.4, x: -8.2, act: 'stop', dir: 1 }, { t: 60, x: -8.2, act: 'stop', dir: 1 }], rail); world.add(squirrel.obj);
  film.addSet('park', world);
  const fog = new THREE.Fog(0xd4e2ee, 70, 2700);

  // ---- events found once at build: footfalls (dust + step sounds) by walking the choreography at 120 Hz
  // a foot lands when it comes down below 12 mm after having been lifted above 30 mm (hysteresis: arm high, fire low;
  // v1 armed on h >= 30 mm in the PREVIOUS sample, so a foot that sinks gradually at 120 Hz never fired: 5 steps in 40 s, FAILURE_MODES 139)
  const steps = []; { const armed = { L: 0, R: 0 }; const m = new THREE.Matrix4();
    for (let t = 0.0; t < T.end; t += 1 / 120) { const P = girlPose(t); m.makeRotationY(P.yaw).setPosition(...P.pos);
      for (const sd of ['L', 'R']) { const f = V(...P.feet[sd].p).applyMatrix4(m); const gy = groundH(f.x, f.z); const h = f.y - DIM.ankle - gy;
        if (h < 0.012 && armed[sd]) { armed[sd] = 0; if (P.pos[1] - gy < 0.05) steps.push({ t, p: [f.x, gy + 0.01, f.z + 0.02], side: sd }); }
        if (h > 0.03) armed[sd] = 1; } } }
  // v19b (M7): the stone lies exactly where the kicking toe passes at the kick (measured from the pose: toe = ankle + 0.1 m forward,
  // 0.065 m down); contact gap checked in tools/scratch/kick.mjs
  const TK = T.kick - 0.012; /* the strike: the toe still sweeping forward */ const kickToe = (() => { const P = girlPose(TK); const f = P.feet.R.p; const c = Math.cos(P.yaw), s = Math.sin(P.yaw); const lz = f[2] + 0.068;
    return [P.pos[0] + c * f[0] + s * lz, P.pos[2] - s * f[0] + c * lz]; })();
  const kickX = kickToe[0] + 0.004; const pebbleAt = (t) => { const s = t - TK; const x0 = kickX, z0 = kickToe[1]; if (s < 0) return [x0, groundH(x0, z0) + 0.022, z0, 0];
    const d = 1.3 * (1 - Math.exp(-s * 3.2)); /* v19e: leaves the toe at ~4 m/s (at 2 m/s it read as a nudge) */ const x = x0 + d; /* v19b: a shorter roll, it stays in frame */ const y = groundH(x, z0) + 0.022 + 0.06 * Math.abs(Math.sin(s * 9)) * Math.exp(-s * 4); return [x, y, z0 + 0.12 * d, d * 9]; };
  const bursts = [];
  for (const s of steps) if (s.p[0] < PICNIC.x - 4) bursts.push({ t0: s.t, p: s.p, n: 7, /* gravel only: no dust off grass or the blanket */ size: 0.1, spread: 0.13, rise: 0.07, life: 1.0, color: [0.93, 0.87, 0.74], alpha: 0.5, seed: Math.round(s.t * 100) });
  bursts.push({ t0: T.kick, p: [kickX, groundH(kickX, pathZ(kickX)) + 0.02, pathZ(kickX)], n: 14, size: 0.09, spread: 0.18, rise: 0.08, life: 1.3, alpha: 0.45, seed: 9 });
  const fallX = FALL.x; const impactT = T.fall + FALL.dur; for (let k = 0; k < 6; k++) { const z = FALL.z + 1.0 + k * 0.55; bursts.push({ t0: impactT + k * 0.02, p: [fallX, groundH(fallX, z) + 0.05, z], n: 12, size: 0.34, spread: 0.5, rise: 0.22, life: 2.0, alpha: 0.16, seed: 20 + k }); } /* soft, low-opacity dust, not white balls */
  bursts.push({ t0: T.jump1, p: (() => { const p = onPath(2.95); return [p[0], p[1] + 0.02, p[2]]; })(), n: 18, size: 0.1, spread: 0.2, rise: 0.08, life: 1.2, alpha: 0.4, seed: 31 });
  bursts.push({ t0: T.slide1, p: [SLIDE.x + SLIDE_RUN(1).x, groundH(SLIDE.x, SLIDE.z) + 0.03, SLIDE.z], n: 16, size: 0.1, spread: 0.2, rise: 0.1, life: 1.2, alpha: 0.4, seed: 33 });

  // ---- everything that moves, on the story clock
  const poseCache = new Map(); const poseAt = (t) => { const k = Math.round(t * 2400); let P = poseCache.get(k); if (!P) { P = girlPose(t); if (poseCache.size > 4000) poseCache.clear(); poseCache.set(k, P); } return P; };
  film.everyFrame(({ t, shot }) => {
    const wind = windAt(t), gust = gustAmt(t); park.update({ t, wind, gust: gust * 1.4 + darkAmt(t) * 0.3, near: shot.grassNear || [0.45, 1.0] });
    const dk = darkAmt(t), pt = partAmt(t);
    sky.userData.set({ drift: [t * 0.012 + dk * 0.6, t * 0.005], cover: 0.34 + 0.5 * dk - 0.1 * ss(T.beam0 + 3.0, T.beam0 + 4.6, t), /* broken and sunny after the break */ dark: 0.75 * dk * (1 - 0.7 * pt), part: pt * 0.9, glow: 1 - 0.6 * dk + 0.8 * pt });
    sun.intensity = lerp(2.3, 0.55, dk) * (1 - 0.12 * pt); hemi.intensity = lerp(2.05, 1.45, dk); hemi.color.setRGB(lerp(0.78, 0.68, dk), lerp(0.8, 0.74, dk), lerp(1.0, 0.9, dk));
    const P = poseAt(t); const seg = TELEPORTS.filter((x) => x <= t).length;
    const poseSide = (t2) => { for (const x of TELEPORTS) if ((x - t) * (x - t2) < 0) t2 = t2 > t ? x - 1e-3 : x + 1e-3; return poseAt(t2); }; /* v19d (Fable: whole-figure ghost on the last frame before a cut): hair and skirt lag and the head velocity never read a pose across a teleport */
    poseGirl(G, P, { t, poseAt: poseSide, seg, wind: windVec(t), groundY: groundH(P.pos[0], P.pos[2]) });
    ftree.pivot.rotation.set(fallAngle(fallT(t)), 0, 0); { const imp = ss(T.fall + FALL.dur - 0.06, T.fall + FALL.dur + 0.14, t); ftree.crown.scale.set(1 + 0.18 * imp, 1, 1 - 0.5 * imp); } // the crown crushes flat on impact (local z = world up once fallen)
    const pb = pebbleAt(t); pebble.position.set(pb[0], pb[1], pb[2]); pebble.rotation.set(pb[3], pb[3] * 0.3, 0);
    merry.userData.spin.rotation.y = -merryAngle(t); seesaw.userData.beam.rotation.z = -seesawTilt(t);
    birds.forEach((b) => b.update(t)); squirrel.update(t);
    puffs.update(t, bursts, [0.5 + gust * 2, 0.2]);
    petals.update({ t, origin: [SEESAW.x - 4.5, groundH(SEESAW.x - 4.5, SEESAW.z) + 0.2, SEESAW.z + 1.5], t0: T.gust0 - 0.2, dur: 2.2, wind: [2.6, 0.9], spread: 2.5, life: 4.5, cam: stage.camera.position });
    motes.update({ t, origin: [PICNIC.x - 1.2, groundH(PICNIC.x, PICNIC.z) + 0.6, PICNIC.z - 1.0], t0: T.beam0 + 0.6, dur: 6, wind: [0.35, 0.15], spread: 2.2, life: 7, cam: stage.camera.position });
    const bm = ss(T.beam0 + 0.1, T.beam0 + 0.8, t); const pc = beamTarget(t); beam.position.copy(pc).addScaledVector(SUN_DIR, 18); beam.target.position.copy(pc); beam.intensity = 2.6 * bm; /* a pool of full sun in an overcast meadow; it sweeps over the grass onto the blanket */ /* decay 0: intensity is irradiance-like, keep it under the sun's 2.3 (FAILURE_MODES 137) */
  });

  // ---------------------------------------------------------------- shots
  const LOOK = { sets: ['park'], fog, exposure: 1.0, bloom: [0.05, 0.3, 0.95], mist: 0.02, breathe: 0.6, shutter: 0.5, aoStrength: 0.45, minSamples: 4,
    grade: { grain: 0.0, vignette: 0.0, ca: 0.0, sat: 0.9, contrast: 0.96, lift: [0.02, 0.018, 0.012], soft: 0.3 } };
  const aimSun = (c, half = 8, dir = SUN_DIR) => { sun.position.copy(c).addScaledVector(dir, 60); sun.target.position.copy(c); const S = sun.shadow.camera; S.left = -half; S.right = half; S.top = half; S.bottom = -half; S.near = 1; S.far = 140; S.updateProjectionMatrix(); };
  const MERRY_FACE_T = 32.55; const gp = (t) => V(...poseAt(t).pos); const head = (t) => { const P = poseAt(t); return V(...P.pos).add(V(0, P.hips.y + 0.45, 0)); };
  const out = (pos, look, lens, focus) => ({ pos, look, lens, roll: 0, focus: focus ?? pos.distanceTo(look), aperture: 0 });
  // camera lab hook (tools: render.mjs --init "globalThis.__camOv = { birds: (u, lt, ctx, H) => ({...}) }"): try a framing without editing the film
  const camLab = (name, cam) => (u, lt, ctx) => { const f = globalThis.__camOv && globalThis.__camOv[name]; return f ? f(u, lt, ctx, { perch, head, gp, V, out, pathZ, groundH, ss, lerp, T, FALL, SLIDE, MGR, SEESAW, PICNIC }) : cam(u, lt, ctx); };
  const shot = (name, o) => film.shot(Object.assign({}, LOOK, { name, dur: DUR[name], clock: (lt) => { const st = WARP.story(CUT[name] + lt); const tp = TELEPORTS.find((x) => x > WARP.story(CUT[name]) + 1e-4); return tp !== undefined ? Math.min(st, tp - 2e-3) : st; } /* v19b: a shot never shows the pose past the next teleport (a one-frame ghost at the slide's last frame) */ }, o, o.cam ? { cam: camLab(name, o.cam) } : {}, { update: (ctx) => { aimSun(o.sunAt ? o.sunAt(ctx.t) : gp(ctx.t), o.shadowHalf ?? 7, o.sunDir || SUN_DIR); if (o.update) o.update(ctx); } }));
  // a slow-motion window inside a shot: film lt -> story time, same start and end, slower between fractions a and b (rate k)
  const slowClock = (name, story0, story1, a, b, k) => { const D = DUR[name]; const w = (u) => (u < a ? u : u < b ? a + (u - a) * k : a + (b - a) * k + (u - b)); const tot = w(1);
    return (lt) => story0 + (story1 - story0) * w(Math.min(1, Math.max(0, lt / D))) / tot; };
  const titleAt = (y, x = 0.5, col = 'rgba(170,70,52,0.92)', px = 150) => canvasTex(1920, 1080, (g, W, H) => { g.clearRect(0, 0, W, H); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `italic ${px}px Georgia, "DejaVu Serif", serif`; g.fillStyle = col; g.fillText('Flower Season', W * x, H * y); });
  const title = titleAt(0.42, 0.5, 'rgba(170,70,52,0.92)', 120), titleHigh = titleAt(0.2, 0.28, 'rgba(150,50,38,0.96)', 122); /* v18b: the end title sits left, clear of the right-hand tree, in the opening's red; the opening one is smaller */

  // 1 sky: open on the sky (sun glow, drifting clouds, birds crossing), tilt down past a canopy to the park and the path
  shot('sky', { fadeIn: 0.8, shadowHalf: 14, sunAt: () => V(-23, 0, -3), cam: (u) => { const k1 = ss(0.5, 0.8, u), k2 = ss(0.7, 0.98, u); const pos = V(-19.0, 1.25 + 0.35 * (1 - k2), pathZ(-19.0) + 0.3);
    /* v18: yaw first along the canopy (leaves, twigs, light through them), then tilt down to her stepping out of the forest; no trunk wipe */
    const d0 = V(0.12, 0.3, -1).normalize(), d1 = V(-23.6, 0.7, -2.4).sub(pos).normalize(); const y0 = Math.atan2(d0.x, d0.z); let y1 = Math.atan2(d1.x, d1.z); if (y1 < y0) y1 += TAU;
    const yaw = lerp(y0, y1, k1), pit = lerp(Math.asin(d0.y), Math.asin(d1.y), k2); const look = pos.clone().add(V(Math.sin(yaw) * Math.cos(pit), Math.sin(pit), Math.cos(yaw) * Math.cos(pit)).multiplyScalar(8));
    return out(pos, look, lerp(20, 28, k2), 7); }, /* up into the sun and the clouds, birds cross, tilt down: she skips in, backlit */
    overlay: (u, lt) => ({ tex: title, alpha: ss(0.6, 1.4, lt) * (1 - ss(2.0, 2.6, lt)) }) }); /* gone before the pan brings canopies behind it */
  // 2 birds: two birds flutter in and land on the twig; the girl skips past behind them, soft; focus racks to her
  shot('birds', { fstop: 4, shadowHalf: 8, sunAt: () => V(-16, 0, 0), cam: (u, lt, ctx) => { const m = perch(1, 0).lerp(perch(1, 1), 0.5);
    // v19b (Fable M5): outside the crown, level with the low limbs, the sky on the left: the robin flies in and lands 0.7 s in, the tit
    // follows, a slow push-in while they settle; she is introduced by the next shot (the old tilt-down left her a hair blob)
    const pos = m.clone().add(V(-2.6 + 0.5 * u, -0.35 - 0.05 * u, 0.4 - 0.2 * u)); const look = m.clone().add(V(0, 0.05, 0)); return out(pos, look, lerp(40, 46, u), pos.distanceTo(look)); } });
  // 3 skipWide: tracking beside her outside the fence, pickets streaking through the foreground
  shot('skipWide', { shadowHalf: 7, grassNear: [1.0, 1.9], /* v19d (Fable M5): the dolly runs over the verge */ cam: (u, lt, ctx) => { const g = gp(ctx.t); const tz = (pathZ(g.x + 0.1) - pathZ(g.x - 0.1)) / 0.2; const tn = V(1, 0, tz).normalize(), nn = V(-tn.z, 0, tn.x);
    // v19b (Fable B1): a true profile at hip height, tracking at her speed for two full skip cycles (the knee drive, the hop and the
    // arm swing read side-on), then it drifts round to the three-quarter front for her face
    const k = ss(0.55, 0.95, u); const side = g.clone().addScaledVector(nn, 1.3).addScaledVector(tn, 0.36).add(V(0, 0.5, 0)), /* v19d (tools/lenscheck.mjs): above the lifted hem, not level with it */ /* 15 degrees forward of pure profile: her face and the leg action, not the back of the hair */ q34 = V(g.x + 1.35 - 0.2 * u, g.y + 0.6, pathZ(g.x) + 1.2);
    const pos = side.lerp(q34, k); const look = g.clone().addScaledVector(tn, 0.06).add(V(0, 0.52, 0)).lerp(g.clone().add(V(0.15, 0.55, 0)), k); return out(pos, look, lerp(22, 24, k)); } }); /* v19b: headroom: her head and the bob clear the top edge */ /* inside the fence corridor */
  // 4 feet: on the gravel, backing away in front of her feet; the kick sends the pebble at the lens
  shot('feet', { fstop: 2.8, shadowHalf: 4, grassNear: [1.1, 2.0], /* v19d/e (Fable M5): the tilt swept the verge across the lens */ samples: 12, objMotion: true, shutter: 0.35, /* v19b (M9): the kick and the whip-tilt strobed at 6 samples */ cam: (u, lt, ctx) => { const g = gp(ctx.t); const pz = pathZ(g.x); const pos = V(g.x + 0.08, groundH(g.x, pz + 1.15) + 0.12, pz + 1.15);
    /* v18b: side profile at ankle height, 1.15 m off her line, 50 mm: shins, sandals, the stone; as it flies we tilt up to her face (no low angle under the dress) */
    const k = ss(T.kick + 0.3, T.kick + 1.15, ctx.t); const look = V(g.x + 0.12, g.y + 0.11, pz).lerp(head(ctx.t).add(V(0.22, -0.08, 0)), k); pos.x += 0.35 * k; pos.y += 0.4 * k; /* v19d (lenscheck): the lens rises with the tilt (it looked up under the hem) */ return out(pos, look, lerp(50, 34, k), pos.distanceTo(V(g.x, g.y + 0.3, pz))); } });
  // 5 squirrel: down the fence rail, the squirrel bounds at us, stops, sits up and watches her go by
  shot('squirrel', { fstop: 3.5, shadowHalf: 5, samples: 12, objMotion: true, /* the tail flick */ sunAt: () => rail(-13), cam: (u, lt, ctx) => { const r0 = rail(-10.0); const pos = r0.clone().add(V(0, 0.44, -0.82)); /* off the rail: pickets read as pickets */ const sq = squirrel.obj.position.clone(); const look = sq.clone().add(V(0, 0.1, 0)).lerp(head(ctx.t), 0.3 + 0.45 * ss(0.7, 1, u)); /* v18b: pans with her as she passes (she left the frame face-first) */
    return out(pos, look, 34, pos.distanceTo(sq) + 0.05); } }); /* on the rail: the squirrel bounds at the lens, sits up; she walks by beyond */
  // 6 walkLook: backing up ahead of her, three-quarter; she walks and watches the squirrel run back along the fence
  shot('walkLook', { fstop: 5.6, shadowHalf: 6, samples: 10, objMotion: true, cam: (u, lt, ctx) => { const g = gp(ctx.t); const pos = V(g.x + 1.55, g.y + 0.75, pathZ(g.x) + 1.15); return out(pos, g.clone().add(V(0.1, 0.55, 0.2)), 30); } }); /* v19b (M10): front-RIGHT, the squirrel's side: she turns to point at it, toward us, face and point in one frame (from her left we saw 1.6 s of the back of her hair) */
  // 7 tree: over her shoulder as she stops; ahead the young tree shivers and goes over
  shot('tree', { shadowHalf: 8, cam: (u, lt, ctx) => { const g = gp(ctx.t); const pos = g.clone().add(V(0.5, 1.5, 2.0)); /* ahead of her: the whole tree and its fall; her reaction is the next shot */ const look = V(FALL.x - 0.4, lerp(2.6, 0.6, ss(0.15, 1, u)), FALL.z + 0.6 + 1.2 * ss(0.2, 1, u)); /* v18b: the crown shivers in frame first (a bare pole read as a lamp post) */ return out(pos, look, 26, pos.distanceTo(V(FALL.x, 1, FALL.z + 1))); } });
  // 8 thud: low on the gravel, the trunk crashes down across the path, bounce, dust and leaves
  shot('thud', { shadowHalf: 6, sunAt: () => V(FALL.x, 0, 0), objMotion: true, samples: 12, cam: (u, lt, ctx) => { const p = onPath(FALL.x); const pos = V(p[0] + 0.85, p[1] + 0.55, p[2] + 0.3); const g = gp(ctx.t); return out(pos, V(g.x, g.y + 0.5, g.z), 34, pos.distanceTo(g)); } }); /* v19b (M6): from just past the log, looking back at HER (half the frame height): the trunk slams down between us, she jumps */ /* her eye height: the log at her knees, her startle behind it */
  // 9 jump: low side angle, the run-up and the leap over the trunk in slow motion, landing, off she skips
  // 9 jump (slow motion on the warp): low, from the stump side, tracking with her: the run-up, the crouch, the leap, the toe on the bark
  shot('jump', { shadowHalf: 6, sunAt: () => V(FALL.x, 0, 0), objMotion: true, fstop: 3.2, cam: (u, lt, ctx) => { const g = gp(ctx.t); const k = ss(0, 1, u);
    const L = onPath(2.95); const pos = V(L[0] + 1.97, L[1] + 0.75, L[2] - 1.38); /* v19b (B5): 25 cm higher, the run-up and crouch read over the trunk */ /* v18b: front three-quarter on the landing side, 35 degrees off her line, 2.4 m out, 0.5 m high, 40 mm, pushing in 0.3 m */
    const aim = g.clone().add(V(0, 0.62 - 0.2 * ss(0.7, 1, u), 0)); pos.addScaledVector(aim.clone().sub(pos).normalize(), 0.3 * k); return out(pos, aim, lerp(40, 30, ss(0.65, 1, u)), pos.distanceTo(aim)); } }); /* the landing keeps her feet in frame */ /* ahead of her on the far side of the trunk: she comes at us, her face in the effort */
  // 9b stumble: real speed again, the music comes back: low in front, she lands, pitches toward us, catches herself, laughs
  shot('stumble', { shadowHalf: 6, sunAt: () => V(FALL.x + 1.5, 0, 0), fstop: 3.5, cam: (u, lt, ctx) => { const g = gp(ctx.t); const p = onPath(4.7); const pos = V(p[0] + 0.4 * u, p[1] + 0.84, p[2] + 0.55); /* v19d (Fable B1): shoulder height, not hip height (the lens looked up under the hem) */
    return out(pos, g.clone().add(V(0, 0.5 + 0.16 * ss(0.5, 1, u), 0)), lerp(30, 32, u), pos.distanceTo(g)); } }); /* v19e: tilts up as she nears (the raised lens cropped her at the eyes) */
  shot('ladder', { shadowHalf: 6, sunAt: () => V(SLIDE.x, 0, SLIDE.z), cam: (u, lt, ctx) => { const g = gp(ctx.t); const hd = head(Math.max(ctx.t - 0.15, T.ladder0 + 0.002)); /* the lag never reaches back across the cut (it found her at the stumble spot) */ const ch = hd.clone().add(V(0, -0.25, 0)); const base = ch.clone().add(V(-0.3, 0.45, 1.95)); /* v19b (M2): further round and 0.45 m higher: the near rail runs below her face as she leans in */ /* v18b: three-quarter from her front side (30 degrees off side-on), 2 m, chest height, a beat behind: the rungs read as rungs and the near rail passes ~0.3 m clear of her face */
    return out(base, head(ctx.t).add(V(0, -0.18, 0)), 35, base.distanceTo(hd)); } });
  // 10b ladderTop: from the platform, down the ladder: her face comes up at the lens, her hands land on the top rungs in the foreground
  shot('ladderTop', { shadowHalf: 5, sunAt: () => V(SLIDE.x, 0, SLIDE.z), fstop: 4, cam: (u, lt, ctx) => { const g0 = groundH(SLIDE.x, SLIDE.z); const pos = V(SLIDE.x + 0.3 - 0.9 - 0.15 * u, g0 + SLIDE.h + 0.6, SLIDE.z + 0.12); const hd = head(ctx.t);
    return out(pos, hd.clone().add(V(0, -0.06, 0)), 28, pos.distanceTo(hd)); } }); /* v18b: from the top of the slide, down the ladder: she looks up at us, tucks the poppy behind her ear and climbs toward the lens, hands closing on the rungs (side-on, the rail cut her face and the hair hid her) */
  // 11 slideTop: behind her at the top: down the chute, the whole park and the mountains beyond
  shot('slideTop', { shadowHalf: 7, sunAt: () => V(SLIDE.x - 1, 0, SLIDE.z), cam: (u, lt, ctx) => { const g = gp(ctx.t); const pos = V(SLIDE.x - 1.5 + 0.15 * u, groundH(SLIDE.x, SLIDE.z) + SLIDE.h + 0.42, SLIDE.z + 1.75 - 0.15 * u); return out(pos, g.clone().add(V(0, 0.4, 0)), 34, pos.distanceTo(g)); } }); /* v19b pass 3: from the side at her level (from the chute's mouth the lens looked up under her skirt) */ /* at the slide's mouth, up the chute at her face as she sits and pushes off */
  // 12 slideDown: trucking beside her down the chute, she lands with her arms up
  shot('slideDown', { shadowHalf: 6, sunAt: () => V(SLIDE.x - 1.2, 0, SLIDE.z), objMotion: true, fstop: 3.2, cam: (u, lt, ctx) => { const g = gp(ctx.t); const c = g.clone().add(V(0, 0.42, 0));
    // v18: a full circle round her while the slide runs in slow motion: from in front (she rushes at us), round her side, behind, the other side, in front again
    // v18b: start IN FRONT of her at the top (open air over the chute; at her side the platform rail filled the lens), swing round the -z side,
    // pass BEHIND her only once she is low on the chute (th = pi at ~slide0+1.55, tower >1 m away), back round the +z side to the front
    const dt = ctx.t - T.slide0; const x0 = ss(0.2, 2.2, dt) ** 2; const th = TAU * (x0 - 0.15 * Math.sin(TAU * x0)); /* v19b (M1): the orbit runs faster round the back (the pure-rear arc was ~1 s of the back of her hair) */ /* behind her at ~slide0+1.5, low on the chute; the full turn ends in front of her as she lands */ const a = Math.PI + th; const bh = Math.max(0, -Math.cos(th)); const e = th / TAU; const r = 1.12 + 0.42 * bh + 1.0 * (1 - ss(0.0, 0.25, e)) + 0.55 * ss(0.8, 1.0, e); /* v18b: opens wide (the chute and the drop read), closes in, opens again as she lands */
    const pos = c.clone().add(V(Math.cos(a) * r, 0.16 + 0.1 * Math.sin(th), Math.sin(a) * r + 0.66 * bh)); pos.y += 0.32 * bh + 0.25 * (1 - ss(0.0, 0.25, e)); /* v19b: wider and higher behind her: outside and above the chute rail */ const gy = groundH(pos.x, pos.z) + 0.25; if (pos.y < gy) pos.y = gy; /* behind: beside the chute line, not over it, so the lens stays at her head height */
    { const sC = (SLIDE.x - 0.3 - pos.x) / (SLIDE.chuteLen * 0.92); const Wc = SLIDE.chuteW / 2 + 0.35; const wC = ss(-0.4, 0.0, sC) * (1 - ss(1.0, 1.4, sC)) * (1 - ss(Wc - 0.2, Wc + 0.8, Math.abs(pos.z - SLIDE.z))); /* pass 3: a wide blend (the fast rear arc crossed a 0.25 m band in one frame: a camera jump at f1072) */ if (wC > 0) { /* over the chute: stay above its rails; v19b: blended in, a hard region edge jumped the lens inside one shutter (double exposure) */
      const cy = groundH(pos.x, pos.z) + 0.2 + (SLIDE.h - 0.2) * (1 - ss(0.0, 0.9, Math.max(0, sC))) + 0.03; pos.y = lerp(pos.y, Math.max(pos.y, cy + 0.3), wC); } }
    c.y += 0.12 * bh + 0.3 * ss(T.slide1 - 0.1, T.slideEnd + 0.1, ctx.t); /* behind her: aim at the back of her head; as she stands up at the foot, tilt up with her so her head stays in frame */
    return out(pos, c, 30, pos.distanceTo(c)); } }); /* the camera rides round her on a 1.15 m circle; she slides 4x slower inside it */
  // 13 merryOn: wide and low: she hops on, grabs a bar, the deck starts to turn
  shot('merryOn', { shadowHalf: 6, sunAt: () => V(MGR.x, 0, MGR.z), cam: (u, lt, ctx) => { const g = gp(ctx.t); /* fixed lens placed where the deck carries her face round to us in the second half (v1 cut 3: the back of her hair filled the frame) */
    const P1 = poseAt(MERRY_FACE_T), f1 = V(Math.sin(P1.yaw), 0, Math.cos(P1.yaw)), g1 = V(...P1.pos); const base = g1.clone().addScaledVector(f1, 1.7).addScaledVector(V(f1.z, 0, -f1.x), 1.7);
    const pos = V(base.x, groundH(base.x, base.z) + 1.3, base.z).addScaledVector(f1, 0.25 * u); return out(pos, g.clone().add(V(0, 0.5, 0)), 26); } });
  // 14 merrySpin: the camera rides the deck facing her; the park whirls behind
  shot('merrySpin', { shadowHalf: 6, sunAt: () => V(MGR.x, 0, MGR.z), objMotion: true, cam: (u, lt, ctx) => { const a = 0.62 * Math.PI + merryAngle(ctx.t) + 1.9; const c = V(MGR.x, groundH(MGR.x, MGR.z) + MGR.deck, MGR.z);
    const pos = c.clone().add(V(Math.cos(a) * 0.98, 0.98, Math.sin(a) * 0.98)); return out(pos, head(ctx.t).add(V(0, -0.14, 0)), 28); } }); /* rides the deck, across from her, over the bar */
  // 15 seesawSit: side medium: she walks to the low end and sits down
  shot('seesawSit', { fstop: 5.6, shadowHalf: 6, sunAt: () => V(SEESAW.x, 0, SEESAW.z), cam: (u, lt, ctx) => { const pos = V(SEESAW.x - 1.1 - 0.3 * u, groundH(SEESAW.x, SEESAW.z) + 0.7, SEESAW.z + 3.0); return out(pos, gp(ctx.t).add(V(0.3, 0.45, 0)), 34); } });
  // 16 gust: the wind races across the meadow, petals fly, her end lifts and she floats (slow motion), lands
  {
    shot('gust', { shadowHalf: 8, sunAt: () => V(SEESAW.x, 0, SEESAW.z), objMotion: true, cam: (u, lt, ctx) => { const g = gp(ctx.t); const pos = V(SEESAW.x - 1.1 + 0.25 * u, groundH(SEESAW.x, SEESAW.z) + 1.8, SEESAW.z + 2.45); /* v19d (Fable B2): well above her airborne hem (at 1.45 the lens still looked up between her legs) */ /* pass 3: above her hem as she rises (at 0.95 the lens saw up the dress) */ const look = g.clone().add(V(0, 0.48, 0)); look.y = lerp(look.y, groundH(SEESAW.x, SEESAW.z) + 0.75, 0.3) + 0.2; /* v19e: the horizon and the trees in frame (from 2.15 m it was sand and grass: levitation, not wind) */ return out(pos, look, 30, pos.distanceTo(g)); } }); } /* seat height, 2.6 m: she lifts, hangs, comes down onto the seat in frame */
  // 17 climbOff: she slides off, smooths her dress, looks up: the light is going
  shot('climbOff', { fstop: 5.6, shadowHalf: 6, sunAt: () => V(SEESAW.x, 0, SEESAW.z), cam: (u, lt, ctx) => { const g = gp(ctx.t); const pos = V(g.x + 1.9 - 0.4 * u, g.y + 0.55, g.z + 1.6 - 0.4 * u); return out(pos, head(ctx.t).add(V(0, -0.12 + 0.16 * u, 0)), lerp(26, 36, u)); } });
  // 18 clouds: wide from behind and low: she walks up the knoll to the blanket as the clouds pull across
  shot('clouds', { shadowHalf: 10, sunAt: () => V(PICNIC.x - 1.5, 0, PICNIC.z), cam: (u, lt, ctx) => { const g = gp(ctx.t); const pos = V(g.x + 3.0, g.y + 0.62, pathZ(g.x + 3.0) - 0.35); return out(pos, g.clone().add(V(0, 0.7 + 0.55 * u, 0.4)), 20, pos.distanceTo(g)); } }); /* she stays in frame as the sky darkens behind her */ /* low, ahead of her: she walks on, looking up as the clouds cover the sun */
  // 19 sitDown: front medium: she sits on the blanket, the poppy to her nose, looks up
  shot('sitDown', { fstop: 4, shadowHalf: 5, samples: 16, objMotion: true, /* v19f (Fable): she crosses close to the lens: 6 samples resolved into discrete copies */ sunAt: () => V(PICNIC.x, 0, PICNIC.z), cam: (u, lt, ctx) => { const pos = V(PICNIC.x + 1.6, groundH(PICNIC.x + 1.6, PICNIC.z - 0.6) + 0.6, PICNIC.z - 0.55); const spot = V(PICNIC.x - 0.1, groundH(PICNIC.x, PICNIC.z) + 0.5, PICNIC.z); /* v19: aim at the blanket while she walks in past the lens, then settle on her (a free look at her head whipped the camera ~90 degrees in 0.3 s) */
    return out(pos, spot.lerp(head(ctx.t).add(V(0, -0.18, 0)), ss(0.22, 0.6, u)), 30); } }); /* v19b (M8): settled for the first fifth after the cut */
  // 20 sunbeam: close on her face as the clouds part and the light comes down on her; eyes close, smile
  const beamAir = (u, lt, ctx) => { const pc = beamTarget(ctx.t); const bm = ss(T.beam0 + 0.1, T.beam0 + 1.0, ctx.t);
    return { density: 0.011 * bm, haze: [0.012, 0.012, 0.011], noise: 0.6, wind: [0.06, 0.01, 0.02], floor: [0, 0.3], maxDist: 40, g: 0.6, speck: 0.4,
      lights: [{ type: 'spot', pos: pc.clone().addScaledVector(SUN_DIR, 18).toArray(), dir: SUN_DIR.clone().negate().toArray(), color: [1, 0.93, 0.78], intensity: 5 * bm, cosOuter: Math.cos(0.17), cosInner: Math.cos(0.08), range: 40 }] }; };
  // 20a sunbreak: from the blanket, up into the sky as the clouds tear open and the shaft comes down
  shot('sunbreak', { fstop: 8, shadowHalf: 6, air: (u, lt, ctx) => { const a = beamAir(u, lt, ctx); a.density = 0.011 * 2.6; a.lights[0].intensity *= 1.8; return a; } /* v19d (Fable M3): the haze is there from the first frame (ramping it in greyed the sky DURING the shot: it read as the sun going in) */ /* against the grey the shaft needs more scatter */, sunAt: () => V(PICNIC.x, 0, PICNIC.z), cam: (u) => { const pc = V(PICNIC.x - 0.2, groundH(PICNIC.x, PICNIC.z), PICNIC.z); const pos = pc.clone().add(V(1.4, 0.45, -1.2)); const look = pos.clone().addScaledVector(SUN_DIR, 20).add(V(0, -6.2 + 2.8 * ss(0, 1, u), 0)); return out(pos, look, 24, 30); } }); /* v19d: tilts UP into the opening as it widens */
  shot('sunbeam', { fstop: 2.8, sunDir: V(0.3, 0.88, 0.37).normalize() /* a lighting cheat for the payoff: the sun high and over the lens, so the upturned face is in the light, not in the hood's shadow */, shadowHalf: 4, air: beamAir, sunAt: () => V(PICNIC.x, 0, PICNIC.z), cam: (u, lt, ctx) => { const h = head(ctx.t); const k = ss(0, 1, u); const pos = h.clone().add(V(lerp(1.7, 1.0, k), lerp(0.46, 0.3, k), lerp(0.85, 0.5, k))); return out(pos, h.clone().add(V(0, -0.14, 0)), lerp(36, 44, k)); } }); /* slow push-in as the pool arrives and her face changes */ /* above her eye line: the upturned face reads, the lit blanket fills the bottom */
  // 21 finale: crane up and back: the sunbeam on the blanket, the park, the mountains; the title; fade
  shot('finale', { fadeOut: 0.8, air: beamAir, shadowHalf: 9, sunAt: () => V(PICNIC.x, 0, PICNIC.z), cam: (u) => { const k = ss(0, 1, u); const pc = V(PICNIC.x - 0.2, groundH(PICNIC.x, PICNIC.z), PICNIC.z);
    const pos = pc.clone().add(V(lerp(1.7, 4.3, k), lerp(0.7, 2.0, k), lerp(1.2, 3.4, k))); return out(pos, pc.clone().add(V(-0.3 * k, lerp(0.35, 1.95, k), -0.8 * k)), lerp(30, 22, k), pos.distanceTo(pc)); }, /* v18b: aimed lower at the end: she and the blanket clear the bottom edge */ /* crane up and back from the south-east: her face and the lit blanket stay in frame, the reopened sky and the mountains rise behind */ /* into the light: the pool on the blanket, the shaft, then up to the opening sky */
    overlay: (u) => ({ tex: titleHigh, alpha: ss(0.35, 0.6, u) * (1 - ss(1 - 0.8 / DUR.finale, 1, u)) }) }); /* v19d: the title fades out with the picture */ /* on the sky above the tree line */

  // ---------------------------------------------------------------- sound cues (story time -> film time for the mix)
  const toFilm0 = (ts) => { for (const s of film.shots) { if (!s.clock) { if (ts >= s.start && ts < s.start + s.dur) return ts; continue; } const a = s.clock(0), b = s.clock(s.dur); if (ts >= a && ts <= b) { let lo = 0, hi = s.dur; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (s.clock(m) < ts) lo = m; else hi = m; } return s.start + lo; } } return ts; };
  const toFilm = (ts) => WARP.film(ts); void toFilm0;
  // every teleport between sets must sit on a cut (FAILURE_MODES 153)
  film.meta.warnings = []; for (const tp of TELEPORTS) { const f = WARP.film(tp); const d = Math.min(...Object.values(CUT).map((c) => Math.abs(c - f))); if (d > 1 / 30) { film.meta.warnings.push(`teleport at story ${tp} (film ${f.toFixed(2)}) is ${d.toFixed(2)} s from a cut`); console.warn(film.meta.warnings[film.meta.warnings.length - 1]); } }
  film.cue(0, 'music', { until: FILM_END }); film.cue(0, 'ambience', { until: FILM_END });
  for (const s of steps) film.cue(toFilm(s.t), 'step', { side: s.side, surface: s.p[0] > PICNIC.x - 4 ? 'grass' : 'gravel' });
  film.cue(toFilm(T.kick), 'kick', {}); film.cue(toFilm(T.kick + 0.1), 'pebble', {});
  film.cue(toFilm(T.fall - 0.6), 'creak', {}); film.cue(toFilm(T.fall + 0.2), 'crack', {}); film.cue(toFilm(impactT), 'thud', {}); film.cue(toFilm(impactT + 0.05), 'leaves', {});
  film.cue(toFilm(T.jump0), 'whoosh', { small: true }); film.cue(toFilm(T.clip), 'scrape', {}); film.cue(toFilm(T.jump0 - 0.08), 'heart', {}); film.cue(toFilm(T.jump0 + 0.42), 'heart', {}); film.cue(toFilm(T.jump1), 'land', {}); film.cue(toFilm(T.stum1 + 0.1), 'giggle', {});
  for (let k = 0; k < 6; k++) film.cue(toFilm(T.climb0 + k * (T.top - T.climb0) / 5.2), 'clang', { k });
  film.cue(toFilm(T.slide0), 'slide', { dur: T.slide1 - T.slide0 }); film.cue(toFilm(T.slide1), 'land', {}); film.cue(toFilm(T.slide1 + 0.2), 'giggle', {});
  film.cue(toFilm(T.spin0), 'merry', { dur: T.spin1 - T.spin0 }); film.cue(toFilm(T.spin0 + 1.2), 'giggle', {});
  film.cue(toFilm(T.sit0 + 0.6), 'creak', { small: true }); film.cue(toFilm(T.gust0 - 0.3), 'gust', { dur: T.land2 - T.gust0 + 1 }); film.cue(toFilm(T.land2), 'thump', {}); film.cue(toFilm(T.land2 + 0.1), 'creak', { small: true });
  film.cue(toFilm(T.off0 + 1.4), 'rumble', {}); film.cue(toFilm(T.beam0 + 0.3), 'shimmer', {});
  birds.forEach((b, i) => b.plan.forEach((k, j) => { if (j > 0 && b.curves[j - 1]) { film.cue(toFilm(k.t - 0.25), 'flutter', { i }); film.cue(toFilm(k.t + 0.4), 'chirp', { i }); } }));
  film.cue(toFilm(12.7), 'squirrel', {}); film.cue(toFilm(14.15), 'chatter', {}); film.cue(toFilm(15.5), 'squirrel', {});
  film.cueSteps = steps; return film;
}
