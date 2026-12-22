// CineForge v20: contact sheet straight from rendered MP4 parts, decoded by Chrome (no ffmpeg needed, so it runs on the
// Mac as it is). Use it to look at a local render without moving 100+ MB: stage only the small JPEG.
//   node tools/sheet.mjs <parts dir> [--n 16] [--cols 4] [--w 480] [--from frame --to frame] [--out file.jpg]
//   node tools/sheet.mjs <parts dir> --per-shot [--at 0.15,0.5,0.85] [--cols 6]      (v22: storyboard)
// Reads manifest.json (tools/localrender.mjs) for the parts' frame ranges; picks n frames evenly across them (or across
// --from/--to) and labels each tile with its frame number and time. Writes <parts dir>/sheet.jpg by default.
// --per-shot: one tile per shot (or one per --at fraction of each shot), labelled with the shot name: the storyboard of an
// animatic or a review render, for Fable or for the producer. Writes <parts dir>/storyboard.jpg by default.
import fs from 'node:fs';
import path from 'node:path';
import { serve } from './server.mjs';
import { launchChrome } from './browser.mjs';

const args = process.argv.slice(2); const dir = path.resolve(args[0] || '.');
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const parts = m.parts.filter((p) => p.ok !== false);
const perShot = args.includes('--per-shot');
const N = +opt('n', 16), TW = +opt('w', perShot ? 320 : 480);
const first = +opt('from', parts[0].f0), last = +opt('to', parts[parts.length - 1].f1 - 1);
let frames, labels = null;
if (perShot) {
  if (!m.shots || !m.shots.length) { console.log('manifest.json has no shot list: render again with tools/localrender.mjs (v22)'); process.exit(2); }
  const at = String(opt('at', '0.5')).split(',').map(Number); frames = []; labels = [];
  const r0 = parts[0].f0, r1 = parts[parts.length - 1].f1;  // a partial render (--from/--to) shows the part of each shot it has
  for (const sh of m.shots) { const a0 = Math.max(sh.f0, r0), a1 = Math.min(sh.f1, r1); if (a1 <= a0) continue;
    for (const a of at) { frames.push(Math.round(a0 + (a1 - 1 - a0) * a)); labels.push(sh.name + (at.length > 1 ? ` ${a}` : '')); } }
} else frames = Array.from({ length: N }, (_, i) => Math.round(first + (last - first) * (N === 1 ? 0.5 : i / (N - 1))));
if (!frames.length) { console.log('no frames to show in this range'); process.exit(2); }
const COLS = +opt('cols', perShot ? Math.max(String(opt('at', '0.5')).split(',').length, 6) : 4);
const out = path.resolve(opt('out', path.join(dir, perShot ? 'storyboard.jpg' : 'sheet.jpg')));

const { srv, port } = await serve(dir);
const b = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required']);
const page = await b.newPage(); await page.goto(`http://127.0.0.1:${port}/__sheet`);
const data = await page.evaluate(async ({ parts, frames, labels, COLS, TW, film }) => {
  const urls = {};
  const partOf = (f) => parts.find((p) => f >= p.f0 && f < p.f1) || parts[parts.length - 1];
  const vid = document.createElement('video'); vid.muted = true; vid.preload = 'auto';
  let cv = null, g = null, TH = 0; const rows = Math.ceil(frames.length / COLS);
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i], p = partOf(f);
    if (!urls[p.name]) urls[p.name] = URL.createObjectURL(await (await fetch('/' + p.name)).blob());
    if (vid.dataset.src !== p.name) { vid.dataset.src = p.name; vid.src = urls[p.name]; await new Promise((r, j) => { vid.onloadeddata = r; vid.onerror = () => j(new Error('cannot decode ' + p.name)); }); }
    const fps = (p.f1 - p.f0) / vid.duration;  // the part's own frame rate
    vid.currentTime = Math.min(vid.duration - 0.5 / fps, (f - p.f0 + 0.5) / fps);
    await new Promise((r) => { vid.onseeked = r; });
    if (!cv) { TH = Math.round(TW * vid.videoHeight / vid.videoWidth); cv = document.createElement('canvas'); cv.width = TW * COLS; cv.height = TH * rows; g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height); }
    const x = (i % COLS) * TW, y = Math.floor(i / COLS) * TH; g.drawImage(vid, x, y, TW, TH);
    g.font = '600 14px sans-serif'; const label = (labels ? labels[i] + '  ' : '') + `f${f}  ${(f / fps).toFixed(2)}s`; g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x + 4, y + 4, g.measureText(label).width + 10, 20); g.fillStyle = '#fff'; g.fillText(label, x + 9, y + 19);
  }
  return cv.toDataURL('image/jpeg', 0.85);
}, { parts, frames, labels, COLS, TW, film: m.film });
fs.writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
console.log(`${out}  (${frames.length} frames: ${frames.join(', ')})`);
await b.close(); srv.close();
