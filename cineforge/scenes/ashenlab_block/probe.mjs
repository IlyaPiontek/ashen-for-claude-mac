// ASHEN LAB block probe: load the lab on the Mac GPU and print
//   - console messages, failed requests and the monolith's build stats;
//   - mesh checks: every region mesh closed (each directed edge matched by its reverse), outward winding (positive signed
//     volume), total volume = the slab's, and every face-outline edge shared by two regions (no cracks / T-junctions);
//   - ms per frame (synchronised with readPixels) at the given size for the given lab times, with and without the block;
//   - texture units of the block's programs and the worst program in the scene.
//   node scenes/ashenlab_block/probe.mjs [t1,t2,...] [--w 1920 --h 1080] [--n 4]
import path from 'node:path';
import { serve } from '../../tools/server.mjs';
import { launchChrome, gpuName } from '../../tools/browser.mjs';
const args = process.argv.slice(2); const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const times = (args[0] && !args[0].startsWith('--') ? args[0] : '0.5,1.5,7.5,8.5,12.5').split(',').map(Number);
const NOSKY = args.includes('--nosky'); const W = +opt('w', 1920), H = +opt('h', 1080), N = +opt('n', 4);
const root = path.resolve(import.meta.dirname, '../..');
const { srv, port } = await serve(root);
const b = await launchChrome(['--disable-gpu-watchdog']);
const p = await b.newPage({ viewport: { width: W, height: H } });
p.on('pageerror', (e) => console.log('[pageerror]', e.message));
p.on('console', (m) => { if (!/render targets cannot be cloned/.test(m.text())) console.log('[console]', m.type(), m.text().slice(0, 600)); });
p.on('response', (r) => { if (r.status() >= 400) console.log('[http]', r.status(), r.url()); });
const t0 = Date.now();
await p.goto(`http://127.0.0.1:${port}/scenes/ashenlab_block/index.html?capture=1&w=${W}&h=${H}`);
await p.waitForFunction(() => window.CF && window.CF.ready, null, { timeout: 300000 });
console.log('ready in', Date.now() - t0, 'ms on', await gpuName(p));
const r = await p.evaluate(({ times, N, NOSKY }) => {
  if (NOSKY) window.FILM.stage.scene.traverse((o) => { if (o.name === 'spaceSky') o.visible = false; });
  const F = window.FILM, M = globalThis.__mono, R = F.stage.renderer, gl = R.getContext(); const out = { build: M.stats, buildMs: globalThis.__monoBuildMs };
  const key = (x, y, z) => `${Math.round(x * 2000)},${Math.round(y * 2000)},${Math.round(z * 2000)}`;
  const meshes = [M.logo.children[0], ...M.pieces.map((q) => q.mesh)]; const bad = []; const owner = new Map(); let vol0 = 0;
  for (const m of meshes) { const pos = m.geometry.attributes.position; const E = new Map(); let vol = 0;
    for (let i = 0; i < pos.count; i += 3) { const v = [0, 1, 2].map((k) => [pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k)]); const ks = v.map((q) => key(...q));
      vol += (v[0][0] * (v[1][1] * v[2][2] - v[1][2] * v[2][1]) - v[0][1] * (v[1][0] * v[2][2] - v[1][2] * v[2][0]) + v[0][2] * (v[1][0] * v[2][1] - v[1][1] * v[2][0])) / 6;
      for (let k = 0; k < 3; k++) { const a = ks[k], c = ks[(k + 1) % 3]; if (a === c) continue; const e = a + '>' + c; E.set(e, (E.get(e) || 0) + 1); } }
    let open = 0, dup = 0; for (const [e, n] of E) { const [a, c] = e.split('>'); const rev = E.get(c + '>' + a) || 0; if (n > 1) dup++; if (rev !== n) open++; }
    vol0 += vol; const where = []; for (const [e, n] of E) { const [a, c] = e.split('>'); if ((E.get(c + '>' + a) || 0) !== n || n > 1) where.push(e + ' x' + n); }
    if (open || dup || vol <= 0) bad.push({ name: m.name, open, dup, vol: +vol.toFixed(2), where: where.slice(0, 8) });
    for (const e of E.keys()) { const [a, c] = e.split('>'); if (a.split(',')[2] !== c.split(',')[2]) continue; const u = a < c ? a + '|' + c : c + '|' + a; const l = owner.get(u) || new Set(); l.add(m.name); owner.set(u, l); } }
  let cracks = 0, capEdges = 0; const ex = [];
  for (const [u, l] of owner) { const [a, c] = u.split('|').map((s) => s.split(',').map(Number).map((x) => x / 2000)); const onOut = (q) => Math.abs(Math.abs(q[0]) - 40) < 1e-3 || Math.abs(Math.abs(q[1]) - 15) < 1e-3;
    if (onOut(a) && onOut(c)) continue; capEdges++; if (l.size === 1) { /* an interior cap edge seen by one mesh only: either a triangulation edge (fine) or a crack; outline edges are the ones with a wall */ } }
  // outline edges = cap edges that also bound a wall: check them through the walls instead: every wall quad's top edge must appear in exactly two meshes
  const wallTop = new Map();
  for (const m of meshes) { const pos = m.geometry.attributes.position, kind = m.geometry.attributes.aKind;
    for (let i = 0; i < pos.count; i += 6) { if (kind.getX(i) !== 1) continue; const a = key(pos.getX(i), pos.getY(i), pos.getZ(i)), c = key(pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2)); const u = a < c ? a + '|' + c : c + '|' + a; const l = wallTop.get(u) || []; l.push(m.name); wallTop.set(u, l); } }
  for (const [u, l] of wallTop) if (l.length !== 2 || l[0] === l[1]) { cracks++; if (ex.length < 5) ex.push({ u, l }); }
  out.mesh = { meshes: meshes.length, bad, totalVolume: +vol0.toFixed(1), expected: 80 * 30 * 10, cutWallEdges: wallTop.size, unmatchedCutWallEdges: cracks, ex };
  const px = new Uint8Array(4); const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const time = (t) => { F.renderAt(t); sync(); const a = performance.now(); for (let i = 0; i < N; i++) F.renderAt(t); sync(); return (performance.now() - a) / N; };
  out.frames = [];
  for (const t of times) { const s = F.shotAt(t); const ms = time(t); M.group.visible = M.logo.visible = false; const ms0 = time(t); M.group.visible = M.logo.visible = true;
    out.frames.push({ t, shot: s.name, samples: s.samples, msFrame: +ms.toFixed(1), msWithoutBlock: +ms0.toFixed(1), msPerSample: +(ms / s.samples).toFixed(2), blockMsPerSample: +((ms - ms0) / s.samples).toFixed(2) }); }
  const S = new Set([gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_3D, gl.SAMPLER_2D_ARRAY]);
  const units = (q) => { const n = gl.getProgramParameter(q.program, gl.ACTIVE_UNIFORMS); let c = 0; const names = []; for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(q.program, i); if (S.has(u.type)) { c += u.size; names.push(u.name); } } return { c, names: names.join(' ') }; };
  out.blockPrograms = R.info.programs.filter((q) => /physical/.test(q.cacheKey)).map((q) => units(q));
  out.maxUnitsAnyProgram = Math.max(...R.info.programs.map((q) => units(q).c)); out.programsOver16 = R.info.programs.filter((q) => units(q).c > 16).length;
  return out;
}, { times, N, NOSKY });
console.log(JSON.stringify(r, null, 1));
await b.close(); srv.close();
