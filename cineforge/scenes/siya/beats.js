// SIYAYA DIGITAL — the clock. The picture is cut to the score (Lyria 3 Pro via Artlist, 84.98 s, instrumental).
// tools/score_siya.py measured it (librosa beat track, straight-line fit): 119.977 BPM, beat 0 at 0.0705 s, residual 4.5 ms rms.
// Every cut and every accent is a beat number; a retime is one number (FAILURE_MODES 122).
//
// Score map (bars of 4 beats, 2.0004 s):
//   bars  0-7   (0.07-16.07)  night intro: felt piano, pads, no drums
//   bar   8     (16.07-18.07) the swell: near silence + riser, a hit on beat 35 (17.57)
//   bars  9-15  (18.07-32.08) drums in: the laptop is on, the page, the first apps
//   bars 16-20  (32.08-42.08) breakdown: no kick, glittering (the aura)
//   bars 21-23  (42.08-48.08) the beat returns (Fun, Alpenglow)
//   bar  24     (48.08-50.08) riser (the plane comes out)
//   bars 25-30  (50.08-62.08) the peak (the flight)
//   bar  31     (62.08-64.08) the music drops out (glitter falls)
//   bar  32     (64.08-66.08) riser (the pull)
//   bars 33-40  (66.08-82.09) final chorus (the journey inside)
//   bar  41     (82.09-84.98) the tail and the last hit (the title)
export const BPM = 119.977;
export const BEAT = 60 / BPM;          // 0.50010 s
export const B0 = 0.0705;              // film seconds of beat 0
export const BT = (n) => B0 + n * BEAT; // film seconds of global beat n (may be fractional)
export const BAR = (b) => BT(4 * b);
export const FILM_END = 84.96;         // the score's tail ends at 84.98
export const FPS = 30;

// The cut: [shot, first beat]. The first shot starts at film time 0 (the score's first sound).
export const CUTS = [
  ['snow', 0], ['inside', 8], ['face', 16], ['desk', 20], ['turn', 24],          // intro: the night, the window, the closed laptop
  ['power', 32], ['boot', 35],                                                    // the swell: power key, the logo on the hit
  ['light', 36], ['enter', 40], ['page', 48], ['swipe', 52], ['pop', 56], ['pop2', 60], // drums: light on his face, into the page, the apps jump out
  ['aura', 64], ['glass', 72], ['wide', 80],                                      // breakdown: the room turns warm, the web platforms unfold
  ['fun', 84], ['click', 88], ['takeoff', 92], ['burst', 96],                     // Alpenglow: the floatplane comes out of the screen
  ['chase', 100], ['topdown', 104], ['loop', 108], ['cheer', 112], ['roll', 116], ['boom', 119], // the flight and the firework
  ['glitter', 124], ['pull', 128], ['sucked', 130],                               // silence, glitter; the screen pulls him in
  ['tunnel', 132], ['apps', 140], ['apps2', 144], ['platforms', 148], ['ring', 156], ['title', 164], // the journey inside, the logo, the title
];
export const START = Object.fromEntries(CUTS.map(([n, b], i) => [n, i === 0 ? 0 : BT(b)]));
export const DUR = Object.fromEntries(CUTS.map(([n], i) => [n, (i < CUTS.length - 1 ? START[CUTS[i + 1][0]] : FILM_END) - START[n]]));
export const SHOT_ORDER = CUTS.map(([n]) => n);
// beat inside a shot: E('pop', 2) = film time of the shot's start beat + 2 beats
export const E = (name, beats = 0) => BT(CUTS.find(([n]) => n === name)[1] + beats);
