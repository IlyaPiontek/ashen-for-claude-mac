// CineForge: one browser launcher for every tool.
//   macOS    the installed Google Chrome on the Metal GPU
//   Windows  the installed Google Chrome on the GPU through Direct3D 11
//   Linux    Chrome or Chromium on the CPU (SwiftShader) by default; CF_GPU=gpu uses the graphics card
// Environment:
//   CF_GPU=cpu      force SwiftShader (slow, but the same on every machine)
//   CF_GPU=gpu      use the graphics card on Linux
//   CF_HEADED=1     open a visible Chrome window (try this if a headless run reports a software renderer)
//   CF_CHROME=path  use this Chrome binary instead
import fs from 'node:fs';
import { chromium } from 'playwright';

const os = process.platform;
export const onMac = os === 'darwin';
export const useGpu = process.env.CF_GPU === 'cpu' ? false : os === 'darwin' || os === 'win32' || process.env.CF_GPU === 'gpu';
const angle = { darwin: 'metal', win32: 'd3d11' }[os] || 'gl';
const linuxChrome = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => os === 'linux' && fs.existsSync(p));
export const chromeName = process.env.CF_CHROME || linuxChrome || (os === 'linux' ? "Playwright's Chromium" : 'Google Chrome (installed app)');

export async function launchChrome(args = [], opts = {}) {
  const where = process.env.CF_CHROME || linuxChrome ? { executablePath: process.env.CF_CHROME || linuxChrome } : os === 'linux' ? {} : { channel: 'chrome' };
  const keep = useGpu ? args.filter((a) => !/swiftshader/i.test(a)).concat([`--use-angle=${angle}`, '--ignore-gpu-blocklist', '--enable-gpu']) : args.concat(args.some((a) => /swiftshader/i.test(a)) ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']);
  return chromium.launch({ ...where, headless: process.env.CF_HEADED !== '1', args: [...new Set(keep)], ...opts });
}

// The renderer string of a page's WebGL context, e.g. "ANGLE (Apple, ANGLE Metal Renderer: Apple M5, ...)" or "... SwiftShader ...".
export async function gpuName(page) {
  return page.evaluate(() => { try { const gl = document.createElement('canvas').getContext('webgl2'); const e = gl.getExtension('WEBGL_debug_renderer_info');
    return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch (e) { return 'unknown: ' + e.message; } });
}
