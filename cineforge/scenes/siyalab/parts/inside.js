// SIYA lab part: the inside of the website (scenes/siya/inside.js). Six chase/wide views: 67.0 tunnel, 69.8 burst out,
// 72.0 tiles, 76.0 panels, 80.0 ring gathering, 83.5 pulled back on the ring and the platform. A cream stand-in (Siya's
// head-body box) sits on the path at each view's time so the scale reads.
import { buildInside, INSIDE_T0, INSIDE_T1 } from '../../siya/inside.js';

const VIEW_T_DEFAULT = [67.0, 69.8, 72.0, 76.0, 80.0, 83.5];

export async function buildPart({ set, stage, THREE, q }) {
  // dev: ?times=69,70,71 replaces the six film times (all views are chase cameras then)
  const VIEW_T = q && q.get('times') ? q.get('times').split(',').map(Number) : VIEW_T_DEFAULT; const dev = VIEW_T !== VIEW_T_DEFAULT;
  // the product factories come from scenes/siya/products.js when it exists; otherwise inside.js uses its placeholders
  const f = {};
  try { const p = await import('../../siya/products.js');
    if (p.buildIconTile) f.makeTile = (id, o) => p.buildIconTile(id, o);
    if (p.buildPlatformPanel) f.makePanel = (id, o) => p.buildPlatformPanel(id, o);
    if (p.buildRingLogo) f.makeRing = (o) => p.buildRingLogo(o);
  } catch (e) { console.log('inside lab: products.js not available, using placeholders (' + (e && e.message) + ')'); }
  const inside = buildInside(f);
  set.add(inside.group);
  stage.envFromScene('inside', inside.envScene(), { size: 256 });

  // the cream stand-in: 0.56 x 0.5 x 0.33 m, front (+z local) along the flight, with a black screen so the facing reads
  const cream = new THREE.MeshPhysicalMaterial({ color: 0xe9ddc8, roughness: 0.36, clearcoat: 0.75, clearcoatRoughness: 0.1 });
  const standin = new THREE.Group(); standin.name = 'standin';
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.5, 0.33, 1, 1, 1), cream); body.castShadow = true; body.receiveShadow = true; standin.add(body);
  { const rr = (w, h, r) => { const s = new THREE.Shape(); s.moveTo(-w / 2 + r, -h / 2); s.lineTo(w / 2 - r, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r); s.lineTo(w / 2, h / 2 - r); s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); s.lineTo(-w / 2 + r, h / 2); s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); s.lineTo(-w / 2, -h / 2 + r); s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2); return new THREE.ShapeGeometry(s); };
    const scr = new THREE.Mesh(rr(0.43, 0.37, 0.075), new THREE.MeshBasicMaterial({ color: 0x050506 })); scr.position.z = 0.1665; standin.add(scr); }
  set.add(standin);
  standin.traverse((m) => { if (m.isMesh) m.userData.noBatch = true; }); standin.userData.noBatch = true;

  const V = (v) => v.toArray();
  const tfOf = (i, lt) => VIEW_T[i] + (lt - i - 0.5); // the lab's view i lasts [i, i+1) s: its film time is the view's time plus the offset inside the second
  const idxOf = (lt) => Math.min(VIEW_T.length - 1, Math.max(0, Math.floor(lt + 1e-6)));
  const at = (tf) => { const u = Math.min(1, Math.max(0, (tf - INSIDE_T0) / (INSIDE_T1 - INSIDE_T0))); return { u, P: inside.path.pos(u), F: inside.path.frame(u) }; };
  const chase = (i, back = 2.5, up = 0.6, ahead = 2.0, lens = 28) => (lt) => { const { P, F } = at(tfOf(i, lt));
    return { pos: V(P.clone().addScaledVector(F.tangent, -back).add(new THREE.Vector3(0, up, 0))), look: V(P.clone().addScaledVector(F.tangent, ahead)), lens }; };
  // dev: ?back=1.8&up=0.3&ahead=0.6&lens=22 sets the chase camera (the film's tunnel shot: back 1.5-2.1, up 0.3, ahead 0.6, lens 22)
  const num = (k, d) => (q && q.get(k) !== null && q.get(k) !== undefined && q.get(k) !== '' ? Number(q.get(k)) : d);
  const views = VIEW_T.map((_, i) => chase(i, num('back', 2.5), num('up', 0.6), num('ahead', 2.0), num('lens', 28)));
  // the last view: pulled back wide on the ring and the platform from the front (the side the ring faces), his landing spot centred
  if (!dev) views[5] = () => { const c = inside.anchors.ringCenter, L = inside.landing.pos; return { pos: V(c.clone().add(new THREE.Vector3(0.6, 0.8, 8.3))), look: V(L.clone().add(new THREE.Vector3(0, 0.15, 0))), lens: 28 }; };

  let cur = -1;
  return { light: 'own', env: 'inside', envIntensity: 1.0, bloom: [0.12, 0.4, 7.5], exposure: 1.0, views,
    update: (lt) => { const i = idxOf(lt); const tf = tfOf(i, lt); stage.scene.fog = inside.fog;
      inside.update({ t: tf, cam: stage.camera.position });
      const { P, F } = at(tf); standin.position.copy(P);
      const m = new THREE.Matrix4().makeBasis(F.side.clone().negate(), F.up, F.tangent); standin.quaternion.setFromRotationMatrix(m);
      cur = i; } };
}
