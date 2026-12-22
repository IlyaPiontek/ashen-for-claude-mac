// CineForge — physically based material library built on procedural maps.
import * as THREE from 'three';
import { tex } from './textures.js';

const P = (o) => new THREE.MeshPhysicalMaterial(o);
const S = (o) => new THREE.MeshStandardMaterial(o);
const rep = (t, x, y = x) => { const c = t.clone(); c.repeat.set(x, y); c.needsUpdate = true; return c; };

export const mat = {
  // automotive paint: metallic base (soft, coloured reflection) under a glossy clear coat (sharp, neutral reflection).
  // The clear coat carries faint orange peel and wipe marks so reflections are never mathematically perfect.
  paint: (color = 0x0b0c0e, { flake = true, rough = 0.42, metal = 0.8, coat = 0.03, peel = 0.008 } = {}) => P({
    color, metalness: metal, roughness: rough, clearcoat: 1, clearcoatRoughness: coat,
    normalMap: flake ? rep(tex.flakes(), 9) : null, normalScale: new THREE.Vector2(0.1, 0.1), envMapIntensity: 1.0,
    clearcoatNormalMap: rep(tex.orangePeel(), 18), clearcoatNormalScale: new THREE.Vector2(peel, peel), clearcoatRoughnessMap: rep(tex.smudge(512, 3), 0.8),
  }),
  chrome: (rough = 0.06) => P({ color: 0xeeeeee, metalness: 1, roughness: rough * 1.8 + 0.03, roughnessMap: rep(tex.smudge(512, 5), 2), envMapIntensity: 1.4 }),
  darkChrome: () => P({ color: 0x3a3d42, metalness: 1, roughness: 0.12, envMapIntensity: 1.3 }),
  steelPolished: () => P({ color: 0xd9dde2, metalness: 1, roughness: 0.14, envMapIntensity: 1.3 }),
  brushed: (color = 0xc9cdd2, rx = 6, ry = 1) => { const b = tex.brushed(); return P({ color, metalness: 1, roughness: 0.32, roughnessMap: rep(b.rough, rx, ry), normalMap: rep(b.normal, rx, ry), normalScale: new THREE.Vector2(0.35, 0.35), anisotropy: 0.7, envMapIntensity: 1.2 }); },
  castAlu: (color = 0x9a9ea3, r = 3) => { const c = tex.castAlu(); return P({ color, metalness: 0.85, roughness: 0.55, roughnessMap: rep(c.rough, r * 3), normalMap: rep(c.normal, r * 3), normalScale: new THREE.Vector2(0.18, 0.18) }); },
  castIron: (r = 3) => { const c = tex.castAlu(); return P({ color: 0x3b3c3e, metalness: 0.75, roughness: 0.62, roughnessMap: rep(c.rough, r * 3), normalMap: rep(c.normal, r * 3), normalScale: new THREE.Vector2(0.3, 0.3) }); },
  machined: (color = 0xb8bcc2) => P({ color, metalness: 1, roughness: 0.22, envMapIntensity: 1.2 }),
  blackPlastic: (rough = 0.55, color = 0x111214) => { const g = tex.grunge(256, 20, 3); return P({ color, metalness: 0, roughness: rough, roughnessMap: rep(g, 2), clearcoat: 0.1, clearcoatRoughness: 0.5 }); },
  satinBlack: () => P({ color: 0x0c0d0f, metalness: 0.3, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
  pianoBlack: () => P({ color: 0x050506, metalness: 0, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.02 }),
  rubber: (color = 0x0e0e0f, rough = 0.85) => { const r = tex.rubber(); return S({ color, roughness: rough, metalness: 0, normalMap: rep(r.normal, 4), normalScale: new THREE.Vector2(0.5, 0.5) }); },
  tire: () => { const r = tex.rubber(); return S({ color: 0x141415, roughness: 0.86, metalness: 0, normalMap: rep(r.normal, 30, 3), normalScale: new THREE.Vector2(0.12, 0.12) }); },
  leather: (color = 0x3a2418, r = 6, gloss = 0.2) => { const l = tex.leather(); return P({ color, metalness: 0, roughness: 0.6, roughnessMap: rep(l.rough, r), normalMap: rep(l.normal, r), normalScale: new THREE.Vector2(0.22, 0.22), sheen: 0.4, sheenRoughness: 0.6, sheenColor: new THREE.Color(0x5a4030), clearcoat: gloss, clearcoatRoughness: 0.35 }); },
  shoeLeather: (color = 0x5a2a12) => { const l = tex.leather(); return P({ color, metalness: 0, roughness: 0.55, roughnessMap: rep(l.rough, 10), normalMap: rep(l.normal, 10), normalScale: new THREE.Vector2(0.12, 0.12), clearcoat: 0.35, clearcoatRoughness: 0.3, sheen: 0.3, sheenRoughness: 0.6, sheenColor: new THREE.Color(0x5a3a28) }); },
  glove: (color = 0x0d0a08) => { const l = tex.leather(); return P({ color, metalness: 0, roughness: 0.72, roughnessMap: rep(l.rough, 14), normalMap: rep(l.normal, 14), normalScale: new THREE.Vector2(0.35, 0.35), sheen: 0.35, sheenRoughness: 0.55, sheenColor: new THREE.Color(0x3a302a), clearcoat: 0.1, clearcoatRoughness: 0.45 }); },
  fabric: (color = 0x1b1d22, r = 10) => { const f = tex.fabric(); return P({ color, metalness: 0, roughness: 0.92, normalMap: rep(f.normal, r), normalScale: new THREE.Vector2(0.7, 0.7), sheen: 1, sheenRoughness: 0.8, sheenColor: new THREE.Color(0x3a3f4a) }); },
  carpet: (r = 6) => { const c = tex.carpet(); return S({ color: 0x1a1a1c, map: rep(c.map, r), roughness: 1, metalness: 0, normalMap: rep(c.normal, r), normalScale: new THREE.Vector2(1.2, 1.2) }); },
  carbon: (r = 4) => { const c = tex.carbon(); return P({ map: rep(c.map, r), normalMap: rep(c.normal, r), normalScale: new THREE.Vector2(0.4, 0.4), metalness: 0.2, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.04 }); },
  concrete: (r = 6) => { const c = tex.concrete(); return S({ map: rep(c.map, r), roughnessMap: rep(c.rough, r), roughness: 1, normalMap: rep(c.normal, r), normalScale: new THREE.Vector2(0.4, 0.4), metalness: 0 }); },
  glass: (tint = 0x0a0c0f, opacity = 0.35) => P({ color: tint, metalness: 0, roughness: 0.02, transparent: true, opacity, envMapIntensity: 1.0, depthWrite: false, side: THREE.DoubleSide }),
  // absorbing tint only (no specular): pairs with glassRefl, which carries the reflection
  tint: (tint = 0x05070a, opacity = 0.9) => new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }),
  // additive reflection-only layer (Fresnel-correct dielectric, F0 = 4%): reflections are not dimmed by the tint
  glassRefl: (k = 1) => P({ color: 0x000000, metalness: 0, roughness: 0.02, roughnessMap: rep(tex.smudge(512, 8), 1), envMapIntensity: 1.0 * k, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide }),
  lens: () => P({ color: 0xffffff, metalness: 0, roughness: 0.0, transparent: true, opacity: 0.18, envMapIntensity: 2.0, clearcoat: 1, clearcoatRoughness: 0, depthWrite: false }),
  ceramic: () => P({ color: 0xf1efe8, metalness: 0, roughness: 0.18, clearcoat: 0.8, clearcoatRoughness: 0.1 }),
  copper: () => P({ color: 0xd38b5d, metalness: 1, roughness: 0.25 }),
  brass: () => P({ color: 0xc9a35a, metalness: 1, roughness: 0.3 }),
  gold: () => P({ color: 0xffc56a, metalness: 1, roughness: 0.2 }),
  emissive: (color, intensity = 4) => S({ color: 0x000000, emissive: color, emissiveIntensity: intensity, roughness: 1 }),
  // light-guide / LED strip: emissive with a texture (brighter ends, dotted LEDs, diffuser falloff) so it never clips flat
  lightGuide: (color, { leds = 24, axis = 'x' } = {}) => { const t = tex.lightGuide(leds, axis); return S({ color: 0x050505, emissive: color, emissiveMap: t, emissiveIntensity: 0, roughness: 0.25, metalness: 0 }); },
  basicGlow: (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
  hose: (color = 0x0f0f10) => { const r = tex.rubber(); return P({ color, roughness: 0.62, metalness: 0, normalMap: rep(r.normal, 6, 1), normalScale: new THREE.Vector2(0.4, 0.4), clearcoat: 0.25, clearcoatRoughness: 0.4 }); },
  heatShield: () => { const b = tex.castAlu(); return P({ color: 0xb9b2a6, metalness: 1, roughness: 0.35, normalMap: rep(b.normal, 8), normalScale: new THREE.Vector2(2.2, 2.2) }); },
  coolantPlastic: () => P({ color: 0xe6e1d2, metalness: 0, roughness: 0.35, transmission: 0, transparent: true, opacity: 0.92 }),
  honed: () => { const h = tex.hone(); return P({ color: 0x9a9ea4, metalness: 1, roughness: 0.34, normalMap: rep(h.normal, 14, 7), normalScale: new THREE.Vector2(0.02, 0.02), side: THREE.BackSide }); },
  forged: (color = 0x9fa3a8) => { const c = tex.castAlu(); return P({ color, metalness: 0.95, roughness: 0.32, normalMap: rep(c.normal, 2), normalScale: new THREE.Vector2(0.15, 0.15) }); },
  cutFace: (color = 0xb8321e) => P({ color, metalness: 0.2, roughness: 0.55 }),
  matte: (color, rough = 0.8, metal = 0) => S({ color, roughness: rough, metalness: metal }),
};
