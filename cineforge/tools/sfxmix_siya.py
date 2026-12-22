#!/usr/bin/env python3
"""SIYAYA DIGITAL sound mix (v21). The Artlist/Lyria score is the soundtrack and stays exactly as it is in time; this tool
synthesises a small set of musical sound effects from the film's cue sheet (no samples), sits each one a set number of dB
under the music that plays around it, and makes a clean master (about -14 LUFS, true peak <= -1 dBFS, 48 kHz stereo 16 bit,
exactly the score's length).

  python3 tools/sfxmix_siya.py <cues.json> <score.(mp3|wav)> <out.wav> [--stems dir] [--fx-only file.wav]

Cue sheet: { fps, duration, shots:[{name,start,dur}], cues:[{t, type, ...}] }, types: music, click{kind:power|tap}, chime,
whoosh{kind:on|plane|in}, swipe, pop{i}, glass{i}, prop{until}, firework, vortex{until}, zip, land, twinkle. A cue type the
tool does not know is reported and skipped. The film writes the same format later; a retime is a new cue sheet.

Design (FAILURE_MODES 123): every effect is layered (modal partials, glides, filtered noise grains), has a real envelope, goes
through a small-room convolution (and, for the bright pitched ones, a short plate), and is placed in stereo. Pitched effects
are tuned to the score: the key is estimated with a chroma analysis (librosa, harmonic part) and the chime, pops, glass,
glitter and twinkle use the scale / the chord tones that sound under them. Levels are not guessed: each effect is measured
and set to (music RMS around the cue) - offset, with an absolute floor where the music is quiet. Room tone never drops to
digital silence (FAILURE_MODES 77: a faint air bed carries through, the checks scan the master); the master is gain-matched
to the target loudness (BS.1770 K-weighting, gated), limited with a look-ahead limiter and checked for true peak
(FAILURE_MODES 149: loudness is measured, never guessed).
"""
import argparse, json, os, subprocess, sys
import numpy as np
from scipy.io import wavfile
from scipy.ndimage import minimum_filter1d, uniform_filter1d
from scipy.signal import butter, sosfilt, fftconvolve, resample_poly, lfilter

SR = 48000
BPM, B0 = 119.977, 0.0705
BEAT = 60.0 / BPM
BAR = 4 * BEAT
# sections of the score (scenes/siya/beats.js), as bar numbers
SECTIONS = [('intro (night)', 0, 8), ('swell', 8, 9), ('drums in', 9, 16), ('breakdown', 16, 21), ('beat returns', 21, 24),
            ('riser (plane)', 24, 25), ('the peak', 25, 31), ('drop-out (glitter)', 31, 32), ('riser (pull)', 32, 33),
            ('final chorus', 33, 41), ('tail + last hit', 41, 43)]

ap = argparse.ArgumentParser()
ap.add_argument('cues'); ap.add_argument('score'); ap.add_argument('out')
ap.add_argument('--stems'); ap.add_argument('--fx-only'); ap.add_argument('--lufs', type=float, default=-14.0)
ap.add_argument('--ceiling', type=float, default=-1.0); ap.add_argument('--seed', type=int, default=21)
ap.add_argument('--shot-accents', action='store_true', help='optional: a soft light-pass glint on the final chorus shots (apps, platforms, ring)')
ap.add_argument('--quiet', action='store_true', help='print only failing cues in the cue check')
A = ap.parse_args()
rng = np.random.default_rng(A.seed)

# ------------------------------------------------------------------ small DSP kit
def db(g): return 10 ** (g / 20.0)
def tt(n): return np.arange(n) / SR
def noise(n): return rng.standard_normal(n)
def mtof(m, tune=0.0): return 440.0 * 2 ** ((m - 69 + tune) / 12.0)
def sstep(x): x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)
def flt(y, kind, f, order=2):
    f = np.clip(np.atleast_1d(f).astype(float), 15.0, 0.46 * SR)
    f = f if kind in ('bandpass', 'bandstop') else f[0]
    return sosfilt(butter(order, f, btype=kind, fs=SR, output='sos'), y, axis=-1)
def env(n, a, d):
    t = tt(n); return np.minimum(1.0, t / max(a, 1e-5)) * np.exp(-t / d)
def modal(freqs, decays, amps, dur, attack=0.0006):
    n = int(dur * SR); t = tt(n); y = np.zeros(n)
    for f, d, a in zip(freqs, decays, amps):
        if f >= 0.45 * SR: continue
        y += a * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t / d)
    return y * np.minimum(1.0, t / attack)
def sweep_noise(n, fc, bw=0.6, nb=20, lo=80.0, hi=14000.0, x=None):
    """Noise whose centre frequency follows fc (array, Hz): a bank of band-passes, cross-faded by log-frequency distance."""
    x = noise(n) if x is None else x
    fcs = lo * (hi / lo) ** (np.arange(nb) / (nb - 1)); lf = np.log2(np.clip(fc, lo, hi)); out = np.zeros(n); ws = np.zeros(n)
    for fk in fcs:
        bp = flt(x, 'bandpass', [fk / 2 ** 0.3, fk * 2 ** 0.3], 2) / np.sqrt(fk / 1000.0)
        w = np.exp(-0.5 * ((np.log2(fk) - lf) / bw) ** 2); out += w * bp; ws += w * w
    return out / np.sqrt(ws + 1e-9)
def bell(f, dur=2.0, d=0.9, bright=1.0, attack=0.0006):
    """Glockenspiel / celesta bar: free-bar partial ratios with shorter decays up the series."""
    r = [1, 2.756, 5.404, 8.933]; a = [1.0, 0.34 * bright, 0.12 * bright, 0.05 * bright]; dd = [d, d * 0.42, d * 0.2, d * 0.1]
    return modal([f * x for x in r], dd, a, dur, attack)
def addto(y, b, i, g=1.0):
    m = min(b.size, y.size - i)
    if m > 0 and i >= 0: y[i:i + m] += b[:m] * g
def pan_gains(p): return np.cos((np.asarray(p) + 1) * np.pi / 4), np.sin((np.asarray(p) + 1) * np.pi / 4)

# ------------------------------------------------------------------ load: cues, score
D = json.load(open(A.cues)); CUES = D['cues']
def C(typ): return [c for c in CUES if c['type'] == typ]
KNOWN = {'music', 'click', 'chime', 'whoosh', 'swipe', 'pop', 'glass', 'prop', 'firework', 'vortex', 'zip', 'land', 'twinkle'}
for c in CUES:
    if c['type'] not in KNOWN: print('  [skip] unknown cue type', c)

def load_score(path):
    if path.lower().endswith('.wav'):
        sr, m = wavfile.read(path); m = m.astype(np.float64) / (32768.0 if m.dtype == np.int16 else 1.0)
        m = np.stack([m, m], 1) if m.ndim == 1 else m
        if sr != SR: m = resample_poly(m, SR, sr, axis=0)
        return m.T.copy()
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).T.astype(np.float64)
music = load_score(A.score); N = music.shape[1]; DUR = N / SR
print(f'score: {A.score}  {DUR:.3f} s  ({N} samples @ {SR} Hz)  peak {np.abs(music).max():.3f}')
mus = C('music')
if mus and abs(mus[0].get('until', DUR) - DUR) > 0.05: print(f'  note: music cue ends at {mus[0]["until"]} but the score is {DUR:.3f} s: the whole score plays')
m_ms = (music ** 2).mean(0); m_cs = np.concatenate([[0], np.cumsum(m_ms)])
def music_db(a, b):
    """Per-channel mean-square level of the score between a and b (film seconds), dBFS."""
    i0 = int(np.clip(a * SR, 0, N - 2)); i1 = max(int(np.clip(b * SR, 1, N)), i0 + 1)
    return 10 * np.log10((m_cs[i1] - m_cs[i0]) / (i1 - i0) + 1e-12)

# ------------------------------------------------------------------ the key (chroma analysis)
NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
KEY = dict(tonic=0, mode='major', r=0.0, tune=0.0)
CH = None; CH_T = None
try:
    import librosa
    y22 = librosa.resample(music.mean(0), orig_sr=SR, target_sr=22050)
    tune = float(librosa.estimate_tuning(y=y22, sr=22050))
    harm = librosa.effects.harmonic(y22, margin=3.0)
    CH = librosa.feature.chroma_cqt(y=harm, sr=22050, hop_length=512, tuning=tune); CH_T = np.arange(CH.shape[1]) * 512 / 22050
    prof = CH.mean(1)
    maj = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]); mi = np.array([6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
    best = max(((np.corrcoef(prof, np.roll(p, k))[0, 1], k, nm) for k in range(12) for p, nm in ((maj, 'major'), (mi, 'minor'))))
    KEY = dict(tonic=best[1], mode=best[2], r=best[0], tune=tune)
    print('chroma (harmonic part):', ' '.join(f'{n}:{v / prof.max():.2f}' for n, v in zip(NAMES, prof)))
except Exception as e:
    print('  [warn] librosa chroma failed (%s): assuming C major' % e)
SCALE = [0, 2, 4, 5, 7, 9, 11] if KEY['mode'] == 'major' else [0, 2, 3, 5, 7, 8, 10]
TON = KEY['tonic']; SCALE_PCS = [(TON + s) % 12 for s in SCALE]; TUNE = KEY['tune']
print(f'KEY: {NAMES[TON]} {KEY["mode"]}  (profile correlation {KEY["r"]:.3f}, tuning offset {TUNE:+.2f} semitone)  scale {[NAMES[p] for p in SCALE_PCS]}')

def local_pcs(t0, t1, k=3):
    """The k strongest scale pitch classes under the score between t0 and t1 (harmonic chroma), sorted from the tonic up."""
    if CH is None: return sorted([(TON + x) % 12 for x in (0, 4, 7)][:k], key=lambda p: (p - TON) % 12)
    sel = (CH_T >= t0) & (CH_T <= t1)
    v = CH[:, sel].mean(1) if sel.any() else CH.mean(1)
    cand = sorted(SCALE_PCS, key=lambda p: -v[p])[:k]
    return sorted(cand, key=lambda p: (p - TON) % 12)
def local_triad(t0, t1):
    """The diatonic triad (root, third, fifth pitch classes) that fits the harmonic chroma between t0 and t1 best."""
    if CH is None: return [SCALE_PCS[0], SCALE_PCS[2], SCALE_PCS[4]]
    sel = (CH_T >= t0) & (CH_T <= t1); v = CH[:, sel].mean(1) if sel.any() else CH.mean(1); best = None
    for d in range(7):
        tri = [SCALE_PCS[d % 7], SCALE_PCS[(d + 2) % 7], SCALE_PCS[(d + 4) % 7]]; sc = v[tri[0]] * 1.2 + v[tri[1]] + v[tri[2]] - 0.5 * sum(v[p] for p in range(12) if p not in tri) / 9
        if best is None or sc > best[0]: best = (sc, tri)
    return best[1]
def midi_from(pc, lo): return lo + ((pc - lo) % 12)          # the pitch with class pc at or above midi note lo
def scale_midi(deg, base=72): return base + ((TON - base) % 12) + SCALE[deg % 7] + 12 * (deg // 7)

# ------------------------------------------------------------------ reverbs (synthetic impulse responses, stereo)
def make_ir(rt, predelay, hf_ratio, hf_cut, early, seed, hp=None):
    g = np.random.default_rng(seed); n = int((predelay + rt * 1.15) * SR); t = tt(n); out = []
    for ch in range(2):
        nz = g.standard_normal(n); lo = flt(nz, 'lowpass', 1600); hi = flt(nz - lo, 'lowpass', hf_cut)
        ir = lo * np.exp(-6.9078 * t / rt) + 0.8 * hi * np.exp(-6.9078 * t / (rt * hf_ratio))
        ir *= np.minimum(1.0, t / 0.006) ** 2
        if hp: ir = flt(ir, 'highpass', hp)
        for d, a in early:
            i = int((d + (0.0007 if ch else 0)) * SR)
            if i < n: ir[i] += a * (1 if g.random() > 0.35 else -1)
        ir = np.concatenate([np.zeros(int(predelay * SR)), ir])[:n]
        out.append(ir / np.sqrt(np.sum(ir ** 2)))
    return out
IR_ROOM = make_ir(0.34, 0.004, 0.45, 7000, [(0.0035, 0.5), (0.0061, 0.4), (0.0097, 0.33), (0.0142, 0.25), (0.021, 0.2)], 5)
IR_PLATE = make_ir(1.7, 0.014, 0.6, 11000, [(0.016, 0.2), (0.027, 0.15)], 9, hp=250)

# ------------------------------------------------------------------ buses and placement
dry = np.zeros((2, N)); send_room = np.zeros(N); send_plate = np.zeros(N)
LOG = []
def meas_db(y, win):
    p = (y ** 2).mean(0) if y.ndim == 2 else (y ** 2) / 2.0   # per-channel mean square (a centred mono signal splits in two)
    k = max(8, int(win * SR)); return 10 * np.log10(uniform_filter1d(p, k, mode='constant').max() + 1e-20)
def place(kind, t, y, off=None, target=None, floor=None, ref=(0.0, 0.8), win=0.1, pan=0.0, room=0.12, plate=0.0, pre=0.0, tag='', raw=False):
    """Put y on the fx bus so that its loudest `win` is (music level around t) - off dB, or `target` dBFS; never below `floor`."""
    mref = music_db(t + ref[0], t + ref[1])
    tg = target if target is not None else (mref - off if off is not None else 0.0)
    if floor is not None: tg = max(tg, floor)
    if raw: tg = meas_db(y, win)          # already at its absolute level (the prop's contour)
    else: y = y * db(tg - meas_db(y, win))
    i0 = int(round((t - pre) * SR)); i1 = min(N, i0 + y.shape[-1]); s0 = 0
    if i0 < 0: s0 = -i0; i0 = 0
    if i1 <= i0: return
    ys = y[..., s0:s0 + i1 - i0]
    if y.ndim == 1:
        gl, gr = pan_gains(pan); dry[0, i0:i1] += ys * gl; dry[1, i0:i1] += ys * gr; mono = ys
    else:
        dry[:, i0:i1] += ys; mono = ys.mean(0)
    send_room[i0:i1] += mono * room; send_plate[i0:i1] += mono * plate
    LOG.append((kind + tag, t, mref, tg, float(20 * np.log10(np.abs(y).max() + 1e-12))))

# ------------------------------------------------------------------ the sounds
def snd_click_power():
    """Round power key: press (bottom-out, plastic body) and the spring detent a moment later."""
    n = int(0.3 * SR); y = np.zeros(n)
    def one(t0, a, fb):
        i = int(t0 * SR); m = int(0.08 * SR); t = tt(m)
        tr = flt(noise(m), 'bandpass', [1500, 5200]) * env(m, 0.0001, 0.0022)
        body = modal([fb, fb * 2.31, fb * 3.87, fb * 5.2], [0.014, 0.008, 0.005, 0.003], [1, 0.55, 0.3, 0.15], 0.08, 0.0002)
        thock = np.sin(2 * np.pi * 190 * t) * env(m, 0.0004, 0.011) + 0.5 * np.sin(2 * np.pi * 120 * t) * env(m, 0.0006, 0.02)
        y[i:i + m] += a * (0.7 * tr + 0.6 * body + 0.8 * thock)
    one(0.0, 1.0, 1650); one(0.058, 0.42, 2350)
    return y
def snd_click_tap():
    n = int(0.12 * SR); t = tt(n)
    tr = flt(noise(n), 'bandpass', [900, 3600]) * env(n, 0.0002, 0.0035)
    body = np.sin(2 * np.pi * 240 * t) * env(n, 0.0005, 0.012) + 0.4 * np.sin(2 * np.pi * 480 * t) * env(n, 0.0005, 0.006)
    tick = modal([2900, 4400], [0.006, 0.004], [0.3, 0.2], 0.12, 0.0002)
    return 0.8 * tr + body + tick
def snd_swipe(dirn=1):
    """Two fingertips brushing the trackpad: a soft, slightly granular band of noise that drifts in pitch."""
    n = int(0.34 * SR); t = tt(n); u = t / 0.34
    fc = 2200 * (1.0 + 0.5 * dirn * (u - 0.5)) * (1 + 0.2 * np.sin(2 * np.pi * 9 * t))
    y = sweep_noise(n, fc, 0.55) * (1 - np.exp(-t / 0.02)) * np.exp(-t / 0.11) * np.clip(1 + 1.1 * flt(noise(n), 'lowpass', 60), 0.2, 2.2)
    return y * np.minimum(1.0, t / 0.004)
def chord_arp(t0, t1, k=4, lo=72):
    tri = local_triad(t0, t1); r = midi_from(tri[0], lo); ms = [r, midi_from(tri[1], r), midi_from(tri[2], r)]
    out = ms + [r + 12, ms[1] + 12, ms[2] + 12]
    return out[:k]
def snd_chime(t):
    """Warm bell bloom on the logo hit: the chord under the hit rings out together on the hit (glock bars + a soft sine pad), then
    the upper chord tones sparkle up behind it."""
    notes = chord_arp(t - 0.05, t + 0.4, 5, 72)
    n = int(3.2 * SR); y = np.zeros(n); t_ = tt(n)
    for k, m in enumerate(notes):
        f = mtof(m, TUNE); at = 0.0 if k < 3 else 0.055 * (k - 2); a = [1.0, 0.75, 0.6, 0.55, 0.45][k]
        addto(y, bell(f, 3.0, 1.4 - 0.12 * k, 1.0), int(at * SR), a)
        pad = np.sin(2 * np.pi * f * t_) * np.exp(-t_ / 1.2) * np.minimum(1.0, t_ / 0.012); addto(y, pad, int(at * SR), 0.25 * a)
    addto(y, bell(mtof(notes[-1] + 12, TUNE), 1.6, 0.5, 1.2), int(0.2 * SR), 0.25)
    y += 0.05 * flt(noise(n), 'highpass', 6000) * env(n, 0.0005, 0.06)
    return y, notes
def snd_whoosh_on():
    """The screen comes on: an airy swell that peaks on the drop, with sparkles falling out of it."""
    pre = 0.28; n = int(1.9 * SR); T = tt(n) - pre                      # T: seconds from the cue
    fc = 600 * (7500 / 600) ** sstep((T + pre) / (pre + 0.35))
    swell = np.where(T < 0, sstep((T + pre) / pre) ** 2, np.exp(-np.maximum(T, 0) / 0.42))
    y = sweep_noise(n, fc, 0.7) * swell * 0.8
    for _ in range(26):
        ts = rng.uniform(-0.05, 1.2); f = mtof(scale_midi(int(rng.integers(0, 7)), 96), TUNE)
        b = modal([f, f * 2.01], [rng.uniform(0.03, 0.09)] * 2, [1, 0.3], 0.3) * rng.uniform(0.15, 0.5) * np.exp(-max(ts, 0) / 0.8)
        i = int((ts + pre) * SR)
        if 0 <= i < n - b.size: y[i:i + b.size] += b
    return y, pre
def snd_pop(deg):
    f = mtof(scale_midi(deg, 72), TUNE)
    n = int(0.5 * SR); t = tt(n)
    fg = f * (1 - 0.40 * np.exp(-t / 0.016)); ph = np.cumsum(2 * np.pi * fg / SR)
    bub = np.sin(ph) * env(n, 0.0007, 0.075) + 0.25 * np.sin(2 * ph) * env(n, 0.0007, 0.03)
    mar = modal([f, f * 3.99, f * 9.2], [0.15, 0.04, 0.014], [0.55, 0.22, 0.07], 0.5, 0.0004)
    tr = flt(noise(n), 'bandpass', [1800, 6000]) * env(n, 0.0002, 0.0025) * 0.5
    thump_ = np.sin(2 * np.pi * 150 * t) * env(n, 0.0004, 0.014) * 0.3
    return 0.9 * bub + 0.5 * mar + tr + thump_
def snd_glass(freqs):
    """A glass window unfolds out of the screen: slow-blooming glass partials (wine-glass ratios), airy swish, tiny clinks."""
    n = int(2.4 * SR); y = np.zeros(n); t = tt(n)
    for f in freqs:
        for det in (-1.0, 1.0):
            ff = f * (1 + det * 0.0012)
            y += 0.5 * modal([ff * r for r in (1, 2.32, 4.25, 6.63)], [1.05, 0.6, 0.35, 0.2], [1.0, 0.45, 0.2, 0.1], 2.4, 0.03)
    y += sweep_noise(n, 2500 * (3.6 ** sstep(t / 0.5)), 0.5) * (np.sin(np.pi * np.clip(t / 0.55, 0, 1)) ** 2) * 0.35
    for _ in range(3):
        i = int(rng.uniform(0.15, 0.5) * SR); f = rng.uniform(3200, 6500); b = modal([f, f * 2.4], [0.025, 0.012], [1, 0.4], 0.12, 0.0002) * rng.uniform(0.15, 0.3); y[i:i + b.size] += b
    return y
def thump(n, f0=95, f1=42, tau=0.03, d=0.1):
    t = tt(n); f = f1 + (f0 - f1) * np.exp(-t / tau)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.002, d)
def snd_whoosh_plane():
    """The plane bursts out of the screen: a soft air burst, then a fly-by whoosh that sweeps up and falls away."""
    n = int(1.6 * SR); t = tt(n)
    burst = thump(n, 120, 55, 0.05, 0.13) * 0.8 + flt(noise(n), 'lowpass', 900) * env(n, 0.001, 0.05) * 0.7
    fc = 450 * (4800 / 450) ** sstep(t / 0.35) * np.where(t > 0.35, np.exp(-(t - 0.35) / 0.55), 1.0) ** 0.6
    sw = sweep_noise(n, fc, 0.6) * (np.minimum(1.0, t / 0.015) * np.exp(-t / 0.45))
    return burst + 0.9 * sw
def snd_whoosh_pass():
    """An app tile slides past him inside the website: a short airy whoosh that swells into the pass and falls away.
    Returns (signal, pre): the loudest point sits `pre` seconds after the start, on the cue."""
    n = int(0.85 * SR); t = tt(n); pk = 0.24
    fc = 650 * (3600 / 650) ** sstep(np.minimum(1.0, t / pk)) * np.where(t > pk, np.exp(-(t - pk) / 0.3), 1.0) ** 0.7
    sw = sweep_noise(n, fc, 0.7) * (sstep(np.minimum(1.0, t / pk)) ** 1.6 * np.exp(-np.maximum(0.0, t - pk) / 0.17))
    return sw, pk
def snd_prop(T0, T1):
    """Toy floatplane: motor + blade chop. Control curves are in film seconds: muffled inside the laptop, bursts out at 48.6,
    flies past the listener's head around 49.0 (doppler, pan sweep), then circles the room with slow swells and pitch drift."""
    n = int((T1 - T0 + 0.1) * SR); T = T0 + tt(n)
    I = lambda xs, ys: np.interp(T, xs, ys)
    fb = I([T0, 48.0, 48.6, 49.2, 52, 70], [30, 42, 52, 56, 52, 50])                        # blade rate (Hz): spools up
    cir = np.clip((T - 49.9) / 0.8, 0, 1); phi = 2 * np.pi * (T - 49.0) / 3.7                    # circling phase (period 3.7 s)
    pf = I([T0, 48.7, 48.95, 49.25, 49.7, 50.4, 70], [1.0, 1.0, 1.10, 0.90, 0.95, 1.0, 1.0]) * (1 - 0.032 * np.sin(phi) * cir)
    pf *= 1 + 0.004 * flt(noise(n), 'lowpass', 9) * 8
    phb = np.cumsum(fb * pf) / SR; phm = np.cumsum(4.13 * fb * pf) / SR; phw = np.cumsum(14.7 * fb * pf) / SR
    chop = (0.5 + 0.5 * np.cos(2 * np.pi * phb)) ** 2.4; chop -= chop.mean()
    air = flt(noise(n), 'bandpass', [450, 3200]) * (0.35 + 1.1 * (0.5 + 0.5 * np.cos(2 * np.pi * phb - 0.6)) ** 2.0)
    mot = sum(np.sin(2 * np.pi * k * phm + 0.3 * k) / k ** 1.05 for k in range(1, 9))
    whine = 0.22 * np.sin(2 * np.pi * phw) + 0.08 * np.sin(4 * np.pi * phw)
    brush = flt(noise(n), 'bandpass', [2500, 5500]) * 0.05
    y = 0.99 * flt(chop, 'lowpass', 1800) + 0.55 * air + 0.22 * mot + whine + brush
    b = I([T0, 48.3, 48.7, 49.0, 60.5], [0.0, 0.12, 0.9, 1.0, 0.82])
    y = flt(y, 'lowpass', 520) * (1 - b) + y * b                                                   # muffled in the laptop
    # level contour (dB re the fly-by peak): hidden/quiet -> burst out -> past the head -> circling with distance swells
    Ls = music_db(51.0, 59.0) - 15.0; Lf = music_db(48.8, 49.4) - 6.0                  # circling sits 15 dB under the peak bars, the fly-by 6 dB under the riser
    base = I([T0, 47.4, 48.4, 48.7, 49.0, 49.35, 50.3, 70], [Lf - 14, Lf - 9, Lf - 5, Lf - 2, Lf, Lf - 4, Ls, Ls])
    lev = base + 3.0 * np.sin(phi + 0.8) * cir + 1.2 * np.sin(2 * np.pi * (T - 50) / 5.1) * cir
    pan = np.interp(T, [T0, 48.6, 48.95, 49.2, 49.9, 70], [0, 0, 0.1, -0.95, -0.3, -0.3]) * (1 - cir) + 0.8 * np.sin(phi + 1.2) * cir
    gl, gr = pan_gains(np.clip(pan, -1, 1))
    y = y / np.sqrt((y ** 2).mean()) * np.sqrt(2.0) * db(lev) * sstep((T - T0) / 0.5) * (1 - sstep((T - (T1 - 0.05)) / 0.04))   # lev is absolute dBFS (per-channel RMS)
    return np.stack([y * gl, y * gr])
def crackle(dur, dens0, tau, f_lo=2000, f_hi=6000, soft=1.0):
    n = int(dur * SR); y = np.zeros((2, n)); t = 0.0
    while t < dur:
        t += rng.exponential(1.0 / max(dens0 * np.exp(-t / tau), 2.0))
        i = int(t * SR); m = int(rng.uniform(0.0012, 0.004) * SR)
        if i + m >= n: break
        f = rng.uniform(f_lo, f_hi); g = flt(noise(m), 'bandpass', [f * 0.7, f * 1.4]) * np.hanning(m) * rng.uniform(0.15, 1.0) * np.exp(-t / (tau * 2.0)) * soft
        gl, gr = pan_gains(rng.uniform(-0.85, 0.85)); y[0, i:i + m] += g * gl; y[1, i:i + m] += g * gr
    return y
def firework_stage(stage):
    """One staged burst. All soft: round thumps, lowpassed air, crackle that thins out; never a hard bang."""
    n = int(2.6 * SR); y = np.zeros((2, n)); t = tt(n)
    def add(sig, pan=0.0, at=0.0, g=1.0):
        gl, gr = pan_gains(pan); i = int(at * SR); s = sig[:n - i]; y[0, i:i + s.size] += s * gl * g; y[1, i:i + s.size] += s * gr * g
    if stage == 0:   # flash + peony
        add(flt(noise(n), 'bandpass', [2500, 6500]) * env(n, 0.0008, 0.012) * 0.4)
        add(thump(n, 100, 40, 0.035, 0.11) * 0.9); add(flt(noise(n), 'lowpass', 700) * env(n, 0.001, 0.06) * 0.6)
        add(sweep_noise(n, 700 * 5.5 ** sstep(t / 0.28), 0.6) * np.minimum(1, t / 0.01) * np.exp(-t / 0.22) * 0.55)
        y += crackle(2.6, 90, 0.5) * 0.9
    elif stage == 1:  # twin willows: two soft bursts left and right, long falling sizzle
        for pan, at, g in ((-0.6, 0.0, 0.8), (0.6, 0.055, 0.7)):
            add(thump(n, 85, 38, 0.04, 0.1) * g, pan, at); add(flt(noise(n), 'lowpass', 600) * env(n, 0.001, 0.05) * 0.5, pan, at)
            add(sweep_noise(n, 5200 * np.exp(-t / 0.55) + 1200, 0.5) * np.minimum(1, t / 0.02) * np.exp(-t / 0.7) * 0.4, pan, at, g)
        y += crackle(2.6, 55, 0.8, 1800, 4800, 0.8)
    elif stage == 2:  # ring: round thump, expanding halo, a soft bell ping in the key, a ring of tiny ticks
        add(thump(n, 90, 40, 0.04, 0.09) * 0.8); add(sweep_noise(n, 1200 * 4.6 ** sstep(t / 0.3), 0.45) * np.minimum(1, t / 0.01) * np.exp(-t / 0.18) * 0.6)
        add(bell(mtof(scale_midi(7, 72), TUNE), 2.6, 0.9, 0.8)[:n] * 0.45)
        for k in range(8):
            add(modal([rng.uniform(3000, 5500)], [0.02], [1], 0.1, 0.0002) * 0.16, np.sin(2 * np.pi * k / 8) * 0.8, 0.05 + 0.012 * k)
        y += crackle(2.6, 40, 0.6, 2500, 6000, 0.6)
    else:             # small peonies: three little pops, pitched thumps
        for at, f0, pan in ((0.0, 130, -0.4), (0.12, 150, 0.45), (0.22, 175, 0.0)):
            add(thump(n, f0, 60, 0.02, 0.06) * 0.6, pan, at); add(flt(noise(n), 'bandpass', [1500, 5000]) * env(n, 0.0006, 0.01) * 0.3, pan, at)
        y += crackle(2.6, 60, 0.5, 2500, 6500, 0.7)
    return y
def glitter(T0, T1, peak_rate=16.0, t_peak=62.1, tau=1.35):
    """Tiny high bells / sparkles scattered by an inhomogeneous Poisson process (rate peaks at t_peak, then thins out)."""
    n = int((T1 - T0 + 1.2) * SR); y = np.zeros((2, n)); t = T0
    while t < T1:
        rate = peak_rate * np.exp(-max(t - t_peak, 0) / tau) * sstep((t - T0) / 0.5) + 1.8
        t += rng.exponential(1.0 / rate)
        if t >= T1: break
        fade = 1.0 - sstep((t - (T1 - 0.7)) / 0.7)
        deg = int(rng.choice([0, 1, 2, 4, 5])); mid = scale_midi(deg, 96) + (12 if rng.random() < 0.18 and deg < 3 else 0)
        f = mtof(mid, TUNE); d = rng.uniform(0.12, 0.45)
        b = modal([f, f * 2.76, f * 5.4], [d, d * 0.4, d * 0.2], [1, 0.28, 0.08], 1.2, 0.0006) * rng.uniform(0.25, 1.0) * fade * np.exp(-max(t - t_peak, 0) / (tau * 2.2)) ** 0.6
        gl, gr = pan_gains(rng.uniform(-0.85, 0.85)); i = int((t - T0) * SR)
        if i + b.size < n: y[0, i:i + b.size] += b * gl; y[1, i:i + b.size] += b * gr
    return y
def snd_vortex(dur):
    """The screen becomes a vortex: noise spiral rising in pitch and speed, swirling in the stereo field, with a rising tone."""
    n = int((dur + 0.05) * SR); t = tt(n); u = np.clip(t / dur, 0, 1)
    x = sweep_noise(n, 220 * (5200 / 220) ** (u ** 1.5), 0.45) * (0.22 + 0.78 * u ** 1.7)
    ph = np.cumsum(2 * np.pi * 150 * 8 ** (u ** 1.3) / SR)
    tone = (np.sin(ph) + 0.4 * np.sin(2 * ph + 0.5) + 0.25 * np.sin(0.5 * ph)) * (u ** 2.2) * 0.25
    low = flt(noise(n), 'lowpass', 140) * (0.3 + u) * 0.27
    sw = np.cumsum(0.8 + 6.5 * u ** 1.6) / SR; pan = np.sin(2 * np.pi * sw) * (0.25 + 0.65 * u)
    gl, gr = pan_gains(pan); y = (x + tone + low) * np.minimum(1, t / 0.12) * (1 - sstep((t - (dur - 0.03)) / 0.03))
    return np.stack([y * gl, y * gr])
def snd_zip():
    """Cartoon zip: Siya is stretched and sucked into the screen: an exponential up-glide with a rubbery wobble, tiny pip at the end."""
    n = int(0.3 * SR); t = tt(n); d = 0.125; u = np.clip(t / d, 0, 1)
    f = 480 * (4300 / 480) ** (u ** 1.3) * (1 + 0.035 * np.sin(2 * np.pi * 34 * t) * (1 - u))
    ph = np.cumsum(2 * np.pi * f / SR); y = (np.sin(ph) + 0.35 * np.sin(2 * ph) + 0.12 * np.sin(3 * ph)) * np.minimum(1, t / 0.004)
    y *= np.where(t < d, 1.0, np.exp(-(t - d) / 0.025))
    return y + 0.12 * flt(noise(n), 'bandpass', [2000, 6500]) * np.where(t < d, u, np.exp(-(t - d) / 0.02))
def snd_whoosh_in():
    """Into the light tunnel on the downbeat: a soft low whump, a rushing sweep that falls away, glittering light behind it."""
    n = int(3.2 * SR); t = tt(n)
    y = thump(n, 125, 48, 0.07, 0.4) + flt(noise(n), 'lowpass', 500) * env(n, 0.002, 0.09) * 0.5
    y += sweep_noise(n, 6500 * np.exp(-t / 0.8) + 650, 0.65) * np.minimum(1, t / 0.02) * np.exp(-t / 0.95) * 0.9
    for _ in range(45):
        ts = rng.uniform(0.02, 2.6); f = mtof(scale_midi(int(rng.integers(0, 7)), 96), TUNE)
        b = modal([f, f * 2.76], [rng.uniform(0.05, 0.18)] * 2, [1, 0.25], 0.4) * rng.uniform(0.1, 0.4) * np.exp(-ts / 1.1); i = int(ts * SR)
        if i + b.size < n: y[i:i + b.size] += b
    return y
def snd_land():
    """Soft platform: round thump, a small rubbery boing (pitch wobble that settles), a pillowy rustle."""
    n = int(0.9 * SR); t = tt(n)
    th = np.sin(2 * np.pi * np.cumsum(62 + 95 * np.exp(-t / 0.028)) / SR) * env(n, 0.002, 0.11) + flt(noise(n), 'lowpass', 240) * env(n, 0.002, 0.025) * 0.7
    ph = np.cumsum(2 * np.pi * 250 * (1 + 0.16 * np.exp(-t / 0.18) * np.sin(2 * np.pi * 8.5 * t)) / SR)
    bo = (np.sin(ph) + 0.35 * np.sin(2 * ph)) * env(n, 0.004, 0.22) * 0.42
    return th + bo + flt(noise(n), 'bandpass', [500, 2400]) * env(n, 0.004, 0.05) * 0.28
def snd_twinkle(t0):
    tri = local_triad(t0 - 0.05, t0 + 0.6); r = midi_from(tri[0], 96); ms = [r, midi_from(tri[1], r), midi_from(tri[2], r), r + 12]; print('  twinkle chord', [NAMES[p] for p in tri])
    n = int(1.8 * SR); y = np.zeros(n)
    for k, m in enumerate(ms[:4]):
        b = bell(mtof(m, TUNE), 1.5, 0.6 - 0.05 * k, 1.1); i = int(k * 0.045 * SR); addto(y, b, i, 1.0 - 0.08 * k)
    for _ in range(5):
        i = int(rng.uniform(0.1, 0.9) * SR); b = modal([mtof(scale_midi(int(rng.integers(0, 7)), 108), TUNE)], [0.05], [1], 0.2) * 0.15; addto(y, b, i)
    return y

# ------------------------------------------------------------------ ambience (night intro): room tone, faint wind, snow hush
def build_ambience():
    n = N; t = tt(n); out = np.zeros((2, n))
    def pair(f): return np.stack([f(), f()])
    def rms(x): return np.sqrt((x ** 2).mean())
    room = pair(lambda: flt(noise(n), 'lowpass', 420))
    wind = pair(lambda: flt(noise(n), 'bandpass', [180, 900]) * np.clip(0.4 + 0.6 * np.abs(flt(noise(n), 'lowpass', 0.25)) * 14, 0, 2.2))
    hush = pair(lambda: flt(noise(n), 'bandpass', [3500, 9500]) * np.clip(0.7 + 0.3 * flt(noise(n), 'lowpass', 0.5) * 10, 0.2, 1.6))
    for _ in range(int(DUR / 2.5)):                                     # snow settling: rare faint soft ticks
        tk = rng.uniform(0.5, 18.5); i = int(tk * SR); b = modal([rng.uniform(2800, 5200)], [0.006], [1], 0.05, 0.0004) * rng.uniform(0.1, 0.5)
        gl, gr = pan_gains(rng.uniform(-0.9, 0.9)); hush[0, i:i + b.size] += b * gl * 0.25; hush[1, i:i + b.size] += b * gr * 0.25
    ref = slice(0, int(18 * SR))
    night = sum(x / rms(x[:, ref]) * db(l) for x, l in ((room, -36.0), (wind, -39.0), (hush, -43.0)))
    fade = 1 - sstep((t - 17.3) / 2.2)                                    # fades out as the drums come in (18.07)
    out += night * fade
    air = pair(lambda: flt(noise(n), 'bandpass', [90, 2200], 1)); air = air / rms(air) * db(-60.0)   # no digital silence (FAILURE_MODES 77)
    out += air * (0.35 + 0.65 * (1 - fade)) * (1 - sstep((t - (DUR - 0.25)) / 0.25))
    return out

# ------------------------------------------------------------------ build the cue sheet's sounds
print('\nplacing cues ...')
tap_n = 0
for c in C('click'):
    t = c['t']
    if c.get('kind') == 'power': place('click:power', t, snd_click_power(), target=-36.0, win=0.03, pan=0.0, room=0.30)
    else: place('click:tap', t, snd_click_tap(), off=17, win=0.03, pan=0.12 if tap_n % 2 == 0 else -0.12, room=0.22, floor=-48); tap_n += 1
for c in C('chime'):
    y, notes = snd_chime(c['t']); print('  chime notes:', [NAMES[int(m) % 12] + str(int(m) // 12 - 1) for m in notes])
    place('chime', c['t'], y, target=-25.0, win=0.15, pan=0.0, room=0.12, plate=0.5)
for c in C('whoosh'):
    k = c.get('kind')
    if k == 'on': y, pre = snd_whoosh_on(); place('whoosh:on', c['t'], y, off=16, ref=(0.0, 1.0), win=0.2, room=0.12, plate=0.25, pre=pre, floor=-44)
    elif k == 'plane': place('whoosh:plane', c['t'], snd_whoosh_plane(), off=12, ref=(0.0, 1.0), win=0.15, pan=0.0, room=0.15, plate=0.1)
    elif k == 'in': place('whoosh:in', c['t'], snd_whoosh_in(), off=11, ref=(0.0, 1.2), win=0.15, pan=0.0, room=0.12, plate=0.25)
    elif k == 'pass': y, pre = snd_whoosh_pass(); place('whoosh:pass', c['t'], y, off=18, ref=(-0.3, 0.5), win=0.1, pan=c.get('pan', 0.0), room=0.1, plate=0.2, pre=pre, floor=-50)
    else: print('  [skip] unknown whoosh kind', c)
for n_, c in enumerate(C('swipe')):
    place('swipe', c['t'], snd_swipe(1 if n_ % 2 == 0 else -1), off=19, ref=(0.0, 0.4), win=0.1, pan=(0.18 if n_ % 2 == 0 else -0.18), room=0.2, floor=-50)
for c in C('pop'):
    i = c['i']; place('pop', c['t'], snd_pop(i), off=10, ref=(0.0, 0.5), win=0.05, pan=[-0.45, 0.4, -0.15, 0.5, -0.55, 0.15, 0.0][i % 7], room=0.18, plate=0.12, tag=f'#{i}')
for c in C('glass'):
    i = c['i']; tri = local_triad(c['t'], c['t'] + 0.9); r = midi_from(tri[0], 84); fr = [mtof(r, TUNE), mtof(midi_from(tri[2], r), TUNE)]; print('  glass', i, [NAMES[p] for p in tri])
    place('glass', c['t'], snd_glass(fr), off=14 + (4 if c.get('soft') else 0), ref=(0.0, 1.0), win=0.2, pan=[-0.55, -0.15, 0.2, 0.55][i % 4], room=0.1, plate=0.5, tag=f'#{i}')
for c in C('prop'):
    place('prop', c['t'], snd_prop(c['t'], c['until']), raw=True, room=0.18, plate=0.05)
for c in C('firework'):
    T = c['t']
    place('firework:0', T, firework_stage(0), off=11, ref=(0.0, 0.6), win=0.15, room=0.2, plate=0.15)
    place('firework:1', T + 0.5, firework_stage(1), off=13, ref=(0.0, 0.6), win=0.15, room=0.2, plate=0.15)
    place('firework:2', T + 1.0, firework_stage(2), off=13, ref=(0.0, 0.6), win=0.15, room=0.2, plate=0.2)
    place('firework:3', T + 1.5, firework_stage(3), off=14, ref=(0.0, 0.5), win=0.15, room=0.2, plate=0.15)
    place('glitter', T + 1.55, glitter(T + 1.55, T + 4.42, 17.0, T + 2.02, 1.3), target=-27.0, win=0.25, room=0.1, plate=0.7)
for c in C('vortex'):
    d = c.get('until', c['t'] + 1.88) - c['t']; place('vortex', c['t'], snd_vortex(d), off=9, ref=(0.2, 1.8), win=0.3, room=0.1, plate=0.25, floor=-34)
for c in C('zip'): place('zip', c['t'], snd_zip(), off=15, ref=(-0.3, 0.2), win=0.04, pan=0.0, room=0.1, plate=0.3, floor=-40)
for c in C('land'): place('land', c['t'], snd_land(), off=10, ref=(0.0, 0.6), win=0.1, pan=0.0, room=0.2, plate=0.05)
for c in C('twinkle'): place('twinkle', c['t'], snd_twinkle(c['t']), off=2, ref=(-0.05, 0.3), win=0.1, room=0.1, plate=0.5, floor=-36)

if A.shot_accents:
    for sh in D.get('shots', []):
        if sh['name'] in ('apps', 'platforms', 'ring'):
            t = sh['start']; n = int(1.6 * SR); tq = tt(n); y = sweep_noise(n, 1500 * 5 ** sstep(tq / 0.5), 0.55) * np.sin(np.pi * np.clip(tq / 0.9, 0, 1)) ** 2 * 0.5
            for k, m in enumerate(chord_arp(t - 0.05, t + 0.4, 3, 84)): addto(y, bell(mtof(m, TUNE), 1.2, 0.5, 1.0), int((0.04 + 0.07 * k) * SR), 0.8 - 0.15 * k)
            place('accent:' + sh['name'], t, y, off=16, ref=(0.0, 0.6), win=0.15, room=0.12, plate=0.4)

# ------------------------------------------------------------------ reverb, assemble
print('reverb ...')
def conv(x, ir): return fftconvolve(x, ir)[:N]
wet = np.stack([conv(send_room, IR_ROOM[0]) + conv(send_plate, IR_PLATE[0]), conv(send_room, IR_ROOM[1]) + conv(send_plate, IR_PLATE[1])])
fx = dry + wet
amb = build_ambience()
mix = music + fx + amb

# ------------------------------------------------------------------ loudness (BS.1770-4 K-weighting), limiter
def k_weight(x):
    sh = (np.array([1.53512485958697, -2.69169618940638, 1.19839281085285]), np.array([1.0, -1.69065929318241, 0.73248077421585]))
    hp = (np.array([1.0, -2.0, 1.0]), np.array([1.0, -1.99004745483398, 0.99007225036621]))
    return lfilter(hp[0], hp[1], lfilter(sh[0], sh[1], x, axis=-1), axis=-1)
def lufs(x):
    z = k_weight(x); w = int(0.4 * SR); h = int(0.1 * SR)
    ms = np.array([(z[:, i:i + w] ** 2).mean(1).sum() for i in range(0, z.shape[1] - w + 1, h)])
    l = -0.691 + 10 * np.log10(ms + 1e-12); ms1 = ms[l > -70]
    if len(ms1) == 0: return -70.0
    rel = -0.691 + 10 * np.log10(ms1.mean()) - 10
    return -0.691 + 10 * np.log10(ms[l > rel].mean() + 1e-12)
def true_peak(x): return 20 * np.log10(np.abs(resample_poly(x, 4, 1, axis=1)).max() + 1e-12)
def limit(x, ceil_db, look=0.006, rel=0.12):
    """Look-ahead peak limiter: block minimum of the required gain, min-filter for the look-ahead, exponential release, then a
    box smooth as wide as the look-ahead (which can never raise the gain above what a sample needs)."""
    ceil = db(ceil_db); req = np.minimum(1.0, ceil / (np.abs(x).max(0) + 1e-12)); B = 24
    nb = int(np.ceil(N / B)); rb = np.concatenate([req, np.ones(nb * B - N)]).reshape(nb, B).min(1)
    la = int(np.ceil(look * SR / B)) + 1; g = minimum_filter1d(rb, 2 * la + 1, mode='nearest')
    a = np.exp(-B / (rel * SR)); out = np.empty(nb); cur = 1.0
    for i in range(nb):
        cur = g[i] if g[i] < cur else cur + (1.0 - cur) * (1 - a)
        out[i] = min(cur, g[i])
    return uniform_filter1d(np.repeat(out, B)[:N], int(look * SR) + 1, mode='nearest')
assert np.isfinite(mix).all(), 'NaN/inf in the mix'
print('\nmaster ...')
lu_raw = lufs(mix); G = db(A.lufs - lu_raw); print(f'  mix loudness before master gain: {lu_raw:.2f} LUFS -> gain {20 * np.log10(G):+.2f} dB')
print(f'  score alone: {lufs(music):.2f} LUFS, sample peak {np.abs(music).max():.3f}')
ceil_db = A.ceiling - 0.35
for it in range(6):
    gl = limit(mix * G, ceil_db); out = mix * G * gl; lu = lufs(out); tp = true_peak(out)
    if tp > A.ceiling + 0.02: ceil_db -= (tp - A.ceiling) + 0.05; continue
    if abs(lu - A.lufs) > 0.2: G *= db(A.lufs - lu); continue
    break
print(f'  limiter: max gain reduction {20 * np.log10(gl.min() + 1e-12):.2f} dB, loudness {lu:.2f} LUFS, true peak {tp:.2f} dBTP')
mstem, fstem, astem = music * G * gl, fx * G * gl, amb * G * gl
def w16(path, x):
    d = (rng.random(x.shape) - rng.random(x.shape)) / 32768.0
    wavfile.write(path, SR, np.clip(np.round((x + d) * 32767.0), -32768, 32767).astype(np.int16).T)
w16(A.out, out); print('wrote', A.out)
if A.stems:
    os.makedirs(A.stems, exist_ok=True)
    for nm, x in (('music', mstem), ('fx', fstem), ('ambience', astem)): wavfile.write(os.path.join(A.stems, f'siya_{nm}.wav'), SR, x.T.astype(np.float32))
    print('stems ->', A.stems, '(float32, same master gain and limiter: they sum to the master)')
if A.fx_only:
    fo = fstem + astem; gn = db(-3.0) / np.abs(fo).max(); w16(A.fx_only, fo * gn)
    print(f'wrote {A.fx_only} (fx + ambience only, +{20 * np.log10(gn):.1f} dB to a -3 dBFS peak so the quiet effects can be heard)')

# ------------------------------------------------------------------ reports and checks
def rdb(x): return 10 * np.log10((x ** 2).mean() + 1e-14)
def seg(x, a, b): return x[:, int(max(a, 0) * SR):int(min(b, DUR) * SR)]
print('\n=== cue levels (pre-master dBFS: per-channel mean RMS of the loudest window; music = the score around the cue) ===')
print(f'{"cue":14s} {"t":>8s} {"music":>7s} {"fx":>7s} {"fx-music":>9s} {"peak":>7s}')
for k, t, mref, tg, pk in LOG: print(f'{k:14s} {t:8.3f} {mref:7.1f} {tg:7.1f} {tg - mref:9.1f} {pk:7.1f}')
print('\n=== per-bar RMS in the master: music vs fx (fx = effects + reverb; amb = ambience), dBFS ===')
rows = []
for b in range(43):
    a, bb = B0 + b * BAR, B0 + (b + 1) * BAR; rows.append((b, a, rdb(seg(mstem, a, bb)), rdb(seg(fstem, a, bb)), rdb(seg(astem, a, bb))))
hdr = f'{"bar":>3s} {"t":>6s} {"music":>7s} {"fx":>7s} {"fx-mus":>7s} {"amb":>7s}'
print(hdr + '   ' + hdr); half = (len(rows) + 1) // 2
for i in range(half):
    l = rows[i]; r = rows[i + half] if i + half < len(rows) else None
    s = f'{l[0]:3d} {l[1]:6.2f} {l[2]:7.1f} {l[3]:7.1f} {l[3] - l[2]:7.1f} {l[4]:7.1f}   '
    if r: s += f'{r[0]:3d} {r[1]:6.2f} {r[2]:7.1f} {r[3]:7.1f} {r[3] - r[2]:7.1f} {r[4]:7.1f}'
    print(s)
print('\n=== per-section levels in the master (dBFS RMS; "closest" = loudest 400 ms of fx, and how far under the music at that moment) ===')
print(f'{"section":20s} {"time":>13s} {"music":>7s} {"mus LUFS":>8s} {"fx RMS":>7s} {"amb":>7s} {"fx loud400":>10s} {"under music":>11s}')
for nm, b0, b1 in SECTIONS:
    a, bb = B0 + b0 * BAR, min(B0 + b1 * BAR, DUR)
    ms_, fs_, as_ = seg(mstem, a, bb), seg(fstem, a, bb), seg(astem, a, bb)
    w = int(0.4 * SR); h = int(0.1 * SR); best = -99; bdelta = 99
    for i in range(0, max(fs_.shape[1] - w, 1), h):
        f_ = rdb(fs_[:, i:i + w])
        if f_ > best: best = f_; bdelta = rdb(ms_[:, i:i + w]) - f_
    lm = lufs(ms_) if ms_.shape[1] > 1.2 * SR else float('nan')
    fxs = f'{best:10.1f} {bdelta:11.1f}' if best > -90 else f'{"(none)":>10s} {"-":>11s}'
    print(f'{nm:20s} {a:6.2f}-{bb:5.2f} {rdb(ms_):7.1f} {lm:8.1f} {max(rdb(fs_), -99):7.1f} {rdb(as_):7.1f} {fxs}')
print(f'\nmusic alone in the master: {lufs(mstem):.2f} LUFS;  fx alone: {lufs(fstem):.2f} LUFS;  MASTER: {lu:.2f} LUFS integrated, true peak {tp:.2f} dBTP, sample peak {np.abs(out).max():.4f}')

print('\n=== checks ===')
q = np.round(out.T * 32767).astype(np.int16)
print(f'clipping: samples at full scale = {int((np.abs(q) >= 32767).sum())}; true peak {tp:.2f} dBTP ({"ok" if tp <= A.ceiling + 0.05 else "OVER"})')
L = int(4 * SR); xc = fftconvolve(out[0, :L], music[0, :L][::-1]); lag = int(np.argmax(xc)) - (L - 1)
print(f'alignment: master vs score cross-correlation lag = {lag} samples ({"score starts at t = 0" if lag == 0 else "MISALIGNED"}); length {out.shape[1]} samples vs score {N}: {"identical" if out.shape[1] == N else "DIFFERENT"}')
w = int(0.25 * SR); bad = []; zero = 0
for i in range(0, N - w, w // 2):
    r = rdb(out[:, i:i + w])
    if r < -60: bad.append((i / SR, r))
    if not np.any(q[i:i + w]): zero += 1
print(f'silence scan (0.25 s windows below -60 dBFS): {len(bad)}' + ('' if not bad else '  at ' + ', '.join(f'{a:.2f}s({b:.0f})' for a, b in bad[:12])) + f';  all-zero windows: {zero}')
E = np.maximum((fstem ** 2).mean(0), 1e-14)
def ew(a, b): i0 = int(max(a, 0) * SR); i1 = max(int(b * SR), i0 + 1); return 10 * np.log10(E[i0:i1].mean() + 1e-14)
CONT = {'prop', 'vortex'}; fails = 0; ncue = 0
print(f'{"cue":14s} {"t":>8s} {"E[+-30ms]":>9s} {"E[-90..-30]":>11s} {"rise":>6s}  result')
for c in CUES:
    ty = c['type']
    if ty == 'music' or ty not in KNOWN: continue
    t = c['t']; e1 = ew(t - 0.03, t + 0.03); e0 = ew(t - 0.09, t - 0.03); rise = e1 - e0; ncue += 1
    if ty in CONT: ok = ew(t + 0.1, t + 0.6) > -75 and ew(t + 1.2, t + 1.8) > ew(t, t + 0.6)
    elif ty == 'whoosh': ok = e1 > -78
    else: ok = (e1 > -78) and (rise > 3.0 or e1 > -45)
    nm = ty + (':' + c['kind'] if 'kind' in c else '') + (f'#{c["i"]}' if 'i' in c else '')
    if not ok or not A.quiet: print(f'{nm:14s} {t:8.3f} {e1:9.1f} {e0:11.1f} {rise:6.1f}  {"ok" if ok else "FAIL"}')
    fails += (not ok)
print(f'cue energy: {ncue - fails} of {ncue} cues produced energy at their time')
print('done.')
