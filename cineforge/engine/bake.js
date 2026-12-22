// CineForge — one-time bakes done at load (zero per-frame cost).
import * as THREE from 'three';

// Contact/ambient shadow of an object on the ground plane (y = 0). Renders the object from below with an
// orthographic camera; each texel stores how close the lowest surface above it is to the floor. Two blurs are
// combined: a tight one (tyre footprints, sills) and a wide one (the soft ambient pool under the body).
export function bakeContactShadow(renderer, object, { size = 512, halfX = 1.7, halfZ = 3.1, height = 0.75, tight = 5, wide = 26, kTight = 0.95, kWide = 0.7, cx = 0, cz = 0 } = {}) {
  const scene = new THREE.Scene(); const clone = object.clone(true); clone.visible = true; clone.traverse((o) => (o.visible = true)); scene.add(clone);
  scene.overrideMaterial = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uH: { value: height } },
    vertexShader: 'varying float vY; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vY=w.y; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: 'uniform float uH; varying float vY; void main(){ float k=1.0-smoothstep(0.0,uH,vY); gl_FragColor=vec4(k*k,0.0,0.0,1.0); }' });
  const cam = new THREE.OrthographicCamera(-halfX, halfX, halfZ, -halfZ, 0.0, height);
  cam.position.set(cx, -0.0005, cz); cam.up.set(0, 0, 1); cam.lookAt(cx, 1, cz); cam.updateMatrixWorld(true);
  const rt = new THREE.WebGLRenderTarget(size, Math.round(size * halfZ / halfX), { type: THREE.FloatType });
  const W = rt.width, H = rt.height; const prev = renderer.getRenderTarget(); const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(prev); renderer.toneMapping = tm;
  const px = new Float32Array(W * H * 4); renderer.readRenderTargetPixels(rt, 0, 0, W, H, px); rt.dispose();
  const src = new Float32Array(W * H); for (let i = 0; i < W * H; i++) src[i] = px[i * 4];
  const blur = (a, sigma) => { // separable gaussian
    const r = Math.ceil(sigma * 3), k = []; let ks = 0; for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); ks += v; } for (let i = 0; i < k.length; i++) k[i] /= ks;
    const t = new Float32Array(W * H), o = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let i = -r; i <= r; i++) { const xx = Math.min(W - 1, Math.max(0, x + i)); s += a[y * W + xx] * k[i + r]; } t[y * W + x] = s; }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let i = -r; i <= r; i++) { const yy = Math.min(H - 1, Math.max(0, y + i)); s += t[yy * W + x] * k[i + r]; } o[y * W + x] = s; }
    return o; };
  const a = blur(src, tight), b = blur(src, wide);
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; const ex = Math.min(x, W - 1 - x) / (W * 0.08), ey = Math.min(y, H - 1 - y) / (H * 0.08); const edge = Math.min(1, ex, ey);
    const v = Math.min(1, Math.max(a[i] * kTight, b[i] * kWide)) * edge;
    const j = ((H - 1 - y) * W + x) * 4; data[j] = data[j + 1] = data[j + 2] = 0; data[j + 3] = Math.round(255 * v);
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat); tex.needsUpdate = true; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(2 * halfX, 2 * halfZ), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, color: 0xffffff }));
  plane.rotation.x = -Math.PI / 2; plane.position.set(cx, 0.0025, cz); plane.renderOrder = 3; plane.name = 'contactShadow';
  return plane;
}
