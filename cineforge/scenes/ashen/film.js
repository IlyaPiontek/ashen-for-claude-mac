// ASHEN by Claude.ai — a CineForge film (v3). 16:9, 58.6 s, cut to an Artlist score (Lyria 3 Pro, 120.01 BPM, refit to 2 ms).
// Out of black the sun crests a raw slab of forged steel; it flies at the lens. Three ships drop out of warp, scan it and carve it
// with lasers into the ASHEN logo, "by Claude.ai" engraved on its plinth. The ships get the alarm, light their burners, blast over
// the lens and jump; the camera turns round: a black hole. Its tide drags the logo past us, cracks it, and on the dark hit rips it
// apart from the N end to the emblem; the shards stream into the hole and die at its rim. The date arrives in steel, cracks, and its
// letters are torn off one by one into the hole; we push into the shadow. One clock: shots start on beats (beats.js); everything that moves is a
// function of film time (choreo.js); every hit the lens takes is on the music (cams.js quake/pulse).
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { spaceSky, bakeSpaceEnv, sunLight } from '../../engine/space.js';
import { FPS, FILM_END, DUR, BT, pulse } from './beats.js';
import { SUN_DIR, BH, SHIPS, FACE_Z, CRUST, LETTERS, EMBLEM, triPts, PLINTH_POLY } from './layout.js';
import { shipAt, beamAt, logoAt, dateAt, pieceMotion, warpState, DATE, T_X, DISK_N, allCuts, along, CRUST_PIECES, ENGRAVE_PLAN, SWEEP_PLAN, engravePoint, sweepPoint,
  SCAN, alarmAt, alarmPhase, pullK, T_JUMP, T_WHEEL, face } from './choreo.js';
import { addShots, SHIP_LOCAL, FINALE_SHOTS, SHAT_END, DATE_C } from './cams.js';
import { buildMonolith } from './monolith.js';
import { blockingBlock } from './blocking.js';
import { buildShip } from './ship.js';
import { makeFX } from './spacefx.js';
import { clamp, lerp, smoothstep as ss, rng } from '../../engine/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const META = { name: 'ashen', version: 'v3', title: 'ASHEN by Claude.ai', size: [1920, 1080], samples: 6, mbps: 24, fixShots: [], test: [BT(80), BT(96)] };
const KERF_FX = true;

export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  const stage = new Stage({ width, height, toneMapping: THREE.AgXToneMapping, exposure: 1.0 });
  stage.camera.near = 0.1; stage.camera.far = 40000; stage.prevCam.near = 0.1; stage.prevCam.far = 40000;
  const film = new Film(stage, { fps: FPS }); film.meta = Object.assign({}, META, { size: [width, height] }); film.mbPerSample = false;
  const world = new THREE.Group(); film.addSet('world', world);
  const ASPECT = width / height;

  // ---------------------------------------------------------------- deep space, one hard sun, the reflections
  const sky = spaceSky({ sunDir: SUN_DIR }); world.add(sky);
  const sun = sunLight({ sunDir: SUN_DIR, intensity: 3.4 }); sun.castShadow = true; world.add(sun, sun.target);
  { const c = sun.shadow.camera; c.left = -62; c.right = 62; c.top = 46; c.bottom = -46; c.near = 1; c.far = 1200; c.updateProjectionMatrix(); sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04; }
  const fill = new THREE.HemisphereLight(0x1e2a3c, 0x161c26, 0.08); world.add(fill);
  const diskKey = new THREE.DirectionalLight(0xffc89a, 0); const starRim = new THREE.DirectionalLight(0x9db6ff, 0); const heroRim = new THREE.DirectionalLight(0xdfe8ff, 0); const camFill = new THREE.DirectionalLight(0xc8ccd4, 0);
  for (const l of [diskKey, starRim, heroRim, camFill]) { l.castShadow = false; world.add(l, l.target); }
  const sweepL = new THREE.PointLight(0xe4ecff, 0, 0, 2); sweepL.castShadow = false; world.add(sweepL);   /* the reveal's light sweep across the logo */
  const alarmL = new THREE.PointLight(0xff2a14, 0, 6, 2); alarmL.castShadow = false; world.add(alarmL);   /* the cockpit's red alarm wash */
  const kicker = new THREE.DirectionalLight(0xcfe0ff, 0); kicker.castShadow = false; world.add(kicker, kicker.target);   /* v3 r1 (the producer: "very flat"): a cool rim on the raw block's top and end edges */
  const ripL = new THREE.PointLight(0xfff1dc, 0, 0, 2); ripL.castShadow = false; world.add(ripL);   /* the dark hit: white-hot from the N end */
  const jumpL = new THREE.DirectionalLight(0xbfe4ff, 0); jumpL.castShadow = false; world.add(jumpL, jumpL.target);   /* each jump's flash lights the logo */
  const polishL = new THREE.PointLight(0xffffff, 0, 30, 2); polishL.castShadow = false; world.add(polishL);   /* the polishing front racing along the letters (sweep) */
  bakeSpaceEnv(stage, { name: 'space' });
  bakeSpaceEnv(stage, { name: 'spaceBH', blackHole: { pos: BH.pos, rs: BH.rs, diskIn: BH.diskIn, diskOut: BH.diskOut, diskNormal: DISK_N, at: [-30, 5, 200] } });

  // ---------------------------------------------------------------- the block (carved into the logo), the ships, the effects
  let M;
  try { M = await buildMonolith(); }
  catch (e) { console.error('ASHEN: monolith failed, using the blocking block', e); const B = blockingBlock(); M = { group: B.group, logo: B.logo, pieces: B.pieces, U: { uTime: { value: 0 }, uLogoHeat: { value: 0 } }, blocking: true }; }
  world.add(M.group); if (M.logo.parent !== M.group) world.add(M.logo); if (M.cleanLogo && !M.cleanLogo.parent) world.add(M.cleanLogo);
  if (M.U && M.U.uScanT) M.U.uScanT.value.set(BT(SCAN.b0), BT(SCAN.b1));
  const ships = SHIPS.map((s, i) => { const g = buildShip(i); world.add(g); return g; });
  SHIP_LOCAL.eye.copy(ships[0].userData.eye); SHIP_LOCAL.muzzle.copy(ships[0].userData.muzzle);
  const fx = makeFX({ maxSprites: 12000 }); world.add(fx.group);
  const spot = SHIPS.map(() => { const l = new THREE.PointLight(0xffa860, 0, 60, 2); l.castShadow = false; world.add(l); return l; });
  const muzzleLight = SHIPS.map(() => { const l = new THREE.PointLight(0xffc890, 0, 24, 2); l.castShadow = false; world.add(l); return l; });
  const burnLight = SHIPS.map(() => { const l = new THREE.PointLight(0xa9c6ff, 0, 70, 2); l.castShadow = false; world.add(l); return l; });   /* afterburner glare on hulls and logo */
  const date = await dateCard(DATE.text); world.add(date);

  // the logo's death: shatter.js (cracks, shards, trails); a blocking stand-in until it exists (the animatic)
  let SHT = null, SHD = null, SDT = null; let storyT = (t) => (t >= T_X ? storyClock(t, T_X) : t);   /* the slow-motion clock after the dark hit (the shards, the disk, the dust) */
  const LX = logoAt(T_X); const BHX = { pos: BH.pos, rs: BH.rs, diskN: DISK_N };   /* constant objects: shatter.js rebuilds its paths when these change */

  const JOBS = SHIPS.map((S, i) => {
    const L = allCuts().filter((c) => c.ship === i).map((c, k) => ({ t0: BT(c.b0), t1: BT(c.b1), at: (f) => along(c.path, f), kind: 'cut', seed: 100 * (i + 1) + k, cut: c }));
    if (ENGRAVE_PLAN.ship === i) L.push({ t0: BT(ENGRAVE_PLAN.b0), t1: BT(ENGRAVE_PLAN.b1), at: engravePoint, kind: 'engrave', seed: 990 + i });
    if (SWEEP_PLAN.ships.includes(i)) L.push({ t0: BT(SWEEP_PLAN.b0), t1: BT(SWEEP_PLAN.b1), at: (f) => sweepPoint(i, f), kind: 'sweep', seed: 980 + i });
    return L.sort((a, b) => a.t0 - b.t0);
  });
  const faceAt = (j, t) => { const f = clamp((t - j.t0) / (j.t1 - j.t0)); const [u, v] = j.at(f); return V(u, v, FACE_Z); };
  const jobPoint = (j, t) => { if (t <= j.t1) return faceAt(j, t); const vEnd = faceAt(j, j.t1).sub(faceAt(j, j.t1 - 0.5)).multiplyScalar(2); return faceAt(j, j.t1).addScaledVector(vEnd, t - j.t1); };
  const jobVel = (j, t) => { const ta = Math.min(t, j.t1), tb = Math.max(j.t0, ta - 0.5); if (ta - tb < 1e-3) return V(); return faceAt(j, ta).sub(faceAt(j, tb)).divideScalar(ta - tb); };
  const NZ = [0, 0, 1];
  // the slab cut lines (for the release bursts)
  const SLAB_LINE = { top: [face(-40.6, CRUST.top), face(40.6, CRUST.top), V(0, 0.35, 1)], bottom: [face(-40.6, CRUST.bottom), face(40.6, CRUST.bottom), V(0, -0.35, 1)],
    right: [face(CRUST.right, CRUST.top), face(CRUST.right, CRUST.bottom), V(0.35, 0, 1)], left: [face(CRUST.left, CRUST.top), face(CRUST.left, CRUST.bottom), V(-0.35, 0, 1)] };

  film.debug = { shipAt, beamAt, logoAt, M, ships, fx, SHT };
  const boxSD = (p, h) => { const qx = Math.abs(p.x) - h[0], qy = Math.abs(p.y) - h[1], qz = Math.abs(p.z) - h[2]; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0); };
  film.debug.colliders = (t) => {
    const C = []; const L = logoAt(t);
    if (L.visible) { const qi = L.quat.clone().invert(); const sm = Math.min(L.scale.x, L.scale.y, L.scale.z);
      C.push({ name: 'block', d: (p) => boxSD(p.clone().sub(L.pos).applyQuaternion(qi).divide(L.scale), t < BT(42) ? [40, 15, 5] : [37.2, 10.4, 5]) * sm }); }
    for (const c of CRUST_PIECES) { const [u0, u1, v0, v1] = c.rect; const ctr = V((u0 + u1) / 2, (v0 + v1) / 2, 0); const m = pieceMotion(c, t, ctr); if (m.attached) continue; const qi = m.quat.clone().invert(); const P = ctr.clone().add(m.pos); const h = [(u1 - u0) / 2, (v1 - v0) / 2, 5];
      C.push({ name: 'crust_' + c.name, d: (p) => boxSD(p.clone().sub(P).applyQuaternion(qi), h) }); }
    SHIPS.forEach((S, i) => { const s = shipAt(i, t); if (!s.visible || t > (s.jumpOut ?? 1e9)) return; const qi = s.quat.clone().invert();
      C.push({ name: 'ship' + (i + 1), d: (p) => { const q = p.clone().sub(s.pos).applyQuaternion(qi); return Math.max(boxSD(q.clone().sub(V(0, 0.25, -0.8)), [1.4, 1.25, 8.4]), -boxSD(q.clone().sub(V(0, 1.4, -3.1)), [1.0, 0.9, 1.7])); } }); });
    return C;
  };
  const RIDE_PIECE = M.pieces.length ? M.pieces.reduce((a, p) => { const r = (q) => { if (!q.mesh.geometry.boundingSphere) q.mesh.geometry.computeBoundingSphere(); return q.mesh.geometry.boundingSphere.radius; }; return r(p) < r(a) ? p : a; }, M.pieces[0]) : null;
  const camAt = (shot, t) => shot.cam(clamp((t - shot.start) / shot.dur), t - shot.start, { t, lt: t - shot.start, u: clamp((t - shot.start) / shot.dur), shot, film, stage });
  // the date card's transform at the moment it breaks (shatter.js flies its pieces from there)
  let DX = null; const dateXfAt = () => { if (DX) return DX; const dShot = film.shots.find((s) => s.name === 'date'); const c = camAt(dShot, DATE.tX);
    const pc = new THREE.PerspectiveCamera(); pc.position.copy(c.pos); pc.up.set(0, 1, 0); pc.lookAt(c.look); if (c.roll) pc.rotateZ(c.roll);
    const dir = BH.pos.clone().sub(c.pos).normalize(); const wd = 0.75 * 700 * (35 / c.lens); DX = { pos: c.pos.clone().addScaledVector(dir, 700), quat: pc.quaternion.clone(), scale: V(wd / 8, wd / 8, 1) }; return DX; };
  // the sun behind the block's silhouette (the crest): how much of its disc clears the slab, seen from p
  const RAW = [40, 15, 5]; const sunClear = (p) => { let m = 1e9; for (let l = 0; l < 260; l += 0.8) { const q = p.clone().addScaledVector(SUN_DIR, l); m = Math.min(m, boxSD(q, RAW)); if (m < -1) break; } return ss(-0.08, 0.5, m); };

  film.everyFrame(({ t, shot, stage: st }) => {
    const clip = shot.clip || [0.1, 40000]; for (const c of [st.camera, st.prevCam]) { c.near = clip[0]; c.far = clip[1]; }
    const cam = camAt(shot, t); const camPos = cam.pos; const camV = camAt(shot, t + 0.02).pos.sub(camPos).multiplyScalar(50);
    const LC = { cam: { pos: camPos, look: cam.look }, lens: cam.lens, aspect: ASPECT, roll: cam.roll || 0, t };
    fx.begin({ cam: { pos: camPos, look: cam.look } });
    const fin = FINALE_SHOTS.has(shot.name);

    // ---- the block: the shader's clock, the freed pieces, the logo
    M.U.uTime.value = t;
    for (const p of M.pieces) { const m = pieceMotion(p.def, t, p.centre);
      p.mesh.quaternion.copy(m.quat);
      if (M.blocking) p.mesh.position.copy(p.centre).add(m.pos); else p.mesh.position.copy(p.centre).add(m.pos).sub(p.centre.clone().applyQuaternion(m.quat));
      p.mesh.visible = t < BT(80); }   /* from the reveal on, the logo alone */
    // the ride (b86-87): one freed slab tumbles in from behind ship 1, past its right wing (b86.5) and by the lens (Fable r1)
    if (shot.name === 'ride' && M.pieces.length && !M.blocking) { const p = RIDE_PIECE; const S0 = shipAt(0, t); const f = clamp((t - BT(86.2)) / (BT(86.98) - BT(86.2)));
      const P0 = V(5, 2, 18), P1 = V(8.5, 0.5, 0), P2 = V(15, -8.5, -28);   /* the smallest freed piece, passing ~6 m off the lens */ const lp = P0.multiplyScalar((1 - f) * (1 - f)).addScaledVector(P1, 2 * (1 - f) * f).addScaledVector(P2, f * f);
      const q = new THREE.Quaternion().setFromAxisAngle(V(0.4, 1, 0.3).normalize(), 7 * f).premultiply(S0.quat);
      p.mesh.visible = f > 0 && f < 1; p.mesh.quaternion.copy(q); p.mesh.position.copy(lp.applyQuaternion(S0.quat).add(S0.pos)).sub(p.centre.clone().applyQuaternion(q)); }
    const L = logoAt(t); const clean = !!M.cleanLogo && t >= BT(80);
    for (const [g, on] of [[M.logo, !clean], [M.cleanLogo, clean]]) { if (!g) continue; g.visible = L.visible && on; g.position.copy(L.pos); g.quaternion.copy(L.quat); g.scale.copy(L.scale); }
    M.U.uLogoHeat.value = 0;
    sun.target.position.copy(L.visible ? L.pos : V(-36, 0, 228)); sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 500); sun.target.updateMatrixWorld();
    // the shards (shatter.js or the blocking stand-in): cracks before T_X, the burst and the spiral after
    if (SHT) SHT.update(t, { logoXf: L, logoAtX: LX, cam: { pos: camPos, look: cam.look, lens: cam.lens, height }, bh: BHX });
    // ---- lights: the disk's warm key and a cool rim once the hole is in play; the reveal's back rim and its light sweep
    { const kf = fin ? ss(BT(89.5), BT(91.5), t) : 0; const at = L.visible ? L.pos : V(-36, 0, 228); const toBH = BH.pos.clone().sub(at).normalize();
      diskKey.intensity = 4.2 * kf; diskKey.position.copy(at).addScaledVector(toBH, 400); diskKey.target.position.copy(at); diskKey.target.updateMatrixWorld();
      const toCam = camPos.clone().sub(at).normalize(); const hf = fin ? ss(BT(90.9), BT(91.4), t) * (1 - ss(BT(93.5), BT(95), t)) : 0;   /* Fable r2: at the hit the sun and the disk light the logo's back; a front fill holds its faces mid-grey */
      camFill.intensity = shot.name === 'reveal' ? 0.6 : Math.max(0.45 * kf, 1.4 * hf); if (M.U && M.U.uFinMetal) M.U.uFinMetal.value = 1 - 0.25 * hf; camFill.position.copy(at).addScaledVector(toCam, 400); camFill.target.position.copy(at); camFill.target.updateMatrixWorld();
      starRim.intensity = 1.1 * kf; starRim.position.copy(at).addScaledVector(V(-0.75, 0.55, 0.0).normalize(), 400); starRim.target.position.copy(at); starRim.target.updateMatrixWorld();
      const wS = ss(BT(80.3), BT(80.6), t) * (1 - ss(BT(83.2), BT(83.9), t)); sun.intensity = 3.4 * (1 - 0.45 * wS);   /* the sweep needs a darker logo to read: the sun dims under it */
      const rev = shot.name === 'reveal' ? 1 : shot.name === 'sweep' ? 0.9 : 0; heroRim.intensity = 2.6 * rev * (1 - 0.5 * wS); heroRim.position.copy(at).addScaledVector(V(-0.35, 0.62, -0.7).normalize(), 400); heroRim.target.position.copy(at); heroRim.target.updateMatrixWorld();
      if (shot.name === 'ride') { const s0 = shipAt(0, t); camFill.intensity = 0.9; camFill.position.copy(s0.pos).addScaledVector(camPos.clone().sub(s0.pos).normalize(), 400).add(V(0, 120, 0)); camFill.target.position.copy(s0.pos); camFill.target.updateMatrixWorld(); }   /* the backlit front three-quarter needs a key on the nose */
      if (shot.name === 'near2') { const s1 = shipAt(1, t); heroRim.intensity = 2.2; heroRim.position.copy(s1.pos).addScaledVector(s1.pos.clone().sub(camPos).normalize(), 300).add(V(0, 150, 0)); heroRim.target.position.copy(s1.pos); heroRim.target.updateMatrixWorld(); }   /* ship 2 rimmed against space (Fable r1) */
      const sw = (t - BT(80.5)) / (BT(83.5) - BT(80.5));   /* peaks on b82 */ sweepL.intensity = shot.name === 'reveal' && sw > -0.05 && sw < 1.1 ? 1400 * Math.sin(Math.PI * clamp(sw, 0, 1)) : 0; sweepL.position.set(lerp(-62, 62, clamp(sw, 0, 1)), -4, 14); }

    { const raw = t < BT(80); const bc = L.visible ? L.pos : V(); const toCam = camPos.clone().sub(bc).setY(0).normalize();
      kicker.intensity = raw ? 2.4 : 0; kicker.position.copy(bc).addScaledVector(toCam, -300).add(V(-120, 260, 0)); kicker.target.position.copy(bc); kicker.target.updateMatrixWorld(); }
    { const tj = T_JUMP.map((tt, i) => [t - tt, i]).filter(([d]) => d >= -0.01 && d < 0.6); jumpL.intensity = 0;
      for (const [d, i] of tj) { const s0 = shipAt(i, T_JUMP[i] - 0.001); jumpL.color.setHex(SHIPS[i].accent); jumpL.intensity = Math.max(jumpL.intensity, 4.5 * Math.exp(-Math.max(0, d) / 0.14)); jumpL.position.copy(s0.pos); jumpL.target.position.copy(L.visible ? L.pos : V()); jumpL.target.updateMatrixWorld(); } }
    // ---- the ships, their beams, the sparks where they cut, the warps, the burners
    const al = alarmAt(t), ap = alarmPhase(t); const kp = Math.min(1.4, pulse(t, 28, 79.5, 0.09));   /* the beams flare on every kick of the drive */
    alarmL.intensity = 0;
    SHIPS.forEach((S, i) => {
      const s = shipAt(i, t); const g = ships[i]; const w = warpState(i, t);
      g.visible = !!s.visible; if (g.visible) { g.position.copy(s.pos); g.quaternion.copy(s.quat); }
      const b = beamAt(i, t); const firing = b.on && g.visible ? 1 : 0;
      const arriveStretch = w.arrived ? Math.exp(-w.tau / (i === 1 ? 0.035 : 0.07)) : 1;   /* ship 2 slams to a stop at the lens: its warp glow must clear fast */ const leaveStretch = s.jumpOut ? ss(s.jumpOut - 0.22, s.jumpOut, t) : 0;
      g.userData.setState({ t, firing, warp: Math.max(arriveStretch, leaveStretch), leaving: clamp((s.leaving || 0) / 1.2), boost: s.boost || 0, alarm: al, alarmPhase: ap });
      if (g.userData.helmet) g.userData.helmet.visible = !g.visible || g.userData.eye.clone().applyQuaternion(s.quat).add(s.pos).distanceTo(camPos) > 1.0;   /* no helmet round the lens when we ride at the pilot's eye */
      { const cast = Math.max(arriveStretch, leaveStretch) < 0.05; if (g.userData._cast !== cast) { g.traverse((o) => { if (o.isMesh && o.userData._c0 === undefined) o.userData._c0 = o.castShadow; if (o.isMesh) o.castShadow = cast && o.userData._c0; }); g.userData._cast = cast; } }
      spot[i].intensity = 0; muzzleLight[i].intensity = 0; burnLight[i].intensity = 0;
      if (g.visible && s.boost > 0.02) { const eg = g.userData.engineGlow ? g.userData.engineGlow() : null; const lp = (eg && eg.pos ? eg.pos.clone() : V(0, 0, 8.5)).add(V(0, 0, 5));   /* in the plume, off the hull: the hull is not blown out */
        burnLight[i].position.copy(lp.applyQuaternion(s.quat).add(s.pos)); burnLight[i].intensity = 650 * s.boost * (0.92 + 0.08 * Math.sin(t * 53 + i)); }
      if (i === 2 && shot.name === 'alarm' && al > 0) { alarmL.position.copy(V(0, 1.6, -3.3).applyQuaternion(s.quat).add(s.pos)); alarmL.intensity = 3.5 * al * (ap < 0.35 ? 1 : 0.15); }
      if (firing) { const from = g.userData.muzzle.clone().applyQuaternion(s.quat).add(s.pos); fx.beam(from, b.to, { t, power: (b.kind === 'cut' ? 1 : 0.75) * (1 + 0.55 * kp), seed: i + 1, cam });
        muzzleLight[i].position.copy(from); muzzleLight[i].intensity = (shot.name.startsWith('pov') ? 12 : 70) * (0.9 + 0.1 * Math.sin(t * 61 + i)); }
      for (const j of JOBS[i]) { if (t < j.t0 || t > j.t1 + 2.6) continue;
        const P = jobPoint(j, t); const from = g.userData.muzzle.clone().applyQuaternion(s.quat).add(s.pos);
        const imp = fx.impact(P, NZ, { t, power: (j.kind === 'cut' ? 1 : j.kind === 'engrave' ? 0.55 : 0.4) * (1 + 0.45 * kp), seed: j.seed, cam, vel: jobVel(j, t), dir: P.clone().sub(from).normalize(), tOn: j.t0, tOff: j.t1 });
        if (imp && imp.live > 0.01 && imp.light.intensity * 18 > spot[i].intensity) { spot[i].position.set(...imp.light.pos); spot[i].color.setHex(imp.light.color); spot[i].intensity = imp.light.intensity * 18; spot[i].distance = 40; } }
      if (KERF_FX) for (const j of JOBS[i]) { if (j.kind !== 'cut' || t < j.t0 || t > j.t1 + 6.5) continue;
        const f = clamp((t - j.t0) / (j.t1 - j.t0)); const n = Math.max(2, Math.ceil(pathLen(j.cut.path) * f / 0.5)); const pts = [], ts = [];
        for (let k = 0; k <= n; k++) { const fk = f * k / n; const [u, v] = along(j.cut.path, fk); pts.push([u, v, FACE_Z]); ts.push(lerp(j.t0, j.t1, fk)); }
        fx.kerf(pts, ts, t, { normal: NZ, seed: j.seed, width: 0.03, cool: 1e-4, cam }); }
      if (w.tau > -0.62 && w.tau < 1.3) fx.warpIn(S.station, S.from, w.tau, Object.assign({ accent: S.accent, drop: S.drop || 42, seed: 7 + i, cam, ring: 'none' }, shot.name === 'arrive1' && i === 0 ? { closePass: true, side: 'right', lens: cam.lens, aspect: ASPECT, roll: cam.roll || 0 } : {}));
      if (s.jumpOut && t > s.jumpOut - 0.3 && t < s.jumpOut + 1.9) { const s0 = shipAt(i, s.jumpOut - 0.001); const dir = V(0, 0, -1).applyQuaternion(s0.quat); fx.warpOut(s0.pos, dir, t - s.jumpOut, { accent: S.accent, cam, lens: cam.lens, aspect: ASPECT, roll: cam.roll || 0 }); }
    });
    // ship 1's targeting scan (b30-31.5): a fan of light from its emitter sweeping the face left to right
    { const f = (t - BT(SCAN.b0)) / (BT(SCAN.b1) - BT(SCAN.b0)); if (f > 0 && f < 1 && fx.scanFan && ships[0].visible) { const s = shipAt(0, t); const from = ships[0].userData.muzzle.clone().applyQuaternion(s.quat).add(s.pos); const u = lerp(-40, 40, f);
      fx.scanFan(from, face(u, 15.2, 0.05), face(u, -15.2, 0.05), t, { cam: { pos: camPos, look: cam.look }, alpha: ss(0, 0.08, f) * (1 - ss(0.9, 1, f)) }); } }
    // the slabs tear free: a burst along each cut line
    if (fx.burst) for (const c of CRUST_PIECES) { const tau = t - BT(c.rel); if (tau < 0 || tau > 2.6) continue; const [a, b, n] = SLAB_LINE[c.name]; fx.burst(a, b, n.clone().normalize(), tau, { cam: { pos: camPos, look: cam.look }, size: 1.2, seed: 61 + c.rel }); }
    // the climax chord (b80): a thin white-gold ring blows off the finished logo at ~205 m/s and passes the lens on b80.45 (the hit that
    // throws the camera back); sparks only, no dust after b81 (Fable r1)
    { const tau = t - BT(80); if (tau >= 0 && tau < 1.4) {
      if (fx.shockRing) { fx.shockRing(V(0, 0, FACE_Z), V(0, 1, 0), 10 + 205 * tau, { cam: { pos: camPos, look: cam.look }, width: 0.5, alpha: ss(0, 0.03, tau) * Math.exp(-Math.max(0, tau - 0.22) / 0.22) });
        fx.shockRing(V(0, 0, FACE_Z), V(0, 0, 1), 8 + 150 * tau, { cam: { pos: camPos, look: cam.look }, width: 0.35, alpha: 0.6 * ss(0, 0.03, tau) * Math.exp(-tau / 0.3) }); }
      if (fx.burst && tau < 1.0) for (let k = 0; k < 14; k++) { const a0 = 2 * Math.PI * k / 14, a1 = 2 * Math.PI * (k + 1) / 14, am = (a0 + a1) / 2;
        fx.burst(V(44 * Math.cos(a0), 16 * Math.sin(a0), FACE_Z), V(44 * Math.cos(a1), 16 * Math.sin(a1), FACE_Z), V(Math.cos(am) / 44, Math.sin(am) / 16, 0.012).normalize(), tau, { cam: { pos: camPos, look: cam.look }, size: 1.0, speed: 3.2, sparks: 160, chunks: 4, dust: 0, seed: 701 + k }); } } }
    // three warp glints far beyond the block (b26, b26.5, b27): something is coming
    if (fx.flare && shot.name === 'canvas') { const f = cam.look.clone().sub(camPos).normalize(); const r = f.clone().cross(V(0, 1, 0)).normalize(); const up = r.clone().cross(f);
      [[26, 0.10, 0.03], [26.5, 0.30, -0.02], [27, 0.48, 0.05]].forEach(([b, sx, sy]) => { const tau = t - BT(b); if (tau < -0.034 || tau > 0.6) return;
        const I = tau < 0 ? 1.8 * (1 + tau / 0.034) : 1.8 * Math.exp(-tau / 0.11);
        fx.flare(camPos.clone().addScaledVector(f, 3000).addScaledVector(r, 3000 * sx).addScaledVector(up, 3000 * sy), I, Object.assign({}, LC, { tint: [0.62, 0.86, 1.0] })); }); }
    // the dark hit (T_X): white-hot from the N end for about two frames, then dark (no flat flash card)
    { const tau = t - T_X; ripL.intensity = 0; if (tau >= 0 && tau < 0.25) { const Np = V(30.8, 1.5, FACE_Z).multiply(LX.scale).applyQuaternion(LX.quat).add(LX.pos);
      ripL.position.copy(Np); ripL.intensity = 60000 * Math.exp(-tau / 0.035); if (fx.flare) fx.flare(Np, 3 * Math.exp(-tau / 0.03), Object.assign({}, LC, { tint: [1.0, 0.93, 0.82] })); } }
    // the burners slam on: the plume washes the lens in the burn shot
    if (fx.flare && shot.name === 'burn' && ships[0].visible) { const s0 = shipAt(0, t); const eg = ships[0].userData.engineGlow ? ships[0].userData.engineGlow() : null;
      const ep = (eg && eg.pos ? eg.pos.clone() : V(0, -0.06, 8.6)).applyQuaternion(s0.quat).add(s0.pos); fx.flare(ep, 2.2 * (s0.boost || 0), Object.assign({}, LC, { tint: [0.75, 0.85, 1.0] })); }
    // the sweep: a hot specular front racing along the letters at the lens
    { polishL.intensity = 0; if (shot.name === 'sweep' && SWEEP_PLAN.ships.length) { const f = clamp((t - BT(SWEEP_PLAN.b0)) / (BT(SWEEP_PLAN.b1) - BT(SWEEP_PLAN.b0))); if (f > 0 && f < 1) { const [u0, v0] = sweepPoint(SWEEP_PLAN.ships[0], f); polishL.position.set(u0, v0, FACE_Z + 2.5); polishL.intensity = 420; } } }
    // the sun cresting the slab's edge (the opening)
    if (fx.flare && shot.name === 'crest') { const vis = sunClear(camPos); const pre = 0.42 * ss(BT(0.5), BT(3.6), t) * (1 - vis); if (vis > 0.001 || pre > 0.001) fx.flare(camPos.clone().addScaledVector(SUN_DIR, 2000), Math.max(2.4 * vis, pre), Object.assign({}, LC)); }   /* a corona behind the edge before the crest */
    // the shards crossing the horizon
    if (fx.horizonFlash && SDT && SDT.flashes) for (const F of SDT.flashes) { const tau = t - F.t; if (tau < -0.02 || tau > 0.6) continue; fx.horizonFlash(F.pos, tau, { cam: { pos: camPos, look: cam.look }, size: F.size || 10, ring: 0, streak: 0.4 }); }   /* no outlined rings, short streaks (Fable r2) */
    if (fx.horizonFlash && SHT && SHT.flashes) for (const F of SHT.flashes) { const tau = t - F.t; if (tau < -0.02 || tau > 0.6) continue; fx.horizonFlash(F.pos, tau, { cam: { pos: camPos, look: cam.look }, size: F.size || 10, ring: 0, streak: F.emblem ? 1 : 0.25 })   /* dozens at once at the rim: no rings (the ripple arcs carry the shock), short streaks but the emblem's (Fable r2) */; }
    const pk = pullK(t); const pull = pk > 0 ? { k: pk, to: BH.pos, t0: BT(83) } : undefined;
    fx.rocks.mesh.visible = !(shot.name === 'shatter' || shot.name === 'date' || shot.name === 'end');   /* no dark capsules crossing the disk (Fable r1) */
    const tS = storyT(t); if (shot.name !== 'date' && shot.name !== 'end') fx.dust(tS, camPos, camV, pull ? { pull } : undefined);   /* no streaks over the shadow, the black end stays black (Fable r1) */ fx.rocks.update(tS, pull ? { pull } : undefined);   /* the debris slows with the shards */
    fx.end();

    // ---- the black hole: in the finale shots (it is never in frame before the turn)
    sky.userData.set({ stars: fin ? 0.95 : 0.6 });
    const hold = ss(BT(103.4), BT(104.4), t) * (1 - ss(BT(108.6), BT(109.6), t));
    const gulp = SHT && SHT.flashes ? SHT.flashes.reduce((a, F) => { const d = t - F.t, w = F.emblem ? 1 : 0.3, tau = F.emblem ? 0.3 : 0.12; return d >= 0 && d < 4 * tau ? Math.max(a, w * Math.exp(-d / tau)) : a; }, 0) : 0;   /* 58 rim deaths in 1.75 s: a steady glow, not a flicker; the emblem's gulp is the big one */
    const last = Math.exp(-Math.max(0, t - BT(112)) / 0.25) * (t >= BT(112) ? 1 : 0);
    sky.userData.setBlackHole({ enabled: fin, time: storyT(t), pos: BH.pos, rs: BH.rs, diskIn: BH.diskIn, diskOut: BH.diskOut, diskNormal: DISK_N, spin: 1.2, diskGain: 2.5 * (1 - 0.35 * hold) * (1 + 0.6 * gulp + 1.2 * last) });

    // ---- the date: the steel letters (shatter.js buildDate), or the flat card broken by shatterDate (the animatic)
    if (SDT) SDT.update(t, { cam: { pos: camPos, look: cam.look, lens: cam.lens, height }, bh: BHX, shot: shot.name });
    const D = dateAt(t); date.visible = !SDT && !!D.visible;
    if (D.visible) { const dir = BH.pos.clone().sub(camPos).normalize(); const dist = 700;
      date.position.copy(camPos).addScaledVector(dir, dist); date.quaternion.copy(st.camera.quaternion);
      const wd = 0.75 * dist * (35 / cam.lens); date.scale.set(wd / 8, wd / 8, 1); date.material.opacity = D.visible ? D.alpha : 0; }
    if (SHD && t >= DATE.tX - 0.5) SHD.update(t, { dateAtX: dateXfAt(), cam: { pos: camPos, look: cam.look, lens: cam.lens, height }, bh: BHX, alpha: 1 });
  });

  // ---------------------------------------------------------------- looks: deep space (bloom from the sky bench: no square star halos)
  const SPACE = { env: 'space', envIntensity: 1.0, exposure: 1.0, bloom: [0.4, 0.25, 1.8], mist: 0.012, aoStrength: 0.35, grade: { grain: 0.012, vignette: 0.26, ca: 0.25, sat: 1.0, contrast: 1.06, lift: [0.004, 0.005, 0.008], gamma: [1, 1, 1], gain: [1.01, 1.0, 0.99], soft: 0.45 } };
  const BHG = Object.assign({}, SPACE.grade, { ca: 0 });
  const LK = { LOOK: SPACE, COCKPIT: Object.assign({}, SPACE, { clip: [0.03, 40000] }), HERO: SPACE, VOIDL: SPACE };
  const OVR = { reveal: { bloom: [0.16, 0.3, 3.0] }, turn: { env: 'spaceBH', grade: BHG }, shatter: { env: 'spaceBH', grade: BHG }, date: { env: 'spaceBH', grade: BHG }, end: { env: 'spaceBH', grade: BHG } };
  const SAMPLES = { charge: 10, skim: 10, arrive1: 10, kerf1: 12, arrive2: 10, burn: 10, ride: 12, jump: 12, alarm: 8, turn: 16, shatter: 12, date: 10, end: 10, nose1: 8, chase3: 8, master2: 8 };
  // v24 (FAILURE_MODES 270): the whip pan onto the hole, the logo sliding past the lens and the fly-over strobe into copies at 12-16
  // samples (stars as dotted lines): those frames get 48-64 temporal samples (engine: shot.samplesAt)
  const fast = (t, R) => R.some(([a, b]) => t >= BT(a) && t <= BT(b));
  const SAMPLES_AT = { turn: (t) => (fast(t, [[88.4, 90.1], [90.2, 90.9]]) ? 64 : 16), jump: (t) => (fast(t, [[86.95, 87.45]]) ? 48 : 12),
    shatter: (t) => (fast(t, [[103.45, 104]]) ? 48 : 12), alarm: (t) => (fast(t, [[84, 84.55]]) ? 32 : 8), end: (t) => (fast(t, [[112, 113.6]]) ? 24 : 10),
    burn: (t) => (fast(t, [[85.2, 85.6]]) ? 24 : 10) };   /* the steel letters pass the lens at ~2.7 km/s (b103.5-104) */
  const shot = (name, look, o) => film.shot(Object.assign({ sets: ['world'], breathe: 0.4, shutter: 0.5, minSamples: 4 }, look, OVR[name] || {}, { name, dur: DUR[name] }, o, SAMPLES[name] ? { samples: SAMPLES[name] } : {}, SAMPLES_AT[name] ? { samplesAt: SAMPLES_AT[name] } : {}));
  addShots(film, shot, LK);

  // the logo's death and the steel date (shatter.js), built once the cameras exist: they may read any shot's camera (filmCamAt, pure in t)
  const filmCamAt = (tt) => { const sh = film.shots.find((x) => tt >= x.start && tt < x.start + x.dur) || film.shots[film.shots.length - 1]; return camAt(sh, tt); };   /* any shot's camera at film time tt (pure) */
  try { const mod = await import('./shatter.js'); if (mod.shardClock) storyT = (t) => (t >= T_X ? T_X + mod.shardClock(t) : t); SHT = await mod.buildShatter({ cleanLogo: M.cleanLogo, envMap: null, camAt: filmCamAt }); world.add(SHT.group);
    let dmod = null; try { dmod = await import('./steeldate.js'); } catch (e) { dmod = null; }   /* the steel date (its own module); the flat card broken by shatterDate is the fallback */
    if (dmod && dmod.buildDate) { SDT = await dmod.buildDate({ text: DATE.text, camAt: filmCamAt, shatEnd: filmCamAt(BT(103.75)).pos.clone(), dateCam: DATE_C, bh: { pos: BH.pos, rs: BH.rs, diskN: DISK_N } }); if (SDT && SDT.group) world.add(SDT.group); }
    else if (mod.shatterDate) { SHD = mod.shatterDate(date); if (SHD && SHD.group) world.add(SHD.group); } }
  catch (e) { console.error('ASHEN: shatter.js failed, blocking shards', e); SHT = blockShards(); world.add(SHT.group); }
  film.debug.SHT = SHT;

  // ---------------------------------------------------------------- the cue sheet for the mix (film seconds; every hit on the music)
  film.cue(0, 'music', { until: FILM_END });
  film.cue(BT(4), 'crest', {}); film.cue(BT(8), 'charge', { until: BT(16) }); film.cue(BT(16), 'pass', {}); film.cue(BT(16), 'braam', { k: 0.9 });
  film.cue(BT(16), 'skim', { until: BT(21) });
  for (const b of [26, 26.5, 27]) film.cue(BT(b), 'glint', {});
  film.cue(BT(28), 'braam', { k: 0.7 });
  SHIPS.forEach((S, i) => { film.cue(BT(S.arrive), 'warpIn', { ship: i, close: i === 0 }); film.cue(BT(85.25), 'burn', { ship: i }); film.cue(T_JUMP[i], 'warpOut', { ship: i }); });
  film.cue(BT(60), 'strafe', { until: BT(62) });
  film.cue(BT(SCAN.b0), 'scan', { until: BT(SCAN.b1) });
  JOBS.forEach((L, i) => L.forEach((j) => film.cue(j.t0, 'beam', { ship: i, kind: j.kind, until: j.t1 })));
  for (const c of CRUST_PIECES) film.cue(BT(c.rel), 'release', { piece: c.name || '' });
  for (const p of M.pieces) if (p.def && p.def.rel != null && !p.def.vel) film.cue(BT(p.def.rel), 'punch', { piece: p.def.name || '' });
  film.cue(BT(80), 'shine', { until: BT(82.5) }); film.cue(BT(80), 'braam', { k: 0.8 }); film.cue(BT(80), 'shock', {});
  for (const b of [84, 84.5, 85, 85.5]) film.cue(BT(b), 'alarm', {});
  film.cue(T_WHEEL[0], 'wheel', {}); film.cue(BT(87), 'flyby', { until: BT(87.5) });
  film.cue(BT(84), 'tremor', { until: BT(92) }); film.cue(BT(88), 'creak', { until: BT(92) }); film.cue(BT(90), 'crack', { until: BT(92) });
  film.cue(BT(90.5), 'logoPass', {});
  film.cue(T_X, 'shatter', {}); film.cue(T_X, 'shardRain', { until: BT(98) }); film.cue(BT(93.5), 'suck', { until: ((SHT && SHT.flashes || []).find((F) => F.emblem) || { t: BT(102) }).t });   /* the suction peaks on the emblem's death (its flash time, shatter.js T_EMBLEM) */
  if (SHT && SHT.heroes) [[94, 0.5, 1.0], [95, -0.6, 1.0], [96, 0.6, 1.0], [97, 0, 0.8]].forEach(([b, pan, size]) => film.cue(BT(b), 'chunk', { pan, size }));   /* the hero chunks tumble past the lens (shatter.js HERO_PASSES) */
  if (SHT && SHT.flashes && SHT.flashes.length) { const fl = [...SHT.flashes].sort((a, b) => a.t - b.t); film.cue(fl[0].t, 'horizonStorm', { until: fl[fl.length - 1].t }); fl.forEach((F, k) => { if (k % 12 === 0 || k === fl.length - 1) film.cue(F.t, 'horizon', { size: Math.min(F.size || 1, F.emblem ? 20 : 15), emblem: F.emblem ? 1 : 0 }); }); }   /* sizes in the mix's tuned range; the emblem is the last and biggest */
  if (SDT && SDT.flashes && SDT.flashes.length) { const fl = [...SDT.flashes].sort((a, b) => a.t - b.t); fl.forEach((F) => film.cue(F.t, 'horizon', { size: F.size || 1, date: 1 })); }
  if (SHD && SHD.flashes && SHD.flashes.length) { const fl = [...SHD.flashes].sort((a, b) => a.t - b.t); fl.forEach((F, k) => { if (k % 8 === 0) film.cue(F.t, 'horizon', { size: F.size || 1, date: 1 }); }); }
  film.cue(DATE.tIn, 'dateIn', { until: DATE.tFull }); film.cue(DATE.tFull, 'dateLand', {}); film.cue(DATE.tCrack, 'dateCrack', { until: DATE.tX }); film.cue(DATE.tX, 'dateShatter', {}); film.cue(DATE.tX, 'dateSuck', { until: DATE.tGone });
  film.cue(BT(112), 'endFlash', {});
  if (Math.abs(film.duration - FILM_END) > 0.01) console.warn('duration', film.duration, 'vs', FILM_END);
  return film;
}

const PL = new WeakMap();
function pathLen(p) { let L = PL.get(p); if (L === undefined) { L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); PL.set(p, L); } return L; }

// the date: thin, widely spaced, warm white; additive, so it reads as light over the black hole
async function dateCard(text) {
  let family = 'sans-serif';
  try { const ff = new FontFace('CFDateLight', 'url(../../assets/fonts/DejaVuSans-ExtraLight.ttf)'); await ff.load(); document.fonts.add(ff); family = 'CFDateLight'; } catch (e) { console.warn('date font', e); }
  const c = document.createElement('canvas'); c.width = 2048; c.height = 256; const x = c.getContext('2d'); x.clearRect(0, 0, 2048, 256);
  x.fillStyle = '#fff'; x.font = `140px "${family}"`; x.textBaseline = 'middle'; if ('letterSpacing' in x) x.letterSpacing = '12px';
  const [a, b] = text.split('.'); const wa = x.measureText(a).width, wb = x.measureText(b).width, dot = 34; const W = wa + dot + wb; let px = 1024 - W / 2;
  x.textAlign = 'left'; x.fillText(a, px, 132); px += wa + dot * 0.42; x.beginPath(); x.arc(px, 132 + 47, 9, 0, Math.PI * 2); x.fill(); px += dot * 0.58; x.fillText(b, px, 132);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(8, 1), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.55, 1.38, 1.18), transparent: true, depthWrite: false, depthTest: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  m.renderOrder = 30; m.userData.noBatch = true; m.frustumCulled = false; m.castShadow = false; return m;
}

// ---------------------------------------------------------------- the blocking shards (animatic stand-in for shatter.js)
// ~170 boxes on points inside the logo's outlines; at T_X they burst outward in slow motion and the hole takes them.
function inPoly(x, y, P) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
function inLogo(x, y) {
  for (const Lt of LETTERS) if (inPoly(x, y, Lt.outer) && !Lt.holes.some((h) => inPoly(x, y, h))) return true;
  const r = Math.hypot(x - EMBLEM.cx, y - EMBLEM.cy); if (r <= EMBLEM.rOut && r >= EMBLEM.rIn) return true;
  if (inPoly(x, y, triPts(EMBLEM.triOut)) && !inPoly(x, y, triPts(EMBLEM.triIn))) return true;
  return inPoly(x, y, PLINTH_POLY);
}
const storyClock = (t, tx) => { const d = t - tx; if (d <= 0) return t; if (d <= 1.5) return tx + 0.25 * d; if (d <= 2.5) { const x = d - 1.5; return tx + 0.375 + 0.25 * x + 0.75 * (x * x * x - x * x * x * x / 2); } return tx + 1.0 + (d - 2.5); };
function blockShards() {
  const r = rng(4242); const pts = [];
  for (let k = 0; k < 4000 && pts.length < 170; k++) { const x = lerp(-35.5, 35.5, r()), y = lerp(-9.3, 9.3, r()); if (inLogo(x, y)) pts.push([x, y, 1.2 + 1.8 * r()]); }
  const geo = new THREE.BoxGeometry(1, 1, 1); const mat = new THREE.MeshStandardMaterial({ color: 0x9aa0aa, metalness: 0.9, roughness: 0.35, emissive: new THREE.Color(1, 0.4, 0.1), emissiveIntensity: 0 });
  const im = new THREE.InstancedMesh(geo, mat, pts.length); im.userData.noBatch = true; im.frustumCulled = false; im.visible = false;
  const group = new THREE.Group(); group.add(im); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(); const flashes = [];
  const info = pts.map(([x, y, s], i) => { const rr = rng(77 + i); const dir = V(x + 8 * (rr() - 0.5), y + 4 * (rr() - 0.5), 6 * rr()).normalize(); return { x, y, s, dir, sp: lerp(14, 3, (s - 1.2) / 1.8), spin: V(rr() - 0.5, rr() - 0.5, rr() - 0.5).multiplyScalar(4 / s), tin: 2.2 + 3.5 * rr(), arr: 7.5 + 5.5 * rr(), th0: rr() * 6.28 }; });
  const TXs = BT(92); info.forEach((I) => flashes.push({ t: 0, pos: BH.pos.clone(), size: I.s }));
  function update(t, ctx) {
    const X = ctx.logoAtX; im.visible = t >= TXs; if (!im.visible) return; const s = storyClock(t, TXs) - TXs;
    info.forEach((I, i) => { const p0 = V(I.x, I.y, 0).applyQuaternion(X.quat).add(X.pos); const v = I.dir.clone().applyQuaternion(X.quat).multiplyScalar(I.sp);
      const burst = p0.clone().addScaledVector(v, s); const k = ss(I.tin * 0.4, I.arr * 0.55, s); const kk = k * k;
      const R = BH.rs * lerp(6, 1.2, kk); const th = I.th0 + 9 * kk; const e1 = V(1, 0, 0), e2 = ctx.bh.diskN.clone().cross(e1).normalize();
      const orbit = BH.pos.clone().addScaledVector(e1, R * Math.cos(th)).addScaledVector(e2, R * Math.sin(th));
      const P = burst.lerp(orbit, ss(0, 1, kk)); const ang = I.spin.length() * s; q.setFromAxisAngle(I.spin.clone().normalize(), ang); const sc = I.s * (1 - ss(0.9, 1, k));
      m4.compose(P, q, V(sc, sc, sc * 0.6)); im.setMatrixAt(i, m4); flashes[i].t = TXs + 1e9; });
    im.instanceMatrix.needsUpdate = true; mat.emissiveIntensity = 2.0 * Math.exp(-s / 0.8);
  }
  return { group, update, flashes: [], crackOverlay: null };
}
