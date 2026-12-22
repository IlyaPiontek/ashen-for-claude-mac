// SIYA lab part: the ROOM set. ?part=room
// Views: v0 behind the stool (the film's main angle), v1 wide high from the door corner, v2 outside on the facade, v3 Siya's view out of the window.
// LAB-ONLY stand-ins (named LAB_ONLY_*): a cream box for Siya on the stool and a closed laptop slab, so the composition can be judged.
import { buildRoom } from '../../siya/room.js';
import { CHAIR, SIYA, SIYA_SEAT, LAPTOP, DESK } from '../../siya/layout.js';
import { toy, COL } from '../../siya/toy.js';
import { rbox } from '../../../engine/geometry.js';

export async function buildPart({ set, stage, THREE, q }) {
  const room = buildRoom(); set.add(room.group);
  // LAB ONLY: stand-in for Siya (cream rounded box on the stool) and a closed laptop
  const siya = new THREE.Mesh(rbox(SIYA.W, SIYA.H, SIYA.D, 0.07, 5), toy.plastic(COL.cream)); siya.name = 'LAB_ONLY_siya'; siya.position.set(SIYA_SEAT.x, SIYA_SEAT.y + SIYA.H / 2, SIYA_SEAT.z); siya.castShadow = true; siya.receiveShadow = true; set.add(siya);
  const lap = new THREE.Mesh(rbox(LAPTOP.w, 0.02, LAPTOP.d, 0.006, 3), toy.plastic(0xc9cdd2)); lap.name = 'LAB_ONLY_laptop'; lap.position.set(LAPTOP.x, DESK.top + 0.01, LAPTOP.z); lap.castShadow = true; lap.receiveShadow = true; set.add(lap);
  stage.envFromScene('roomNight', room.envScene('night'), { size: 256, pos: [0, 1.0, 0] });
  if (q && q.get && q.get('warm')) stage.envFromScene('roomWarm', room.envScene('warm'), { size: 256, pos: [0, 1.0, 0] });
  window.ROOM_SET = room;
  const views = [
      { pos: [0.35, 0.95, 0.6], look: [0, 1.0, -1.3], lens: 24 },
      { pos: [1.3, 2.2, 1.85], look: [-0.2, 0.5, -0.8], lens: 16 },
      { pos: [0.2, 1.3, -2.6], look: [0, 1.35, -1.3], lens: 26 },
      { pos: [0, 0.72, -0.82], look: [-0.35, 1.35, -6], lens: 28 },
  ];
  window.ROOM_VIEWS = views; /* the lab's debug tools overwrite entries to look anywhere */
  return {
    light: 'own', env: q && q.get && q.get('warm') ? 'roomWarm' : 'roomNight', bloom: [0.3, 0.55, 0.88],
    update: (t) => room.update({ t }),
    views,
  };
}
