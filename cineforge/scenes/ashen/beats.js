// ASHEN by Claude.ai v3 — the clock. The picture is cut to the score (Lyria 3 Pro via Artlist, take 1, 57.70 s, instrumental).
// v3 refit (the producer: "a perfect sync between the soundtrack and the movements of the camera and the cuts"): librosa onset
// envelopes, 27 strong hits fitted by weighted least squares: 120.01 BPM, beat 0 at 0.1033 s, residual 2.3 ms rms (max 4.7 ms).
// v2's grid (0.155 s + 0.49963 s/beat) sat 33 ms late on every hit: one frame late on every cut and every accent.
// Every cut, accent and camera landing is a beat number; a retime is one number (FAILURE_MODES 122).
//
// Score map (beats, film seconds):
//   0-15    (0.10-7.6)    out of silence: sub drone, metallic shimmer, a heartbeat on the even beats
//   16      (8.10)        the first hit (the block rakes over the lens)
//   16-27   (8.1-13.6)    the hit rings out; a rise on 27
//   28-73   (14.1-36.6)   the drive: a half-time kick on every even beat (strongest 44, 52, 38, 58, 64, 68), off-beat hits on .5
//   74-75   (37.1-38.1)   a drum fill on every half beat (the engraving)
//   76-79   (38.1-40.1)   a held swell (the polishing sweep)
//   80-87   (40.1-44.1)   the climax chord (the logo, the light sweep; the alarm; the ships bolt)
//   88-91   (44.1-46.1)   near silence (the turn: the black hole; the cracks)
//   92      (46.10)       the dark hit (the logo shatters)
//   92-111  (46.1-55.6)   the descent (the shards spiral in; the date appears and dies the same way)
//   112-115 (56.1-57.6)   the tail (the hole alone)
export const BPM = 120.01;
export const BEAT = 0.49997;               // s
export const B0 = 0.1033;                  // film seconds of beat 0
export const BT = (n) => B0 + n * BEAT;    // film seconds of beat n (may be fractional)
export const FPS = 30;
export const FILM_END = BT(117);           // 58.600 s = frame 1758: the score ends at 57.70 s, the black hole holds into the fade
export const FR = (n) => Math.round(BT(n) * FPS) / FPS;   // the frame nearest beat n (|error| <= 17 ms): cuts land here
export const beatOf = (t) => (t - B0) / BEAT;
export const beatPhase = (t) => { const b = beatOf(t); return b - Math.floor(b); };

// The cut: [shot, first beat]. Every cut sits on a kick, a hit or a bar line.
export const CUTS = [
  ['crest', 0], ['charge', 8],                               // out of black: the sun crests the block's edge (b4); it flies at the lens and its edge wipes the lens on the hit (b16)
  ['skim', 16], ['canvas', 22],                              // racing the forged face 2 m off the metal, off its far edge on b22; an arc and push, three warp glints behind it (b26-27)
  ['arrive1', 28], ['nose1', 32], ['pov1', 36], ['kerf1', 40],   // ship 1 out of warp past the lens (b28), scans (b30); along its hull and through the glass (b36); inside; the bite, the top slab tears off (b42)
  ['arrive2', 44], ['near2', 48], ['pov2', 52],              // ship 2 warps in nose-on at the lens on the strongest hit (b44), banks away (b46); round it as it fires (b48); over the shoulder, out through the glass (b55-56)
  ['master2', 56], ['chase3', 62],                           // an arc on the MASTER: three slabs crash away (b56, b58, b59), ship 3 strafes in (b60); behind ship 3 and into its cockpit (b64)
  ['fury', 66], ['master3', 68], ['letter', 72],             // the emblem's counters punched out; the rough silhouette, three beams; the A breaks free
  ['engrave', 74], ['sweep', 78],                            // "by Claude.ai" written in fire on the drum fill; the polishing sweep, the beams die (b79.5)
  ['reveal', 80], ['alarm', 84],                             // the logo: a shockwave and a fast pull-back on the chord, the light sweep; the cockpit alarm (half-beat flashes)
  ['burn', 85], ['ride', 86], ['jump', 87],                  // the escape: nozzles slam to full burn; riding with them as scrap tumbles past the other way; they blast over the lens and jump (b87.5-88)
  ['turn', 88], ['shatter', 92],                             // near silence: the lens pans off the logo and lands on the black hole (b90), holds; the logo creeps in from the left, cracking; the dark hit: it rips apart into a stream of shards into the hole (one shot to b104)
  ['date', 104], ['end', 112],                               // the date in steel arrives past the lens and brakes (b104), cracks (b108), torn off letter by letter (b109-112); the hole alone, a push into its shadow, black (b114)
];
// a quarter frame before the beat's frame, so that frame is the new shot's first (no float tie)
export const START = Object.fromEntries(CUTS.map(([n, b], i) => [n, i === 0 ? 0 : FR(b) - 0.25 / FPS]));
export const DUR = Object.fromEntries(CUTS.map(([n], i) => [n, (i < CUTS.length - 1 ? START[CUTS[i + 1][0]] : FILM_END) - START[n]]));
export const SHOT_ORDER = CUTS.map(([n]) => n);
export const E = (name, beats = 0) => BT(CUTS.find(([n]) => n === name)[1] + beats);

// The score's accents [beat, strength 0..1] (v3 analysis: onset peaks; 16, 28, 80 and 92 are the structural hits). Camera bumps,
// flashes and shakes are driven from here, so the picture breathes with the music.
export const ACCENTS = [[0, 0.52], [2, 0.3], [4, 0.3], [6, 0.25], [8, 0.25], [10, 0.25], [12, 0.3], [14, 0.3], [16, 0.9], [28, 0.6],
  [30, 0.63], [32, 0.79], [34, 0.69], [36, 0.77], [38, 0.88], [40, 0.84], [42, 0.76], [44, 1.0], [45, 0.43], [45.5, 0.41], [46, 0.69],
  [47, 0.38], [48, 0.77], [49.5, 0.44], [50, 0.7], [51.5, 0.42], [52, 0.98], [53.5, 0.45], [54, 0.8], [56, 0.83], [57.5, 0.41], [58, 0.87],
  [59, 0.48], [59.5, 0.38], [60, 0.66], [61.5, 0.39], [62, 0.71], [64, 0.85], [65.5, 0.41], [66, 0.75], [67, 0.41], [67.5, 0.43], [68, 0.85],
  [69.5, 0.51], [70, 0.75], [71.5, 0.48], [72, 0.81], [73, 0.46], [74, 0.78], [74.5, 0.46], [75, 0.52], [75.5, 0.5], [76, 0.55], [80, 0.7],
  [92, 1.0], [112, 0.4]];
// sum of decaying impulses from the accents in [b0, b1] (beats): a kick pulse for the cameras. decay in s; pure function of t.
export function pulse(t, b0 = 0, b1 = 200, decay = 0.11, gain = 1) {
  let s = 0; for (const [b, k] of ACCENTS) { if (b < b0 || b > b1) continue; const ta = BT(b); const d = t - ta; if (d < -0.034 || d > 6 * decay) continue;
    s += k * (d < 0 ? 1 + d / 0.034 : Math.exp(-d / decay)); }
  return s * gain;
}
// cue types whose intervals answer the accents inside them (the film pulses them on the kicks: the cutting beams flare on every hit)
export const PULSED = ['beam'];
