// SIYA lab part: the products (7 app-icon tiles with labels, 4 glass platform windows, the ring logo, a dark-room aura test).
//   tools/cloudchrome.sh node tools/variants.mjs scenes/siyalab --q "part=products" --t 0.5,1.5,2.5,3.5,4.5 --w 540 --h 960 --out /tmp/lab_products
// views: 0 the seven tiles front-on, 1 close-up of two tiles (edges, bevels, clear coat), 2 the four panels, 3 the ring logo,
// 4 the dark-room test (studio lights off, three tiles + a panel + the ring with their auras / glow); 5..8 each panel straight on
// (UI legibility); 9 the dark room closer. ?dark=1 switches the studio lights off in every view.
export async function buildPart({ set, stage, film, THREE, studio, q }) {
  const P = await import('../../siya/products.js'); const art = await import('../../siya/iconart.js');
  const darkAll = !!(q && q.get && q.get('dark') === '1');
  const main = new THREE.Group(); set.add(main);

  // ---- seven tiles in an arc, each with its label ----
  const tiles = []; const arc = new THREE.Group(); arc.position.set(0, 0.30, 0); main.add(arc);
  art.APPS.forEach((a, i) => {
    const ang = (i - 3) * 0.25; const R = 0.55; const tile = P.buildIconTile(a.id, { size: 0.12 });
    tile.position.set(R * Math.sin(ang), 0, R * (1 - Math.cos(ang))); tile.rotation.y = -ang; arc.add(tile);
    const lab = P.buildIconLabel(a.id, { width: 0.15 }); lab.position.set(tile.position.x, -0.098, tile.position.z + 0.02); arc.add(lab); tiles.push(tile);
  });
  // ---- four panels behind ----
  const panels = []; const pg = new THREE.Group(); pg.position.set(0, 0.86, -0.55); main.add(pg);
  art.PLATFORMS.forEach((p, i) => { const pn = P.buildPlatformPanel(p.id, { width: 0.36 }); const ang = (i - 1.5) * 0.28; pn.position.set(0.82 * Math.sin(ang) * 0.9, (i % 2 ? 0.1 : -0.02), -0.74 * (1 - Math.cos(ang))); pn.rotation.y = -ang; pg.add(pn); panels.push(pn); });
  // ---- ?bg=f3eef6 (pearl sky, light) or ?bg=2a3150 (night room, dark): a backdrop wall behind the four panels, for the panel look check (views 2, 5..8) ----
  const bgq = q && q.get && q.get('bg');
  if (bgq) { const wallBg = new THREE.Mesh(new THREE.PlaneGeometry(6, 3), new THREE.MeshBasicMaterial({ color: new THREE.Color('#' + bgq.replace('#', '')), toneMapped: false })); wallBg.position.set(0, 0.9, -1.3); main.add(wallBg); }
  // ---- ring logo ----
  const ring = P.buildRingLogo({ radius: 0.4, dot: 0.1 }); ring.position.set(0, 0.62, -2.6); main.add(ring);
  // ---- the dark-room test: far away, so the main arrangement stays visible and batchable; only the studio LIGHTS go off ----
  const DX = 60; const dark = new THREE.Group(); dark.position.set(DX, 0, 0); set.add(dark);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a1b22, roughness: 0.45, metalness: 0 })); floor.position.y = 0.002; dark.add(floor);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(8, 4), new THREE.MeshStandardMaterial({ color: 0x24262f, roughness: 0.7 })); wall.position.set(0, 2, -1.2); dark.add(wall);
  const spots = [['clockx', -0.34, 0.34, 0.0], ['roadsafari', 0.0, 0.5, 0.3], ['periwise', 0.34, 0.30, 0.0]];
  spots.forEach(([id, x, y, z]) => { const t = P.buildIconTile(id, { size: 0.14 }); t.position.set(x, y, z); t.rotation.y = -x * 0.8; dark.add(t); t.userData.setGlow(1.2);
    const a = P.buildAuraLight(t.userData.color); a.setStrength(1); t.add(a); const l = P.buildIconLabel(id, { width: 0.17 }); l.position.set(x, y - 0.115, z + 0.03); dark.add(l); });
  const dring = P.buildRingLogo({ radius: 0.3, dot: 0.075 }); dring.position.set(-1.4, 0.6, -0.3); dark.add(dring);
  const dpan = P.buildPlatformPanel('immobilienbutler', { width: 0.34 }); dpan.position.set(0.0, 0.78, -0.55); dpan.userData.setGlow(1.15); dark.add(dpan);

  // ---- checks printed for the report (variants.mjs forwards console lines that start with VAR) ----
  const info = []; const geos = new Set();
  const winding = (geo) => { const p = geo.attributes.position, n = geo.attributes.normal, ix = geo.index; let bad = 0, flip = 0; const tris = ix.count / 3;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), fn = new THREE.Vector3(), ctr = new THREE.Vector3(), vn = new THREE.Vector3(), tmp = new THREE.Vector3();
    for (let t = 0; t < tris; t++) { const a = ix.getX(t * 3), b = ix.getX(t * 3 + 1), c = ix.getX(t * 3 + 2); A.fromBufferAttribute(p, a); B.fromBufferAttribute(p, b); C.fromBufferAttribute(p, c);
      fn.subVectors(B, A).cross(tmp.subVectors(C, A)); if (fn.lengthSq() < 1e-16) continue; fn.normalize(); ctr.copy(A).add(B).add(C).multiplyScalar(1 / 3);
      vn.fromBufferAttribute(n, a).add(tmp.fromBufferAttribute(n, b)).add(tmp.fromBufferAttribute(n, c));
      if (fn.dot(vn) <= 0) bad++; if (fn.dot(ctr) <= 0) flip++; }
    return { tris, badVsNormals: bad, inwardVsCentroid: flip }; };
  main.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.index && !geos.has(o.geometry) && /slab|dot|glass/.test(o.name)) { geos.add(o.geometry); info.push(`${o.parent.name}/${o.name} ${JSON.stringify(winding(o.geometry))} verts ${o.geometry.attributes.position.count}`); } });
  console.log('VAR winding ' + info.join(' | '));
  const sizeTris = (o) => { let n = 0; o.traverse((m) => { if (m.isMesh) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; }); return n; };
  console.log(`VAR triangles tile ${sizeTris(tiles[0])} | panel ${sizeTris(panels[0])} | ring ${sizeTris(ring)} | label ${sizeTris(P.buildIconLabel('steelx'))}`);

  const V = (x, y, z) => [x, y, z];
  const views = [
    { pos: V(0, 0.31, 1.9), look: V(0, 0.28, 0.1), lens: 40 },
    { pos: V(-0.12, 0.34, 0.62), look: V(-0.1, 0.3, 0.02), lens: 45 },
    { pos: V(0, 0.86, 2.0), look: V(0, 0.86, -0.6), lens: 24 },
    { pos: V(0.9, 0.7, -1.2), look: V(0, 0.62, -2.6), lens: 40 },
    { pos: V(DX, 0.45, 1.5), look: V(DX, 0.45, 0.0), lens: 36 },
  ];
  /* extra close-ups: views 5..8 each panel straight on, 9 the dark room closer */
  main.updateMatrixWorld(true);
  panels.forEach((pn) => { const w = new THREE.Vector3(); pn.getWorldPosition(w); const f = new THREE.Vector3(0, 0, 1).applyQuaternion(pn.getWorldQuaternion(new THREE.Quaternion())); views.push({ pos: V(w.x + f.x * 0.95, w.y + f.y * 0.95, w.z + f.z * 0.95), look: V(w.x, w.y, w.z), lens: 50 }); });
  views.push({ pos: V(DX - 0.1, 0.4, 0.75), look: V(DX, 0.42, 0.0), lens: 40 });
  views.push({ pos: V(DX - 1.4, 0.6, 0.95), look: V(DX - 1.4, 0.6, -0.3), lens: 40 });
  const isDark = (t) => darkAll || (t >= 4 && t < 5) || t >= 9;
  return {
    views, light: 'studio',
    envIntensity: (u, lt, t) => (isDark(t) ? 0.025 : 1),
    update(t) { const d = isDark(t); studio.traverse((o) => { if (o.isLight) o.visible = !d; }); },
  };
}
