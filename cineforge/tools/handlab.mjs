import { chromium } from 'playwright'; import { launchChrome } from './browser.mjs'; import fs from 'node:fs'; import { serve } from './server.mjs';
const { srv, port } = await serve(process.cwd());
const b = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader']);
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto(`http://127.0.0.1:${port}/scenes/ignition/handlab.html`); await p.waitForFunction(() => window.ready);
const params = JSON.parse(process.argv[2]);
const d = await p.evaluate((pp) => { const q = Object.assign({}, pp); if (typeof q.pose === 'string') q.pose = window.POSES[q.pose]; return window.render(q); }, params);
fs.writeFileSync(process.argv[3], Buffer.from(d.split(',')[1], 'base64')); console.log('rebuild ms', await p.evaluate(() => window.rebuildMs)); await b.close(); srv.close();
