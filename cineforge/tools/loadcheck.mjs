// CineForge: load a scene page headless and report page errors, console errors/warnings and the build time.
// Use it first whenever a render tool hangs on "waiting for CF.ready" (a build error never reaches CF.ready).
//   node tools/loadcheck.mjs scenes/<film> [timeout ms]
import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import path from 'node:path';
import { serve } from './server.mjs';
const root = path.resolve(import.meta.dirname, '..');
const { srv, port } = await serve(root);
const b = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']);
const p = await b.newPage({ viewport: { width: 320, height: 180 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.message, (e.stack || '').split('\n').slice(0, 4).join(' | ')));
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.type(), m.text().slice(0, 400)); });
const t0 = Date.now();
await p.goto(`http://127.0.0.1:${port}/${process.argv[2]}/index.html?capture=1&w=320&h=180`);
try { await p.waitForFunction(() => window.CF && window.CF.ready, null, { timeout: +(process.argv[3] || 120000) }); console.log('ready in', Date.now() - t0, 'ms'); }
catch (e) { console.log('NOT ready after', Date.now() - t0, 'ms'); }
await b.close(); srv.close();
