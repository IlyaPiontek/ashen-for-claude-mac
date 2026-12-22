// SIYA lab part: the laptop, its screen shader and the website. ?part=laptop
// States by second: [0,1) closed; [1,2) open + off; [2,3) boot 0.6; [3,4) desktop + window 0.5; [4,5) page at scroll 0;
// [5,6) page at the first app card; [6,7) page at the Alpenglow card; [7,8) game; [8,9) swirl 0.6; [9,10) view 9 (the camera on the page's normal).
import { buildWebsite, buildGameView } from '../../siya/website.js';
import { buildLaptop } from '../../siya/laptop.js';
import { DESK, LAPTOP } from '../../siya/layout.js';
import { toy, COL } from '../../siya/toy.js';
import { rbox } from '../../../engine/geometry.js';

export async function buildPart({ set, stage, THREE }) {
  const site = buildWebsite(); const game = buildGameView(); const A = site.anchors;
  const laptop = buildLaptop({ site, game }); set.add(laptop.group);
  const slab = new THREE.Mesh(rbox(0.9, 0.04, 0.6, 0.012), toy.paint(COL.desk, 0.5)); slab.position.set(0, DESK.top - 0.02, LAPTOP.z + 0.05); slab.receiveShadow = true; set.add(slab);
  const alpScroll = A.alpenglow.y - 120, cardScroll = A.cards[0].y - 80;
  function apply(t) {
    const i = Math.min(9, Math.floor(t + 1e-6)); const open = i >= 1 ? 1 : 0; laptop.setOpen(open); laptop.setPower(i >= 2 ? 1 : 0);
    const s = { on: i >= 2 ? 1 : 0, time: t };
    if (i >= 2) s.boot = i === 2 ? 0.6 : 1;
    if (i >= 3) { s.desktop = 1; s.win = i === 3 ? 0.5 : 1; }
    if (i === 5) s.scroll = cardScroll; if (i >= 6 && i <= 8) s.scroll = alpScroll;
    if (i >= 7 && i <= 8) s.game = 1; if (i === 8) s.swirl = 0.6;
    if (window.__stateOverride) Object.assign(s, window.__stateOverride);
    if (i >= 4 && window.__scrollOverride != null) s.scroll = window.__scrollOverride;
    laptop.screen.set(s); laptop.group.updateMatrixWorld(true);
  }
  window.__laptop = laptop; window.__site = site;
  const view9 = (lt) => { apply(9.5); const pr = laptop.screen.pageRect(); const cam = stage.camera; const lens0 = cam.getFocalLength(); cam.setFocalLength(50); const vfov = cam.fov * Math.PI / 180; cam.setFocalLength(lens0);
    const dist = pr.heightM / 2 / Math.tan(vfov / 2); const pos = pr.center.clone().addScaledVector(pr.normal, dist); return { pos: pos.toArray(), look: pr.center.toArray(), lens: 50 }; };
  const three = { pos: [0.35, 0.75, -0.55], look: [0, 0.47, -0.95], lens: 40 }, front = { pos: [0, 0.55, -0.62], look: [0, 0.53, -1.07], lens: 45 };
  return { update: (t) => apply(t), views: [three, three, front, front, front, front, front, front, front, view9, { pos: [0.16, 0.55, -0.55], look: [0.03, 0.43, -0.9], lens: 50 }, { pos: [-0.35, 0.62, -1.55], look: [0, 0.5, -1.04], lens: 40 }, { pos: [0.1, 0.5, -0.72], look: [0, 0.42, -0.92], lens: 30 }], bloom: [0.12, 0.35, 3.6] };
}
