// SLAY RIDE — the megacity trench (an original industrial canyon, rebuilt in code at a higher level of detail than the
// reference): three setback tiers of plated blocks on each side, deep piers every 30-45 m, pipe runs with glowing service
// bands on brackets, catwalks with railings, wall lamps, truss gantries and pipe bridges across the top, a deck floor
// with a lit rail channel. Then the city around it (thousands of towers) for the skyline and the aerial finale.
// Everything is one facade material (engine/greeble.js): the detail is in the shader, the geometry is boxes.
import * as THREE from 'three';
import { BoxSoup, facadeMaterial, STYLE } from '../../engine/greeble.js';
import { rng } from '../../engine/math.js';

export const TR = { Z0: 160, Z1: -1900, BASE: 20, FLOOR: 21, H1: 22, H2: 38, H3: 52, CHUNK: 100 };
const LAMP = { CYAN: 2, WARM: 3, ORANGE: 4, YELLOW: 5, RED: 6 };

// a truss member between two points (box rotated onto the segment)
function member(soup, a, b, w, h, g) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b); const L = A.distanceTo(B); const geo = new THREE.BoxGeometry(w, h, L);
  const m = new THREE.Matrix4().lookAt(A, B, Math.abs(B.y - A.y) / L > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)); m.setPosition(A.clone().add(B).multiplyScalar(0.5));
  // three's lookAt points -z at the target: our box's long axis is z, so that is fine
  soup.geo(geo, m, g, { uvScale: [w + h, L], face: [w + h, L] });
}
function pipe(soup, a, b, r, g) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b); const L = A.distanceTo(B); const geo = new THREE.CylinderGeometry(r, r, L, 14, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); const m = new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
  soup.geo(geo, m, Object.assign({ style: STYLE.PIPE }, g), { uvScale: [2 * Math.PI * r, L], face: [2 * Math.PI * r, L] });
}

export function buildTrench({ seed = 11, material = null } = {}) {
  const M = material || facadeMaterial({ name: 'trench' });
  const root = new THREE.Group(); root.name = 'trench';
  const info = { piers: [], gantries: [], fires: [], lamps: [], lowGantry: null, pipeBridges: [], material: M };
  const nChunks = Math.ceil((TR.Z0 - TR.Z1) / TR.CHUNK);
  const soups = Array.from({ length: nChunks }, () => new BoxSoup());
  const soupAt = (z) => soups[Math.max(0, Math.min(nChunks - 1, Math.floor((TR.Z0 - z) / TR.CHUNK)))];
  const r = rng(seed);
  const tones = [0, 0, 1, 4, 6, 3, 2, 0, 1, 7];
  const tone = () => tones[r.int(0, tones.length - 1)];

  // ---------------------------------------------------------------- floor (deck plates + rail channel)
  for (let z = TR.Z0; z > TR.Z1; z -= 25) {
    const s = soupAt(z - 12.5);
    s.box([0, -0.5, z - 12.5], [TR.FLOOR * 2, 1, 25], { seed: z * 0.37, style: STYLE.FLOOR, tone: 1, lit: 0 }, 'ny');
    for (const sx of [-1, 1]) {
      s.box([sx * 1.55, 0.08, z - 12.5], [0.22, 0.16, 25], { seed: 3, style: STYLE.TRIM, tone: 5 }, 'ny'); // rails
      s.box([sx * 2.35, 0.05, z - 12.5], [0.18, 0.1, 25], { seed: 4, style: STYLE.TRIM, tone: 5 }, 'ny');
      s.box([sx * 11.5, 0.04, z - 12.5], [0.6, 0.08, 25], { seed: 5, style: STYLE.TRIM, tone: 3 }, 'ny'); // gutter lip
      for (let k = 0; k < 3; k++) { const zz = z - 4 - k * 8.33; s.box([sx * 1.95, 0.05, zz], [0.16, 0.08, 0.35], { seed: 1, style: 0, tone: 5, e: LAMP.YELLOW }); s.box([sx * 11.2, 0.04, zz - 3], [0.12, 0.06, 0.6], { seed: 2, style: 0, tone: 5, e: LAMP.CYAN }); }
    }
    if (r() < 0.5) { const hx = r.range(-9, 9), hz = z - r.range(2, 23); s.box([hx, 0.06, hz], [r.range(1.2, 2.4), 0.12, r.range(1.2, 2.4)], { seed: r() * 99, style: STYLE.INDUSTRIAL, tone: 5 }); }
  }

  // ---------------------------------------------------------------- walls
  for (const sx of [-1, 1]) {
    const W = (d) => sx * d;              // x at distance d from the trench centre line
    const face = sx > 0 ? 'px' : 'nx';     // the face that looks away from the trench (never seen)
    // backing slabs (fill every gap)
    for (let z = TR.Z0; z > TR.Z1; z -= 40) {
      soupAt(z - 20).box([W(TR.BASE + 3), TR.H1 / 2, z - 20], [6, TR.H1, 40], { seed: r() * 99, style: 0, tone: tone() }, face + 'ny');
      soupAt(z - 20).box([W(TR.BASE + 5.5), (TR.H1 + TR.H2) / 2, z - 20], [5, TR.H2 - TR.H1, 40], { seed: r() * 99, style: 0, tone: tone() }, face + 'ny');
      soupAt(z - 20).box([W(TR.BASE + 8.5), (TR.H2 + TR.H3) / 2, z - 20], [5, TR.H3 - TR.H2, 40], { seed: r() * 99, style: 1, tone: tone() }, face + 'ny');
    }
    // tiered blocks
    const tiers = [{ y0: 0, y1: TR.H1, base: TR.BASE, dep: [0.4, 3.6] }, { y0: TR.H1, y1: TR.H2, base: TR.BASE + 3, dep: [0.4, 2.8] }, { y0: TR.H2, y1: TR.H3, base: TR.BASE + 6, dep: [0.3, 2.4] }];
    for (const T of tiers) {
      let z = TR.Z0;
      while (z > TR.Z1) {
        const L = r.range(3, 13); const zc = z - L / 2; const s = soupAt(zc); let y = T.y0;
        while (y < T.y1 - 0.5) {
          const h = Math.min(T.y1 - y, r.range(2.2, 9)); const d = r.range(...T.dep); const st = r() < 0.45 ? STYLE.PLATE : r() < 0.6 ? STYLE.INDUSTRIAL : STYLE.HABITAT;
          s.box([W(T.base - d / 2), y + h / 2, zc], [d, h, L - 0.04], { seed: r() * 999, style: st, tone: tone(), lit: r.range(0.05, 0.35) }, face);
          // small greebles on the block face
          const ng = r.int(0, 3);
          for (let k = 0; k < ng; k++) { const gw = r.range(0.5, 2.6), gh = r.range(0.4, 2.0), gd = r.range(0.2, 0.9);
            const gy = y + r.range(gh / 2 + 0.2, Math.max(gh / 2 + 0.3, h - gh / 2 - 0.2)), gz = zc + r.range(-L / 2 + gw / 2 + 0.2, L / 2 - gw / 2 - 0.2);
            if (L > gw + 0.5 && h > gh + 0.5) s.box([W(T.base - d - gd / 2), gy, gz], [gd, gh, gw], { seed: r() * 999, style: STYLE.INDUSTRIAL, tone: tone() }, face); }
          if (r() < 0.22) { const ly = y + r.range(0.6, h - 0.4); info.lamps.push({ x: W(T.base - d - 0.12), y: ly, z: zc, c: r() < 0.6 ? 'cyan' : 'warm' });
            s.box([W(T.base - d - 0.08), ly, zc + r.range(-L / 3, L / 3)], [0.16, 0.22, r.range(0.6, 1.6)], { seed: 1, style: 0, tone: 5, e: r() < 0.6 ? LAMP.CYAN : LAMP.WARM }); }
          y += h;
        }
        z -= L;
      }
    }
    // piers: deep, full-height ribs with stepped heads
    let zp = TR.Z0 - r.range(5, 30);
    while (zp > TR.Z1 + 10) {
      const w = r.range(3, 5.5), front = r.range(15.6, 16.6), s = soupAt(zp); const dep = TR.BASE + 2 - front; const top = TR.H2 + r.range(-4, 8);
      s.box([W(front + dep / 2), top / 2, zp], [dep, top, w], { seed: r() * 999, style: STYLE.PLATE, tone: r() < 0.5 ? 1 : 4, lit: 0.05 }, face + 'ny');
      s.box([W(front + dep / 2 - 0.6), top + 1.2, zp], [dep + 1.2, 2.4, w + 0.8], { seed: r() * 999, style: STYLE.TRIM, tone: 5 }, face);
      for (let k = 0; k < 3; k++) s.box([W(front - 0.25), 4 + k * 9 + r.range(0, 3), zp], [0.5, r.range(1.5, 3), w * 0.7], { seed: r() * 999, style: STYLE.INDUSTRIAL, tone: tone() }, face);
      s.box([W(front - 0.06), 2.0, zp], [0.12, 0.18, w * 0.8], { seed: 2, style: 0, tone: 5, e: LAMP.ORANGE });
      info.piers.push({ x: W(front), z: zp, w, top }); zp -= r.range(30, 48);
    }
    // pipe runs along the lower wall on brackets (some with glowing service bands, as in the reference)
    const runs = [{ y: r.range(3, 4.5), rad: 0.45, x: 15.3, glow: 1 }, { y: r.range(6, 8), rad: 0.3, x: 15.4, glow: 0 }, { y: r.range(12, 15), rad: 0.55, x: 15.2, glow: 1 }, { y: TR.H1 + 3.5, rad: 0.4, x: 18.2, glow: 0 }];
    for (const R of runs) {
      for (let z = TR.Z0; z > TR.Z1; z -= 50) {
        const s = soupAt(z - 25); pipe(s, [W(R.x), R.y, z], [W(R.x), R.y, z - 50], R.rad, { seed: r() * 99, tone: R.glow ? 6 : 5, e: R.glow ? 1 : 0 });
        for (let k = 0; k < 5; k++) { const bz = z - 5 - k * 10; s.box([W((R.x + TR.BASE - 3) / 2), R.y - R.rad - 0.12, bz], [Math.abs(TR.BASE - 3 - R.x) + 0.1, 0.18, 0.25], { seed: 3, style: STYLE.TRIM, tone: 5 }, face); }
      }
    }
    // catwalks with railings on the lower tier, in stretches
    for (let z = TR.Z0 - 20; z > TR.Z1 + 60; z -= r.range(90, 220)) {
      const len = r.range(40, 120), y = r.range(9, 18); const z1 = z - len;
      for (let zz = z; zz > z1; zz -= 20) {
        const s = soupAt(zz - 10); s.box([W(15.6), y, zz - 10], [1.8, 0.16, 20], { seed: 7, style: STYLE.INDUSTRIAL, tone: 5 });
        s.box([W(14.8), y + 1.05, zz - 10], [0.06, 0.06, 20], { seed: 7, style: STYLE.TRIM, tone: 5 }); s.box([W(14.8), y + 0.55, zz - 10], [0.04, 0.04, 20], { seed: 7, style: STYLE.TRIM, tone: 5 });
        for (let k = 0; k < 14; k++) s.box([W(14.8), y + 0.55, zz - 0.7 - k * 1.43], [0.05, 1.0, 0.05], { seed: 7, style: STYLE.TRIM, tone: 5 });
      }
    }
    // rooftop clutter above the top tier: blocks, tanks, masts with red beacons
    for (let z = TR.Z0; z > TR.Z1; z -= r.range(6, 18)) {
      const s = soupAt(z); const h = r.range(2, 18) * (r() < 0.12 ? 3 : 1); const d = r.range(4, 14), w = r.range(4, 14);
      s.box([W(TR.BASE + 7 + d / 2 + r.range(0, 6)), TR.H3 + h / 2, z], [d, h, w], { seed: r() * 999, style: r() < 0.5 ? STYLE.HABITAT : STYLE.INDUSTRIAL, tone: tone(), lit: 0.3 }, 'ny');
      if (r() < 0.12) { const mh = r.range(8, 25); const mx = W(TR.BASE + 9 + r.range(0, 4)); s.box([mx, TR.H3 + h + mh / 2, z], [0.35, mh, 0.35], { seed: 1, style: STYLE.TRIM, tone: 5 }, 'ny');
        s.box([mx, TR.H3 + h + mh + 0.2, z], [0.5, 0.4, 0.5], { seed: 1, style: 0, tone: 5, e: LAMP.RED }); }
    }
  }

  // ---------------------------------------------------------------- gantries and pipe bridges across the top
  let zg = TR.Z0 - 60;
  while (zg > TR.Z1 + 40) {
    const s = soupAt(zg); const kind = r() < 0.62 ? 'truss' : 'pipes';
    if (kind === 'truss') {
      const y = r.range(30, 44), D = r.range(3, 4.5), H = r.range(2.4, 3.6); const xl = -(TR.BASE + 4), xr = TR.BASE + 4;
      const g = { seed: r() * 999, style: STYLE.INDUSTRIAL, tone: r() < 0.5 ? 5 : 2 };
      for (const dz of [-D / 2, D / 2]) { member(s, [xl, y, zg + dz], [xr, y, zg + dz], 0.6, 0.7, g); member(s, [xl, y + H, zg + dz], [xr, y + H, zg + dz], 0.5, 0.6, g); }
      const n = 12; for (let k = 0; k <= n; k++) { const x = xl + (xr - xl) * k / n;
        for (const dz of [-D / 2, D / 2]) { member(s, [x, y, zg + dz], [x, y + H, zg + dz], 0.3, 0.3, g); if (k < n) member(s, [x, y + (k % 2 ? H : 0), zg + dz], [xl + (xr - xl) * (k + 1) / n, y + (k % 2 ? 0 : H), zg + dz], 0.22, 0.22, g); }
        member(s, [x, y, zg - D / 2], [x, y, zg + D / 2], 0.25, 0.25, g); }
      s.box([0, y - 0.15, zg], [xr - xl, 0.2, D * 0.8], { seed: r() * 99, style: STYLE.INDUSTRIAL, tone: 5 });
      for (let k = 0; k < 6; k++) s.box([xl + 6 + k * 7, y - 0.35, zg], [1.4, 0.12, 0.3], { seed: 1, style: 0, tone: 5, e: r() < 0.5 ? LAMP.WARM : LAMP.CYAN });
      if (r() < 0.6) pipe(s, [xl, y + H + 0.6, zg + D / 2 + 0.6], [xr, y + H + 0.6, zg + D / 2 + 0.6], 0.5, { seed: r() * 99, tone: 6, e: 1 });
      info.gantries.push({ z: zg, y, H, D });
    } else {
      const y = r.range(24, 40); const n = r.int(2, 4);
      for (let k = 0; k < n; k++) pipe(s, [-(TR.BASE + 6), y + k * 1.4, zg + (k % 2) * 1.2], [TR.BASE + 6, y + k * 1.4, zg + (k % 2) * 1.2], r.range(0.4, 0.7), { seed: r() * 99, tone: r() < 0.5 ? 5 : 6, e: r() < 0.4 ? 1 : 0 });
      for (const x of [-10, 0, 10]) s.box([x, y - 0.5, zg + 0.6], [0.4, 1.0, 3], { seed: 2, style: STYLE.TRIM, tone: 5 });
      info.pipeBridges.push({ z: zg, y, n });
    }
    zg -= r.range(38, 95); // director: twice the gantries
  }
  // the low gantry the team dives under (shot 'gantry'): a heavy service bridge at 14 m
  { const z = -720, y = 13.5, s = soupAt(z); const g = { seed: 31, style: STYLE.INDUSTRIAL, tone: 2 };
    s.box([0, y + 1.4, z], [2 * (TR.BASE + 2), 2.8, 5], { seed: 31, style: STYLE.PLATE, tone: 2 }, '');
    s.box([0, y - 0.2, z], [2 * TR.BASE, 0.4, 5.6], { seed: 32, style: STYLE.TRIM, tone: 5 });
    for (let k = 0; k < 9; k++) s.box([-16 + k * 4, y - 0.5, z - 2.9], [1.6, 0.14, 0.3], { seed: 1, style: 0, tone: 5, e: LAMP.ORANGE });
    for (let k = 0; k < 9; k++) s.box([-16 + k * 4, y - 0.5, z + 2.9], [1.6, 0.14, 0.3], { seed: 1, style: 0, tone: 5, e: LAMP.YELLOW });
    for (const sx of [-1, 1]) member(s, [sx * 15, y, z], [sx * 19.5, y - 6, z], 0.6, 0.8, g);
    info.lowGantry = { z, y: y - 0.4, top: y + 2.8 }; }

  // the low pipe bridge the team threads under (shot 'pipes')
  { const z = -1100, s = soupAt(z); for (let k = 0; k < 3; k++) pipe(s, [-(TR.BASE + 6), 14.2 + k * 1.25, z + (k % 2) * 1.1], [TR.BASE + 6, 14.2 + k * 1.25, z + (k % 2) * 1.1], 0.55, { seed: 70 + k, tone: k === 1 ? 6 : 5, e: k === 1 ? 1 : 0 });
    for (const x of [-12, -4, 4, 12]) s.box([x, 13.3, z + 0.55], [0.4, 0.8, 2.6], { seed: 72, style: STYLE.TRIM, tone: 5 }); info.lowPipes = { z, y: 13.6 }; }
  // fires: burning breaches in the walls (chase-time independent, world-fixed)
  for (let z = TR.Z0 - 40; z > TR.Z1; z -= r.range(45, 110)) { const sx = r() < 0.5 ? -1 : 1; info.fires.push({ p: [sx * r.range(15.5, 17.5), r.range(4, 30), z], R: r.range(1.6, 3.2), seed: r.int(1, 9999), dir: [-sx, 0, 0] }); }

  // tall smoke columns from the rooftops (read from the aerial)
  info.plumes = []; for (let z = TR.Z0 - 120; z > TR.Z1; z -= r.range(180, 320)) { const sx = r() < 0.5 ? -1 : 1; info.plumes.push({ p: [sx * r.range(26, 40), TR.H3 + 4, z], R: r.range(5, 8), seed: r.int(1, 9999), dir: [0, 1, 0] }); }
  soups.forEach((s, i) => { if (!s.count) return; const m = new THREE.Mesh(s.build(), M); m.name = 'trench_' + i; m.castShadow = true; m.receiveShadow = true; root.add(m); });
  root.userData.info = info;
  return root;
}

// the city: blocks on a street grid around the trench, taller towards the trench, sparse spires; detail fades early (k)
export function buildCity({ seed = 5, material = null, half = 1600, zMin = -2800, zMax = 900 } = {}) {
  const M = material || facadeMaterial({ name: 'city' });
  const root = new THREE.Group(); root.name = 'city'; const r = rng(seed); const soups = new Map();
  const soupAt = (x, z) => { const k = Math.floor(x / 400) + ',' + Math.floor(z / 400); if (!soups.has(k)) soups.set(k, new BoxSoup()); return soups.get(k); };
  const tones = [0, 1, 3, 4, 6, 7, 2, 1];
  for (let x = -half; x < half; x += 46) for (let z = zMin; z < zMax; z += 46) {
    if (Math.abs(x + 23) < TR.BASE + 26 && z > TR.Z1 - 40 && z < TR.Z0 + 40) continue; // the trench and its rooftop band
    const dx = Math.abs(x + 23); const near = Math.exp(-dx / 500); const nb = r.int(1, 4);
    for (let k = 0; k < nb; k++) {
      const w = r.range(10, 30), d = r.range(10, 30); const h = TR.H3 + r.range(-25, 30) + near * r.range(0, 70) * (r() < 0.25 ? 2.2 : 1);
      const cx = x + r.range(w / 2, 46 - w / 2), cz = z + r.range(d / 2, 46 - d / 2);
      soupAt(cx, cz).box([cx, h / 2, cz], [w, h, d], { seed: r() * 999, style: r() < 0.6 ? STYLE.HABITAT : STYLE.INDUSTRIAL, tone: tones[r.int(0, tones.length - 1)], lit: r.range(0.1, 0.45), k: 2.5 }, 'ny');
      if (r() < 0.25) { const h2 = r.range(4, 14); soupAt(cx, cz).box([cx, h + h2 / 2, cz], [w * 0.6, h2, d * 0.6], { seed: r() * 999, style: STYLE.INDUSTRIAL, tone: 5, k: 2.5 }, 'ny'); }
      if (r() < 0.06) { const mh = r.range(15, 40); soupAt(cx, cz).box([cx, h + mh / 2, cz], [0.6, mh, 0.6], { seed: 1, style: STYLE.TRIM, tone: 5, k: 2.5 }, 'ny'); soupAt(cx, cz).box([cx, h + mh + 0.3, cz], [1, 0.6, 1], { seed: 1, style: 0, tone: 5, e: LAMP.RED }); }
    }
  }
  // ground plane under the city
  const g = new BoxSoup(); g.box([0, -1, (zMin + zMax) / 2], [half * 2 + 400, 2, zMax - zMin + 400], { seed: 9, style: STYLE.FLOOR, tone: 5, k: 4 }, 'ny');
  for (const s of [...soups.values(), g]) { const m = new THREE.Mesh(s.build(), M); m.castShadow = false; m.receiveShadow = true; root.add(m); }
  return root;
}
