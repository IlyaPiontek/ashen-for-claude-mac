// CineForge — path-traced frames (three-gpu-pathtracer) for the shots that must read as photographs.
// The raster scene stays the source of truth: before a path-traced pass the scene is put into a "PT view"
// (non-physical helpers hidden, glass made transmissive, emissive strips made physical, instanced parts merged,
// fake bounce lights switched off), traced for N samples, and restored. The traced image then runs through the
// same lens/post chain as every raster shot (DOF, bloom, AgX, grain), so cuts between the two match.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WebGLPathTracer, DenoiseMaterial } from 'three-gpu-pathtracer';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
const yieldNow = () => new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => r(); ch.port2.postMessage(0); });

const glassPT = new THREE.MeshPhysicalMaterial({ color: 0xe8f0ec, metalness: 0, roughness: 0.02, transmission: 1, ior: 1.52, thickness: 0.005, side: THREE.DoubleSide });

export class PathTraced {
  constructor(stage, { bounces = 4 } = {}) {
    this.stage = stage;
    const pt = (this.pt = new WebGLPathTracer(stage.renderer));
    pt.renderToCanvas = false; pt.rasterizeScene = false; pt.renderDelay = 0; pt.minSamples = 0; pt.fadeDuration = 0;
    pt.dynamicLowRes = false; pt.synchronizeRenderSize = true; pt.renderScale = 1; pt.tiles.set(1, 1);
    pt.bounces = bounces; pt.transmissiveBounces = 6; pt.filterGlossyFactor = 0.35; pt.multipleImportanceSampling = true;
    pt.textureSize.set(512, 512); // material texture array: big enough for the paint and tyre detail, small enough for a laptop GPU
    this.denoise = new FullScreenQuad(new DenoiseMaterial({ sigma: 2.2, threshold: 0.06, kSigma: 1.0 })); this.denRT = null;
    this.key = null; this.merged = new Map(); this.conv = new Map(); // converted materials persist so the tracer's material list stays valid across frames
  }
  // put the scene into its physically-based view; returns a function that restores the raster view
  enter(scene, { hideBounce = [] } = {}) {
    const undo = [];
    scene.traverse((o) => { if (o.userData.ptOnly && !o.visible) { o.visible = true; undo.push(() => (o.visible = false)); } }); // emitters that only the tracer sees
    const hide = (o) => { if (o.visible) { o.visible = false; undo.push(() => (o.visible = true)); } };
    const swap = (o, m) => { const old = o.material; o.material = m; undo.push(() => (o.material = old)); };
    scene.traverseVisible((o) => {
      if (o.userData.noPT || o.isPoints || o.isSprite || o.isLine) return hide(o);
      if (!o.isMesh) return;
      if (o.userData.batchedOrig && !o.children.length) return hide(o);   // v14: drawn by its batch (raster layers do not reach the tracer)
      const m = o.material; if (Array.isArray(m)) return;
      if (o.isReflector || m.isShaderMaterial || m.isRawShaderMaterial) return hide(o);
      if (m.blending === THREE.AdditiveBlending) return hide(o);            // glass reflection layers, glows
      if (m.isMeshBasicMaterial) {
        if (/glass|windshield/i.test(o.name) || (m.transparent && m.opacity > 0.4 && !m.map)) return swap(o, glassPT); // tinted panes -> real glass
        if (m.transparent) return hide(o);                                   // decals, contact shadows: the tracer makes its own
        let e = this.conv.get(m); if (!e) { e = new THREE.MeshStandardMaterial({ color: 0x000000, emissiveIntensity: 1, roughness: 1 }); this.conv.set(m, e); } // strips, bars
        e.emissive.copy(m.color); return swap(o, e);
      }
      if (o.isInstancedMesh) { // the tracer reads one transform per mesh: bake the instances into a merged twin
        let twin = this.merged.get(o);
        if (!twin) { const gs = []; const mm = new THREE.Matrix4();
          for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, mm); gs.push(o.geometry.clone().applyMatrix4(mm)); }
          twin = new THREE.Mesh(mergeGeometries(gs), m); twin.castShadow = o.castShadow; this.merged.set(o, twin); }
        o.parent.add(twin); twin.position.copy(o.position); twin.quaternion.copy(o.quaternion); twin.scale.copy(o.scale);
        hide(o); undo.push(() => twin.parent && twin.parent.remove(twin)); return;
      }
    });
    for (const l of hideBounce) { const k = l.intensity; l.intensity = 0; undo.push(() => (l.intensity = k)); }
    const env = scene.environment; scene.environment = null; undo.push(() => (scene.environment = env)); // the closed room is the environment
    const bg = scene.background; scene.background = new THREE.Color(0x000000); undo.push(() => (scene.background = bg));
    return () => { for (let i = undo.length - 1; i >= 0; i--) undo[i](); };
  }
  // trace one image of the current scene state; rebuilds geometry only when `key` changes (a new shot or moved parts)
  async trace(scene, camera, { spp = 64, key = 'x', lights = true, materials = true } = {}) {
    const pt = this.pt;
    if (key !== this.key) { pt.setScene(scene, camera); this.key = key; }
    else {
      pt.setCamera(camera);
      // re-upload materials only when an emissive value changed (lights switching on): the texture-array rebuild is the costly part
      const sig = (pt._materials || []).reduce((a, m) => a + (m.emissiveIntensity || 0) * (m.emissive ? m.emissive.r + m.emissive.g + m.emissive.b : 0), 0).toFixed(4);
      if (materials && sig !== this.matSig) { pt.updateMaterials(); this.matSig = sig; }
      if (lights) pt.updateLights();
    }
    pt.reset(); pt.renderSample();                                  // the first call may start an async shader compile
    while (pt.isCompiling) { await new Promise((r) => setTimeout(r, 20)); pt.renderSample(); }
    let guard = spp * 4; // yield to the GPU process every 2 samples: a long unbroken queue trips the OS GPU watchdog (context lost)
    while (pt.samples < spp && guard-- > 0) { pt.renderSample(); if (guard % 2 === 0) { this.stage.renderer.getContext().flush(); await yieldNow(); } }
    return pt.target.texture;
  }
  // edge-aware smoothing of the averaged traced image (leaves texture and edges, removes residual sample noise)
  denoiseTex(tex, w, h) {
    const r = this.stage.renderer;
    if (!this.denRT || this.denRT.width !== w || this.denRT.height !== h) { this.denRT?.dispose(); this.denRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }); }
    this.denoise.material.map = tex; r.setRenderTarget(this.denRT); this.denoise.render(r); r.setRenderTarget(null); return this.denRT.texture;
  }
}
