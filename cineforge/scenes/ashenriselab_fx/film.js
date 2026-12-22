// ASHEN RISING lab: the loose water (scenes/ashenrise/waterfx.js) on the blocking sea, sky and ships, through the film's own cameras.
// Each lab shot replays a window of film time (shot.clock): bow, deck, breach, rise, a close look at the cascades, orbit, sails, armada.
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { BT } from '../ashenrise/beats.js';
import { KEY_DIR, KEY_COLOR, FLEET, ASH } from '../ashenrise/layout.js';
import { fleetAt, ashAt, flashAt } from '../ashenrise/choreo.js';
import { addShots } from '../ashenrise/cams.js';
import { blockingSea, blockingShip, blockingSky } from '../ashenrise/blocking.js';
import { waterFX } from '../ashenrise/waterfx.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const META = { name: 'ashenriselab_fx', version: 'v1', title: 'ASHEN RISING lab: water', size: [960, 540], samples: 4, mbps: 8, fixShots: [] };
// [name, film camera, first beat, last beat]; lab film time = the sum of the windows in this order (close runs at double speed)
export const LAB = [['bow', 'bow', 7.8, 14], ['deck', 'deck', 48, 52], ['breach', 'breach', 76, 80], ['rise1', 'rise1', 80, 84], ['rise2', 'rise2', 84, 88],
  ['close', null, 80.5, 100], ['flee', 'flee', 88, 94], ['orbit', 'orbit', 94, 108], ['sails', 'sails', 108, 117], ['armada', 'armada', 32, 44]];
const strikeDir = (az, el) => V(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();

export async function buildFilm({ width = 960, height = 540 } = {}) {
  const stage = new Stage({ width, height, toneMapping: THREE.AgXToneMapping, exposure: 1.0 });
  stage.camera.near = 0.1; stage.camera.far = 30000; stage.prevCam.near = 0.1; stage.prevCam.far = 30000;
  const film = new Film(stage, { fps: 30 }); film.meta = Object.assign({}, META, { size: [width, height] }); film.mbPerSample = false;
  const world = new THREE.Group(); film.addSet('world', world);
  const sky = blockingSky(); world.add(sky.mesh); const sea = blockingSea(); world.add(sea.mesh);
  const key = new THREE.DirectionalLight(KEY_COLOR, 2.4); world.add(key, key.target); world.add(new THREE.HemisphereLight(0x8a98a4, 0x1c252b, 0.85));
  const ships = FLEET.map((S) => { const g = blockingShip(); g.scale.setScalar(S.scale); world.add(g); return g; });
  const ash = blockingShip({ ash: true }); ash.scale.setScalar(ASH.scale); world.add(ash);
  const fx = waterFX({}); world.add(fx.group);
  const cams = {}; addShots(film, (name, look, o) => { cams[name] = o.cam; }, { SEA: {}, HERO: {}, DECK: {}, HIGH: {} });
  // the close look: 34 m off her starboard side at deck height, looking at the waist rail and the gunports
  cams.close = (u, lt, c) => { const a = ashAt(c.t); const P = a.pos; return { pos: V(P.x + 34, Math.max(4, P.y + 7), P.z + 10), look: V(P.x + 5, P.y + 8, P.z - 2), lens: 30, roll: 0 }; };
  film.debug = { fx, cams };
  const camOf = (name, t) => { const c = cams[name](0, 0, { t, lt: 0, u: 0 }); c.focus = c.pos.distanceTo(c.look); c.aperture = 0; return c; };
  const fog = new THREE.FogExp2(0x56636d, 0.0011);
  const GR = { grain: 0.014, vignette: 0.3, ca: 0.12, sat: 0.86, contrast: 1.08, lift: [0.006, 0.008, 0.01], gamma: [1, 1, 1], gain: [0.99, 1.0, 1.02], soft: 0.4 };
  for (const [name, cname, b0, b1] of LAB) {
    const S0 = BT(b0), k = name === 'close' ? 2 : 1, dur = (BT(b1) - BT(b0)) / k;
    film.shot({ name, dur, sets: ['world'], fog, bloom: [0.3, 0.3, 1.6], mist: 0.03, aoStrength: 0.5, grade: GR, breathe: 0, shutter: 0.5, objMotion: true,
      clock: (lt) => S0 + k * lt, cam: (u, lt, c) => camOf(cname || name, c.t) });
  }
  film.everyFrame(({ t, shot, stage: st }) => {
    const near = shot.name === 'deck' ? 0.05 : 0.1; st.camera.near = near; st.prevCam.near = near;
    const fl = flashAt(t); const fdir = strikeDir(fl.az, fl.el);
    FLEET.forEach((S, i) => { const s = fleetAt(i, t); ships[i].position.copy(s.pos); ships[i].quaternion.copy(s.quat); });
    const a = ashAt(t); ash.visible = a.visible; ash.position.copy(a.pos); ash.quaternion.copy(a.quat);
    const cam = camOf(LAB.find((l) => l[0] === shot.name)[1] || shot.name, t);
    key.target.position.copy(cam.look); key.position.copy(cam.look).addScaledVector(KEY_DIR, 600); key.target.updateMatrixWorld();
    sky.set({ flash: fl.k, flashDir: fdir }); sea.update(t, { flash: fl.k, fog: { color: fog.color, density: fog.density } });
    fx.update(t, { camera: cam, key: { dir: KEY_DIR, color: KEY_COLOR, intensity: 2.4 }, flash: { dir: fdir, intensity: fl.k } });
  });
  return film;
}
