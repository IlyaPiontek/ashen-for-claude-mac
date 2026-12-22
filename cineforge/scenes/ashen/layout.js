// ASHEN by Claude.ai — the world. One frame: the block's. Units are metres.
// The block flies +z through space at SPEED (towards the black hole, far ahead at +z). Everything that rides with it (the
// ships, most cameras) is placed in this frame; space itself (dust, rocks) streams past in -z at SPEED.
// The logo face is the block's +z face (z = FACE_Z, normal +z). Seen from the front (camera at +z looking -z) screen right
// is +x and up is +y, so face coordinates (u, v) are simply (x, y).
import * as THREE from 'three';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export const BLOCK = { w: 80, h: 30, d: 10 };              // x, y, z extents, centred on the origin
export const FACE_Z = BLOCK.d / 2;                          // the logo face
export const SPEED = 120;                                   // m/s through space
export const SUN_DIR = V(0.45, 0.55, 0.70).normalize();     // towards the sun (front-left-high of the face as seen from the front... +x right, so front-right-high)

// The black hole: far ahead on the block's course. Hidden until the camera turns round to it (shot 'turn').
export const BH = { pos: V(-300, -40, 1300), rs: 36, diskIn: 3.0, diskOut: 9.5, tilt: 0.21 };   /* v3: rs 17 -> 36: the disk fills half the frame from the logo (the producer: the hole must dominate) */   // ahead and to the right (seen from behind the logo looking +z, screen right is -x)  // radii in units of rs; disk normal tilted towards the camera by `tilt` rad

// ---------------------------------------------------------------- the logo (face coordinates, metres, centred on the face)
// An original mark: a ring with a delta inside it (an orbit and an ember), the wordmark ASHEN in angular capitals with 45°
// chamfers, standing on a plinth engraved "by Claude.ai". Every outline is a closed polygon (counter-clockwise); holes clockwise.
const SH = { x: -14.35, y: -4.0 };                          // wordmark origin (A's bottom-left) after centring the whole logo
const glyphs = {
  A: { w: 9.6, outer: [[0, 0], [2.3, 0], [3.19, 2.6], [6.41, 2.6], [7.3, 0], [9.6, 0], [5.85, 11], [3.75, 11]], holes: [[[3.8, 4.4], [4.8, 7.33], [5.8, 4.4]]] },
  S: { w: 8.4, outer: [[0, 0], [6.9, 0], [8.4, 1.5], [8.4, 5.0], [6.9, 6.5], [2.0, 6.5], [2.0, 9.0], [8.4, 9.0], [8.4, 11], [1.5, 11], [0, 9.5], [0, 6.0], [1.5, 4.5], [6.4, 4.5], [6.4, 2.0], [0, 2.0]] },
  H: { w: 8.4, outer: [[0, 0], [2, 0], [2, 4.5], [6.4, 4.5], [6.4, 0], [8.4, 0], [8.4, 11], [6.4, 11], [6.4, 6.5], [2, 6.5], [2, 11], [0, 11]] },
  E: { w: 7.8, outer: [[1.5, 0], [7.8, 0], [7.8, 2], [2, 2], [2, 4.5], [6.6, 4.5], [6.6, 6.5], [2, 6.5], [2, 9], [7.8, 9], [7.8, 11], [1.5, 11], [0, 9.5], [0, 1.5]] },
  N: { w: 8.4, outer: [[0, 0], [2, 0], [2, 7.2], [6.2, 0], [8.4, 0], [8.4, 11], [6.4, 11], [6.4, 3.8], [2.2, 11], [0, 11]] },
};
const WORD = 'ASHEN'; const GAP = 1.7;
export const LETTERS = (() => { const out = []; let x = 0;
  for (const ch of WORD) { const g = glyphs[ch]; const mv = (p) => [SH.x + x + p[0], SH.y + p[1]];
    out.push({ ch, x0: SH.x + x, x1: SH.x + x + g.w, outer: g.outer.map(mv), holes: (g.holes || []).map((h) => h.map(mv)) }); x += g.w + GAP; }
  return out; })();
export const WORD_X = [SH.x, LETTERS[LETTERS.length - 1].x1];      // -14.35 .. 35.05
export const CAP = { y0: SH.y, y1: SH.y + 11 };                     // -4 .. 7
// the plinth under the wordmark, chamfered ends; the engraving is centred on it
export const PLINTH = { x0: SH.x - 0.5, x1: WORD_X[1] + 0.5, y0: SH.y - 3.7, y1: SH.y, chamfer: 0.9 };   /* v23 r1: taller, so the tagline can be 2.5 m (Fable: >= 16% of the frame in the reveal) */
export const PLINTH_POLY = [[PLINTH.x0 + PLINTH.chamfer, PLINTH.y0], [PLINTH.x1 - PLINTH.chamfer, PLINTH.y0], [PLINTH.x1, PLINTH.y0 + PLINTH.chamfer], [PLINTH.x1, PLINTH.y1], [PLINTH.x0, PLINTH.y1], [PLINTH.x0, PLINTH.y0 + PLINTH.chamfer]];
export const ENGRAVE = { text: 'by Claude.ai', cx: (WORD_X[0] + WORD_X[1]) / 2, cy: (PLINTH.y0 + PLINTH.y1) / 2, height: 2.5 };
// the emblem: ring + delta band whose corners meet the ring
export const EMBLEM = { cx: -26.25, cy: 0.0, rOut: 9.3, rIn: 7.0, triOut: 7.0, triIn: 3.2 };
export const triPts = (r, e = EMBLEM) => [0, 1, 2].map((k) => { const a = Math.PI / 2 + k * 2 * Math.PI / 3; return [e.cx + r * Math.cos(a), e.cy + r * Math.sin(a)]; });
export const LOGO_BOX = { u0: -35.55, u1: 35.55, v0: -9.3, v1: 9.3 };
// the crust cut lines: the outer slabs come off first
export const CRUST = { top: 10.2, bottom: -10.2, left: -37.0, right: 37.0 };

// ---------------------------------------------------------------- the three ships: where they hold station, where they come from
// arrive: beat of the drop out of warp; from: direction they come in along (unit, pointing from the station back up the line)
export const SHIPS = [   // stations composed for the MASTER angle (camera (-20, 9, 152) looking at (4, 2, 5), 35 mm): all three in frame
  // v3: each arrives its own way. ship 1 from behind the lens (past it, braking towards the block); ship 2 rising from below;
  // ship 3 on a strafing run across the face from the right (a long brake). brake = the drop's time constant (s).
  { name: 'ship1', station: V(6, -2, 94), from: V(0.26, 0.22, 0.94).normalize(), arrive: 28, accent: 0xff8a2a, brake: 0.26, drop: 46 },
  { name: 'ship2', station: V(-38, 15, 66), from: V(0.1, 0.15, -0.98).normalize(), arrive: 44, accent: 0x36d6ff, brake: 0.05, drop: 40 },   /* v3 r0: nose-on at the lens */
  { name: 'ship3', station: V(-16, 0, 99), from: V(0.93, -0.16, -0.33).normalize(), arrive: 60, accent: 0xb46bff, brake: 0.55, drop: 70 },
];
export const SHIP_LEN = 16;   // metres nose to tail (the blocking ship and the detailed one share it)
