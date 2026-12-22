#!/usr/bin/env python3
"""SLAY RIDE sound mix, v16. The bed is the producer's track (Invictus, Lennon Hutton); the cut is on its beat grid, so the music
runs from frame 0 untouched. Over it: the producer's Epidemic effects (bells, snow-running hooves, whoosh pass-bys, ho ho ho, two
distant explosions) and synthesized mechanics built to sound heavy and physical, not like a game (the producer: "more mechanical,
chunky, rougher"): modal metal (sums of decaying inharmonic partials) for clanks, ratchets and detents; a dispersive
all-pass chain (the spring-wire trick) for the blaster bolts; saturated thumps for the breech; hiss and pump for the
hydraulics. No Artlist credits spent.
Usage: python3 tools/sfxmix_slayride.py cues.json out.wav sfx_dir
sfx_dir holds 48 kHz stereo WAVs named by the first 8 characters of the source file names:
  570bbcd3 Invictus (music), 6406f768 bells 100 BPM, a5a8ae80 bells 80 BPM, f7568bbd snow running, 8652dee3 whoosh pass-by,
  67fb1fbc ho ho ho, 654a82e9 distant explosion 03, a6cd9c9e distant explosion 02
"""
import json, sys
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt, resample_poly, lfilter

SR = 48000
CUES, OUT, SFX = sys.argv[1], sys.argv[2], sys.argv[3]
rng = np.random.default_rng(7)
D = json.load(open(CUES)); DUR = D['duration']; cues = D['cues']; shots = {s['name']: s for s in D['shots']}
N = int((DUR + 1.0) * SR)
bus = {k: np.zeros((2, N)) for k in ['music', 'fx', 'amb']}

_c = {}
def load(i):
    if i not in _c:
        sr, x = wavfile.read(f'{SFX}/{i}.wav'); assert sr == SR
        x = x.astype(np.float64) / 32768.0; x = np.stack([x, x], 1) if x.ndim == 1 else x; _c[i] = x.T.copy()
    return _c[i]
def clip(i, a=0.0, b=None, fin=0.005, fout=0.03):
    x = load(i); i0 = int(a * SR); i1 = x.shape[1] if b is None else min(x.shape[1], int(b * SR)); y = x[:, i0:i1].copy(); m = y.shape[1]
    fi, fo = min(m, int(fin * SR)), min(m, int(fout * SR))
    if fi: y[:, :fi] *= np.linspace(0, 1, fi)
    if fo: y[:, m - fo:] *= np.linspace(1, 0, fo)
    return y
def flt(y, kind, f, order=2): return sosfilt(butter(order, f, btype=kind, fs=SR, output='sos'), y, axis=-1)
def pitch(y, r): return resample_poly(y, int(round(1000 / r)), 1000, axis=-1)
def db(g): return 10 ** (g / 20)
def st(y): return np.stack([y, y]) if y.ndim == 1 else y
def put(b, t, y, g=0.0, pan=0.0):
    y = st(y); i0 = int(round(t * SR)); y = y * db(g)
    if i0 < 0: y = y[:, -i0:]; i0 = 0
    i1 = min(N, i0 + y.shape[1])
    if i1 <= i0: return
    l, r = np.cos((pan + 1) * np.pi / 4) * 1.414, np.sin((pan + 1) * np.pi / 4) * 1.414
    bus[b][0, i0:i1] += y[0, :i1 - i0] * l; bus[b][1, i0:i1] += y[1, :i1 - i0] * r
def loop(i, L, a=0.0, b=None, xf=0.6):
    seg = clip(i, a, b, 0, 0); n = int(L * SR); out = np.zeros((2, n)); x = int(xf * SR); pos = 0
    while pos < n:
        y = seg.copy(); m = y.shape[1]
        if pos > 0: y[:, :x] *= np.sqrt(np.linspace(0, 1, x)); pos -= x
        y[:, m - x:] *= np.sqrt(np.linspace(1, 0, x)); j = min(n, pos + m); out[:, pos:j] += y[:, :j - pos]; pos = j
    return out
def env(n, a, d): t = np.arange(n) / SR; return np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / d)
def noise(n, ch=1): x = rng.standard_normal((ch, n)); return x[0] if ch == 1 else x
def sat(y, k=2.0): return np.tanh(y * k) / np.tanh(k)
C = lambda typ: [c for c in cues if c['type'] == typ]
S = lambda name: (shots[name]['start'], shots[name]['start'] + shots[name]['dur'])

# ---------------------------------------------------------------- physical building blocks
def modal(L, partials, hit=1.0):
    """struck metal: partials [(Hz, decay s, amp)], excited by a 1.5 ms noise tick; inharmonic ratios read as steel."""
    n = int(L * SR); t = np.arange(n) / SR; y = np.zeros(n)
    for f, d, a in partials:
        ph = rng.uniform(0, 2 * np.pi); f2 = f * (1 + rng.uniform(-0.015, 0.015)); y += a * np.sin(2 * np.pi * f2 * t + ph) * np.exp(-t / d)
    ex = flt(noise(n), 'high', 1500) * env(n, 0.0002, 0.0015) * 0.8
    return (y * np.minimum(1, t / 0.0008) + ex) * hit
def thump(L, f0, f1, d, drive=2.5):
    """a body blow: a sine that drops in pitch, saturated so it reads as mass, not as a tone"""
    n = int(L * SR); t = np.arange(n) / SR; f = f1 + (f0 - f1) * np.exp(-t / 0.03); y = np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.001, d)
    return sat(y * 1.2, drive)
def ticks(L, n, t0, spread, band=(2500, 8000), amp=0.3):
    """a scatter of small metal ticks: rattle, shrapnel, a pawl skipping"""
    y = np.zeros(int(L * SR))
    for _ in range(n):
        tt = t0 + rng.exponential(spread); m = int(0.03 * SR); i0 = int(tt * SR)
        if i0 + m < len(y): y[i0:i0 + m] += flt(noise(m), 'band', list(band)) * env(m, 0.0003, 0.006) * rng.uniform(0.3, 1.0) * amp
    return y
STEEL = lambda s=1.0: [(310 * s, 0.22, 0.5), (868 * s, 0.14, 0.42), (1462 * s, 0.09, 0.3), (2281 * s, 0.06, 0.22), (3190 * s, 0.04, 0.14)]
SMALL = lambda s=1.0: [(1180 * s, 0.05, 0.4), (2730 * s, 0.035, 0.32), (4150 * s, 0.02, 0.2), (5900 * s, 0.012, 0.12)]

def clunk(big=1.0):
    L = 0.7; y = thump(L, 140, 52, 0.09 * big, 3.0) * 0.9 + modal(L, STEEL(rng.uniform(0.9, 1.05))) * 0.55 + ticks(L, 6, 0.03, 0.04, amp=0.25)
    y += flt(noise(int(L * SR)), 'band', [300, 2500]) * env(int(L * SR), 0.0005, 0.02) * 0.6
    return sat(y * big, 1.6)
def ratchet_click(k):
    L = 0.16; s = 1 + 0.04 * k; y = modal(L, SMALL(s)) * 0.7 + thump(L, 260, 150, 0.018, 2.0) * 0.35
    y += flt(noise(int(L * SR)), 'high', 3000) * env(int(L * SR), 0.0002, 0.003) * 0.9
    return sat(y, 1.8)
def index(big=False):
    """the drum turns one chamber: a gear whir with skipping pawl clicks, then the detent drops in with a clack"""
    L = 0.55 if big else 0.4; n = int(L * SR); t = np.arange(n) / SR; T = 0.26 if big else 0.18
    rate = 70 * np.exp(-t / (T * 0.8)); ph = np.cumsum(rate) / SR; whir = flt(noise(n), 'band', [700, 3500]) * (0.5 + 0.5 * np.sign(np.sin(2 * np.pi * ph))) * (t < T) * 0.35
    gear = flt(2 * ((np.cumsum(180 + 40 * t) / SR) % 1) - 1, 'band', [150, 1200]) * (t < T) * 0.25
    y = whir + gear; y += np.concatenate([np.zeros(int(T * SR)), (modal(L - T, SMALL(0.8)) * 0.9 + thump(L - T, 220, 90, 0.03, 2.5) * 0.6)])[:n]
    return sat(y * (1.3 if big else 1.0), 1.7)
def hydraulic(L):
    n = int(L * SR); t = np.arange(n) / SR; e = np.minimum(1, t / 0.06) * np.minimum(1, (L - t) / 0.12)
    hiss = flt(noise(n), 'band', [2500, 9000]) * (0.35 + 0.25 * np.sin(2 * np.pi * 3 * t)) * e * 0.5
    f = 46 + 10 * t / L; pump = flt(2 * ((np.cumsum(f) / SR) % 1) - 1, 'low', 600) * (0.7 + 0.3 * np.sign(np.sin(2 * np.pi * 9 * t))) * e * 0.8
    creak = flt(noise(n), 'band', [900, 1400]) * (np.sin(2 * np.pi * 31 * t) > 0.6) * e * 0.25
    return sat(hiss + pump + creak, 1.5)
def launch(jumbo=False):
    L = 1.3; n = int(L * SR); s = 0.8 if jumbo else 1.0
    blast = flt(noise(n), 'low', 2200) * env(n, 0.0008, 0.06 / s) * 1.8      # the pneumatic charge
    body = thump(L, 120 * s, 42 * s, 0.16 / s, 3.5) * 1.3                      # the recoil into the frame
    slam = np.concatenate([np.zeros(int(0.045 * SR)), modal(L - 0.045, STEEL(0.85 * s)) * 0.8])[:n]  # breech slams home
    tail = flt(noise(n), 'band', [400, 3000]) * env(n, 0.01, 0.25) * 0.25     # air rushing out of the barrel
    return sat(blast + body + slam + tail, 1.8)
_AP = {}
def blaster(seed):
    """the bolt: an impulse through a cascade of first-order all-passes disperses into a falling 'pew' (the spring-wire
    sound), with a buzzing body and crackle, saturated. Each gun gets its own dispersion so a volley is not one sample."""
    r = np.random.default_rng(seed); n = int(0.45 * SR); x = np.zeros(n); x[0] = 1.0; x[:64] += r.standard_normal(64) * 0.05
    a = r.uniform(0.55, 0.72); y = x
    for _ in range(int(r.integers(70, 110))): y = lfilter([a, 1.0], [1.0, a], y)
    y = y / (np.abs(y).max() + 1e-9); t = np.arange(n) / SR
    f = r.uniform(1400, 1900) * np.exp(-t * 9) + 180; buzz = np.sign(np.sin(2 * np.pi * np.cumsum(f) / SR)) * env(n, 0.001, 0.07) * 0.25
    crack = flt(r.standard_normal(n), 'high', 3000) * env(n, 0.0003, 0.008) * 0.6
    sub = thump(0.45, 90, 45, 0.05, 2.5) * 0.4
    return sat((y * env(n, 0.0005, 0.12) + buzz + crack + sub) * 1.3, 2.2)
def boltpass():
    L = 0.5; n = int(L * SR); t = np.arange(n) / SR; tc = 0.18; g = np.exp(-((t - tc) / 0.07) ** 2)
    f = 950 - 450 / (1 + np.exp(-(t - tc) / 0.025)); hum = np.sin(2 * np.pi * np.cumsum(f) / SR) * g * 0.5   # doppler drop of the bolt's hum
    air = flt(noise(n), 'band', [1200, 6000]) * g * 0.6
    return sat(hum + air, 1.5)
def hullhit():
    L = 0.9; n = int(L * SR); y = modal(L, [(1830, 0.18, 0.5), (3120, 0.12, 0.4), (4410, 0.08, 0.3), (6020, 0.05, 0.2)]) * 0.9 + thump(L, 300, 90, 0.04, 3) * 0.8
    sizzle = flt(noise(n), 'band', [3500, 11000]) * env(n, 0.002, 0.18) * (rng.random(n) < 0.08) * 3.0          # sparks spitting off the plate
    crack = flt(noise(n), 'high', 2000) * env(n, 0.0002, 0.004) * 1.2
    return sat(y + sizzle + crack, 2.0)
def blast(R, small=False, firework=False, kill=False, k=0):
    L = 3.2 if not small else 0.9; n = int(L * SR)
    boom = thump(L, 90, 34, 0.5 if not small else 0.12, 3.0) * 1.6
    body = flt(noise(n), 'band', [120, 2400]) * env(n, 0.002, 0.3 if not small else 0.07) * 1.6
    crack = flt(noise(n), 'high', 2500) * env(n, 0.0008, 0.05) * 1.0
    deb = ticks(L, 40 if kill or firework else 14, 0.15, 0.5, amp=0.5) if not small else 0
    y = st(sat(boom + body + crack + deb, 1.6))
    if not small:  # the real thing under the synthesized crack: the producer's distant explosions, alternating
        src = '654a82e9' if k % 2 == 0 else 'a6cd9c9e'; ex = clip(src, 0.0, 3.2, 0.002, 0.8); ex = ex / (np.abs(ex).max() + 1e-9)
        m = min(y.shape[1], ex.shape[1]); y[:, :m] = y[:, :m] * 0.7 + ex[:, :m] * (1.4 if kill or firework else 1.0)
    return y * (1.5 if firework else 1.0)
def crackle(L, rate=260):
    """firework crackle: hundreds of tiny dry pops"""
    n = int(L * SR); y = np.zeros(n); cnt = int(rate * L)
    for _ in range(cnt):
        i0 = int(rng.uniform(0, L - 0.02) * SR); m = int(0.012 * SR); y[i0:i0 + m] += flt(noise(m), 'band', [1500, 9000]) * env(m, 0.0001, 0.0018) * rng.uniform(0.2, 1)
    return y * np.minimum(1, np.arange(n) / SR / 0.2) * np.exp(-np.arange(n) / SR / (L * 0.5))

def thin(cs, gap):  # never stack the same effect closer than gap seconds
    out, last = [], -9
    for c in sorted(cs, key=lambda c: c['t']):
        if c['t'] - last >= gap: out.append(c); last = c['t']
    return out
# ---------------------------------------------------------------- the bed
mus = clip('570bbcd3', 0.0, DUR + 0.5, 0.0, 1.5); mus = mus / (np.abs(mus).max() + 1e-9)
put('music', 0, mus, -3)
t = np.arange(N) / SR
o0, o1 = S('open'); m0, m1 = S('moon')
bells = loop('6406f768', DUR + 1, 0.0, 21.2); put('amb', 0, bells * np.clip((o1 + 4 - t[:bells.shape[1]]) / 3, 0, 1), -28)  # a breath of bells under the open
hoof = flt(loop('f7568bbd', DUR + 1, 0.3, 8.9, 0.4), 'low', 2500) * 4.0
gh = np.clip((t - o1) / 1.5, 0, 1) * np.clip((m0 - t) / 1.5, 0, 1); put('amb', 0, hoof * gh[:hoof.shape[1]], -25)
rum = np.cumsum(noise(N, 2), axis=1); rum -= flt(rum, 'low', 2); rum = flt(rum, 'low', 160) / 120.0
a0, a1 = S('aerial'); gr = np.clip((t - 1.0) / 2.0, 0, 1) * np.clip((a1 - t) / 3.0, 0, 1); put('amb', 0, sat(rum * 1.5, 1.5) * gr * np.clip((t - 16) / 4, 0.35, 1), -23)

# ---------------------------------------------------------------- pass-bys, slow motion
W = [(0.4, 1.4), (3.7, 4.8), (7.4, 8.5), (11.7, 12.9)]  # the four pass-bys in the whoosh file (onset ~0.25 s before peak)
def whoosh(k, r=1.0): a, b = W[k % 4]; return pitch(clip('8652dee3', a, b, 0.01, 0.25), r)
for k, c in enumerate(C('flyby')): put('fx', c['t'] - 0.35, whoosh(k), -4, pan=0.3 if k % 2 else -0.3)
for k, c in enumerate(thin(C('whoosh'), 0.5)):  # wreck tumbling past the lens: a whoosh with a flutter
    w = whoosh(k, rng.uniform(0.75, 1.1)); fl = 0.6 + 0.4 * np.sin(2 * np.pi * rng.uniform(6, 12) * np.arange(w.shape[1]) / SR); put('fx', c['t'] - 0.3, w * fl, -9, pan=-0.5)
SLOW = [('kill1', 0.15, 1.9), ('throughFire', 0.85, 2.05), ('debris', 0.35, 1.5)]  # where each shot's speed ramp is slow (film.js ramp/KILL1_CLOCK)
mask = np.ones(N)
for name, a, b in SLOW:
    s0, s1 = S(name); ta, tb = s0 + a, s0 + b
    w = whoosh(2, 0.55); put('fx', ta - 0.6, w[:, ::-1].copy(), -7)
    i0, i1 = int(ta * SR), int(tb * SR); rp = int(0.25 * SR)
    seg = np.ones(i1 - i0); seg[:rp] = np.linspace(1, 0, rp); seg[-rp:] = np.linspace(0, 1, rp); mask[i0:i1] = np.minimum(mask[i0:i1], seg)
    put('fx', tb - 0.05, whoosh(3, 1.1), -9)

# ---------------------------------------------------------------- weapons
for k, c in enumerate(C('launch')): put('fx', c['t'] - 0.004, launch(c.get('jumbo', False)), -2 if c.get('jumbo') else -5, pan=0.1)
for k, c in enumerate(thin(C('zap'), 0.1)): put('fx', c['t'], blaster(1000 + k % 24), -16, pan=rng.uniform(-0.6, 0.6))  # 24 gun voices, never closer than 0.1 s
for c in thin(C('boltpass'), 0.3): put('fx', c['t'] - 0.18, boltpass(), -14, pan=rng.choice([-0.7, 0.7]))
for c in C('hullhit'): put('fx', c['t'] - 0.005, hullhit(), -6, pan=rng.uniform(-0.3, 0.5))
for k, c in enumerate(C('blast')):
    y = blast(c.get('R', 4), c.get('small', False), c.get('firework', False), c.get('kill', False), k)
    g = -1 if c.get('firework') else (-15 if c.get('small') else -4 + min(3, (c.get('R', 4) - 8) * 0.4))
    put('fx', c['t'] - 0.01, y, g, pan=rng.uniform(-0.3, 0.3))
    if c.get('candy') and not c.get('small'): put('fx', c['t'] + 0.08, pitch(clip('6406f768', 2.0, 3.2, 0.01, 0.4), 1.6), -16 if not c.get('firework') else -9)
for c in C('fwstage'):  # each shell: a deep report a beat apart; the last one is a crackling glitter rain
    k = c.get('k', 0)
    if k == 0: continue
    if k < 4: y = st(sat(thump(1.5, 70, 30, 0.35, 3) * 1.4 + flt(noise(int(1.5 * SR)), 'band', [100, 1800]) * env(int(1.5 * SR), 0.003, 0.25), 1.5)); put('fx', c['t'] + 0.05, y, -6 - k, pan=rng.uniform(-0.4, 0.4))
    else: put('fx', c['t'], crackle(3.0), -4, pan=0.0); put('fx', c['t'] + 0.1, np.stack([crackle(3.0, 200), crackle(3.0, 200)]), -8)

# ---------------------------------------------------------------- the sleigh's machinery
for c in C('ratchet'): put('fx', c['t'], ratchet_click(c.get('k', 0)), -4, pan=0.3)
for c in C('clunk'): put('fx', c['t'], clunk(1.0), -3, pan=0.2)
for c in C('index'): put('fx', c['t'], index(c.get('big', False)), -6 if c.get('big') else -11, pan=0.15)
for c in C('hydraulic'): put('fx', c['t'], hydraulic(c.get('dur', 1.5)), -7, pan=0.1)
for c in C('reins'): n = int(0.25 * SR); put('fx', c['t'], flt(noise(n), 'high', 1800) * env(n, 0.0005, 0.02) * 1.5, -7, pan=-0.3)
for c in C('hohoho'): put('fx', c['t'] - 0.1, clip('67fb1fbc', 0, None, 0.005, 0.1), -2)
for c in C('title'): put('fx', c['t'] - 0.01, st(sat(thump(2.5, 60, 28, 0.7, 3) * 1.5, 1.5)), -4); put('fx', c['t'] + 0.05, clip('a5a8ae80', 0.0, 4.0, 0.01, 1.5), -12)

# ---------------------------------------------------------------- mix: the effects duck the music a little, slow motion muffles the world
fxe = np.abs(bus['fx']).max(0); win = int(0.05 * SR); fxe = np.convolve(fxe, np.ones(win) / win, 'same'); fxe = fxe / (fxe.max() + 1e-9)
duck = 1 - 0.35 * np.clip(fxe * 2.5, 0, 1); duck = np.convolve(duck, np.ones(int(0.12 * SR)) / int(0.12 * SR), 'same')
world = bus['amb'] + bus['fx']; low = flt(world, 'low', 450)
mix = bus['music'] * duck + world * mask + low * (1 - mask) * 0.9
L = int(DUR * SR); mix = mix[:, :L]
f = int(1.5 * SR); mix[:, -f:] *= np.linspace(1, 0, f)
pk = np.abs(mix).max(); mix = mix / max(pk, 1e-9) * 0.92
mix = np.tanh(mix * 1.25) / np.tanh(1.25)
import os
if os.environ.get('STEMS'):
    for k in ['music', 'fx', 'amb']: wavfile.write(OUT.replace('.wav', f'_{k}.wav'), SR, (np.clip(bus[k][:, :L].T / max(pk, 1e-9) * 0.92, -1, 1) * 32767).astype(np.int16))
wavfile.write(OUT, SR, (mix.T * 32767).astype(np.int16)); print('wrote', OUT, f'{DUR:.2f}s peak', round(float(np.abs(mix).max()), 3))
