import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import { serve } from './server.mjs';
// usage: node tools/webbench_local.mjs <web build with a local importmap>  (see PIPELINE.md v14)
const { srv, port } = await serve(process.argv[2] || 'build/webtest');
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']);
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('ERR', m.text().slice(0, 300)); });
await page.goto(`http://127.0.0.1:${port}/index.html?w=320&h=180`);
await page.waitForFunction(() => window.__benchMode && window.FILM, null, { timeout: 900000 });
await page.evaluate(() => window.__benchMode({ shots: ['coil', 'roar'], frames: 1, w: 320, h: 180, samples: 1, order: ['batch', 'cells'] }));
console.log(JSON.stringify(await page.evaluate(() => window.__bench), null, 0).slice(0, 1500));
await browser.close(); srv.close();
