// CineForge v20: is this machine ready to run the engine locally? Run it first on a new machine and after updates.
//   node tools/doctor.mjs
// Checks Node, the npm packages, ffmpeg, Python with numpy/scipy (sound mix), then starts Chrome the way every tool does
// (tools/browser.mjs) and reports the WebGL renderer and whether a 1080p H.264 hardware encoder is available.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const rows = []; let blocking = 0;
const row = (name, ok, note, needed = true) => { rows.push(`${ok ? 'ok  ' : needed ? 'MISS' : 'warn'}  ${name.padEnd(16)} ${note}`); if (!ok && needed) blocking++; };
const sh = (cmd, a) => { const r = spawnSync(cmd, a, { encoding: 'utf8' }); return r.status === 0 ? (r.stdout || r.stderr).trim() : null; };

row('node', (([a, b]) => a > 20 || (a === 20 && b >= 11))(process.versions.node.split('.').map(Number)), process.versions.node + '  (needs 20.11 or later)');
for (const p of ['playwright', 'three', 'mp4-muxer']) row(p, fs.existsSync(path.join(root, 'node_modules', p)), fs.existsSync(path.join(root, 'node_modules', p)) ? 'installed' : 'run: npm install');
const ff = sh('ffmpeg', ['-version']); row('ffmpeg', !!ff, ff ? ff.split('\n')[0].slice(0, 40) : 'missing: install it to join films and sound', false);
const py = sh('python3', ['-c', 'import numpy, scipy; print("numpy", numpy.__version__, "scipy", scipy.__version__)']);
row('python sound', !!py, py || 'python3 with numpy and scipy missing: needed for sound mixes', false);

let gpu = null;
if (fs.existsSync(path.join(root, 'node_modules', 'playwright'))) {
  try {
    const { launchChrome, useGpu, chromeName } = await import('./browser.mjs');
    const t0 = Date.now(); const b = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']);
    const { serve } = await import('./server.mjs'); const { srv, port } = await serve(root);  // WebCodecs needs a secure context: http://127.0.0.1
    const p = await b.newPage(); await p.goto(`http://127.0.0.1:${port}/__doctor`); await p.setContent('<canvas></canvas>').catch(() => {});
    const r = await p.evaluate(async () => { const out = {};
      try { const gl = document.querySelector('canvas').getContext('webgl2'); const e = gl.getExtension('WEBGL_debug_renderer_info'); out.gpu = e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch (e) { out.gpu = 'no WebGL2: ' + e.message; }
      for (const hw of ['prefer-hardware', 'no-preference']) { try { const s = await VideoEncoder.isConfigSupported({ codec: 'avc1.640033', width: 1920, height: 1080, bitrate: 2e7, framerate: 30, hardwareAcceleration: hw });
        if (s.supported) { out.h264 = hw; break; } } catch (e) { out.h264err = e.message; } }
      return out; });
    await b.close(); srv.close(); gpu = r.gpu;
    const soft = /swiftshader|llvmpipe|software/i.test(r.gpu || '');
    row('chrome', true, `${chromeName}, started in ${Date.now() - t0} ms`);
    row('gpu', useGpu ? !soft : true, `${r.gpu}${useGpu && soft ? '  -> try CF_HEADED=1 node tools/doctor.mjs' : !useGpu ? '  (CPU renderer)' : ''}`, useGpu);
    row('h264 encoder', !!r.h264, r.h264 ? (r.h264 === 'prefer-hardware' ? 'hardware' : 'software only') : 'none: ' + (r.h264err || 'unsupported'));
  } catch (e) { row('chrome', false, e.message.split('\n')[0] + ('  (is Google Chrome installed?)')); }
}
console.log(rows.join('\n'));
console.log(blocking ? `\n${blocking} blocking item(s): fix them, then run again.` : `\nReady: node tools/localrender.mjs scenes/<film> --preset review`);
process.exit(blocking ? 1 : 0);
