// CineForge capture tool — renders a scene page frame-exactly in headless Chrome.
//   node tools/render.mjs <scene-dir> --stills 1.0,4.5,...      -> out/stills/<t>.jpg
//   node tools/render.mjs <scene-dir> --shots 0,1,2 [--video]   -> out/shots/NN_name.mp4 (one file per shot)
//   node tools/render.mjs <scene-dir> --film                    -> all shots + concat -> out/film_silent.mp4
//   options: --w 1920 --h 1080 --q 0.95 --crf 16 --out out --cues (dump cue sheet + curves for audio) --part k/n (k-th of n frame ranges)
import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { serve } from './server.mjs';

const args = process.argv.slice(2); const sceneDir = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const W = +opt('w', 1920), H = +opt('h', 1080), Q = +opt('q', 0.95), CRF = opt('crf', '16'), OUT = path.resolve(opt('out', path.join(sceneDir, 'out')));
fs.mkdirSync(OUT, { recursive: true });
const root = path.resolve(import.meta.dirname, '..');
const { srv, port } = await serve(root);
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-watchdog', '--js-flags=--max-old-space-size=4096']);
const page = await browser.newPage({ viewport: { width: W, height: H } });
let ctxLost = false; page.on('console', (m) => { const t = m.text(); if (/Context Lost|CONTEXT_LOST/.test(t)) ctxLost = true; if (!/GPU stall|GL Driver/.test(t)) console.log('[page]', t); }); // a lost WebGL context silently drops baked env maps: abort the chunk instead of writing bad frames
let __ready = false; page.on('pageerror', (e) => { console.log('[page error]', e.message); if (!__ready) { console.log('scene failed to build: stopping'); process.exit(1); } }); // fail fast instead of waiting 10 min for CF.ready
const rel = path.relative(root, path.resolve(sceneDir));
{ const init = opt('init', null); if (init) await page.addInitScript(init); } // --init "js": runs before the scene builds (A/B of build-time knobs via window.__knobs)
await page.goto(`http://127.0.0.1:${port}/${rel}/index.html?capture=1&w=${W}&h=${H}`);
await page.waitForFunction(() => window.CF && window.CF.ready, null, { timeout: 600000 }); __ready = true;
const info = await page.evaluate(() => ({ fps: CF.fps, duration: CF.duration, shots: CF.shots }));
console.log(`film: ${info.duration.toFixed(2)}s @ ${info.fps}fps, ${info.shots.length} shots`);

async function grab(t) { return page.evaluate(([t, q]) => { CF.render(t); return CF.grab(q); }, [t, Q]).then((d) => Buffer.from(d.split(',')[1], 'base64')); }

if (opt('cues', false)) {
  const data = await page.evaluate(() => ({ cues: CF.cues, shots: CF.shots, duration: CF.duration, curves: CF.curves ? CF.curves() : null }));
  fs.writeFileSync(path.join(OUT, 'cues.json'), JSON.stringify(data)); console.log('cues ->', path.join(OUT, 'cues.json'));
}
const ev = opt('eval', null); if (ev) await page.evaluate(ev);
{ const es = opt('evalshot', null); if (es) { const d = await page.evaluate((q) => CF.grab(q), Q); fs.writeFileSync(es, Buffer.from(d.split(',')[1], 'base64')); console.log('evalshot', es); } } // grab the canvas as --eval left it
const stills = opt('stills', null);
if (stills) {
  fs.mkdirSync(path.join(OUT, 'stills'), { recursive: true });
  for (const s of String(stills).split(',')) { const t = parseFloat(s); const t0 = Date.now(); const buf = await grab(t); const f = path.join(OUT, 'stills', `t${t.toFixed(2)}.jpg`); fs.writeFileSync(f, buf); console.log('still', f, Date.now() - t0, 'ms'); }
}
// --chunk K: render each shot as K-frame chunks under shots/chunks/ and skip chunks that already exist, so a crashed or
// context-lost render resumes where it stopped (tools/runshot.sh retries); finished chunks are joined with -c copy.
async function encodeRange(name, fps, f0, f1, tmp, fin) {
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', String(opt('preset', 'medium')), '-crf', String(CRF), '-pix_fmt', 'yuv420p', '-r', String(fps), '-movflags', '+faststart', tmp], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res) => ff.on('close', res)); const t0 = Date.now();
  for (let f = f0; f < f1; f++) {
    const buf = await grab(f / fps);
    if (ctxLost) { ff.stdin.destroy(); ff.kill('SIGKILL'); try { fs.unlinkSync(tmp); } catch {} console.log(`\n${name}: WebGL context lost at frame ${f}: chunk discarded, exiting for a clean restart`); process.exit(3); }
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if ((f - f0) % 5 === 0) process.stdout.write(`\r${name} ${f - f0 + 1}/${f1 - f0}  ${((Date.now() - t0) / (f - f0 + 1)).toFixed(0)}ms/f   `);
  }
  ff.stdin.end(); const code = await done; process.stdout.write('\n');
  if (code === 0) fs.renameSync(tmp, fin); else { console.log('ffmpeg failed', code); process.exit(4); }
}
async function renderShotChunked(i, K) {
  const s = info.shots[i]; const fps = info.fps; const f0 = Math.round(s.start * fps), f1 = Math.round((s.start + s.dur) * fps);
  const name = `${String(i).padStart(2, '0')}_${s.name}`; const dir = path.join(OUT, 'shots', 'chunks'); fs.mkdirSync(dir, { recursive: true });
  const parts = [];
  for (let a = f0; a < f1; a += K) {
    const b = Math.min(f1, a + K); const fin = path.join(dir, `${name}_c${String(a).padStart(5, '0')}_${b - a}.mp4`); parts.push(fin);
    if (fs.existsSync(fin)) { console.log(`${path.basename(fin)} cached`); continue; }
    await encodeRange(`${name}[${a}-${b})`, fps, a, b, fin.replace(/\.mp4$/, '.tmp.mp4'), fin);
  }
  const list = path.join(dir, `${name}.txt`); fs.writeFileSync(list, parts.map((f) => `file '${f}'`).join('\n'));
  const out = path.join(OUT, 'shots', `${name}.mp4`), tmp = out.replace(/\.mp4$/, '.tmp.mp4');
  const code = await new Promise((res) => spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', tmp], { stdio: 'inherit' }).on('close', res));
  if (code === 0) { fs.renameSync(tmp, out); console.log('joined', out); } else { console.log('join failed'); process.exit(5); }
  return out;
}
async function renderShot(i) {
  const s = info.shots[i]; const fps = info.fps;
  let f0 = Math.round(s.start * fps), f1 = Math.round((s.start + s.dur) * fps);
  // --part k/n renders only the k-th of n equal frame ranges of each shot (for splitting a slow shot across processes)
  const part = opt('part', null); let suffix = '';
  if (part) { const [k, n] = String(part).split('/').map(Number); const len = f1 - f0; const a = f0 + Math.round(len * k / n), b = f0 + Math.round(len * (k + 1) / n); f0 = a; f1 = b; suffix = `_p${k}`; }
  const name = `${String(i).padStart(2, '0')}_${s.name}${suffix}`; const tmp = path.join(OUT, 'shots', `${name}.tmp.mp4`), fin = path.join(OUT, 'shots', `${name}.mp4`);
  fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', String(opt('preset', 'medium')), '-crf', String(CRF), '-pix_fmt', 'yuv420p', '-r', String(fps), '-movflags', '+faststart', tmp], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res) => ff.on('close', res));
  const t0 = Date.now();
  for (let f = f0; f < f1; f++) {
    const buf = await grab(f / fps);
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if ((f - f0) % 15 === 0) process.stdout.write(`\r${name} ${f - f0 + 1}/${f1 - f0}  ${((Date.now() - t0) / (f - f0 + 1)).toFixed(0)}ms/f   `);
  }
  ff.stdin.end(); const code = await done; process.stdout.write('\n');
  if (code === 0) fs.renameSync(tmp, fin); else console.log('ffmpeg failed', code);
  return fin;
}
let shotIdx = opt('shots', null);
if (opt('film', false)) shotIdx = info.shots.map((_, i) => i).join(',');
if (shotIdx) {
  const list = String(shotIdx).split(',').map(Number); const files = [];
  const K = Number(opt('chunk', 0)); for (const i of list) files.push(K > 0 ? await renderShotChunked(i, K) : await renderShot(i));
  if (opt('film', false)) {
    const all = info.shots.map((s, i) => path.join(OUT, 'shots', `${String(i).padStart(2, '0')}_${s.name}.mp4`));
    fs.writeFileSync(path.join(OUT, 'concat.txt'), all.map((f) => `file '${f}'`).join('\n'));
    await new Promise((res) => spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(OUT, 'concat.txt'), '-c', 'copy', path.join(OUT, 'film_silent.mp4')], { stdio: 'inherit' }).on('close', res));
    console.log('film ->', path.join(OUT, 'film_silent.mp4'));
  }
}
await browser.close(); srv.close();
