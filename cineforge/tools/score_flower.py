#!/usr/bin/env python3
"""FLOWER SEASON — lay the generated score (Lyria 3 Pro via Artlist, ~89 BPM) against the picture.

The score came back with its own form: an intro, a skipping theme that peaks at 28-30 s, a 3 s breakdown (32.0-35.3 s)
and a second half that re-enters with a strong downbeat at 35.29 s and fades out at 54-56 s. Instead of bending the
picture to that form, the score is re-arranged on beat boundaries so the form lands on the story (v18 cut):

  seg 1   music  0.00-17.04  -> film  0.91   intro under the title, the theme starts on the skipWide cut (6.95)
  seg 2   music 32.02-35.29  -> film 17.95   the breakdown: the music stops on the tree's crack; silence through the
                                             slow-motion leap (film 21.2-24.3): wind, her breath, the scrape of the bark
  seg 3a  music 17.04-26.49  -> film 24.325  the theme comes back as she lands and stumbles, carries the ladder climb
  seg 3b  music 25.05-26.398 -> film 33.775  v18b: the slide orbit is one bar (2 beats, 1.348 s) longer, so this bar loops:
  seg 3c  music 25.05-31.945 -> film 35.123    25.05-26.49 is heard three times while the camera circles her in slow motion
  seg 4   music 35.29-56.27  -> film 42.018  the second half re-enters on the seesaw cut and fades out under the finale

Splices are equal-power crossfades of 50 ms. Mix automation: the gust floats the music (-3 dB), the clouds hush it
(-6 dB), and it comes back as the sun breaks through.

usage: python3 tools/score_flower.py score.wav out.wav [duration=58.6]
"""
import sys
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

SRC, OUT = sys.argv[1], sys.argv[2]
DUR = float(sys.argv[3]) if len(sys.argv) > 3 else 61.31
SR = 48000
BAR = 1.348
SEGS = [(0.00, 17.04, 0.91), (32.02, 35.29, 17.95), (17.04, 26.49, 24.325), (25.05, 25.05 + BAR, 33.775), (25.05, 31.945, 33.775 + BAR), (35.29, 56.27, 40.67 + BAR)]
XF = 0.05

sr, m = wavfile.read(SRC)
m = m.astype(np.float64) / (32768.0 if m.dtype == np.int16 else 1.0)
if m.ndim == 1: m = np.stack([m, m], 1)
if sr != SR: m = resample_poly(m, SR, sr, axis=0)
m = m.T
N = int(DUR * SR); out = np.zeros((2, N))

for (a, b, f0) in SEGS:
    i0, i1 = int(a * SR), min(int(b * SR), m.shape[1])
    # take XF extra on both sides so neighbouring segments overlap by one crossfade
    j0, j1 = max(0, i0 - int(XF * SR / 2)), min(m.shape[1], i1 + int(XF * SR / 2))
    seg = m[:, j0:j1].copy(); n = seg.shape[1]; k = int(XF * SR)
    w = np.ones(n)
    if j0 > 0: w[:k] = np.sin(np.linspace(0, np.pi / 2, k)) if k <= n else w[:k]
    if j1 < m.shape[1]: w[-k:] = np.cos(np.linspace(0, np.pi / 2, k))
    seg *= w
    d0 = int((f0 - (i0 - j0) / SR) * SR)
    s0 = max(0, d0); e0 = min(N, d0 + n)
    if e0 > s0: out[:, s0:e0] += seg[:, s0 - d0:e0 - d0]

# mix automation (film seconds): hush under the clouds, float under the gust, back up for the sun break
t = np.arange(N) / SR
def ramp(t0, t1): return np.clip((t - t0) / max(1e-6, t1 - t0), 0, 1)
gdb = -3.0 * ramp(42.6 + BAR, 43.2 + BAR) * (1 - ramp(45.3 + BAR, 46.0 + BAR))              # the gust: she floats
gdb += -6.0 * ramp(47.0 + BAR, 48.2 + BAR) * (1 - ramp(52.0 + BAR, 52.8 + BAR))             # the clouds
out *= 10 ** (gdb / 20)
out[:, int((DUR - 0.6) * SR):] *= np.linspace(1, 0, N - int((DUR - 0.6) * SR))
wavfile.write(OUT, SR, (np.clip(out.T, -1, 1) * 32767).astype(np.int16))
print('wrote', OUT, f'{DUR:.1f}s', 'segments', len(SEGS))
