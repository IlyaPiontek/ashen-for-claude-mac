// CineForge v24: luma check. Renders film times on the local GPU at full quality for that frame and reports the frame's peak and mean
// luma (0-255, Rec. 709, on the 8-bit output), so "black by b114" or "never blown out" can be a preflight line, not a guess (Fable r1
// B2: stray dust streaks drew white dashes on the film's black ending).
//   node tools/lumacheck.mjs <scene-dir> <t,t,...> [--max N] [--min N] [--rect x0,y0,x1,y1 --median N] [--w 480 --h 270]
//   prints one line per time; "LUMA FAIL" when the peak is above --max, the mean below --min, or (v24, Fable r2: the logo went black
//   at the dark hit) the median luma inside --rect (fractions of the frame, y down) below --median
import path from 'node:path';
import { launchChrome } from './browser.mjs';
import { serve } from './server.mjs';
const args = process.argv.slice(2); const dir = args[0]; const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : +args[i + 1]; };
const times = String(args[1] || '0').split(',').map(Number); const MAX = opt('max', 256), MIN = opt('min', -1), W = opt('w', 480), H = opt('h', 270);
const ri = args.indexOf('--rect'); const RECT = ri < 0 ? [0, 0, 1, 1] : args[ri + 1].split(',').map(Number); const MED = opt('median', -1);
const root = path.resolve(import.meta.dirname, '..'); const { srv, port } = await serve(root);
const b = await launchChrome([]); const page = await b.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${port}/${path.relative(root, path.resolve(dir))}/index.html?capture=1&w=${W}&h=${H}`);
await page.waitForFunction(() => window.CF && window.CF.ready, null, { timeout: 900000 });
let fails = 0;
for (const t of times) {
  const r = await page.evaluate(async ([t, R]) => {
    window.CF.render(t); const url = window.CF.grab(0.95); const img = new Image(); img.src = url; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; let peak = 0, sum = 0, n = 0, px = -1; const hist = new Array(256).fill(0); let hn = 0;
    const x0 = R[0] * c.width, y0 = R[1] * c.height, x1 = R[2] * c.width, y1 = R[3] * c.height;
    for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; sum += l; n++; if (l > peak) { peak = l; px = i / 4; }
      const qx = (i / 4) % c.width, qy = Math.floor(i / 4 / c.width); if (qx >= x0 && qx < x1 && qy >= y0 && qy < y1) { hist[Math.min(255, Math.round(l))]++; hn++; } }
    let acc = 0, med = 0; for (let k = 0; k < 256; k++) { acc += hist[k]; if (acc >= hn / 2) { med = k; break; } }
    return { peak, mean: sum / n, med, at: [px % c.width, Math.floor(px / c.width)] };
  }, [t, RECT]);
  const bad = r.peak > MAX || r.mean < MIN || r.med < MED; if (bad) fails++;
  console.log(`${bad ? 'LUMA FAIL' : 'ok       '} t=${t.toFixed(2)}  peak ${r.peak.toFixed(1)} at (${r.at[0]},${r.at[1]})  mean ${r.mean.toFixed(1)}${MED >= 0 ? '  median in rect ' + r.med : ''}  (max ${MAX}${MIN >= 0 ? ', min ' + MIN : ''}${MED >= 0 ? ', median ' + MED : ''})`);
}
console.log(`${times.length} frames, ${fails} outside the limits`);
await b.close(); srv.close();
