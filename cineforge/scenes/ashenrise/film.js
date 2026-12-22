// ASHEN RISING — a CineForge film (v1). 16:9, 58.6 s, cut to an Artlist score (Lyria 3 Pro, 120 BPM, grid fitted to 4.8 ms).
// A fleet of galleons runs before a gale: lightning on the boom, a wall of water, bows smashing through the seas, an albatross
// between the sails, the whole armada skimmed from above. We corkscrew down to the dark water astern of one ship; the music stops;
// a ship-shaped shadow slides beneath her; mast tips punch up through boiling water and a ship of the fleet's own class, older and
// weathered, bursts out of the sea bow first and slams down. The fleet scatters. A circle round her; the pull-back from one cut-out
// letter to her sails, "ASHEN" and "by Claude.ai", lightning blazing behind them on the final chord.
// One clock: shots start on beats (beats.js); everything that moves is a function of film time (choreo.js); every hit the lens takes
// is on the music (cams.js quake/pulse). Detailed modules (engine/ocean.js, engine/stormsky.js, galleon.js, albatross.js, waterfx.js)
// load when present; blocking.js stands in otherwise (the animatic, or ?blocking).
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { FPS, FILM_END, DUR, BT, SHOT_SAMPLES } from './beats.js';
import { SWELL, CHOP, WIND_TO, WIND_SPEED, KEY_DIR, KEY_COLOR, FLEET, ASH, SHIP_LEN, SHIP_BEAM, SHIP_DRAFT, swellHeight, swellDisp } from './layout.js';
import { fleetAt, ashAt, birdAt, flashAt, LIGHTNING, wakePath, ashPoint, ashTipDepth, ashShadowK, ASH_TIPS, RISE_SHIP } from './choreo.js';
import { addShots } from './cams.js';
import { blockingSea, blockingShip, blockingBird, blockingSky } from './blocking.js';
import { clamp, lerp, smoothstep as ss } from '../../engine/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const META = { name: 'ashenrise', version: 'v1', title: 'ASHEN RISING', size: [1920, 1080], samples: 8, mbps: 24, fixShots: [], test: [BT(76), BT(92)] };
const QS = new URLSearchParams(globalThis.location ? globalThis.location.search : '');
const FORCE_BLOCKING = QS.has('blocking') || QS.get('preset') === 'animatic';
async function tryImport(path) { if (FORCE_BLOCKING) return null; try { return await import(path); } catch (e) { console.warn('ASHEN RISING: blocking stand-in for', path, '-', e.message); return null; } }
// direction toward a lightning strike: azimuth from -z (rad, + toward +x), elevation (rad)
const strikeDir = (az, el) => V(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();

// ---------------------------------------------------------------- lens clearance: a galleon as a few solids (design units, scale 1)
// hull: a tapered box (the bow narrows to the raked stem, the stern to the transom), the rails by deck; the rig: one box per mast
// (yards, sails and their belly); the bowsprit and its spritsail. Signed distance, conservative (never says clear when inside).
const boxSD = (p, c, h) => { const qx = Math.abs(p.x - c[0]) - h[0], qy = Math.abs(p.y - c[1]) - h[1], qz = Math.abs(p.z - c[2]) - h[2]; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0); };
// the hull is solid up to its deck (forecastle, waist, quarterdeck, poop) and open above it inside 0.35 m bulwarks up to the rails:
// a lens may stand on deck (v1b: the old solid block up to the rails flagged the deck shots)
function hullSD(p) {
  const zs = -20.8 - 0.47 * Math.max(0, p.y);                                   /* the stem rakes forward as it rises */
  const top = p.z < -12 ? 8.7 : p.z < 3 ? 6.0 : p.z < 14 ? 9.2 : 11.4;
  const deck = p.z < -12 ? 7.0 : p.z < 3 ? 4.53 : p.z < 14 ? 7.58 : 9.71;
  const hb = p.z < -12 ? 6.25 * Math.sqrt(clamp((p.z - zs) / (-12 - zs))) : p.z > 16 ? lerp(6.25, 5.0, clamp((p.z - 16) / 7.5)) : 6.25;
  const ends = Math.max(zs - p.z, p.z - 23.5);
  const solid = Math.max(Math.abs(p.x) - hb, ends, p.y - deck, -4.8 - p.y);
  const wall = Math.max(Math.abs(p.x) - hb, hb - 0.35 - Math.abs(p.x), ends, p.y - top, deck - p.y);
  return Math.min(solid, wall);
}
const RIG = [[[0, 23.8, -15.8], [10.2, 14.7, 2.8]], [[0, 26.9, -2.3], [12.0, 17.5, 2.8]], [[0, 19.0, 14.0], [5.2, 10.0, 6.0]]];
function rigSD(p, sprit) {
  let d = 1e9; for (const [c, h] of RIG) d = Math.min(d, boxSD(p, c, h));
  const a = V(0, 7.4, -18.4), b = sprit ? V(0, 17.8, -34.9) : V(0, 12.7, -26.9); const ab = b.clone().sub(a);   /* the ash ship (no spritsail) keeps only a stump (galleon pass 5) */ const u = clamp(p.clone().sub(a).dot(ab) / ab.lengthSq()); d = Math.min(d, p.distanceTo(a.addScaledVector(ab, u)) - 0.7);
  if (sprit) d = Math.min(d, boxSD(p, [0, 11, -30], [6.6, 5, 3.2]));
  return d;
}

export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  const stage = new Stage({ width, height, toneMapping: THREE.AgXToneMapping, exposure: 1.0 });
  stage.camera.near = 0.1; stage.camera.far = 60000; stage.prevCam.near = 0.1; stage.prevCam.far = 60000;
  const film = new Film(stage, { fps: FPS }); film.meta = Object.assign({}, META, { size: [width, height] }); film.mbPerSample = false;
  const world = new THREE.Group(); film.addSet('world', world);

  const [OCEAN, SKYM, GAL, BIRDM, WFX] = await Promise.all([tryImport('../../engine/ocean.js'), tryImport('../../engine/stormsky.js'), tryImport('./galleon.js'), tryImport('./albatross.js'), tryImport('./waterfx.js')]);

  // ---------------------------------------------------------------- the storm sky and its light
  let sky, skySet, HAZE = new THREE.Color(0x56636d), flashLight = null, bolts = [], drops = null, mist = null;
  if (SKYM && SKYM.stormSky) {
    sky = SKYM.stormSky({ keyDir: KEY_DIR, windTo: WIND_TO, windSpeed: WIND_SPEED, steps: 36 }); skySet = (o) => sky.userData.set(o);   /* v25b: 36 steps (26 left a stipple at the cloud edges) */
    if (SKYM.bakeStormEnv) SKYM.bakeStormEnv(stage, sky, { name: 'storm', at: [0, 4, 0], time: 20 });
    HAZE = sky.userData.fogColor.clone();
    flashLight = SKYM.stormFlashLight(); world.add(flashLight, flashLight.target);
    bolts = LIGHTNING.map((L) => { const b = SKYM.lightningBolt({ seed: L.b * 7 + 3 }); world.add(b); return b; });
    drops = SKYM.rain({ windTo: WIND_TO, windSpeed: WIND_SPEED, keyDir: KEY_DIR }); world.add(drops);
    mist = SKYM.seaMist({ windTo: WIND_TO, windSpeed: WIND_SPEED }); world.add(mist);
  } else { const b = blockingSky(); sky = b.mesh; skySet = (o) => b.set({ flash: o.flash ? o.flash.intensity : 0, flashDir: o.flash ? o.flash.dir : null }); }
  world.add(sky);
  const KEY_I = SKYM ? 1.8 : 2.4;
  const key = new THREE.DirectionalLight(KEY_COLOR, KEY_I); key.castShadow = true; world.add(key, key.target);
  { const c = key.shadow.camera; c.left = -70; c.right = 70; c.top = 70; c.bottom = -70; c.near = 1; c.far = 1400; c.updateProjectionMatrix(); key.shadow.mapSize.set(4096, 4096); key.shadow.bias = -0.0003; key.shadow.normalBias = 0.05; }
  const fill = SKYM ? new THREE.HemisphereLight(0x5a6470, 0x0a0e12, 0.32) : new THREE.HemisphereLight(0x8a98a4, 0x1c252b, 0.85); world.add(fill);
  const bolt = new THREE.DirectionalLight(0xd6e4ff, 0); bolt.castShadow = false; if (!flashLight) world.add(bolt, bolt.target);

  // ---------------------------------------------------------------- the sea
  let sea, blockSea = null;
  if (OCEAN && OCEAN.createOcean) { sea = OCEAN.createOcean({ swell: SWELL, chop: CHOP, windTo: [WIND_TO.x, WIND_TO.z], windSpeed: WIND_SPEED, quality: 'final', swellDisp }); world.add(sea.mesh); }
  else { blockSea = blockingSea(); world.add(blockSea.mesh); sea = { mesh: blockSea.mesh, update: (t, o) => blockSea.update(t, { flash: o.flash ? o.flash.intensity : 0, fog: o.fog, ash: o.ashShadow }), heightAt: (x, z, t) => swellHeight(x, z, t) }; }

  // ---------------------------------------------------------------- the fleet, the risen ship, the albatross, the loose water
  const HERO_SHIPS = new Set([0, 1, 2, 11]); const MID_SHIPS = new Set([5, 6, 9, 10, 15, 16, 17]);
  const ships = await Promise.all(FLEET.map(async (S, i) => { const lod = HERO_SHIPS.has(i) ? 'hero' : MID_SHIPS.has(i) ? 'mid' : 'far';
    const g = GAL && GAL.buildGalleon ? await GAL.buildGalleon({ variant: 'fleet', seed: S.seed, lod }) : blockingShip(); g.scale.setScalar(S.scale); world.add(g); return g; }));
  const ash = GAL && GAL.buildGalleon ? await GAL.buildGalleon({ variant: 'ash', seed: 99, lod: 'hero' }) : blockingShip({ ash: true });
  if (!(ash.userData.dims && ash.userData.dims.length > SHIP_LEN * 1.2)) ash.scale.setScalar(ASH.scale);   /* built at fleet size: scale it */
  world.add(ash);
  const birdN = BIRDM && BIRDM.buildAlbatross ? BIRDM.buildAlbatross({ lod: 'near' }) : blockingBird(); world.add(birdN);
  const birdF = BIRDM && BIRDM.buildAlbatross ? BIRDM.buildAlbatross({ lod: 'far' }) : null; if (birdF) world.add(birdF);
  const fx = WFX && WFX.waterFX ? WFX.waterFX(ships[0].userData.waterAnchors ? { anchors: ships[0].userData.waterAnchors } : {}) : null; if (fx) world.add(fx.group);   /* the galleon's own rails, ports, yards (design units) */

  const camAt = (shot, t) => shot.cam(clamp((t - shot.start) / shot.dur), t - shot.start, { t, lt: t - shot.start, u: clamp((t - shot.start) / shot.dur), shot, film, stage });
  film.debug = { fleetAt, ashAt, birdAt, ships, ash, sea, fx };
  // lens clearance (tools/camclear.mjs): the sea, every hull and rig, the risen ship's hull and rig
  film.debug.colliders = (t) => {
    const C = [{ name: 'sea', d: (p) => (p.y - swellHeight(p.x, p.z, t) - 0.6) }];
    FLEET.forEach((S, i) => { const s = fleetAt(i, t); const qi = s.quat.clone().invert(); const k = S.scale; const loc = (p) => p.clone().sub(s.pos).applyQuaternion(qi).divideScalar(k);
      C.push({ name: 'ship' + i, d: (p) => hullSD(loc(p)) * k }, { name: 'rig' + i, d: (p) => rigSD(loc(p), true) * k }); });
    const a = ashAt(t); if (a.visible) { const qi = a.quat.clone().invert(); const k = ASH.scale; const loc = (p) => p.clone().sub(a.pos).applyQuaternion(qi).divideScalar(k);
      C.push({ name: 'ash', d: (p) => hullSD(loc(p)) * k }, { name: 'ashrig', d: (p) => rigSD(loc(p), false) * k }); }
    return C;
  };

  // ---------------------------------------------------------------- every frame: ships ride the swell, the bird soars, lightning
  const windWorld = WIND_TO.clone().multiplyScalar(WIND_SPEED);
  const keyCol = new THREE.Color(KEY_COLOR);
  film.everyFrame(({ t, shot, stage: st }) => {
    const clip = shot.clip || [0.1, 60000]; for (const c of [st.camera, st.prevCam]) { c.near = clip[0]; c.far = clip[1]; }
    const cam = camAt(shot, t);
    const fl = flashAt(t); const fdir = strikeDir(fl.az, fl.el); const flash = { dir: fdir, intensity: fl.k };
    const gust = 0.5 + 0.5 * Math.sin(0.7 * t) * Math.sin(0.23 * t + 1.3);
    const hulls = [], wakes = [];
    const order = FLEET.map((S, i) => [i, fleetAt(i, t)]).sort((A, B) => A[1].pos.distanceToSquared(cam.pos) - B[1].pos.distanceToSquared(cam.pos));
    order.forEach(([i, s], rank) => { const S = FLEET[i]; const g = ships[i]; g.position.copy(s.pos); g.quaternion.copy(s.quat); g.visible = true;
      /* v25b (Fable r2): after the turn the fleet braces its yards to the wind on the quarter (the sail bisects keel and wind), so the
         ships still read as ships under sail instead of edge-on canvas: ramped in over b79.5-81, before any ship turns (react >= b81.2) */
      /* Fable r3 (N1): braced yards close the sails to the orbit lens on the fleet's quarter, so from the b94 cut on (orbit, sails)
         the yards are square again, as round 2 accepted; the cut and the change of side hide it. 0.65 rad (37 degrees), a real limit */
      const brace = GAL && GAL.braceForWind && t > BT(79.5) && shot.name !== 'orbit' && shot.name !== 'sails' ? GAL.braceForWind(s.quat, windWorld, { max: 0.65 }) * ss(BT(79.5), BT(81), t) : 0;
      /* v25c (Fable r4 M5): at 85 mm in the flee the fleet read as toys (saturated hulls, clean sails against her ash): toned down and wet */
      const tone = shot.name === 'flee' ? { sat: 0.45, dark: 0.35, wet: 0.6 } : undefined;
      if (g.userData.update) g.userData.update(t, { windWorld, gust, flash, wet: 0.15, brace, tone });
      if (rank < 12) { hulls.push({ pos: [s.pos.x, s.pos.y, s.pos.z], quat: [s.quat.x, s.quat.y, s.quat.z, s.quat.w], len: s.len, beam: s.beam, draft: SHIP_DRAFT * S.scale, speed: s.speed, kind: 'ship', y: 0, emerge: 1, wake: shot.name === 'flee' && i === 17 ? 0 : 1 });   /* v25c (Fable r5 M-A, B2): 12 ships get a wake (was 7); none behind F17, whose stern sits at the flee's bottom-left edge 170 m from the 85 mm lens: its churned wake read as a soft pale half-disc there (Fable named it F11; F11 is on the right) */
        if (rank < 6) wakes.push({ pts: wakePath(i, t), width: s.beam }); } });
    const a = ashAt(t); ash.visible = a.visible; ash.position.copy(a.pos); ash.quaternion.copy(a.quat);
    const wet = 1 - ss(BT(84), BT(110), t) * 0.7;
    if (ash.userData.update) ash.userData.update(t, { windWorld, gust, flash, wet, emerge: a.emerge });
    const tips = ASH_TIPS.map((P) => { const w = ashPoint(t, P); return [w.x, w.y, w.z]; });
    hulls.unshift({ pos: [a.pos.x, a.pos.y, a.pos.z], quat: [a.quat.x, a.quat.y, a.quat.z, a.quat.w], len: a.len, beam: a.beam, draft: ASH.draft, speed: 0, kind: 'ash', y: a.y, emerge: a.emerge, erupt: BT(80), slam: BT(86), mast: ASH.mast, tips, shadow: ashShadowK(t) });   /* no shadow before the deep hit (Fable r0b) */
    const b = birdAt(t); const bd = b.pos.distanceTo(cam.pos); const near = !birdF || bd < 28;
    for (const g of [birdN, birdF]) { if (!g) continue; g.visible = (g === birdN) === near; g.position.copy(b.pos); g.quaternion.copy(b.quat); if (g.userData.update) g.userData.update(t, { flap: b.flap, bank: b.bank, glide: 1 - b.flap }); }
    // light: the key follows the action (shadow camera round the subject), the flash light and the bolt on the strikes
    const focusP = cam.look.clone(); key.target.position.copy(focusP); key.position.copy(focusP).addScaledVector(KEY_DIR, 600); key.target.updateMatrixWorld(); key.intensity = KEY_I;
    if (flashLight) flashLight.userData.set(fl.k > 0 ? flash : null, cam.pos);
    else { bolt.intensity = 7.5 * fl.k; bolt.position.copy(focusP).addScaledVector(fdir, 600); bolt.target.position.copy(focusP); bolt.target.updateMatrixWorld(); }
    bolts.forEach((B, k) => { const L = LIGHTNING[k]; if (fl.k > 0 && fl.b === L.b) { SKYM.placeBolt(B, { camPos: cam.pos, dir: fdir, yaw: L.b }); B.userData.set({ intensity: fl.k, age: fl.age }); B.visible = true; } else { B.userData.set({ intensity: 0 }); B.visible = false; } });
    if (drops) drops.userData.set({ time: t, flash: fl.k, intensity: shot.rain ?? 1 });
    if (mist) mist.userData.set({ time: t, flash: fl.k, intensity: shot.mist ?? 1 });
    if (SKYM) st.scene.environmentIntensity = (shot.envIntensity ?? 1) * (1 + 0.6 * fl.k);
    const fog = st.scene.fog; skySet({ time: t, flash: fl.k > 0 ? flash : null, exposure: shot.skyExp ? shot.skyExp(t) : 1 });   /* every frame sets it (row 319) */
    const depth = ashTipDepth(t); const sk = ashShadowK(t); const ashShadow = a.visible && a.emerge < 0.98 ? { x: a.pos.x, z: a.pos.z, heading: a.heading, shadow: clamp(0.62 - depth / 140) * (1 - ss(0.25, 0.6, a.emerge)) * (sk < 0 ? 1 : sk / 0.85) } : null;
    sea.update(t, { camera: st.camera, key: { dir: KEY_DIR, color: keyCol, intensity: KEY_I }, env: st.scene.environment, envIntensity: shot.envIntensity ?? 1, fog: fog ? { color: fog.color, density: fog.density } : { color: HAZE, density: 0.0006 }, flash, hulls, wakes, ashShadow });
    if (fx) fx.update(t, { camera: cam, key: { dir: KEY_DIR, color: KEY_COLOR, intensity: KEY_I }, flash, clear: shot.wfxClear ?? 16, near: shot.wfxNear ?? 2.2 });   /* always set: a uniform left from the last shot would be state (FAILURE_MODES 89) */
  });

  // ---------------------------------------------------------------- looks: a storm at sea (cool, desaturated, heavy haze)
  const GR = { grain: 0.014, vignette: 0.3, ca: 0.12, sat: 0.88, contrast: 1.07, lift: [0.006, 0.008, 0.01], gamma: [1, 1, 1], gain: [0.99, 1.0, 1.02], soft: 0.4 };
  const fogSea = new THREE.FogExp2(HAZE.getHex(), SKYM ? 0.00055 : 0.0011), fogHigh = new THREE.FogExp2(HAZE.getHex(), SKYM ? 0.00045 : 0.0008), fogFar = new THREE.FogExp2(HAZE.getHex(), SKYM ? 0.0004 : 0.0007);
  const env = SKYM && SKYM.bakeStormEnv ? 'storm' : null;
  const SEA = { env, envIntensity: 1.0, exposure: 1.0, bloom: [0.3, 0.3, 1.6], mist: 0.03, aoStrength: 0.5, fog: fogSea, grade: GR };
  const LK = { SEA, HERO: SEA, DECK: Object.assign({}, SEA, { clip: [0.05, 60000] }), HIGH: Object.assign({}, SEA, { fog: fogHigh }) };
  const SAMPLES = SHOT_SAMPLES;   /* beats.js (v25b: deep 12, F11 crosses the frame over her shadow) */   /* v1f: rise1 16 (her flogging cloth and the water must blur, not double: Fable r1) */
  const fogRain = new THREE.FogExp2(HAZE.getHex(), SKYM ? 0.0022 : 0.0026);   /* v1f (Fable r1): a rain squall over the eruption: the fleet beyond her greys out (sails <= 110) */
  /* v1f (Fable r1): the title holes must show bright sky on every frame (>= 130): as the b112 flash dies a break opens behind her */
  const skyTitle = (t) => 1 + 1.5 * clamp((t - BT(111.5)) / (BT(113.5) - BT(111.5)));
  const EXTRA = { storm: { samplesAt: (t) => (t > BT(3.5) && t < BT(6.5) ? 24 : 10) }, flank: { wfxClear: 9, wfxNear: 4.0 }, flee: { fog: fogFar },   /* v25c (Fable r5 M-B, B1): 24 samples while the lens rides the wave face; no near spray cards in the flank */
    rise1: { wfxClear: 30, fog: fogRain }, rise2: { wfxClear: 30 }, bow: { wfxClear: 9, wfxNear: 3.0 }, sails: { skyExp: skyTitle }, dread: { exposure: (u) => 1.1 + 0.32 * (1 - ss(0.35, 0.7, u)) },   /* v1f (Fable r1): the dark water over her reads (mean >= 40) until the lens tilts up to F11 and the sky */
    flank: { exposure: 1.3, grade: Object.assign({}, GR, { lift: [0.028, 0.031, 0.035] }) } };   /* v1f (Fable r1): F2's shadowed hull side >= 30 luma */   /* bow: the spray may engulf the lens's near side on b12 */
  const shot = (name, look, o) => film.shot(Object.assign({ sets: ['world'], breathe: 0.4, shutter: 0.5, minSamples: 4 }, look, { name, dur: DUR[name] }, o, SAMPLES[name] ? { samples: SAMPLES[name] } : {}, EXTRA[name] || {}));
  addShots(film, shot, LK);

  // ---------------------------------------------------------------- the cue sheet for the mix (film seconds; every hit on the music)
  film.cue(0, 'music', { until: FILM_END });
  film.cue(0, 'storm', { until: FILM_END });                                      // the wind and the sea bed under everything
  for (const L of LIGHTNING) { film.cue(BT(L.b), 'lightning', { k: L.k }); film.cue(BT(L.b + Math.round((0.75 + 2.4 * (1 - L.k)) * 4) / 4), 'thunder', { k: L.k }); }   /* the far strikes rumble later, on a quarter beat */
  film.cue(BT(0), 'swell', { k: 1 });                                             // the hero wave rising over the lens
  film.cue(BT(8), 'drive', { until: BT(62) }); film.cue(BT(80), 'drive', { until: BT(112) });
  for (const [b, k] of [[8, 1], [10, 0.7], [12, 1.2]]) film.cue(BT(b), 'spray', { k });   // the bow digs in; the cutwater passes the lens on b12
  film.cue(BT(14), 'creak', { until: BT(16) });                                    // the mast and the rigging strain
  film.cue(BT(18), 'bird', {}); film.cue(BT(22), 'bird', { k: 0.6 });              // the albatross threads the gap
  film.cue(BT(24), 'wash', { until: BT(32) });                                     // water along the hull
  film.cue(BT(44), 'lanterns', { until: BT(48) });                                 // the stern gallery: creak, glass, flame
  film.cue(BT(50), 'slam', { k: 1 });                                              // green water over the bow
  film.cue(BT(52), 'descend', { until: BT(63) });                                  // the long corkscrew down
  film.cue(BT(64), 'boom', {});                                                    // the deep hit (the shadow)
  film.cue(BT(64), 'rumble', { until: BT(80) });                                   // something huge under the sea
  film.cue(BT(72), 'boil', { until: BT(80) });                                     // the sea boils
  for (const b of [74, 76, 78]) film.cue(BT(b), 'mast', { k: b === 74 ? 0.6 : 1 });   // the mast tips burst through
  film.cue(BT(80), 'erupt', {}); film.cue(BT(80), 'cascade', { until: BT(100) });  // the bow bursts out, water pouring off her
  film.cue(BT(84), 'surge', { k: 1 });                                             // the ring wave throws F11 over
  film.cue(BT(86), 'slam', { k: 1.4 });                                            // the hull slams down
  film.cue(BT(88), 'heel', {});                                                    // the fleet scatters
  film.cue(BT(90), 'bird', { k: 0.5 });                                            // the albatross crosses the flight
  film.cue(BT(94), 'flap', { until: FILM_END });                                   // her torn sails in the gale
  film.cue(BT(108), 'reveal', {}); film.cue(BT(112), 'final', {});                 // the letters; the last strike
  // v25c: the hull slaps on the mix: bursts the lens can see within 150 m, at most one every 0.4 s, louder when close; panned by screen x
  if (WFX && WFX.slapEvents) {
    const pc = new THREE.PerspectiveCamera(); pc.aspect = 16 / 9; pc.filmGauge = 36; let last = -9, nSlap = 0;
    for (const e of WFX.slapEvents(0, FILM_END, { min: 0.2 })) {
      if (e.t - last < 0.4) continue; const sh = film.shotAt(e.t); const c = camAt(sh, e.t);
      pc.setFocalLength(c.lens); pc.position.copy(c.pos); pc.up.set(0, 1, 0); pc.lookAt(c.look); if (c.roll) pc.rotateZ(c.roll); pc.updateMatrixWorld(); pc.updateProjectionMatrix();
      const P = new THREE.Vector3(...e.pos); const d = P.distanceTo(c.pos); const q = P.clone().project(pc);
      if (q.z > 1 || Math.abs(q.x) > 1.05 || Math.abs(q.y) > 1.05 || d > 150) continue;
      film.cue(e.t, 'slap', { k: +clamp((0.25 + 0.5 * Math.sqrt(e.strength)) * Math.min(1, 30 / d), 0.25, 1.5).toFixed(2), pan: +clamp(q.x, -1, 1).toFixed(2) }); last = e.t; nSlap++; }
    console.log('slap cues', nSlap);
  }
  if (Math.abs(film.duration - FILM_END) > 0.01) console.warn('duration', film.duration, 'vs', FILM_END);
  return film;
}
