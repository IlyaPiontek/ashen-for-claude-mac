// one-off: how heavy is a frame? draw calls, triangles, lights, shader programs, meshes per shot
import { chromium } from 'playwright';
import { launchChrome } from './browser.mjs';
import path from 'node:path';
import { serve } from './server.mjs';
const root = path.resolve(import.meta.dirname, '..'); const { srv, port } = await serve(root);
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-watchdog']);
const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
await page.goto(`http://127.0.0.1:${port}/scenes/ignition/index.html?capture=1&w=480&h=270`);
await page.waitForFunction(() => window.CF && window.CF.ready, null, { timeout: 900000 });
for (const t of [40.5, 89.5, 102.5, 14.0]) {
  const r = await page.evaluate((t) => {
    const F = window.FILM || window.__film; const R = F.stage.renderer; R.info.autoReset = false; R.info.reset();
    const t0 = performance.now(); CF.render(t); const ms = performance.now() - t0;
    let meshes = 0, vis = 0, lights = 0, shadowL = 0, area = 0, pts = 0; const mats = new Set();
    F.stage.scene.traverseVisible((o) => { if (o.isMesh) { vis++; mats.add(o.material.uuid || o.material); } if (o.isLight && o.intensity > 0) { lights++; if (o.castShadow) shadowL++; if (o.isRectAreaLight) area++; if (o.isPointLight) pts++; } });
    F.stage.scene.traverse((o) => { if (o.isMesh) meshes++; });
    return { t, shot: F.shotAt(t).name, samples: F.stats?.samples, calls: R.info.render.calls, tris: R.info.render.triangles, programs: R.info.programs.length, meshes, visibleMeshes: vis, materials: mats.size, lights, shadowLights: shadowL, rectArea: area, point: pts, ms: Math.round(ms) };
  }, t);
  console.log(JSON.stringify(r));
}
await browser.close(); srv.close();
