// CineForge v20: render the film on THIS machine's GPU and write the MP4 parts straight to disk.
// On the producer's Mac this replaces the artifact render page: no publish, no part uploads, no 4 MB download chunks.
// In the cloud workspace it runs too (SwiftShader + software H.264), which is how it is tested; keep it to small sizes there.
//
//   node tools/localrender.mjs scenes/<film> [--preset full|review|test|fix] [--from s --to s] [--shots a,b]
//        [--w 1920 --h 1080 --samples N --mbps N] [--seg 150] [--out dir] [--timeout minutes]
//
//   full    1080p, film.meta.samples / mbps           review  960x540, 4 samples (the director's frame-by-frame pass)
//   test    film.meta.test range at full quality      fix     film.meta.fixShots (or --shots) at full quality, one part per shot
//   animatic a third of the film size (640x360, or 360x640 for 9:16), 1 sample (v22: the blocking cut for Fable round 0)
//
// Output: <out>/s00.mp4, s01.mp4, ... + manifest.json (GPU, settings, frames, ms/frame, wall time, every part's frame range,
// and the film's shot list with frame ranges, which tools/sheet.mjs --per-shot turns into a storyboard).
// Default <out> is scenes/<film>/out/<preset>_<YYYYMMDD-HHMMSS> (a fresh folder each time: nothing is ever deleted).
// Then: tools/ship.sh <out> <soundtrack.wav> <prefix>   (join, sound, master + phone copy, checks).
import fs from 'node:fs';
import path from 'node:path';
import { serve } from './server.mjs';
import { launchChrome, useGpu } from './browser.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const sceneArg = args[0];
if (!sceneArg || sceneArg.startsWith('--')) { console.log('usage: node tools/localrender.mjs scenes/<film> [--preset full|review|test|fix] ...'); process.exit(2); }
const root = path.resolve(import.meta.dirname, '..');
const sceneDir = path.resolve(sceneArg); const film = path.basename(sceneDir);
if (!fs.existsSync(path.join(sceneDir, 'film.js'))) { console.log('no film.js in', sceneDir); process.exit(2); }
const preset = String(opt('preset', 'full'));
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const OUT = path.resolve(opt('out', path.join(sceneDir, 'out', `${preset}_${stamp}`)));
fs.mkdirSync(OUT, { recursive: true });

// The render page is web/index.html placed next to the scene's film.js, with engine and font paths pointing into the repo
// and the libraries served from node_modules when they are installed (the cloud workspace has no CDN access).
const nm = (p) => fs.existsSync(path.join(root, 'node_modules', p));
let html = fs.readFileSync(path.join(root, 'web', 'index.html'), 'utf8')
  .replaceAll("import('./engine/", "import('../../engine/").replaceAll('url(./fonts/', 'url(../../assets/fonts/');
if (nm('three/build/three.module.js')) {
  const map = { imports: { three: '/node_modules/three/build/three.module.js', 'three/addons/': '/node_modules/three/examples/jsm/', 'three/examples/jsm/': '/node_modules/three/examples/jsm/',
    'three-mesh-bvh': '/node_modules/three-mesh-bvh/src/index.js', 'three-gpu-pathtracer': '/node_modules/three-gpu-pathtracer/src/index.js' } };
  html = html.replace(/<script type="importmap">[\s\S]*?<\/script>/, `<script type="importmap">${JSON.stringify(map)}</script>`);
}
if (nm('mp4-muxer/build/mp4-muxer.mjs')) html = html.replace('<script>\n', "<script>\n  globalThis.__muxerUrl = '/node_modules/mp4-muxer/build/mp4-muxer.mjs';\n");
const page_ = path.join(sceneDir, '_render.html'); fs.writeFileSync(page_, html);  // overwritten each run, ignored by git

const q = new URLSearchParams({ render: '', local: '1', pt: '0', preset, name: `${film}_${preset}` });
for (const k of ['from', 'to', 'shots', 'w', 'h', 'samples', 'mbps', 'seg', 'env', 'shadow']) { const v = opt(k, null); if (v !== null && v !== true) q.set(k, String(v)); }

const { srv, port } = await serve(root, 0, { sink: OUT });
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-watchdog',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--js-flags=--max-old-space-size=8192']);
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[page error]', e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) console.log('[page]', m.text().slice(0, 300)); });

const t0 = Date.now(); const rel = path.relative(root, sceneDir).split(path.sep).join('/');
console.log(`${film}: ${preset} render on ${useGpu ? 'the local GPU' : 'SwiftShader (CPU)'} -> ${OUT}`);
await page.goto(`http://127.0.0.1:${port}/${rel}/_render.html?${q.toString().replace('render=&', 'render&')}`);

const limit = +(opt('timeout', 180)) * 60000; let st = null, lastLine = '', lastFrame = -1, stallSince = Date.now();
for (;;) {
  await new Promise((r) => setTimeout(r, 2000));
  st = await page.evaluate(() => window.__render ? JSON.parse(JSON.stringify(window.__render)) : null).catch((e) => ({ phase: 'failed', error: 'page gone: ' + e.message }));
  if (!st) { if (Date.now() - t0 > 600000) { st = { phase: 'failed', error: 'render mode never started (10 min)' }; break; } continue; }
  const line = `${st.phase}  ${st.frame}/${st.frames}  ${st.msPerFrame ? st.msPerFrame.toFixed(0) + ' ms/f' : ''}  ${(st.bytes / 1e6).toFixed(1)} MB  parts ${(st.parts || []).length}`;
  if (line !== lastLine) { process.stdout.write(`\r${line}`.padEnd(110)); lastLine = line; }
  if (st.frame !== lastFrame) { lastFrame = st.frame; stallSince = Date.now(); }
  if (/^done|^failed/.test(st.phase) || st.error) break;
  if (Date.now() - t0 > limit) { st.error = `timeout after ${opt('timeout', 180)} min`; break; }
  if (st.frames && Date.now() - stallSince > 300000) { st.error = 'no new frame for 5 min'; break; }
}
process.stdout.write('\n');
const wallSec = (Date.now() - t0) / 1000;
const softGpu = /swiftshader|llvmpipe|software/i.test(st.gpu || '');
const manifest = { film, preset, ok: /^done/.test(st.phase) && !st.error, error: st.error || null, gpu: st.gpu, platform: process.platform,
  opts: st.opts, frames: st.frames, msPerFrame: Math.round(st.msPerFrame || 0), renderSec: st.wallMs ? +(st.wallMs / 1000).toFixed(1) : null, wallSec: +wallSec.toFixed(1),
  parts: (st.parts || []).map(({ name, f0, f1, size, ok }) => ({ name, f0, f1, size, ok })), shots: st.shotList || [],
  started: new Date(t0).toISOString(), finished: new Date().toISOString() };
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`${manifest.ok ? 'OK' : 'FAILED'}  ${manifest.frames} frames  ${manifest.msPerFrame} ms/frame  render ${manifest.renderSec ?? '-'} s  wall ${manifest.wallSec} s  ${manifest.parts.length} parts`);
console.log(`GPU: ${st.gpu}`);
if (useGpu && softGpu) console.log('WARNING: Chrome reported a software renderer on this computer. Run again with CF_HEADED=1 (a visible Chrome window).');
if (manifest.error) console.log('error:', manifest.error);
console.log('manifest:', path.join(OUT, 'manifest.json'));
await browser.close(); srv.close();
process.exit(manifest.ok ? 0 : 1);
