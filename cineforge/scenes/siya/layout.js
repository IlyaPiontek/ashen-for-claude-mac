// SIYAYA DIGITAL — where everything is. Metres, y up, floor at y = 0. Every module (room, laptop, plane, icons, cameras)
// reads its placement from here, so a move is one number.
//
// Siya faces -z (the window) at his desk. World +x is HIS right hand side while he sits there.
// The camera side of the room is +z (the door wall at z = ROOM.z1 exists, the plane flies past it).
import * as THREE from 'three';

export const ROOM = { x0: -1.5, x1: 1.5, z0: -1.3, z1: 2.0, h: 2.5, wallT: 0.16 };
// window opening in the back wall (z = ROOM.z0), sill inside at y0
export const WINDOW = { x0: -0.52, x1: 0.52, y0: 0.66, y1: 2.02, z: ROOM.z0, sillDepth: 0.18 };
// desk against the back wall, under the window
export const DESK = { x0: -0.66, x1: 0.66, z0: ROOM.z0, z1: -0.80, top: 0.415, slab: 0.04 };
// round swivel stool (no back: we see Siya's back against the window). seat = top of the cushion
export const CHAIR = { x: 0, z: -0.62, seat: 0.445, r: 0.17 };
// Siya seated: body origin = bottom centre of his head-body, on the cushion
export const SIYA_SEAT = new THREE.Vector3(CHAIR.x, CHAIR.seat, CHAIR.z);
export const SIYA_YAW = Math.PI; // local +z (his screen) -> world -z

// Siya's dimensions (from the six-view turnaround, head width 230 px = 0.56 m)
export const SIYA = {
  W: 0.56, H: 0.50, D: 0.33,           // head-body box
  screen: { w: 0.43, h: 0.37, r: 0.075, inset: 0.012, cy: 0.255 }, // screen rect on the front face, centre height above the bottom
  armRoot: [0.285, 0.115, 0.04],       // local (x mirrored), arms come out of the sides, a little forward of mid-depth
  armLen: 0.14, armR: 0.026,           // rubber-hose tube, rest length (it stretches to ~0.3 m when he reaches)
  legRoot: [0.098, 0.015, 0.0], legLen: 0.12, legR: 0.027,
  boot: { w: 0.17, l: 0.23, h: 0.165 },
  glove: 0.15,                         // wrist to fingertip
  antenna: { root: [0.045, 0.5, -0.01], len: 0.2, r: 0.0145, star: 0.105 },
  led: [0.281, 0.25, 0.0],             // amber LED on his LEFT side (local +x)
  eyeY: 0.27,                          // eye centres above the bottom
};

// laptop on the desk (toy-scaled to Siya). base centre on the desk; the hinge is the back edge of the base
export const LAPTOP = {
  x: 0.0, z: -0.92, w: 0.32, d: 0.22, base: 0.014, lid: 0.205, lidT: 0.008,
  openAngle: 1.86,                     // rad from closed (lid ~16 degrees past vertical)
  screen: { w: 0.29, h: 0.18125 },     // 16:10 display area on the lid
  trackpad: { x: 0.0, z: -0.845, w: 0.11, d: 0.062 },
  power: { x: 0.122, z: -0.848, r: 0.0115 }, // round power button at the front right of the deck (within his reach)
};
export const HINGE = new THREE.Vector3(LAPTOP.x, DESK.top + LAPTOP.base, LAPTOP.z - LAPTOP.d / 2);
export const DESK_TOP_Y = DESK.top;

// pendant lamp (the plane loops round it) and other anchors
export const LAMP = new THREE.Vector3(0.85, 1.92, 1.2); // centre of the shade (v21: moved out of the plane's airspace and the firework's frame, FAILURE_MODES 238)
export const MOON_DIR = new THREE.Vector3(-0.28, 0.42, -1).normalize(); // direction TO the moon (seen through the window)
// light entering the room from the moon: travels along -MOON_DIR
