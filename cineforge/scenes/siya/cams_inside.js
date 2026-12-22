// SIYAYA DIGITAL v21 — the cameras of act 4 (tunnel .. title): the journey inside the website, the ring, the title.
// Split out of film.js so a worker can own them. film.js calls insideShots(C) after the room and flight shots.
// v21 r1 (Fable 8, 9, 10, 14): his face in more than half of the act. tunnel: chase high (the vanishing point above him), then
// the camera swings round him to fly ahead looking back; apps: chase (tiles at us); apps2: ahead (his face); platforms: a
// chase that tilts to each panel on its beat (the panel faces him, so it reads from behind); ring: the camera flies ahead of
// him backwards through the forming ring and stops behind it, he lands in the ring facing us; title: reverse angle, push in.
export function insideShots(C) {
  const { THREE, V, out, head, lerp, ss, ease, clamp, E, BT, DUR, NIGHT, WARM, PAGELOOK, BOOT, INSIDE, PAGE, moonAir, bodyCam, siyaPose, bodyAt, planeAt, iconAt, laptop, inside, room, SIYA_SEAT, LAPTOP, DESK, WINDOW, ROOM, LAMP, MOON_DIR, INSIDE_T0, T_IN1, overlayTitle, shot, film, FPS, camLab } = C;
  // 30-33 inside: cameras round him along the flight path (inside.js: u runs linearly over 66.08..82.09, he lands at u = ULAND)
  const P = (t) => siyaPose(t).pos.clone().add(V(0, 0.25, 0)); // his centre
  const uIn = (t) => clamp((t - INSIDE_T0) / (BT(164) - INSIDE_T0));
  const chase = (t, back, upk, side, lens, lead = 0.6) => { const u = Math.min(uIn(t), 0.97); const F = inside.path.frame(u); const p = P(t);
    const pos = p.clone().addScaledVector(F.tangent, -back).addScaledVector(F.up, upk).addScaledVector(F.side, side); return out(pos, p.clone().addScaledVector(F.tangent, lead), lens, pos.distanceTo(p)); };
  const IN = (o) => Object.assign({ sets: ['inside'], fog: inside.fog, objMotion: true, samples: 8, los: false /* chase cameras look past him on purpose */ }, o);

  // tunnel: 0-1.75 s chase from behind and high (he sits low, the tunnel's vanishing point well above him: Fable 14), 1.75-2.75 s
  // the camera swings round his right side, from 2.75 s it flies ahead of him looking back at his face (Fable 8)
  shot('tunnel', INSIDE, IN({ flashIn: 0.3, flashColor: 0xfff6e8, samples: 10, cam: (u, lt, ctx) => { const t = ctx.t; const uu = Math.min(uIn(t), 0.97);
    const F = inside.path.frame(uu); const p = P(t); const k = ease.inOutCubic(ss(1.75, 2.75, lt)); const a = Math.PI * k;
    const dist = lerp(1.85, 1.95, k) * (1 - 0.42 * Math.sin(a)); const upk = lerp(0.78, 0.42, k) + 0.08 * Math.sin(lt * 1.7) * (1 - k);
    const sway = 0.3 * Math.sin(lt * 1.3) * (1 - k) + 0.62 * k; /* ahead: off his line, so the tunnel's centre behind him sits beside him, not on him (more and the lens leaves the tunnel wall, 1 m round his line) */
    const pos = p.clone().addScaledVector(F.tangent, -dist * Math.cos(a)).addScaledVector(F.side, dist * Math.sin(a) + sway).addScaledVector(F.up, upk);
    const look = p.clone().addScaledVector(F.tangent, lerp(1.1, -0.25, k)).addScaledVector(F.up, lerp(-0.05, 0.02, k));
    return out(pos, look, 22, pos.distanceTo(p)); } }));
  shot('apps', INSIDE, IN({ cam: (u, lt, ctx) => { const k = ease.inOutSine(ss(0.22, 0.7, u)); return chase(ctx.t, lerp(2.4, -1.7, k), lerp(0.75, 0.4, u), 1.0 * Math.sin(Math.PI * k) - 0.15, 24, lerp(3.2, -0.3, k)); } })); /* behind and above him (the tiles stream at us), then round his right side to his delighted face (Fable r1: face >= 50 % inside) */
  shot('apps2', INSIDE, IN({ cam: (u, lt, ctx) => chase(ctx.t, lerp(-1.75, -1.5, u), 0.32, 0.72, 22, -0.3) })); /* ahead of him and beside: his delighted face, the tiles flipping round behind him */

  // platforms: a chase far enough back that each panel is whole and large in frame as it passes him on its beat; the camera tilts
  // (and slides) towards the panel of the moment, so the portrait frame holds him and a panel, never a blank half
  const PCUE = [149, 151, 153, 155].map(BT); const PAN = inside.anchors.panels;
  shot('platforms', INSIDE, IN({ cam: (u, lt, ctx) => { const t = ctx.t; const uu = Math.min(uIn(t), 0.97); const F = inside.path.frame(uu); const p = P(t);
    const aim = V(), dir = V(); let wsum = 0, su = 0, ss_ = 0;
    PAN.forEach((pn, i) => { const w = Math.exp(-Math.pow((t - PCUE[i]) / 0.62, 2)); const d = pn.pos.clone().sub(p); aim.addScaledVector(d, w); wsum += w;
      const pc = inside.path.pos(Math.min(clamp((PCUE[i] - INSIDE_T0) / (BT(164) - INSIDE_T0)), 0.97)); dir.copy(pn.pos).sub(pc); su += w * Math.sign(dir.dot(F.up)); ss_ += w * dir.dot(F.side); });
    const n = Math.max(1, wsum); aim.multiplyScalar(0.5 / n); const back = 4.0; /* at its beat the panel and he sit either side of the frame centre (measured: every panel 54-68 % of the width, whole) */
    const pos = p.clone().addScaledVector(F.tangent, -back).addScaledVector(F.up, 0.2 - 0.45 * su / n).addScaledVector(F.side, 0.45 * ss_ / n);
    const look = p.clone().add(aim);
    return out(pos, look, 18, pos.distanceTo(p)); } }));

  // ring: the camera flies ahead of him, backwards along his line, through the ring as its dots gather, and stops behind it:
  // he comes down at us and lands framed by the ring (his face all the way)
  const Lc = inside.path.length; const LND = inside.landing.floor;
  shot('ring', INSIDE, IN({ cam: (u, lt, ctx) => { const t = ctx.t; const uu = Math.min(uIn(t), 0.97); const sH = inside.path.sOf(uu); const p = P(t);
    const lead = lerp(2.4, 4.7, ease.inOutSine(ss(0.0, 0.85, u))); const sC = Math.min(sH + lead, Lc + 4.7);
    const F = inside.path.frameS(Math.min(sC, Lc)); const c = inside.path.posS(sC); const land = ss(0.62, 0.9, u);
    const pos = c.clone().addScaledVector(F.up, lerp(-0.05, 0.45, land)).addScaledVector(F.side, lerp(0.45, 0.22, land)).add(V(0, 0, 0));
    const look = p.clone().lerp(LND.clone().add(V(0, 0.62, 0)), land * 0.8); return out(pos, look, lerp(22, 18, land), pos.distanceTo(p)); } }));
  // title: the reverse angle (he has turned to face +z): a crane-push from the whole ring to him under its top arc
  shot('title', INSIDE, IN({ objMotion: false, samples: 6, fadeOut: 0.5, overlay: overlayTitle, cam: (u) => { const L = LND; const k = ease.inOutSine(clamp(u / 0.78));
    const pos = L.clone().add(V(lerp(0.3, 0.05, k), lerp(1.3, 2.12, k), lerp(6.6, 3.7, k))); const look = L.clone().add(V(0, lerp(1.25, 1.86, k), 0)); /* high enough that the ring's top dots sit below the tagline */
    return out(pos, look, 24, pos.distanceTo(L.clone().add(V(0, 0.5, 0)))); } }));
}
