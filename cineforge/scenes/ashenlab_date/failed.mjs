// which request 404s when scenes/ashen loads (lab helper for the steel date)
import path from 'node:path';
import { launchChrome } from '../../tools/browser.mjs';
import { serve } from '../../tools/server.mjs';
const root = path.resolve(import.meta.dirname, '../..');
const { srv, port } = await serve(root);
const b = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']);
const p = await b.newPage({ viewport: { width: 320, height: 180 } });
p.on('response', (r) => { if (r.status() >= 400) console.log('HTTP', r.status(), r.url()); });
await p.goto(`http://127.0.0.1:${port}/scenes/ashen/index.html?capture=1&w=320&h=180`);
await p.waitForFunction(() => window.CF && window.CF.ready, null, { timeout: 120000 });
console.log('ready'); await b.close(); srv.close();
