// SIYA turnaround in the lab: the six views of the reference sheet (front, front 3/4, right profile, back, rear 3/4, left profile)
// plus close-ups of the face and a hand pose strip. ?pose=stand|sit  ?face=neutral|happy|wow|sad
import { buildSiya, poseSiya, GLOVE } from '../../siya/siya.js';
export async function buildPart({ set, THREE, q }) {
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const hq = (aim, back) => { const y = aim.clone().normalize(); const z = back.clone().addScaledVector(y, -back.dot(y)).normalize(); const x = V().crossVectors(y, z); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); };
  const S = buildSiya(); set.add(S.root);
  const faces = { neutral: {}, happy: { happy: 1, open: 0.7, smile: 1 }, wow: { wide: 1, oh: 1, open: 0.8, lookY: 0.3 }, sad: { sad: 1, open: 0, smile: -0.6, lookY: 0.4, lookX: -0.4 } };
  const face = Object.assign({ lookX: 0.45, lookY: 0.45 }, faces[q.get('face') || 'neutral']);
  const pose = (t) => {
    const H0 = 0.30; const pos = V(0, H0, 0); const quat = new THREE.Quaternion();
    const g = q.get('glove') ? GLOVE[q.get('glove')] : GLOVE.open;
    const hands = { L: { p: V(0.34, H0 + 0.035, 0.03), q: hq(V(0.55, -0.8, 0.12), V(0, -0.1, -1)), g }, R: { p: V(-0.34, H0 + 0.035, 0.03), q: hq(V(-0.55, -0.8, 0.12), V(0, -0.1, -1)), g } };
    const feet = { L: { p: V(0.098, 0.165, 0.0), q: new THREE.Quaternion() }, R: { p: V(-0.098, 0.165, 0.0), q: new THREE.Quaternion() } };
    poseSiya(S, { pos, quat, squash: 1, face, hands, feet, glow: { face: 1, star: 1, led: 1 } });
  };
  pose(0);
  const T = V(0, 0.48, 0), d = 2.3, L = 40;
  const at = (ang, h = 0.55) => ({ pos: [Math.sin(ang) * d, h, Math.cos(ang) * d], look: T.toArray(), lens: L });
  return { update: pose, views: [at(0), at(-0.62), at(-Math.PI / 2), at(Math.PI), at(Math.PI + 0.62), at(Math.PI / 2),
    { pos: [0, 0.56, 0.75], look: [0, 0.55, 0], lens: 50 }, { pos: [-0.55, 0.42, 0.35], look: [-0.33, 0.34, 0.03], lens: 60 }] };
}
