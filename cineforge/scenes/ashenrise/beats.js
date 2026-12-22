// ASHEN RISING — the clock. The picture is cut to the score (Lyria 3 Pro via Artlist, take A, 59.40 s, instrumental, asked for
// 120 BPM with a timed structure). Grid: librosa onset envelope, 36 strong onsets fitted by least squares: 120.00 BPM, beat 0 at
// 0.0730 s, residual 4.8 ms rms. Every cut, accent, flash and camera landing is a beat number (FAILURE_MODES 122, 271, 272).
//
// Score map (beats, film seconds):
//   0        (0.07)       a low boom out of silence (lightning)
//   0-7      (0.07-3.6)   the storm intro: drone, wind harmonics; a breath on b6-7
//   8        (4.07)       the ensemble enters; strong accents on the even beats b8-14
//   16-31    (8.1-15.6)   the drive (taiko on the beats, rising)
//   32       (16.07)      a strong hit (the armada)
//   32-61    (16.1-30.6)  the drive builds to the loudest bar (b60), then thins (b62) and stops (b63)
//   64       (32.07)      the deep hit out of silence (the strongest transient of the piece)
//   64-79    (32.1-39.6)  the drop: a heartbeat on the even beats, ominous drones, a dissonant swell
//   80       (40.07)      the rise: the full orchestra and choir return
//   80-111   (40.1-55.6)  the dark heroic theme (accents b84, b86, b88, b92, b100); louder from b96
//   112      (56.07)      the final chord, ringing out; silence by b117 (58.6)
export const BPM = 120.0;
export const BEAT = 0.5;                   // s
export const B0 = 0.0730;                  // film seconds of beat 0
export const BT = (n) => B0 + n * BEAT;    // film seconds of beat n (may be fractional)
export const FPS = 30;
export const FILM_END = BT(117);           // 58.573 s = 1757 frames: the chord has rung out (-43 dB)
export const FR = (n) => Math.round(BT(n) * FPS) / FPS;   // the frame nearest beat n: cuts land here
export const beatOf = (t) => (t - B0) / BEAT;
export const beatPhase = (t) => { const b = beatOf(t); return b - Math.floor(b); };

// The cut: [shot, first beat]. Every cut sits on a kick, a hit or a bar line.
export const CUTS = [
  ['storm', 0],                                   // lightning on the boom: the lens in the trough of a 12 m wave; it rides up the wall and crests it on b6: the fleet beyond
  ['bow', 8], ['rigging', 14],                    // the ensemble enters: the lead galleon digs her bow in (spray b8, b10); her cutwater passes the lens on b12; up the mainmast
  ['glide', 16], ['flank', 24],                   // the drive: the albatross threads the gap between two ships; low along a hull at the waterline as it heels over the lens
  ['armada', 32],                                 // the hit: 60 m up, skimming the mastheads of the whole fleet, the albatross below
  ['stern', 44], ['deck', 48],                    // the lead ship's stern gallery, lanterns swinging; at the windward rail as her bow buries itself on b50
  ['descent', 52],                                // a corkscrew down from 420 m onto the water astern of F11; the music climbs to b60 and stops
  ['deep', 64], ['dread', 70],                    // the deep hit: straight down, a hull-shaped shadow slides in under F11; behind the shadow, tilting up to her; a mast tip on b74
  ['breach', 76],                                 // a low lens between them: the fore truck punches up on b76, the mizzen on b78, the yards rise past
  ['rise1', 80], ['rise2', 84],                   // the full orchestra: the bow bursts out to 27 degrees bow-up; F11 thrown aside, the hull slams down on b86
  ['flee', 88],                                   // 85 mm from ahead: the risen ship bow-on, looming; F11 heels away out of frame
  ['orbit', 94],                                  // 270 degrees round her, low from the port quarter, round the stern, up to the bow
  ['sails', 108],                                 // from one cut-out letter back to both words, landing on the final chord (b112), lightning behind; held
];
// a quarter frame before the beat's frame, so that frame is the new shot's first (no float tie)
export const START = Object.fromEntries(CUTS.map(([n, b], i) => [n, i === 0 ? 0 : FR(b) - 0.25 / FPS]));
export const DUR = Object.fromEntries(CUTS.map(([n], i) => [n, (i < CUTS.length - 1 ? START[CUTS[i + 1][0]] : FILM_END) - START[n]]));
export const SHOT_ORDER = CUTS.map(([n]) => n);
// temporal samples per shot (film.js; the rest get META.samples, 8). Every shot sets objMotion in cams.js, so these are always used
// in full; framecheck `samples` measures the subject's travel per sample against them (v25b: deep 12)
export const SHOT_SAMPLES = { storm: 10, bow: 20, glide: 12, flank: 24, deep: 12, rise1: 16, rise2: 12, sails: 10 };   // v25c (Fable r5 B1): flank 24, bow 20: a near drop's copies across the shutter merge into one streak instead of a hatched chip
export const E = (name, beats = 0) => BT(CUTS.find(([n]) => n === name)[1] + beats);

// The score's accents [beat, strength 0..1] (onset envelope at the beat, normalised to the 99th percentile; 0, 8, 32, 64 are the
// structural hits). Camera bumps, flashes and shakes are driven from here.
export const ACCENTS = [[0, 1.0], [8, 0.97], [9, 0.52], [10, 0.81], [12, 0.82], [14, 0.82], [20, 0.51], [21, 0.62], [22, 0.6], [23, 0.52],
  [24, 0.56], [25, 0.56], [26, 0.61], [28, 0.6], [29, 0.69], [30, 0.56], [31, 0.58], [32, 0.94], [36, 0.58], [40, 0.58], [44, 0.5], [48, 0.62],
  [52, 0.55], [56, 0.47], [60, 0.43], [64, 1.0], [66, 0.33], [68, 0.43], [70, 0.26], [72, 0.38], [74, 0.24], [76, 0.39], [78, 0.3], [80, 0.6],
  [84, 0.67], [86, 0.51], [88, 0.59], [92, 0.71], [94, 0.49], [96, 0.5], [100, 0.6], [104, 0.46], [108, 0.38], [112, 0.6]];
// sum of decaying impulses from the accents in [b0, b1] (beats): a kick pulse for the cameras. decay in s; pure function of t.
export function pulse(t, b0 = 0, b1 = 200, decay = 0.11, gain = 1) {
  let s = 0; for (const [b, k] of ACCENTS) { if (b < b0 || b > b1) continue; const ta = BT(b); const d = t - ta; if (d < -0.034 || d > 6 * decay) continue;
    s += k * (d < 0 ? 1 + d / 0.034 : Math.exp(-d / decay)); }
  return s * gain;
}
// cue types whose intervals answer the accents inside them (the cameras bump on every kick of the drive: pulse())
export const PULSED = ['drive'];
// cue types that must sit on the beat grid (tools/synccheck.mjs reads this list when a film exports it)
export const SYNC_CUES = ['lightning', 'thunder', 'spray', 'slam', 'bird', 'boom', 'breach', 'erupt', 'mast', 'heel', 'swell', 'surge', 'reveal', 'final'];
