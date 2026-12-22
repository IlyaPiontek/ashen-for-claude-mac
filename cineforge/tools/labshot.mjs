// renders a lab page (which sets window.shots = [dataURL...] and window.ready) and writes the views as a contact sheet
//   node tools/labshot.mjs scenes/slayride/lab_fighter.html out.jpg [query]
import { chromium } from 'playwright'; import { launchChrome } from './browser.mjs'; import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { serve } from './server.mjs';
const [page0, out, q = ''] = process.argv.slice(2); const root = path.resolve(import.meta.dirname, '..');
const { srv, port } = await serve(root); const b = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']);
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.on('pageerror', (e) => { console.log('[page error]', e.message); process.exit(1); }); p.on('console', (m) => console.log('[page]', m.text()));
await p.goto(`http://127.0.0.1:${port}/${page0}?${q}`); await p.waitForFunction(() => window.ready, null, { timeout: 300000 });
const shots = await p.evaluate(() => window.shots); const tmp = fs.mkdtempSync('/tmp/lab'); shots.forEach((s, i) => fs.writeFileSync(`${tmp}/${i}.jpg`, Buffer.from(s.split(',')[1], 'base64')));
execFileSync('python3', ['-c', `import sys,glob;from PIL import Image;fs=sorted(glob.glob('${tmp}/*.jpg'),key=lambda f:int(f.split('/')[-1][:-4]));ims=[Image.open(f) for f in fs];w,h=ims[0].size;c=2;r=(len(ims)+1)//2;s=Image.new('RGB',(w*c,h*r));[s.paste(im,((i%c)*w,(i//c)*h)) for i,im in enumerate(ims)];s.save('${out}',quality=88)`]);
console.log('wrote', out); await b.close(); srv.close();
