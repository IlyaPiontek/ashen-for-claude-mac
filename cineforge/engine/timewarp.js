// CineForge — one global story clock with speed ramps (v18).
// The film runs on film seconds (cuts, music, frames); the action runs on story seconds (choreography beats). A slow-motion
// window is given in STORY time with a rate (0.25 = four times slower) and eased in and out, like a camera's speed ramp:
// story speed(s) = 1 - (1 - rate) * window(s). Film time is the integral of 1 / speed, tabulated once at load, so
// story(f) and film(s) are exact inverses, monotonic and smooth. The film gets longer by the extra the windows add.
//   const W = timeWarp([{ s0: 20.9, s1: 21.7, rate: 0.28, ease: 0.25 }]);  W.story(f), W.film(s), W.extra
export function timeWarp(windows = [], { span = 120, step = 1 / 2000 } = {}) {
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const speed = (s) => { let v = 1; for (const w of windows) { const e = w.ease ?? 0.2; const k = sm(w.s0 - e, w.s0, s) * (1 - sm(w.s1, w.s1 + e, s)); v = Math.min(v, 1 - (1 - w.rate) * k); } return v; };
  const n = Math.ceil(span / step) + 1; const F = new Float64Array(n); // F[i] = film time at story i * step
  for (let i = 1; i < n; i++) { const s = (i - 0.5) * step; F[i] = F[i - 1] + step / speed(s); }
  const film = (s) => { if (s <= 0) return s; const x = s / step; const i = Math.min(n - 2, Math.floor(x)); return F[i] + (F[i + 1] - F[i]) * (x - i); };
  const story = (f) => { if (f <= 0) return f; let lo = 0, hi = n - 1; if (f >= F[hi]) return (hi * step) + (f - F[hi]); while (hi - lo > 1) { const m = (lo + hi) >> 1; if (F[m] <= f) lo = m; else hi = m; } return (lo + (f - F[lo]) / (F[hi] - F[lo])) * step; };
  return { story, film, speed, extra: (s) => film(s) - s, windows };
}
