#!/usr/bin/env python3
"""FLOWER SEASON sound mix (v17). Every effect is synthesized from the film's cue sheet (no samples): gravel footsteps
built from grains, grass swishes, a pebble that skitters, a young tree that creaks, cracks and thuds into its own leaves,
soft metal rungs (modal partials), a plastic slide, a merry-go-round squeak that follows its speed, a seesaw knock, wind
that swells with the gust and the clouds, bird wings and chirps (FM), a squirrel's patter and chatter, a chime for the sun.
Optional music bed (a WAV): ducked a little under effects.
Usage: python3 tools/sfxmix_flower.py cues.json out.wav [music.wav]
"""
import json, sys
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt, resample_poly

SR = 48000
CUES, OUT = sys.argv[1], sys.argv[2]; MUSIC = sys.argv[3] if len(sys.argv) > 3 else None
rng = np.random.default_rng(11)
D = json.load(open(CUES)); DUR = D['duration']; cues = D['cues']
N = int((DUR + 1.0) * SR); bus = {k: np.zeros((2, N)) for k in ['music', 'fx', 'amb']}
def flt(y, kind, f, order=2): return sosfilt(butter(order, f, btype=kind, fs=SR, output='sos'), y, axis=-1)
def db(g): return 10 ** (g / 20)
def put(b, t, y, g=0.0, pan=0.0):
    y = np.stack([y, y]) if y.ndim == 1 else y; i0 = int(round(t * SR)); y = y * db(g)
    if i0 < 0: y = y[:, -i0:]; i0 = 0
    i1 = min(N, i0 + y.shape[1])
    if i1 <= i0: return
    l, r = np.cos((pan + 1) * np.pi / 4) * 1.414, np.sin((pan + 1) * np.pi / 4) * 1.414
    bus[b][0, i0:i1] += y[0, :i1 - i0] * l; bus[b][1, i0:i1] += y[1, :i1 - i0] * r
def tt(n): return np.arange(n) / SR
def env(n, a, d): t = tt(n); return np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / d)
def noise(n): return rng.standard_normal(n)
C = lambda typ: [c for c in cues if c['type'] == typ]

# ---------------------------------------------------------------- sounds
def gravel_step(k=1.0):
    n = int(0.16 * SR); y = np.zeros(n)
    for _ in range(int(28 * k)):  # grains: stones grinding under the sole
        i = int(abs(rng.normal(0.02, 0.025)) * SR); m = int(rng.uniform(0.001, 0.004) * SR)
        if i + m >= n: continue
        f = rng.uniform(1800, 6500); g = flt(noise(m), 'bandpass', [f * 0.7, min(f * 1.4, 23000)]) * np.hanning(m) * rng.uniform(0.3, 1.0)
        y[i:i + m] += g
    thump = np.sin(2 * np.pi * 85 * tt(n)) * env(n, 0.002, 0.018) * 0.35
    return (y * 0.9 + thump) * k
def grass_step(): n = int(0.18 * SR); return flt(noise(n), 'bandpass', [1400, 5200]) * env(n, 0.01, 0.05) * 0.5 + np.sin(2 * np.pi * 70 * tt(n)) * env(n, 0.002, 0.02) * 0.25
def tick(f=3200, d=0.012): n = int(0.05 * SR); return np.sin(2 * np.pi * f * tt(n)) * env(n, 0.0004, d) + flt(noise(n), 'highpass', 3000) * env(n, 0.0002, 0.004) * 0.6
def modal(freqs, decays, amps, dur=1.2): n = int(dur * SR); t = tt(n); return sum(a * np.sin(2 * np.pi * f * t + rng.uniform(0, 6)) * np.exp(-t / d) for f, d, a in zip(freqs, decays, amps))
def creak(dur=0.9, f0=90, bright=900):
    n = int(dur * SR); t = tt(n); f = f0 * (1 + 0.25 * np.sin(2 * np.pi * 1.3 * t) + 0.08 * flt(noise(n), 'lowpass', 8) * 6)
    ph = np.cumsum(f) / SR; pulse = (np.mod(ph, 1.0) < 0.08).astype(float) * rng.uniform(0.6, 1, n)
    y = flt(pulse, 'bandpass', [bright * 0.5, bright * 1.6]) + 0.4 * flt(pulse, 'bandpass', [bright * 1.8, bright * 3])
    return y * np.sin(np.pi * np.minimum(1, t / dur)) ** 0.6
def wind_noise(n, lo=150, hi=900): return flt(np.cumsum(noise(n)) * 0.02 + noise(n) * 0.3, 'bandpass', [lo, hi], 2)
def rustle(dur, k=1.0): n = int(dur * SR); y = flt(noise(n), 'bandpass', [2500, 9000]); am = np.abs(flt(noise(n), 'lowpass', 25)) * 3; return y * am * k * env(n, 0.05, dur * 0.5)
def chirp(f0=3800, notes=3):
    out = np.zeros(int(0.5 * SR)); pos = 0
    for k in range(notes):
        d = rng.uniform(0.04, 0.09); n = int(d * SR); t = tt(n); f = f0 * (1 + rng.uniform(-0.15, 0.25)) * (1 + 0.35 * np.sin(np.pi * t / d) * rng.choice([-1, 1]))
        ph = np.cumsum(f) / SR; y = np.sin(2 * np.pi * ph + 2.5 * np.sin(2 * np.pi * ph * 0.5)) * np.sin(np.pi * t / d) ** 2
        if pos + n < out.size: out[pos:pos + n] += y
        pos += n + int(rng.uniform(0.02, 0.06) * SR)
    return out * 0.5
def flutter(dur=0.35): n = int(dur * SR); t = tt(n); am = (0.5 + 0.5 * np.sin(2 * np.pi * 17 * t)) ** 2; return flt(noise(n), 'bandpass', [600, 3500]) * am * env(n, 0.02, dur * 0.6)
def chime():
    n = int(3.5 * SR); y = np.zeros(n)
    for k, f in enumerate([1046.5, 1318.5, 1568.0, 2093.0, 2637.0]):
        i = int(k * 0.11 * SR); m = n - i; y[i:] += np.sin(2 * np.pi * f * tt(m)) * np.exp(-tt(m) / 1.4) * (0.5 - 0.06 * k) + np.sin(2 * np.pi * f * 2.76 * tt(m)) * np.exp(-tt(m) / 0.3) * 0.08
    return y * 0.35

# ---------------------------------------------------------------- ambience: wind bed that follows the story (gust, clouds), distant birds, leaves
n = N; t = tt(n)
gust = np.zeros(n)
for c in C('gust'): a = c['t']; d = c.get('dur', 3.0); gust += np.exp(-((t - (a + d * 0.45)) / (d * 0.35)) ** 2)
clouds = np.clip((t - (C('rumble')[0]['t'] - 2 if C('rumble') else 1e9)) / 4.0, 0, 1) * (1 - np.clip((t - (C('shimmer')[0]['t'] if C('shimmer') else 1e9)) / 2.5, 0, 1))
wl = 0.25 + 0.15 * np.abs(flt(noise(n), 'lowpass', 0.4)) * 8 + 1.6 * gust + 0.55 * clouds
bed = wind_noise(n) * wl * 0.55
put('amb', 0, np.stack([bed, flt(np.roll(bed, 1931), 'lowpass', 1200)]), -20)
put('amb', 0, np.stack([rustle(DUR + 1, 1) * (0.3 + 1.5 * gust[:int((DUR + 1) * SR)]), rustle(DUR + 1, 1) * (0.3 + 1.5 * gust[:int((DUR + 1) * SR)])]), -27)
for k in range(int(DUR / 2.2)):  # distant birdsong, sparse
    a = rng.uniform(0, DUR - 0.5)
    if clouds[int(a * SR)] > 0.5: continue
    put('amb', a, flt(chirp(rng.uniform(3000, 5200), rng.integers(2, 5)), 'lowpass', 6000), -30 - rng.uniform(0, 6), rng.uniform(-0.8, 0.8))

# ---------------------------------------------------------------- effects on the cues
for c in C('step'):
    if c.get('surface') == 'grass': put('fx', c['t'], grass_step(), -20, 0.1 if c.get('side') == 'L' else -0.1)
    else: put('fx', c['t'], gravel_step(rng.uniform(0.8, 1.1)), -17 + rng.uniform(-1.5, 1.5), 0.12 if c.get('side') == 'L' else -0.12)
for c in C('kick'): put('fx', c['t'], gravel_step(1.6), -12); put('fx', c['t'], flt(noise(int(0.12 * SR)), 'bandpass', [900, 4000]) * env(int(0.12 * SR), 0.01, 0.04), -16)
for c in C('pebble'):
    s = 0.0
    for k in range(9): put('fx', c['t'] + s, tick(rng.uniform(2400, 4200), 0.01) * (0.9 ** k), -16 - k * 1.2, 0.2 + 0.05 * k); put('fx', c['t'] + s, gravel_step(0.25), -24 - k); s += 0.17 * (0.85 ** k) + 0.03
for c in C('creak'): put('fx', c['t'], creak(0.7 if c.get('small') else 1.2, 70 if c.get('small') else 55, 1400 if c.get('small') else 800), -22 if c.get('small') else -16, -0.3)
for c in C('crack'):
    nn = int(0.4 * SR); y = np.zeros(nn)
    for k in range(40):
        i = int(abs(rng.normal(0.05, 0.08)) * SR); m = int(0.003 * SR)
        if i + m < nn: y[i:i + m] += flt(noise(m), 'highpass', 1500) * rng.uniform(0.3, 1)
    cr = creak(0.35, 140, 2000) * 0.5; y[:cr.size] += cr[:nn]; put('fx', c['t'], y, -12, -0.3)
for c in C('thud'):
    nn = int(1.2 * SR); tq = tt(nn); f = 75 * np.exp(-tq * 1.5) + 38; y = np.sin(2 * np.pi * np.cumsum(f) / SR) * env(nn, 0.003, 0.22) + flt(noise(nn), 'lowpass', 400) * env(nn, 0.002, 0.08) * 0.6
    put('fx', c['t'], np.tanh(y * 1.6), -7)
for c in C('leaves'): put('fx', c['t'], rustle(1.8, 1.8), -12, -0.2)
for c in C('whoosh'): nn = int(0.6 * SR); tq = tt(nn); y = flt(noise(nn), 'bandpass', [500, 2500]) * np.sin(np.pi * tq / 0.6) ** 2; put('fx', c['t'] - 0.15, y, -20)
for c in C('scrape'):  # v18: her trailing toe drags over the bark in slow motion: rough, low, with a dull knock
    nn = int(0.55 * SR); tq = tt(nn); am = np.abs(flt(noise(nn), 'lowpass', 35)) * 5 * env(nn, 0.02, 0.25)
    y = flt(noise(nn), 'bandpass', [220, 1800]) * am + modal([160, 410, 930], [0.12, 0.07, 0.04], [0.6, 0.3, 0.15], 0.55) * env(nn, 0.002, 0.12) * 0.7
    put('fx', c['t'], y, -10, 0.1)
for c in C('heart'):  # v18: the slow-motion leap: two soft heartbeats under the silence
    for k, g in ((0.0, 0.0), (0.22, -3.0)):
        nn = int(0.3 * SR); y = np.sin(2 * np.pi * 52 * tt(nn)) * env(nn, 0.004, 0.08) + flt(noise(nn), 'lowpass', 120) * env(nn, 0.002, 0.04) * 0.4
        put('fx', c['t'] + k, np.tanh(y * 1.5), -15 + g)
for c in C('land'): put('fx', c['t'], gravel_step(1.4), -13); put('fx', c['t'], np.sin(2 * np.pi * 70 * tt(int(0.15 * SR))) * env(int(0.15 * SR), 0.002, 0.04), -14)
for c in C('clang'): put('fx', c['t'], modal([612, 1489, 2701, 4115], [0.35, 0.22, 0.12, 0.07], [0.5, 0.35, 0.2, 0.1], 0.8) * env(int(0.8 * SR), 0.0005, 0.5), -22 - c.get('k', 0) * 0.3, 0.3)
for c in C('slide'):
    d = c.get('dur', 1.5); nn = int((d + 0.3) * SR); tq = tt(nn); f = 260 + 140 * np.minimum(1, tq / d)
    fr = np.sin(2 * np.pi * np.cumsum(f * (1 + 0.03 * np.sin(2 * np.pi * 7 * tq))) / SR) * 0.25 + flt(noise(nn), 'bandpass', [800, 5000]) * (tq / d) * 0.8
    put('fx', c['t'], fr * np.minimum(1, tq / 0.1) * np.clip((d + 0.3 - tq) / 0.3, 0, 1), -16)
for c in C('merry'):
    d = c.get('dur', 4.0); nn = int((d + 1.0) * SR); tq = tt(nn); sp = np.clip(tq / 1.6, 0, 1) * np.clip((d + 1.0 - tq) / 1.6, 0, 1); ph = np.cumsum(sp * 2.6 / (2 * np.pi)) / SR
    sq = np.zeros(nn); last = 0
    for i in range(1, nn):
        if int(ph[i] * 2) != last: last = int(ph[i] * 2); seg = creak(0.25, 260, 2200)[:min(int(0.25 * SR), nn - i)]; sq[i:i + seg.size] += seg * 0.6
    put('fx', c['t'], sq + flt(noise(nn), 'bandpass', [300, 1500]) * sp * 0.25, -19, 0.2)
for c in C('thump'): put('fx', c['t'], np.tanh(2 * (np.sin(2 * np.pi * 95 * tt(int(0.3 * SR))) * env(int(0.3 * SR), 0.002, 0.06) + modal([210, 545], [0.08, 0.05], [0.4, 0.2], 0.3))), -11)
for c in C('rumble'): nn = int(4 * SR); put('fx', c['t'], flt(noise(nn), 'lowpass', 120) * np.sin(np.pi * tt(nn) / 4) ** 2 * 3, -24)
for c in C('shimmer'): put('fx', c['t'], np.stack([chime(), np.roll(chime(), 600)]), -14)
for c in C('flutter'): put('fx', c['t'], flutter(), -22, rng.uniform(-0.5, 0.5))
for c in C('chirp'): put('fx', c['t'], chirp(rng.uniform(3500, 5000), rng.integers(2, 4)), -21, rng.uniform(-0.5, 0.5))
for c in C('squirrel'):
    s = 0.0
    while s < 1.2: put('fx', c['t'] + s, tick(rng.uniform(900, 1600), 0.006) * 0.6, -24, 0.4); s += rng.uniform(0.05, 0.09)
for c in C('chatter'):
    for k in range(9): nn = int(0.035 * SR); put('fx', c['t'] + k * 0.075, flt(noise(nn), 'bandpass', [2200, 4800]) * np.hanning(nn), -19, 0.4)

# ---------------------------------------------------------------- music + master
if MUSIC:
    sr, m = wavfile.read(MUSIC); m = m.astype(np.float64) / (32768.0 if m.dtype == np.int16 else 1.0); m = np.stack([m, m], 1) if m.ndim == 1 else m
    if sr != SR: m = resample_poly(m, SR, sr, axis=0)
    m = m.T[:, :N]; m = m * np.clip(np.linspace(0, 1, m.shape[1]) * 0 + 1, 0, 1); bus['music'][:, :m.shape[1]] += m * db(-4)
fxe = flt(np.abs(bus['fx']).sum(0), 'lowpass', 6); duck = 1 - np.clip(fxe * 2.5, 0, 0.35)
mix = bus['music'] * duck + bus['fx'] + bus['amb']
mix = flt(mix, 'highpass', 25)
# loudness: bring the body to the target RMS, then a peak limiter (5 ms look-around max, 80 ms release) keeps the thud
# and the clangs under -1 dBFS (v1 normalised to the single loudest peak: the whole film sat at -34 dBFS RMS)
from scipy.ndimage import maximum_filter1d
TARGET = -21 if not MUSIC else -17
rms = np.sqrt(np.mean(mix ** 2)) + 1e-9; mix *= db(TARGET) / rms
pk = maximum_filter1d(np.abs(mix).max(0), size=int(0.005 * SR) * 2 + 1)
g = np.minimum(1.0, 0.89 / (pk + 1e-9)); a_rel = np.exp(-1 / (0.08 * SR))
from scipy.signal import lfilter
gs = 1 - lfilter([1 - a_rel], [1, -a_rel], 1 - g)  # smoothed gain reduction (release)
mix *= np.minimum(g, gs)
mix = np.tanh(mix * 1.05) / np.tanh(1.05)
wavfile.write(OUT, SR, (np.clip(mix.T, -1, 1) * 32767).astype(np.int16))
print('wrote', OUT, f'{DUR:.1f}s', 'music' if MUSIC else 'no music')
