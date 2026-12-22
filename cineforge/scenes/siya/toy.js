// SIYAYA DIGITAL — the look: a glossy toy world. Siya is a cream ceramic-plastic robot with charcoal rubber limbs and a
// gold star; the room and the laptop are made in the same style (soft rounded forms, clear-coated plastic, satin paint,
// lacquered wood), so nothing reads as a different render. Every module takes its materials from here.
import * as THREE from 'three';

const P = (o) => new THREE.MeshPhysicalMaterial(o);
// sRGB colours (THREE converts hex to linear)
export const COL = {
  cream: 0xe9ddc8, creamShade: 0xd8c9b0, charcoal: 0x3b3937, ink: 0x1d1d1f, screen: 0x050506,
  gold: 0xf7b52a, goldGlow: 0xff9a1a, amber: 0xffad42,
  wall: 0x7f97aa, wallTrim: 0xe6dccb, ceiling: 0xd9d2c6, floor: 0xa8754e, floorDark: 0x8a5d3c,
  desk: 0xdcc19a, deskEdge: 0xc9a77c, coral: 0xe8735a, teal: 0x3a9c9a, mustard: 0xe2b24a, navy: 0x2a3550, sage: 0x8fae8b,
  // siyaya-digital.com
  siteInk: 0x1d1d1f, siteGrey: 0x6e6e73, siteBlue: 0x0071e3, siteBg: 0xffffff, siteSection: 0xf5f5f7,
};
// the dotted ring logo: blue -> violet -> magenta -> red -> orange -> yellow (clockwise from the top)
export const RING_COLORS = ['#2f6bff', '#5a4dff', '#8a3dff', '#c23bd4', '#ff3d7f', '#ff5a3c', '#ff8a2a', '#ffb81f', '#ffd23a', '#9ad14b', '#2bb6a8', '#1e90ff'];

export const toy = {
  // clear-coated plastic / glazed ceramic: Siya, gloves, boots, the laptop shell, the stool
  plastic: (color = COL.cream, { rough = 0.36, coat = 0.75, coatRough = 0.1, sheen = 0.2 } = {}) => P({ color, roughness: rough, metalness: 0, clearcoat: coat, clearcoatRoughness: coatRough, sheen, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xfff6ea), envMapIntensity: 1.0 }),
  // satin rubber: arms, legs, antenna stalk, boot soles, keys
  rubber: (color = COL.charcoal, { rough = 0.48 } = {}) => P({ color, roughness: rough, metalness: 0, clearcoat: 0.3, clearcoatRoughness: 0.3, envMapIntensity: 0.9 }),
  // black glass: Siya's screen, the laptop's screen bezel
  blackGlass: () => P({ color: COL.screen, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.1 }),
  // wall paint: soft satin (keeps a little sheen so the moonlight and the aura glance off it)
  paint: (color = COL.wall, rough = 0.72) => P({ color, roughness: rough, metalness: 0, clearcoat: 0.08, clearcoatRoughness: 0.6 }),
  // lacquered wood (pass a map for planks/grain)
  wood: (color = COL.floor, { map = null, rough = 0.42 } = {}) => P({ color, map, roughness: rough, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.18 }),
  fabric: (color = COL.mustard, { sheen = 0.9 } = {}) => P({ color, roughness: 0.88, metalness: 0, sheen, sheenRoughness: 0.55, sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.4) }),
  // the gold star on his antenna: polished, and it glows a little (more at night)
  gold: () => P({ color: COL.gold, metalness: 0.25, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04, emissive: COL.goldGlow, emissiveIntensity: 0.45 }),
  metal: (color = 0xc8c9cc, rough = 0.28) => P({ color, metalness: 1, roughness: rough }),
  // glass that only reflects (windows): pair with nothing behind it or a dim tint
  windowGlass: () => P({ color: 0x000000, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.12, envMapIntensity: 1.2, depthWrite: false, side: THREE.DoubleSide }),
  glow: (color, intensity = 3) => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: intensity, roughness: 1, metalness: 0 }),
  unlit: (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, toneMapped: true }),
};

// helpers every module uses
export function shadowed(o, cast = true, receive = true) { o.traverse((m) => { if (m.isMesh) { m.castShadow = cast; m.receiveShadow = receive; } }); return o; }
