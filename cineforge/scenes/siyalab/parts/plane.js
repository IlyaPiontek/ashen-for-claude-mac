// SIYA lab part: the toy floatplane (scenes/siya/plane.js) and the room-scale firework (engine/firework.js).
//   v0 three-quarter front (lens 50)   v1 side   v2 underside / three-quarter rear (floats, tail)
//   v3 in flight, prop disc (spin 1) and a wingtip sparkle trail along a short arc
//   v4..v8 the room-scale firework (film settings: scale 0.74, density 1.7, burst 1.6 m, low 16 mm camera) at ages 0.1, 0.6, 1.1, 1.6, 2.2 s
//   over a dark floor; ?ceil=1 adds a lit pink ceiling 0.9 m over the burst (the contrast test); ?plane_age=a,b,c,d,e overrides the ages;
//   ?fw_density=<d> and ?fw_stats=1 (logs fireworkStats at the film settings).
import { buildFloatplane, planeSparkles } from '../../siya/plane.js';
import { fireworkShow, fireworkFlash, fireworkStats, DEFAULT_ROOM_STAGES } from '../../../engine/firework.js';
import { Sprites } from '../../../engine/fx.js';

export async function buildPart({ set, THREE, stage, studio, q }) {
  const { group, setProp } = buildFloatplane();
  const P = new THREE.Vector3(0, 0.32, 0);
  group.position.copy(P); set.add(group);
  console.log('VARplane triangles', group.userData.triangles);

  // sparkles + firework sprites (additive); the glow sprites have a higher falloff for the soft flash
  const sparks = new Sprites(6000, { falloff: 1.7 }); const glow = new Sprites(64, { falloff: 4.5 }); set.add(sparks, glow);

  // the dark room for the firework views (the studio is hidden for them)
  const dark = new THREE.Group(); dark.visible = false; set.add(dark);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x060506, roughness: 0.8, clearcoat: 0.0, envMapIntensity: 0.15 })); floor.receiveShadow = false; dark.add(floor);
  const hemi = new THREE.HemisphereLight(0x3a4a78, 0x181216, 0.1); dark.add(hemi);
  const BURST = new THREE.Vector3(0, 1.6, 0);
  const FW_SCALE = 0.74, FW_DENSITY = q && q.get('fw_density') ? +q.get('fw_density') : 1.7;
  if (q && q.get('ceil')) { const ceil = new THREE.Mesh(new THREE.PlaneGeometry(6, 6).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xa87088, roughness: 0.9, side: THREE.DoubleSide })); ceil.position.set(0, BURST.y + 0.9, 0); dark.add(ceil); const cl = new THREE.PointLight(0xffc0d0, 0.35, 0, 2); cl.position.set(0.3, BURST.y + 0.4, 0.4); dark.add(cl); hemi.intensity = 0.2; }
  const light = new THREE.PointLight(0xffffff, 0, 0, 2); light.position.copy(BURST); dark.add(light);

  const AGES = [0.1, 0.6, 1.1, 1.6, 2.2]; if (q && q.get('plane_age')) q.get('plane_age').split(',').forEach((v, i) => { AGES[i] = +v; });
  const BEAT = 0.5001; const ONLY = q && q.get('fw_only') ? q.get('fw_only').split(',') : null; /* ?fw_only=ring[,peony] draws only those stage kinds */
  const STAGES = ONLY ? DEFAULT_ROOM_STAGES.filter((st) => ONLY.includes(st[5])) : DEFAULT_ROOM_STAGES;
  const stats = fireworkStats({ stages: STAGES, beat: BEAT, scale: FW_SCALE, density: FW_DENSITY, seed: 7 }); console.log('VARfirework budget', JSON.stringify(stats));

  // the flight path of v3: a banked arc round (0, 0.55, 0), pose at ANY time
  const flightPose = (time) => {
    const ang = 0.22 + 2.7 * (time - 3), R = 0.34;
    const pos = new THREE.Vector3(R * Math.cos(ang), 0.52 + 0.05 * Math.sin(ang * 1.7), R * 0.8 * Math.sin(ang));
    const dir = new THREE.Vector3(-R * Math.sin(ang), 0.05 * 1.7 * Math.cos(ang * 1.7), R * 0.8 * Math.cos(ang)).normalize();
    const inward = new THREE.Vector3(-Math.cos(ang), 0, -0.8 * Math.sin(ang)).normalize();
    const bank = 0.5; const up = new THREE.Vector3(0, 1, 0).multiplyScalar(Math.cos(bank)).addScaledVector(inward, Math.sin(bank));
    const x = new THREE.Vector3().crossVectors(up, dir).normalize(); const y = new THREE.Vector3().crossVectors(dir, x).normalize();
    const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, dir));
    return { pos, quat };
  };

  const views = [
    { pos: [0.55, 0.5, 0.86], look: [0, 0.31, 0.01], lens: 50 },
    { pos: [1.1, 0.34, 0.02], look: [0, 0.31, 0.0], lens: 50 },
    { pos: [-0.55, 0.06, -0.8], look: [0, 0.3, 0.0], lens: 50 },
    { pos: [0.05, 0.85, 1.35], look: [0, 0.5, 0.05], lens: 35 },
    ...[0, 1, 2, 3, 4].map(() => ({ pos: [0, 0.55, 1.15], look: [0, 1.5, 0], lens: 16 })),
  ];

  if (q && q.get('cam')) { const c = q.get('cam').split(',').map(Number); views[0] = { pos: c.slice(0, 3), look: c.slice(3, 6), lens: c[6] || 50 }; } /* one-off close-up: ?cam=x,y,z,lx,ly,lz,lens */
  const camPos = new THREE.Vector3();
  function update(t) {
    const vi = Math.min(views.length - 1, Math.floor(t + 1e-6)); const lt = t - vi;
    const fw = vi >= 4; studio.visible = vi < 3; dark.visible = vi >= 3; group.visible = !fw; /* the plane does not belong in the firework views */
    sparks.begin(); glow.begin();
    if (vi < 3) { group.position.copy(P); group.quaternion.identity(); setProp(t * 6, vi === 0 ? 0 : vi === 1 ? 0.4 : 0.2); }
    if (vi === 3) { // in flight
      const pose = flightPose(t); group.position.copy(pose.pos); group.quaternion.copy(pose.quat); setProp(t * 40, 1);
      camPos.set(...views[3].pos);
      planeSparkles(sparks, flightPose, t, { seed: 3, rate: 90, life: 0.7, cam: camPos });
    }
    if (fw) {
      const age = AGES[Math.min(4, vi - 4)] + lt * 0.0; camPos.set(...views[vi].pos);
      const basis = { side: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0), fwd: new THREE.Vector3(0, 0, -1) };
      const n = fireworkShow({ sparks, glow }, { center: BURST, age, scale: FW_SCALE, density: FW_DENSITY, beat: BEAT, basis, seed: 7, cam: camPos, stages: STAGES, sparkGain: q && q.get("fw_gain") ? +q.get("fw_gain") : undefined });
      const f = fireworkFlash(age, { beat: BEAT, stages: STAGES }); light.color.setRGB(f.col[0], f.col[1], f.col[2]); light.intensity = (q && q.get('ceil') ? 2.5 : 9) * f.I;
      hemi.intensity = q && q.get('ceil') ? 0.2 : 0.12;
    }
    sparks.end(); glow.end(); if (q && q.get('fw_nosparks')) { sparks.visible = false; glow.visible = false; } /* the same frame without sparks (contrast measurement) */
  }
  return { update, views, envIntensity: 0.8, bloom: [0.22, 0.4, 0.9] };
}
