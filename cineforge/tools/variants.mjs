// CineForge A/B tool: load the scene once, then render the same time(s) under several live variants and save a labelled
// contact sheet. Each variant is JS run in the page before the render (use window.__tune hooks the scene exposes).
//   node tools/variants.mjs <scene-dir> --t 16.4[,18.0] --out dir --w 640 --h 360 --v "label::js" --v "label2::js" ...
// Writes <out>/<label>_t<t>.jpg for each variant and time, plus <out>/sheet.jpg (python3 + PIL).
import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { serve } from './server.mjs';

const args = process.argv.slice(2); const sceneDir = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const vars = []; args.forEach((a, i) => { if (a === '--v') { const [label, ...js] = args[i + 1].split('::'); vars.push({ label, js: js.join('::') }); } });
if (!vars.length) vars.push({ label: 'base', js: '' });
const W = +opt('w', 640), H = +opt('h', 360), OUT = path.resolve(opt('out', 'variants')); const times = String(opt('t', '0')).split(',').map(Number);
fs.mkdirSync(OUT, { recursive: true });
const root = path.resolve(import.meta.dirname, '..');
const { srv, port } = await serve(root);
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-watchdog']);
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('[page error]', e.message));
page.on('console', (m) => { const t = m.text(); if (/^VAR/.test(t)) console.log(t); });
const rel = path.relative(root, path.resolve(sceneDir));
await page.goto(`http://127.0.0.1:${port}/${rel}/index.html?capture=1&w=${W}&h=${H}${opt("q", "") ? "&" + opt("q", "") : ""}`); /* --q "nobatch" etc: extra page query */
await page.waitForFunction(() => window.CF && window.CF.ready, null, { timeout: 240000 });
const files = [];
for (const v of vars) for (const t of times) {
  const d = await page.evaluate(([js, t]) => { if (js) (0, eval)(js); CF.render(t); return CF.grab(0.9); }, [v.js, t]);
  const f = path.join(OUT, `${v.label}_t${t.toFixed(2)}.jpg`); fs.writeFileSync(f, Buffer.from(d.split(',')[1], 'base64')); files.push(f); console.log('wrote', f);
}
try { execFileSync('python3', ['-c', `
import sys
from PIL import Image, ImageDraw
fs=sys.argv[1:]; ims=[Image.open(f) for f in fs]; w,h=ims[0].size; cols=min(3,len(ims)); rows=(len(ims)+cols-1)//cols
s=Image.new('RGB',(cols*w,rows*(h+22)),(10,10,10)); d=ImageDraw.Draw(s)
for i,(f,im) in enumerate(zip(fs,ims)): x=(i%cols)*w; y=(i//cols)*(h+22); s.paste(im,(x,y)); d.text((x+4,y+h+4),f.split('/')[-1],fill=(230,230,230))
s.save('${path.join(OUT, 'sheet.jpg')}',quality=85)`, ...files]); console.log('sheet', path.join(OUT, 'sheet.jpg')); } catch (e) { console.log('no sheet', e.message); }
await browser.close(); srv.close();
