// SIYAYA DIGITAL — a CineForge film (v21). 9:16, 85 s, cut to an Artlist score (Lyria 3 Pro, 119.98 BPM).
// Siya, the Siyaya Digital mascot, sits alone at his desk on a snowy night. He switches on his laptop, the camera dives into
// siyaya-digital.com, the apps jump out of the screen and fill the dark room with warm light, the web platforms unfold as
// glass windows, the Alpenglow floatplane flies out of the screen round the room and bursts into a firework, and the screen
// pulls him in: he flies through the inside of the website to the Siyaya ring and the title.
// One clock: shots start on beats (beats.js), everything that moves is a function of film time (choreo.js).
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { Sprites } from '../../engine/fx.js';
import { fireworkShow, fireworkFlash } from '../../engine/firework.js';
import { BT, E, START, DUR, SHOT_ORDER, CUTS, FILM_END, FPS } from './beats.js';
import { SIYA_SEAT, LAPTOP, DESK, WINDOW, ROOM, MOON_DIR, LAMP } from './layout.js';
import { COL } from './toy.js';
import { buildSiya, poseSiya, bodyMatrix } from './siya.js';
const SIYA_H = 0.5;
import { siyaPose, bodyAt, T_IN1, SWIPES, TAPS, screenAt, lidOpen, powerPress, iconAt, panelAt, planeAt, initChoreo, chairYaw, ICON_IDS, ICON_T, PANEL_T, T_PLANE0, T_POP, T_BOOM, T_LETGO, T_GONE, INSIDE_T0, TELEPORTS, bump } from './choreo.js';
import { buildRoom } from './room.js';
import { buildLaptop } from './laptop.js';
import { buildWebsite, buildGameView } from './website.js';
import { buildIconTile, buildAuraLight, buildPlatformPanel, buildRingLogo } from './products.js';
import { APPS, PLATFORMS, drawRingLogo, FONT } from './iconart.js';
import { buildFloatplane, planeSparkles } from './plane.js';
import { buildInside } from './inside.js';
import { roomShots } from './cams_room.js';
import { insideShots } from './cams_inside.js';
import { clamp, lerp, smoothstep as ss, ease } from '../../engine/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const META = { name: 'siyaya', version: 'v1', title: 'SIYAYA DIGITAL', size: [1080, 1920], samples: 6, mbps: 18, fixShots: [], test: [E('pop', 0), E('pop2', 4)] };

export async function buildFilm({ width = 1080, height = 1920 } = {}) {
  const stage = new Stage({ width, height, toneMapping: THREE.AgXToneMapping, exposure: 1.0 });
  stage.camera.near = 0.01; stage.camera.far = 900; stage.prevCam.near = 0.01; stage.prevCam.far = 900;
  const film = new Film(stage, { fps: FPS }); film.meta = Object.assign({}, META, { size: [width, height] }); film.mbPerSample = false;

  // ---------------------------------------------------------------- the room, the laptop, the site
  const room = buildRoom(); const site = buildWebsite(); const game = buildGameView ? buildGameView() : null;
  const laptop = buildLaptop({ site, game });
  const roomSet = new THREE.Group(); roomSet.add(room.group, laptop.group);
  const S = buildSiya(); roomSet.add(S.root);
  // products in the room
  const tiles = ICON_IDS.map((id) => { const g = buildIconTile(id, { size: 0.15 }); const a = buildAuraLight(g.userData.color); g.add(a); g.userData.aura = a; roomSet.add(g); return g; });
  const panels = PLATFORMS.map((p) => { const g = buildPlatformPanel(p.id, { width: 0.6 }); roomSet.add(g); return g; });
  const plane = buildFloatplane(); roomSet.add(plane.group);
  const fxSparks = new Sprites(6000, { falloff: 1.8, tailFade: 0.35 }), fxGlow = new Sprites(200, { falloff: 4.5 }); roomSet.add(fxSparks, fxGlow);
  const trail = new Sprites(500, { falloff: 2.0, tailFade: 0.5 }); roomSet.add(trail);
  const fwLight = new THREE.PointLight(0xffffff, 0, 6, 2); roomSet.add(fwLight);
  const VIOLET = new THREE.Color(0.64, 0.6, 1.0);
  const fwSpot = new THREE.SpotLight(0xffffff, 0, 3.0, 0.36, 0.6, 1.6); roomSet.add(fwSpot); roomSet.add(fwSpot.target); /* the firework's light on his face; the room stays dark (Fable r2) */
  const screenFill = new THREE.PointLight(0xdfe8ff, 0, 1.8, 2); roomSet.add(screenFill); // the screen's light on his face beyond what the area light gives
  film.addSet('room', roomSet);
  stage.envFromScene('roomNight', room.envScene('night'), { size: 512, pos: [0, 1.0, -0.2] });
  stage.envFromScene('roomWarm', room.envScene('warm'), { size: 512, pos: [0, 1.0, -0.2] });

  // ---------------------------------------------------------------- inside the website
  const inside = buildInside({ makeTile: (id, o) => buildIconTile(id, o), makePanel: (id, o) => buildPlatformPanel(id, o), makeRing: (o) => buildRingLogo(o) });
  const insideSet = new THREE.Group(); insideSet.add(inside.group); film.addSet('inside', insideSet);
  stage.envFromScene('inside', inside.envScene(), { size: 512 });
  const S2 = S; // the same Siya moves between the sets (the root is re-parented each frame)

  initChoreo({ laptop, site, insideWorld: inside });
  film.debug = { siya: () => S, laptop, room, inside, siyaPose, planeAt, iconAt, plane, tiles: () => tiles, panels: () => panels, chairYaw, T: { T_POWER: 16.56, T_PLANE0, T_POP, T_BOOM, T_GONE, T_IN1, INSIDE_T0, SWIPES, TAPS },
    // camera clearance (tools/camclear.mjs): signed distances (m) from a world point to the things a lens must never enter
    colliders: (t) => { const P = siyaPose(t); const M = bodyMatrix(P, new THREE.Matrix4()); const Mi = M.clone().invert(); const inWorld = t >= INSIDE_T0;
      const box = (p, c, h) => { const q = [Math.abs(p.x - c[0]) - h[0], Math.abs(p.y - c[1]) - h[1], Math.abs(p.z - c[2]) - h[2]]; return Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)) + Math.min(Math.max(...q), 0); };
      const L = [{ name: 'siya', d: (p) => { const q = p.clone().applyMatrix4(Mi); const b = box(q, [0, SIYA_H / 2, 0], [0.28, SIYA_H / 2, 0.165]) - 0.0; return b * (P.scale ?? 1); } }];
      if (!inWorld) L.push({ name: 'room', d: (p) => Math.min(p.x - ROOM.x0, ROOM.x1 - p.x, p.y, ROOM.h - p.y, p.z - ROOM.z0, ROOM.z1 - p.z) * (p.z < ROOM.z0 - 0.2 ? -1 : 1) },
        { name: 'desk', d: (p) => box(p, [0, DESK.top - 0.2, (DESK.z0 + DESK.z1) / 2], [(DESK.x1 - DESK.x0) / 2, 0.2, (DESK.z1 - DESK.z0) / 2]) },
        { name: 'lid', d: (p) => { laptop.group.updateMatrixWorld(true); const R = laptop.screen.pageRect(); const q = p.clone().sub(R.center); return box(V(q.dot(R.right), q.dot(R.up), q.dot(R.normal)), [0, -0.01, -0.006], [0.165, 0.11, 0.008]); } },
        { name: 'lamp', d: (p) => p.distanceTo(LAMP) - 0.16 }, { name: 'shelf', d: (p) => box(p, [ROOM.x1 - 0.155, 0.87, 0.49], [0.155, 0.87, 0.49]) }, { name: 'floorlamp', d: (p) => { const fl = room.group.getObjectByName('floorLamp'); return fl ? p.distanceTo(V(fl.position.x, 1.48, fl.position.z)) - 0.2 : 9; } });
      else { const boxes = inside.group.children.filter((o) => /^(tile|panel)_/.test(o.name) && o.visible).map((o) => new THREE.Box3().setFromObject(o));
        L.push({ name: 'tiles', d: (p) => Math.min(...boxes.map((b) => (b.containsPoint(p) ? -0.01 : b.distanceToPoint(p)))) }); }
      return L; } };

  // ---------------------------------------------------------------- every frame
  const nightK = (t) => 1 - ss(BT(56), BT(66), t); // the room warms as the apps come out
  film.everyFrame(({ t, shot, frame, stage: st }) => {
    const camNow = shot.cam(clamp((t - shot.start) / shot.dur), t - shot.start, { t, lt: t - shot.start, u: clamp((t - shot.start) / shot.dur), shot, film, stage: st }).pos; /* this frame's lens, for near-lens fades and the firework's depth */
    const inWorld = t >= INSIDE_T0; const parent = inWorld ? insideSet : roomSet; if (S.root.parent !== parent) parent.add(S.root);
    const tf = clamp(frame / FPS, shot.start + 1e-4, shot.start + shot.dur - 1e-4); const P = siyaPose(t, { faceT: tf }); poseSiya(S, P);
    room.update({ t, snow: 1 }); if (room.chair && room.chair.userData.seat) room.chair.userData.seat.rotation.y = inWorld ? 0 : chairYaw(t); /* the stool turns with him */
    // laptop
    laptop.setOpen(lidOpen(t)); laptop.setPower(Math.max(powerPress(t), ss(16.6, 16.8, t) * 0.0) + (t > 16.6 ? 0.0001 : 0)); const sc = screenAt(t); laptop.screen.set(sc); laptop.screenLight.intensity *= 0.45; if (laptop.glass) laptop.glass.visible = !(shot.name === 'page' || shot.name === 'fun' || shot.name === 'boot' || (shot.name === 'enter' && t > E('enter', 5)));
    const pg = sc.on * (sc.desktop > 0.5 ? 1 : 0.3) * (1 - sc.game * 0.2);
    screenFill.position.copy(laptop.screen.pageRect().center).addScaledVector(laptop.screen.pageRect().normal, 0.12); screenFill.intensity = (0.5 * pg + 1.6 * sc.swirl + 0.8 * bump(t, BT(35), BT(36), 0.05)) * (inWorld ? 0 : 1);
    screenFill.color.setRGB(lerp(0.85, 1.0, sc.game), lerp(0.9, 0.78, sc.game), lerp(1.0, 0.5, sc.game));
    { const vk = ss(E('pull', 0.1), E('pull', 1.0), t); if (vk > 0) { screenFill.color.lerp(VIOLET, vk); screenFill.intensity = Math.max(screenFill.intensity, 1.4 * vk); laptop.screenLight.color.lerp(VIOLET, vk); } } /* the vortex is violet-blue from the first beat of pull (Fable r2) */
    // icons + aura
    tiles.forEach((g, i) => { const s = iconAt(i, t); g.visible = !!s.visible && !inWorld; if (!g.visible) { g.userData.aura.setStrength(0); return; } g.position.copy(s.p); g.quaternion.copy(s.q); g.scale.setScalar(s.scale); g.userData.aura.setStrength((0.45 * s.light + 2.5 * s.pop) * (1 - 0.7 * bump(t, T_BOOM - 0.25, E('glitter', 2.5), 0.3))); /* each pop throws a coloured wash on the room */
      const dc = g.position.distanceTo(camNow); if (dc < 0.6) g.scale.multiplyScalar(Math.max(0.001, ss(0.3, 0.6, dc))); /* never a tile at the lens (FAILURE_MODES 105, 197) */ });
    panels.forEach((g, i) => { const s = panelAt(i, t); g.visible = !!s.visible && !inWorld; if (!g.visible) return; g.position.copy(s.p); g.quaternion.copy(s.q); g.scale.setScalar(s.scale); if (g.userData.setGlow) g.userData.setGlow(s.glow);
      const dp = g.position.distanceTo(camNow); if (dp < 0.95) g.scale.multiplyScalar(Math.max(0.001, ss(0.5, 0.95, dp))); /* a 0.6 m panel never sweeps through the lens (siyacheck near_lens) */ });
    // the plane, its sparkle trail and the firework
    const pl = planeAt(t); plane.group.visible = pl.visible && !inWorld; trail.begin(); fxSparks.begin(); fxGlow.begin();
    if (pl.visible) { plane.group.position.copy(pl.p); plane.group.quaternion.copy(pl.q); plane.group.scale.setScalar(pl.scale); plane.setProp(pl.prop, pl.spin);
      if (t > T_POP) planeSparkles(trail, (tt) => { const s = planeAt(Math.max(T_POP, tt)); return { pos: s.p || pl.p, quat: s.q || pl.q }; }, t, { seed: 3, rate: 70, life: 0.6, cam: camNow }); }
    const age = t - T_BOOM; fwLight.intensity = 0; fwSpot.intensity = 0;
    if (age > -0.01 && !inWorld) { const C = planeAt(T_BOOM - 0.001).p || V(0, 1.8, -0.8); fireworkShow({ sparks: fxSparks, glow: fxGlow }, { center: C, age: Math.max(0, age), scale: 0.74, density: 1.7, beat: BT(1) - BT(0), seed: 7, cam: camNow });
      const fl = fireworkFlash(Math.max(0, age), { beat: BT(1) - BT(0) }); fwLight.position.copy(C); fwLight.intensity = 4 * fl.I; fwSpot.position.copy(C); fwSpot.target.position.copy(siyaPose(t).pos).add(V(0, 0.32, 0)); fwSpot.intensity = 12 * fl.I; fwSpot.color.setRGB(...fl.col); fwLight.color.setRGB(...fl.col); }
    trail.end(); fxSparks.end(); fxGlow.end();
    // the star lights his head at night; the moon dims a little as the room warms
    const dark = bump(t, T_BOOM - 0.25, E('glitter', 2.5), 0.3); /* the room goes dim for the firework (it needs the dark) */
    room.lights.moon.intensity = room.lights.moon.userData.base * (0.4 + 0.6 * nightK(t)) * (1 - 0.9 * dark); room.lights.fill.intensity = room.lights.fill.userData.base * (1 + 0.15 * (1 - nightK(t))) * (1 - 0.85 * dark);
    room.lights.fill.color.lerpColors(new THREE.Color(0x6f7cb4), new THREE.Color(0x8a6a5c), 1 - nightK(t));
    if (inWorld) inside.update({ t, cam: camNow });
  });
  room.lights.moon.userData.base = room.lights.moon.intensity; room.lights.fill.userData.base = room.lights.fill.intensity;

  // ---------------------------------------------------------------- cameras
  const out = (pos, look, lens, focus) => ({ pos, look, lens, roll: 0, focus: focus ?? pos.distanceTo(look), aperture: 0 });
  const camLab = (name, cam) => (u, lt, ctx) => { const f = globalThis.__camOv && globalThis.__camOv[name]; return f ? f(u, lt, ctx, { V, out, siyaPose, planeAt, laptop, ss, lerp }) : cam(u, lt, ctx); }; // tools: render.mjs --init "globalThis.__camOv = {...}"
  const head = (t) => { const P = siyaPose(t); return P.pos.clone().add(V(0, 0.27 * (P.scale ?? 1), 0)); };
  const pageCam = (lens = 40) => { laptop.setOpen(1); laptop.group.updateMatrixWorld(true); const R = laptop.screen.pageRect(); const vf = 2 * Math.atan(18 / lens); const d = (R.heightM / 2) / Math.tan(vf / 2);
    return { pos: R.center.clone().addScaledVector(R.normal, d), look: R.center.clone(), up: R.up.clone(), lens, d }; };
  const PAGE = pageCam(40); const PAGE_N = PAGE.pos.clone().sub(PAGE.look).normalize();
  // a camera in his own horizontal frame (+x = his left, +z = where he faces), so it follows the swivel chair; body bounces averaged out
  const bodyCam = (t, off0, off1, lookOff, lens, u) => { let pos = V(), f = V(); for (const dt of [-0.2, 0, 0.2]) { const B = bodyAt(t + dt); pos.add(B.pos); f.add(V(0, 0, 1).applyQuaternion(B.quat).setY(0).normalize()); }
    pos.multiplyScalar(1 / 3); f.setY(0).normalize(); const l = V(f.z, 0, -f.x); const k = ease.inOutSine(u); const o = off0.map((a, i) => lerp(a, off1[i], k));
    const at = (q) => pos.clone().addScaledVector(l, q[0]).add(V(0, q[1], 0)).addScaledVector(f, q[2]); return out(at(o), at(lookOff), lens); };
  const NIGHT = { env: 'roomNight', envIntensity: 0.55, exposure: 1.0, bloom: [0.18, 0.4, 0.85], mist: 0.03, grade: { grain: 0.012, vignette: 0.22, ca: 0.2, sat: 1.0, contrast: 1.02, lift: [0.012, 0.015, 0.03], gamma: [1, 1, 1], gain: [0.96, 0.98, 1.04], soft: 0.4 } };
  const WARM = { env: 'roomWarm', envIntensity: 0.32, exposure: 0.9, bloom: [0.16, 0.4, 1.05], mist: 0.012, grade: { grain: 0.01, vignette: 0.18, ca: 0.2, sat: 1.04, contrast: 1.03, lift: [0.02, 0.014, 0.01], gamma: [1, 1, 1], gain: [1.04, 1.0, 0.95], soft: 0.4 } };
  const BOOT = Object.assign({}, NIGHT, { exposure: 0.72, bloom: [0.1, 0.3, 1.3], grade: Object.assign({}, NIGHT.grade, { sat: 1.3 }) }); /* the boot ring reads in colour, not a white bloom */
  const PAGELOOK = { env: 'roomNight', envIntensity: 0.5, exposure: 1.0, bloom: [0.04, 0.25, 1.3], mist: 0.0, ao: 0.0001, aoStrength: 0, grade: { grain: 0.006, vignette: 0.05, ca: 0.0, sat: 1.02, contrast: 1.06, lift: [0, 0, 0], soft: 0.2 } };
  const INSIDE = { env: 'inside', envIntensity: 1.0, exposure: 0.92, bloom: [0.12, 0.4, 7.0], mist: 0.0, grade: { grain: 0.006, vignette: 0.12, ca: 0.12, sat: 1.25, contrast: 1.16, lift: [-0.01, -0.01, -0.005], soft: 0.3 } };
  const moonAir = (k = 1) => ({ density: 0.035 * k, haze: [0.004, 0.005, 0.009], noise: 2.2, wind: [0.02, 0.006, 0.01], floor: [0, 0.4], maxDist: 6, g: 0.6, speck: 0.5,
    lights: [{ type: 'spot', pos: V(0, 1.35, ROOM.z0).addScaledVector(MOON_DIR, 2.2).toArray(), dir: MOON_DIR.clone().negate().toArray(), color: [0.55, 0.66, 1.0], intensity: 1.6 * k, cosOuter: Math.cos(0.42), cosInner: Math.cos(0.3), range: 8 }] });
  const shot = (name, look, o) => film.shot(Object.assign({ sets: ['room'], breathe: 0.5, shutter: 0.5, aoStrength: 0.55, minSamples: 4 }, look, { name, dur: DUR[name] }, o, o.cam ? { cam: camLab(name, o.cam) } : {}));
  const titleTex = titleCard(); const overlayTitle = (u, lt) => ({ tex: titleTex, alpha: ss(0.35, 1.0, lt) * (1 - ss(DUR.title - 0.45, DUR.title - 0.05, lt)) });

  const C = { THREE, V, out, head, lerp, ss, ease, clamp, E, BT, DUR, NIGHT, WARM, PAGELOOK, BOOT, INSIDE, PAGE, moonAir, bodyCam, siyaPose, bodyAt, planeAt, iconAt, laptop, inside, room, SIYA_SEAT, LAPTOP, DESK, WINDOW, ROOM, LAMP, MOON_DIR, INSIDE_T0, T_IN1, overlayTitle, shot, film, FPS, camLab };
  roomShots(C); /* 1-18: snow .. click (cams_room.js) */
  // 19 takeoff: across the screen: the plane's nose pushes out of the game, Siya leans in
  shot('takeoff', WARM, { fstop: 4, objMotion: true, samples: 10, los: false, cam: (u) => { const k = ease.inOutSine(u); const pos = V(0.62, 1.05, -0.62).lerp(V(0.56, 0.98, -0.68), k); return out(pos, V(0.0, 0.56, -0.98), 35); } }); /* from his right, above the desk: the plane grows out of the game towards his face */
  // 20 burst: it pops out and zooms over his head, he spins on his stool after it
  shot('burst', WARM, { objMotion: true, samples: 12, cam: (u, lt, ctx) => { const pos = V(-0.74, 0.8, -0.98).lerp(V(-0.7, 0.86, -0.9), ease.inOutSine(u)); const s = planeAt(ctx.t); const base = V(0, 0.75, -0.85); return out(pos, s.visible ? base.lerp(s.p, 0.6) : base, 18); } }); /* from the window side: the screen in profile, the pop, his flinch, the plane up over him */
  // 21 chase: behind the plane across the room
  const roomClamp = (p) => { p.x = clamp(p.x, ROOM.x0 + 0.12, ROOM.x1 - 0.12); p.y = clamp(p.y, 0.25, ROOM.h - 0.1); p.z = clamp(p.z, ROOM.z0 + 0.12, ROOM.z1 - 0.12); return p; };
  shot('chase', WARM, { objMotion: true, samples: 12, los: false, cam: (u, lt, ctx) => { const s = planeAt(ctx.t); const h = head(ctx.t); const f = V(0, 0, 1).applyQuaternion(s.q).setY(0).normalize(); const inw = h.clone().sub(s.p).setY(0).normalize(); const pos = roomClamp(s.p.clone().addScaledVector(inw, -0.6).addScaledVector(f, -0.25).add(V(0, 0.32, 0))); pos.x = Math.min(pos.x, 1.08); /* clear of the wall shelf and its globe (FAILURE_MODES 243) */ return out(pos, s.p.clone().lerp(h, 0.4), 20, pos.distanceTo(s.p)); } }); /* outside the turn, over the wing: the plane banks round him, Siya below inside the turn watching */
  // 22 topdown: from up by the ceiling: the plane circles, Siya small at his desk, looking up
  shot('topdown', WARM, { objMotion: true, samples: 12, los: false, cam: (u, lt, ctx) => { const s = planeAt(ctx.t); const pos = s.p.clone().add(V(0, 0.78, 0.22)); pos.y = Math.min(pos.y, ROOM.h - 0.14); return out(pos, s.p.clone().add(V(0, -0.4, -0.38)), 20, pos.distanceTo(s.p)); } }); /* a drone over the plane, the window at the top of frame: the room from the air, Siya below */
  // 23 loop: side-on to the loop in the middle of the room
  shot('loop', WARM, { objMotion: true, samples: 16, cam: (u, lt, ctx) => { const s = planeAt(ctx.t); const c = V(-0.62, 1.42, 0.82); const p = s.visible ? s.p.clone() : c.clone(); const pos = c.clone().add(V(1.15, -0.05, 0.22)).addScaledVector(p.clone().sub(c), 0.3); return out(pos, c.clone().lerp(p, 0.55), 26, pos.distanceTo(p)); } }); /* closer, tracking: the plane stays big, the room wheels round behind the loop */
  // 24 cheer: in front of him (above the desk): arms up, laughing; the plane zips round behind him
  shot('cheer', WARM, { objMotion: true, samples: 10, cam: (u, lt, ctx) => { const pos = V(0.42, 0.98, 0.22).lerp(V(0.34, 0.95, 0.12), u); return out(pos, head(ctx.t).add(V(0, 0.12, 0)), 22); } });
  // 25 roll: the plane rolls along the window, then climbs above the desk
  shot('roll', WARM, { objMotion: true, samples: 12, cam: (u, lt, ctx) => { const pos = V(-0.62, 1.2, 0.3).lerp(V(-0.55, 1.24, 0.38), u); const s = planeAt(ctx.t); return out(pos, V(0.25, 1.45, 0.9).lerp(s.visible ? s.p : V(0, 1.6, 0.5), 0.8), 22, 1.0); } }); /* close to the roll across the back of the room */
  // 26 boom: low, past his upturned face, the firework above the desk
  shot('boom', Object.assign({}, WARM, { exposure: 0.55, envIntensity: (u, lt, t) => lerp(0.32, 0.08, bump(t, T_BOOM - 0.25, E('glitter', 2.5), 0.3)) }), { objMotion: true, samples: 12, cam: (u) => { const k = ease.inOutSine(u); return out(V(-0.1, 0.34, 0.66).lerp(V(-0.08, 0.36, 0.6), k), V(-0.22, 1.32, -0.1).lerp(V(-0.25, 1.38, -0.05), k), 18); } }); /* low in front of him: his upturned face, the plane climbs in from the right and bursts over him on beat 120 in a dark room */
  // 27 glitter: the music drops out; glitter drifts down, he catches some on his glove
  shot('glitter', Object.assign({}, WARM, { envIntensity: (u, lt, t) => lerp(0.32, 0.08, bump(t, T_BOOM - 0.25, E('glitter', 2.5), 0.3)) }), { fstop: 2.4, cam: (u, lt, ctx) => bodyCam(ctx.t, [0.36, 0.98, 0.78], [0.34, 0.95, 0.74], [-0.08, 0.36, 0.2], 26, u) }); /* the quiet bar: his yaw holds, the camera barely moves; high from his left front, clear of the cupped right hand */
  // 28 pull: the screen turns into a vortex; everything streams into it; he grips the desk
  shot('pull', WARM, { objMotion: true, samples: 10, cam: (u, lt, ctx) => { const pos = V(0.22, 0.86, -1.17).lerp(V(0.17, 0.83, -1.16), ease.inOutSine(u)); return out(pos, head(ctx.t).add(V(0, -0.04, 0)), 24); } }); /* from behind the lid: the vortex yanks him round to face it (and us); his face lit violet, the icons stream past into the screen */
  // 29 sucked: he stretches and zips into the screen; the camera dives after him into the light
  shot('sucked', WARM, { objMotion: true, samples: 12, flashOut: 0.12, flashColor: 0xfff6e8, cam: (u) => { const k = ease.inCubic(ss(0.78, 1.0, u)); const side = V(1.22, 1.0, -0.42).lerp(V(1.14, 0.96, -0.48), ease.inOutSine(u)), front = PAGE.look.clone().addScaledVector(PAGE_N, 0.14); const pos = side.lerp(front, k); return out(pos, V(-0.02, 0.6, -0.9).lerp(PAGE.look.clone(), k), lerp(22, 32, k)); } }); /* wide from his right: the stretch and the zip into the screen; then the camera dives into the vortex after him */
  insideShots(C); /* 30-34: tunnel .. title (cams_inside.js) */
  // ---------------------------------------------------------------- sound cues (film time) for the mix
  film.cue(0, 'music', { until: FILM_END });
  film.cue(T_GONE, 'zip', {}); film.cue(16.56, 'click', { kind: 'power' }); film.cue(BT(35), 'chime', {}); film.cue(BT(36), 'whoosh', { kind: 'on' });
  ICON_T.forEach((t, i) => film.cue(t, 'pop', { i })); PANEL_T.forEach((t, i) => film.cue(t, 'glass', { i }));
  film.cue(T_POP, 'whoosh', { kind: 'plane' }); film.cue(T_PLANE0, 'prop', { until: T_BOOM }); film.cue(T_BOOM, 'firework', {});
  film.cue(E('pull', 0), 'vortex', { until: T_GONE }); film.cue(INSIDE_T0, 'whoosh', { kind: 'in' }); film.cue(T_IN1, 'land', {}); film.cue(E('title', 2.45), 'twinkle', {});
  SWIPES.forEach((b) => film.cue(BT(b), 'swipe', {})); TAPS.forEach((b) => film.cue(BT(b), 'click', { kind: 'tap' }));
  [141, 142, 143, 144, 145, 146, 147].forEach((b, i) => film.cue(BT(b), 'whoosh', { kind: 'pass', pan: [0.3, -0.35, 0.45, 0.1, 0.25, -0.5, 0.35][i] })); /* the app tiles slide past him on the beat */
  [149, 151, 153, 155].forEach((b, i) => film.cue(BT(b), 'glass', { i, soft: true })); /* the platform panels pass with the same glass ring they had in the room */
  film.meta.warnings = []; for (const tp of TELEPORTS) { const d = Math.min(...CUTS.map(([n]) => Math.abs(START[n] - tp))); if (d > 1 / 60) film.meta.warnings.push(`teleport at ${tp.toFixed(3)} is ${d.toFixed(3)} s from a cut`); }
  if (Math.abs(film.duration - FILM_END) > 0.01) console.warn('duration', film.duration, 'vs', FILM_END);
  return film;
}

// the end title: the Siyaya Digital mark and wordmark, the site's tagline, the address (the site's own type colours)
function titleCard() {
  const W = 1080, H = 1920; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.clearRect(0, 0, W, H);
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  drawRingLogo(g, W / 2 - 250, 330, 38, { dots: 16, dot: 15 });
  g.fillStyle = '#1d1d1f'; g.font = `700 92px ${FONT}`; if ('letterSpacing' in g) g.letterSpacing = '-2px'; g.textAlign = 'left'; g.fillText('Siyaya Digital', W / 2 - 190, 362);
  g.textAlign = 'center'; g.font = `650 58px ${FONT}`; g.fillStyle = '#1d1d1f'; g.fillText('Software for companies.', W / 2, 470); g.fillStyle = '#86868b'; g.fillText('And for the fun of it.', W / 2, 540);
  g.font = `500 40px ${FONT}`; if ('letterSpacing' in g) g.letterSpacing = '0px'; g.fillStyle = '#0071e3'; g.fillText('siyaya-digital.com', W / 2, 1760);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
