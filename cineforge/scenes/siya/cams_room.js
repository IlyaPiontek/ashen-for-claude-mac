// SIYAYA DIGITAL v21 — the cameras of act 1 and 2 (snow .. click): the night, the laptop, the page, the apps, the warm room.
// Split out of film.js so a worker can own them. Shots are registered in film order: film.js calls roomShots(C) first.
// C carries every helper film.js has (out(pos, look, lens, focus), head(t), the looks, PAGE, bodyCam, ...).
export function roomShots(C) {
  const { THREE, V, out, head, lerp, ss, ease, clamp, E, BT, DUR, NIGHT, WARM, PAGELOOK, BOOT, INSIDE, PAGE, moonAir, bodyCam, siyaPose, bodyAt, planeAt, iconAt, laptop, inside, room, SIYA_SEAT, LAPTOP, DESK, WINDOW, ROOM, LAMP, MOON_DIR, INSIDE_T0, T_IN1, overlayTitle, shot, film, FPS, camLab } = C;
  // 1 snow: outside, the snowy sky, the camera sinks to his window: a small gold star glows in a dark room
  shot('snow', NIGHT, { exterior: true, fadeIn: 0.7, air: null, shutter: 0.2, cam: (u) => { const k = ease.inOutSine(ss(0.05, 0.78, u)), k2 = ss(0.6, 1, u);
    const pos = V(0.7, 2.9, -3.8).lerp(V(0.46, 1.28, -2.95), k).lerp(V(0.42, 1.26, -2.72), k2); const look = V(0.25, 4.6, -1.0).lerp(V(0.08, 1.16, -1.3), k);
    return out(pos, look, lerp(24, 34, k), pos.distanceTo(V(0, 1.0, -0.62))); } });
  // 2 inside: behind him, his silhouette against the window, the moon, the snow; a slow push
  shot('inside', NIGHT, { air: () => moonAir(1), cam: (u) => { const pos = V(0.34, 0.98, 0.62).lerp(V(0.22, 0.9, 0.12), ease.inOutSine(u)); return out(pos, V(-0.02, 1.08, -1.3), 22, 1.35); } });
  // 3 face: his face, from the window side, eyes up at the snow, a slow blink
  shot('face', NIGHT, { air: () => moonAir(0.7), fstop: 2.8, cam: (u, lt, ctx) => { const h = head(ctx.t); const pos = V(-0.5 + 0.08 * u, 0.86, -1.17); return out(pos, h.clone().add(V(0, 0.03, -0.1)), 22); } });
  // 4 desk: low on the desk, the closed laptop in the moonlight, its sleep light breathing; his glove at the edge of frame
  shot('desk', NIGHT, { air: () => moonAir(0.6), fstop: 2.8, cam: (u) => { const pos = V(0.3 - 0.06 * u, 0.5, -1.2); return out(pos, V(0.0, 0.5, -0.86), 24); } });
  // 5 turn: front-right three-quarter from beside the window: he turns from the window to the laptop and opens the lid
  shot('turn', NIGHT, { air: () => moonAir(0.8), cam: (u, lt, ctx) => { const pos = V(0.88, 1.02, -1.18).lerp(V(0.8, 0.98, -1.12), u); return out(pos, V(0.05, 0.62, -0.8), 24); } });
  // 6 power: close on his glove and the power button
  shot('power', NIGHT, { fstop: 2.2, objMotion: true, samples: 8, cam: (u) => { const pos = V(0.66, 0.6, -1.0).lerp(V(0.63, 0.6, -0.98), u); return out(pos, V(0.1, 0.5, -0.8), 32); } }); /* from beside the laptop: the key in front, his glove coming down on it, his face behind */
  // 7 boot: the screen, the ring of dots blooms on the hit
  shot('boot', BOOT, { cam: (u) => { const R = PAGE; const pos = R.look.clone().addScaledVector(R.pos.clone().sub(R.look).normalize(), 0.215 - 0.02 * u); return out(pos, R.look.clone(), 40); } }); /* close enough to stay in front of his leaning face (camclear) */
  // 8 light: from behind the screen's top edge: the light hits his face; wide eyes, then joy
  shot('light', NIGHT, { fstop: 2.8, cam: (u, lt, ctx) => { const pos = V(0.26, 0.79, -1.24); return out(pos, head(ctx.t).add(V(0, 0.0, -0.08)), 20 + 2 * u); } });
  // 9 enter: high over his right shoulder, then down past his face into the page until it fills the frame.
  // From u 0.6 the look blends NIGHT -> PAGELOOK (exposure, bloom, mist, env, grade) so the match cut to page does not pop (FM 64).
  const LB = (u) => ease.inOutSine(ss(0.6, 0.93, u));
  const mixLook = (A, B) => { const ga = Object.assign({ gamma: [1, 1, 1], gain: [1, 1, 1] }, A.grade), gb = Object.assign({ gamma: [1, 1, 1], gain: [1, 1, 1] }, B.grade);
    const mix = (a, b, k) => (Array.isArray(a) ? a.map((x, i) => lerp(x, b[i], k)) : lerp(a, b, k));
    return { envIntensity: (u) => lerp(A.envIntensity, B.envIntensity, LB(u)), exposure: (u) => lerp(A.exposure, B.exposure, LB(u)), bloom: (u) => mix(A.bloom, B.bloom, LB(u)), mist: (u) => lerp(A.mist, B.mist, LB(u)),
      grade: (u) => { const k = LB(u), g = {}; for (const key of Object.keys(gb)) g[key] = key in ga ? mix(ga[key], gb[key], k) : gb[key]; return g; } }; };
  shot('enter', NIGHT, Object.assign(mixLook(NIGHT, PAGELOOK), { shutter: 0.35, cam: (u) => { const k = ease.inOutCubic(ss(0.04, 0.9, u)); const pts = [V(0.94, 1.42, -0.42), V(0.62, 1.14, -0.74), V(0.3, 0.8, -0.9), PAGE.pos]; /* high over his right shoulder: the screen shows past his head from the first frame (FM 226) and the arm root on his side face is seen from above, foreshortened to a notch (r1: 21.5 wedge) */ /* high over his right shoulder, inside his side plane (x < 0.28) so the arm root never shows (r1 21.5 wedge), then down over his head into the page */
    const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal'); const pos = c.getPointAt(k); const look = V(0.0, 0.55, -1.0).lerp(PAGE.look, ss(0.4, 1, k)); return out(pos, look, lerp(26, 40, ss(0.3, 1, k))); } }));
  // 10 page: the page fills the frame; two swipes scroll it to the apps
  shot('page', PAGELOOK, { breathe: 0, samples: 16, cam: () => out(PAGE.pos.clone(), PAGE.look.clone(), PAGE.lens) });
  // 11 swipe: side close: his glove swiping on the trackpad, his lit face above
  shot('swipe', NIGHT, { fstop: 2.8, objMotion: true, samples: 8, cam: (u, lt, ctx) => { const pos = V(0.47, 0.62, -0.98).lerp(V(0.44, 0.64, -0.94), u); return out(pos, V(0.04, 0.55, -0.8), 28, 0.5); } });
  // 12 pop: low beside the laptop: the icons burst out of the screen at him
  shot('pop', NIGHT, { objMotion: true, samples: 8, cam: (u) => { const pos = V(0.62, 0.8, -1.2).lerp(V(0.58, 0.84, -1.16), u); return out(pos, V(-0.05, 0.85, -0.72), 18, 0.7); } });
  // 13 pop2: from behind him, high: the rest stream out past him into the room
  shot('pop2', NIGHT, { objMotion: true, samples: 8, los: false, exposure: (u) => lerp(0.58, 0.9, ss(0.25, 1, u)), envIntensity: (u) => lerp(0.34, 0.55, ss(0.25, 1, u)), /* opens at pop's level (FABLE r1 11), warms as the apps fill the room */
    cam: (u) => { const pos = V(-0.32, 1.5, 0.32).lerp(V(-0.26, 1.42, 0.22), u); return out(pos, V(0.02, 0.76, -1.0), 20); } });
  // 14 aura: the breakdown: a slow arc round his front-right side; the icons orbit him, the room turns warm
  shot('aura', WARM, { fstop: 4, cam: (u, lt, ctx) => { const a = lerp(2.25, 1.9, ease.inOutSine(u)), R = 0.95; /* starts 8 cm inside the window wall (camclear) */ const c = V(0, 0, SIYA_SEAT.z); const pos = V(Math.sin(a) * R, lerp(0.86, 1.0, u), c.z + Math.cos(a) * R); return out(pos, head(ctx.t).add(V(0, 0.12, 0)), 28); } });
  // 15 glass: low in front of him, from his left by the window (clear of the sill): his face looking up and the platforms unfolding
  // above the desk (beats 73, 75, 77, 79); the lens rises a little and pans right with the unfold (r1 12: the fourth back-of-head shot)
  shot('glass', WARM, { cam: (u, lt, ctx) => { const k = ease.inOutSine(u); const pos = V(-1.0, 0.58, -1.1).lerp(V(-0.78, 0.64, -1.08), k); return out(pos, V(-0.15, 1.12, -0.8).lerp(V(0.2, 1.14, -0.8), k), lerp(17, 16, k), pos.distanceTo(head(ctx.t))); } });
  // 16 wide: the room transformed, from behind his left, closer and lower: him, the orbiting icons and the four platforms over the
  // window; the lamp is out of frame to the right, the shelf behind the lens, the floor a rug, not the moon patch
  shot('wide', WARM, { cam: (u) => { const pos = V(-0.9, 1.45, 1.1).lerp(V(-0.82, 1.4, 0.98), ease.inOutSine(u)); return out(pos, V(0.05, 0.95, -0.75), 20); } });
  // 17 fun: the page again: through the platforms to Fun and the Alpenglow card
  shot('fun', PAGELOOK, { breathe: 0, samples: 16, cam: () => out(PAGE.pos.clone(), PAGE.look.clone(), PAGE.lens) });
  // 18 click: from his left, his face and the trackpad: click, the golden game light comes up
  shot('click', WARM, { fstop: 2.8, cam: (u, lt, ctx) => { const pos = V(-0.62, 0.8, -1.2).lerp(V(-0.58, 0.78, -1.16), u); return out(pos, head(ctx.t).add(V(0.02, -0.12, -0.14)), 22); } });
}
