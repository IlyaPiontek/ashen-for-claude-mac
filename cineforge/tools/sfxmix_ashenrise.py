#!/usr/bin/env python3
"""ASHEN RISING sound mix v1 (film v25, 58.573 s, code-only CGI short).

The Artlist/Lyria score (sounds/ashenrise/score_cut.wav, 120 BPM, beat n at 0.0730 + 0.5 n s) stays exactly in time (only its level dips 2-4 dB
under the biggest effects). Every effect is SYNTHESIZED in this file (no SFX licence on the plan, FAILURE_MODES 248): the three Artlist
sound-design beds (bed_storm / bed_ship / bed_erupt) are tonal, almost musical (spectral flatness ~0.001), so they only appear as a low,
low-passed, re-enveloped tonal/sub texture under the sea, the rumble, the eruption and the reveal; they are never the wind, rain, waves or thunder.

  python3 tools/sfxmix_ashenrise.py <cues.json> <score.wav> <out.wav> [--stems dir] [--beds dir] [--report txt] [--png spectrogram.png]
                                    [--lufs -14] [--ceiling -1] [--seed 25]
  rebuild from a new cue sheet:
     node tools/render.mjs scenes/ashenrise --cues        (prints the cues.json path)
     python3 tools/sfxmix_ashenrise.py scenes/ashenrise/out/cues.json sounds/ashenrise/score_cut.wav sounds/ashenrise/ashenrise_mix_v1.wav \
        --stems sounds/ashenrise/stems_v1 --report sounds/ashenrise/ashenrise_mix_v1_report.txt

Cue sheet: { duration, shots:[{name,start,dur}], cues:[{t,type,...}] }.  Types handled: storm lightning thunder swell spray creak bird wash lanterns
slam descend boom rumble boil mast erupt cascade surge heel flap reveal final (drive / music are the score's, not sounds). Anything else is
reported and skipped. A retimed film is a new cue sheet: nothing here depends on absolute times except the storm level curve, which is
derived from the cues (descend end = the silence, boom = the deep hit, erupt = full again).

Design: FAILURE_MODES 77 (a floor at all times, silence scan), 123 (physical layers: sub + body + air, a room on the big ones),
149 (loudness measured BS.1770 K-weighted, then a look-ahead limiter), 248/249 (beds are Lyria outputs: filtered and re-enveloped only).
Sync: every effect is built so that its first sample (the transient) is at index 0 of the layer; the layer is placed at round(t * SR). The
report measures the onset of each cue's own layers (dry, as placed) by a threshold rule (2 ms envelope crossing -30 dB re the cue's first-0.6 s
maximum) and lists the offset against the cue time. Swells / rises / the descend cut are measured by their designed peak / cut time.
"""
import argparse, json, os, sys, zlib
import numpy as np
from scipy.io import wavfile
from scipy.ndimage import minimum_filter1d, uniform_filter1d
from scipy.signal import butter, sosfilt, fftconvolve, resample_poly, lfilter
from scipy.fft import rfft, irfft, next_fast_len

SR = 48000
ap = argparse.ArgumentParser()
ap.add_argument('cues'); ap.add_argument('score'); ap.add_argument('out')
ap.add_argument('--stems'); ap.add_argument('--beds'); ap.add_argument('--report'); ap.add_argument('--png')
ap.add_argument('--lufs', type=float, default=-14.0); ap.add_argument('--ceiling', type=float, default=-1.0); ap.add_argument('--seed', type=int, default=25)
A = ap.parse_args()
HERE = os.path.dirname(os.path.abspath(__file__))
BEDS_DIR = A.beds or os.path.join(HERE, '..', 'sounds', 'ashenrise', 'sfx')
BEAT0, BEAT = 0.0730, 0.5
REPORT = []
def P(*a):
    s = ' '.join(str(x) for x in a); print(s); REPORT.append(s)

# ------------------------------------------------------------------ DSP kit
def db(g): return 10 ** (np.asarray(g, float) / 20.0)
def tvec(n): return np.arange(n) / SR
def sstep(x): x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)
def rg(*key): return np.random.default_rng([A.seed] + [zlib.crc32(str(k).encode()) for k in key])
def flt(y, kind, f, order=2):
    f = np.clip(np.atleast_1d(np.asarray(f, float)), 8.0, 0.45 * SR)
    f = f if kind in ('bandpass', 'bandstop') else f[0]
    return sosfilt(butter(order, f, btype=kind, fs=SR, output='sos'), y, axis=-1)
def colored(g, n, alpha, ch=2):
    """Noise with amplitude spectrum ~ f^-alpha (0 white, 0.5 pink, 1 brown), unit RMS, decorrelated channels."""
    m = next_fast_len(n); X = rfft(g.standard_normal((ch, m)), axis=-1); f = np.fft.rfftfreq(m, 1 / SR)
    w = np.maximum(f, 20.0) ** (-alpha); w[0] = 0.0
    y = irfft(X * w, m, axis=-1)[:, :n]; return y / (y.std() + 1e-12)
def smooth_rand(g, n, fc, fs_lo=200.0):
    """Smooth zero-mean unit-std random curve at n samples, bandwidth ~fc Hz (generated at a low rate and interpolated)."""
    m = int(n / SR * fs_lo) + 400; x = g.standard_normal(m); x = sosfilt(butter(2, fc, 'lowpass', fs=fs_lo, output='sos'), x)[200:]
    x = (x - x.mean()) / (x.std() + 1e-9); return np.interp(np.arange(n) / SR * fs_lo, np.arange(x.size), x)
def lin_ramp(n, a, r=0.0):
    e = np.ones(n); ia, ir = min(int(a * SR), n // 2), min(int(r * SR), n // 2)
    if ia: e[:ia] = np.arange(ia) / ia
    if ir: e[n - ir:] = np.arange(ir)[::-1] / ir
    return e
def cos_out(n, r):
    e = np.ones(n); ir = min(int(r * SR), n)
    if ir: e[n - ir:] = 0.5 * (1 + np.cos(np.pi * np.arange(ir) / ir))
    return e
def pan_gains(p):
    p = np.asarray(p, float); return np.cos((p + 1) * np.pi / 4) * np.sqrt(2), np.sin((p + 1) * np.pi / 4) * np.sqrt(2)   # 1.0 at centre
def panned(y, p):
    gl, gr = pan_gains(p); return y * np.stack([np.broadcast_to(gl, y.shape[1]), np.broadcast_to(gr, y.shape[1])]) * 0.7071
def tvband(x, fc_t, bw=1.5, nc=8, fmin=100.0, fmax=3000.0, chunk=1 << 18):
    """Time-varying band-pass: a bank of fixed constant-Q band-passes (width bw octaves, power-equalised), cross-faded by fc(t). Filter state is kept across chunks."""
    n = x.shape[-1]; cen = np.geomspace(fmin, fmax, nc); step = np.log(cen[1] / cen[0])
    sos = [butter(2, [c * 2 ** (-bw / 2), min(c * 2 ** (bw / 2), 0.45 * SR)], 'bandpass', fs=SR, output='sos') for c in cen]
    zi = [np.zeros((s.shape[0], x.shape[0], 2)) for s in sos]; pos = np.clip(np.log(np.clip(fc_t, fmin, fmax) / cen[0]) / step, 0, nc - 1 - 1e-9)
    idx = pos.astype(int); fr = pos - idx; y = np.zeros(x.shape); eq = np.sqrt(cen[0] / cen)
    for a in range(0, n, chunk):
        b = min(n, a + chunk); yk = []
        for k in range(nc):
            o, zi[k] = sosfilt(sos[k], x[:, a:b], axis=-1, zi=zi[k]); yk.append(o * eq[k])
        bank = np.stack(yk).astype(np.float32); ii = idx[a:b]; ff = fr[a:b]; ar = np.arange(b - a)
        y[:, a:b] = (bank[ii, :, ar] * (1 - ff)[:, None] + bank[ii + 1, :, ar] * ff[:, None]).T
    return y
def make_ir(rt, predelay, hf_ratio, hf_cut, seed, hp=None):
    g = np.random.default_rng(seed); n = int((predelay + rt * 1.15) * SR); t = tvec(n); out = []
    for ch in range(2):
        nz = g.standard_normal(n); lo = flt(nz, 'lowpass', 1500, 2); hi = flt(nz - lo, 'lowpass', hf_cut, 2)
        ir = lo * np.exp(-6.9078 * t / rt) + 0.7 * hi * np.exp(-6.9078 * t / (rt * hf_ratio)); ir *= np.minimum(1.0, t / 0.008) ** 2
        if hp: ir = flt(ir, 'highpass', hp, 2)
        ir = np.concatenate([np.zeros(int(predelay * SR)), ir])[:n]; out.append(ir / np.sqrt(np.sum(ir ** 2)))
    return out
IRS = dict(room=make_ir(0.45, 0.004, 0.45, 6500, 5), hall=make_ir(1.9, 0.02, 0.55, 8000, 9, hp=60), big=make_ir(3.6, 0.03, 0.5, 5000, 13, hp=30))
def reverb(y, kind, wet):
    """y + wet * (y convolved with a synthetic room); the dry onset is untouched (the IR has a pre-delay and a soft start)."""
    ir = IRS[kind]; n = y.shape[1] + ir[0].size - 1; yy = np.concatenate([y, np.zeros((2, ir[0].size - 1))], 1)
    return yy + wet * np.stack([fftconvolve(y[c], ir[c])[:n] for c in range(2)])

# ------------------------------------------------------------------ loudness kit (BS.1770-4 K-weighting)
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
def kpk(y, win=0.1):
    """Loudest `win` seconds of y, K-weighted mean square per channel, dB."""
    z = k_weight(y); ms = (z ** 2).mean(0); k = max(8, int(win * SR))
    return 10 * np.log10(uniform_filter1d(ms, k, mode='constant').max() + 1e-20)
def kms(y):
    z = k_weight(y); return 10 * np.log10((z ** 2).mean() + 1e-20)
def rdb(x): return 10 * np.log10((x ** 2).mean() + 1e-14)

# ------------------------------------------------------------------ load: cues, score, beds
D = json.load(open(A.cues)); CUES = D['cues']; SHOTS = D.get('shots', [])
DUR = float(D['duration']); N = int(round(DUR * SR))
def load_audio(path):
    sr, m = wavfile.read(path)
    m = m.astype(np.float64) / (32768.0 if m.dtype == np.int16 else (2147483648.0 if m.dtype == np.int32 else 1.0))
    m = np.stack([m, m], 1) if m.ndim == 1 else m
    if sr != SR: m = resample_poly(m, SR, sr, axis=0)
    return m.T.copy()
score = load_audio(A.score); SCORE_DUR = score.shape[1] / SR
music_raw = np.zeros((2, N)); m_ = min(N, score.shape[1]); music_raw[:, :m_] = score[:, :m_]
BED = {}
for k in ('storm', 'ship', 'erupt'):
    b = load_audio(os.path.join(BEDS_DIR, f'bed_{k}.wav')); BED[k] = b / (np.abs(b).max() + 1e-12)
def bed_lp(name, fc, n, start=0.0, xf=0.5):
    """A low-passed, loudness-flattened, looped window of an Artlist tonal bed: only a low tonal/sub texture (never the effect itself)."""
    b = flt(BED[name], 'lowpass', fc, 4); b = b[:, int(start * SR):]; m = b.shape[1]; xfn = int(xf * SR); step = m - xfn
    out = np.zeros((2, n + m)); up = np.sin(np.linspace(0, np.pi / 2, xfn)); dn = np.cos(np.linspace(0, np.pi / 2, xfn)); k = 0
    while k * step < n:
        s = b.copy(); s[:, :xfn] *= up; s[:, -xfn:] *= dn
        if k == 0: s[:, :xfn] = b[:, :xfn]
        out[:, k * step:k * step + m] += s; k += 1
    y = out[:, :n]; e = np.sqrt(uniform_filter1d((y ** 2).mean(0), int(0.4 * SR)) + 1e-12); y = y / (e ** 0.7 + 1e-9)       # flatten
    return y / (y.std() + 1e-12)
zk = k_weight(music_raw); mk = (zk ** 2).mean(0); mk_cs = np.concatenate([[0], np.cumsum(mk)])
def music_k(a, b):
    i0 = int(np.clip(a * SR, 0, N - 2)); i1 = max(int(np.clip(b * SR, 1, N)), i0 + 1)
    return 10 * np.log10((mk_cs[i1] - mk_cs[i0]) / (i1 - i0) + 1e-12)
REF = music_k(8.0, 30.0)
P(f'ASHEN RISING sound mix v1: film {DUR:.3f} s ({N} samples @ {SR} Hz), {len(CUES)} cues, {len(SHOTS)} shots;  score {A.score}: {SCORE_DUR:.3f} s, peak {np.abs(score).max():.3f}, {lufs(music_raw):.2f} LUFS alone')
P(f'score K level (per channel mean square) b4-b60 {REF:.1f} dB; every effect level below is relative to it (rel = effect loudest-window K level minus this)')
P('score K per 2 s (dB): ' + ' '.join(f'{int(a)}:{music_k(a, a + 2):.0f}' for a in range(0, int(DUR), 2)))

# ------------------------------------------------------------------ the mix state
STEMS = ['score', 'storm', 'water', 'ship', 'impacts', 'thunder']
SB = {s: np.zeros((2, N)) for s in STEMS if s != 'score'}
LAY = []        # placed layers: dict(ci, stem, i0, y, label, rel)
def clip_add(buf, i0, y):
    s0 = max(0, -i0); i1 = min(N, i0 + y.shape[1])
    if i1 > max(i0, 0): buf[:, max(i0, 0):i1] += y[:, s0:s0 + i1 - max(i0, 0)]
def locate(y, kind):
    """Time (s) inside y of its 100 ms K-weighted energy maximum ('peak') or its K-weighted energy centroid ('mid')."""
    e = (k_weight(y) ** 2).mean(0)
    return float(np.argmax(uniform_filter1d(e, int(0.1 * SR)))) / SR if kind == 'peak' else float((e * np.arange(e.size)).sum() / (e.sum() + 1e-20)) / SR
def lay(ci, stem, t, y, rel, win=0.1, k=1.0, label='', anchor=0.0, align=None, tag=None):
    """Scale y so that its loudest `win` seconds sit at REF + rel (+20 log k) dB (K-weighted), put its sample `anchor` s at time t."""
    if y.ndim == 1: y = np.stack([y, y])
    gain = REF + rel + 20 * np.log10(max(k, 1e-3)) - kpk(y, win); y = (y * db(gain)).astype(np.float64)
    if align: anchor = locate(y, align[0]) - align[1]          # broad passes: the measured peak / centre of the layer (not its first sample) is what lands on the cue (+ align[1] s)
    i0 = int(round((t - anchor) * SR)); clip_add(SB[stem], i0, y); LAY.append(dict(ci=ci, stem=stem, i0=i0, y=y, label=label, rel=rel + 20 * np.log10(max(k, 1e-3)), t=t, tag=tag))
    return y
def curve_db(points, n=None):
    """Piecewise-linear dB curve over absolute time, returned as a linear gain per sample (length n)."""
    n = n or N; tp, dp = zip(*points); return db(np.interp(tvec(n), tp, dp))

# ------------------------------------------------------------------ synthesis building blocks (physical layers: sub + body + air)
def sub_sine(dur, f0, f1, tf=0.25, ta=0.9, sat=1.8, att=0.004, harm=0.0):
    """Sub impact: a sine gliding f0 -> f1 (time constant tf), exponential decay ta, saturated (tanh) so its harmonics reach small speakers. Starts at sample 0."""
    n = int(dur * SR); t = tvec(n); f = f1 + (f0 - f1) * np.exp(-t / tf); ph = 2 * np.pi * np.cumsum(f) / SR
    s = np.sin(ph) + harm * np.sin(2 * ph + 0.7); e = np.exp(-t / ta) * np.minimum(1, t / att)
    y = np.tanh(sat * s * e) / np.tanh(sat); return np.stack([y, y])
def water_burst(g, L, tau, lo, hi, att=0.003, grain=0.6, grate=250.0, alpha=0.3):
    """Splash / roar: coloured noise band-limited lo..hi, exponential decay tau, 'bubbling' grain modulation (low-passed noise at grate Hz). Starts at sample 0."""
    n = int(L * SR); x = colored(g, n, alpha)
    if hi: x = flt(x, 'lowpass', hi, 2)
    if lo: x = flt(x, 'highpass', lo, 2)
    t = tvec(n); e = np.exp(-t / tau) * np.minimum(1, t / att); gn = flt(g.standard_normal((2, n)), 'lowpass', grate, 2); gn /= gn.std()
    return x * e * np.maximum(0.1, 1 + grain * gn)
def droplets(g, L, rate0, tau_r, amp_tau=1.0, hp=3000):
    """Droplets falling around the listener: Poisson impulses (rate decaying with tau_r), each a short filtered tick, random pan per drop."""
    n = int(L * SR); l = np.zeros(n); r = np.zeros(n); t = 0.0
    while True:
        rate = rate0 * np.exp(-t / tau_r) + 3.0; t += g.exponential(1.0 / rate)
        if t >= L - 0.01: break
        a = g.lognormal(0, 0.6) * np.exp(-t / amp_tau); p = g.uniform(-1, 1); i = int(t * SR); l[i] += a * np.sqrt((1 - p) / 2); r[i] += a * np.sqrt((1 + p) / 2)
    kt = tvec(int(0.012 * SR)); ker = flt(g.standard_normal(kt.size), 'highpass', hp, 2) * np.exp(-kt / 0.0018)
    return np.stack([fftconvolve(l, ker)[:n], fftconvolve(r, ker)[:n]])
def stick_slip(g, dur, f0, f1, rate0, rate1, partials=(1.0, 1.52, 2.41), dec=(0.05, 0.032, 0.02), jitter=0.4, first_at=0.0, amp=None, spread=0.5):
    """Friction groan: resonant impulses (modal partials, damped) at a varying stick-slip rate, the resonance gliding f0 -> f1 (timber / rope)."""
    n = int(dur * SR); y = np.zeros((2, n)); t = first_at
    while t < dur - 0.04:
        u = t / dur; f = f0 * (f1 / f0) ** u * g.uniform(0.92, 1.1); a = g.uniform(0.35, 1.0) * (amp(u) if amp else 1.0)
        L = int(0.25 * SR); tt_ = np.arange(L) / SR; ev = np.zeros(L)
        for j, p in enumerate(partials): ev += (0.7 ** j) * np.sin(2 * np.pi * f * p * tt_ + g.uniform(0, 6.28)) * np.exp(-tt_ / (dec[j % len(dec)] * g.uniform(0.7, 1.4)))
        ev += 0.5 * flt(g.standard_normal(L), 'bandpass', [f * 0.8, f * 3.0], 2) * np.exp(-tt_ / 0.004)             # the grip-release tick
        ev *= np.minimum(1, tt_ / 0.0004) * a; p = g.uniform(-spread, spread); gl, gr = pan_gains(p); i = int(t * SR); m = min(L, n - i)
        y[0, i:i + m] += ev[:m] * gl * 0.7071; y[1, i:i + m] += ev[:m] * gr * 0.7071
        rate = rate0 + (rate1 - rate0) * u; t += (1.0 / rate) * g.uniform(1 - jitter, 1 + jitter)
    return y
def gust_curve(g, n):
    z = 0.8 * smooth_rand(g, n, 0.18) + 0.55 * smooth_rand(g, n, 0.4); z /= z.std(); return 1 / (1 + np.exp(-1.6 * z))      # 0..1, gusts every 2.5-10 s
def combo(parts, win=0.1):
    """Sum components (y, dB, delay s): each is first set to a loudest-window K level of `dB` (so the balance is stated in dB, not in raw amplitude)."""
    L = max(int(round(d * SR)) + (y.shape[1]) for y, _, d in parts); out = np.zeros((2, L))
    for y, gdb, d in parts:
        if y.ndim == 1: y = np.stack([y, y])
        y = y * db(gdb - kpk(y, win)); i = int(round(d * SR)); out[:, i:i + y.shape[1]] += y
    return out

# ------------------------------------------------------------------ cue helpers
def C(typ): return [(i, c) for i, c in enumerate(CUES) if c['type'] == typ]
def first_t(typ, default):
    l = C(typ); return float(l[0][1]['t']) if l else default
SYNC = {}      # cue index -> (kind, expected time s)
END_DESC = max([float(c['until']) for i, c in C('descend')] or [first_t('boom', 32.0) - 0.5])
T_BOOM = first_t('boom', END_DESC + 0.5); T_ERUPT = first_t('erupt', T_BOOM + 8.0); T_FINAL = first_t('final', DUR - 2.5)

# ------------------------------------------------------------------ the storm bed (cue 'storm': whole film)
def wave_event(g, amp):
    """One wave: a swell of water rising for `rise` s, then the crash (broadband, bubbling) and a hissing tail. Returns (y (2,L), rise)."""
    rise = g.uniform(0.7, 1.2); nr = int(rise * SR); u = np.arange(nr) / nr; L = int((rise + 3.4) * SR); y = np.zeros((2, L))
    r = colored(g, nr, 0.7); y[:, :nr] = (flt(r, 'lowpass', 500, 2) * u ** 2 + 0.35 * flt(r, 'bandpass', [500, 2600], 2) * u ** 3) * 0.7
    cr = water_burst(g, 3.4, 0.24, 110, 7500, 0.005, 0.7, 250) + 0.3 * water_burst(g, 3.4, 1.0, 2500, 9500, 0.04, 0.9, 120)
    y[:, nr:nr + cr.shape[1]] += cr[:, :L - nr]; return panned(y, g.uniform(-0.6, 0.6)) * amp, rise
def build_storm():
    g = rg('storm'); n = N; t = tvec(n); gu = gust_curve(g, n)
    wind = tvband(colored(g, n, 0.5), 180 + 1000 * gu, bw=2.2, nc=8, fmin=110, fmax=1500) * (0.25 + 0.75 * gu ** 1.4)           # the gale: pink noise, band centre and level follow the gusts
    low = flt(colored(g, n, 1.0), 'lowpass', 220, 2) * (0.4 + 0.6 * gu)
    air = flt(colored(g, n, 0.0), 'highpass', 2400, 2) * (0.035 + 0.22 * gu ** 2)
    wh = np.zeros((2, n))                                                                                                        # whistling in the rigging: narrow resonances, gains swell and fade with the gusts
    for i, f in enumerate([368.0, 612.0, 931.0, 1337.0, 713.0]):
        r = smooth_rand(g, n, 0.16 + 0.07 * i); wgt = np.clip((r - 0.2) * 1.5, 0, 1) ** 2 * gu ** 2
        for f_, w_ in ((f, wgt), (f * 1.045, np.clip((-r - 0.2) * 1.5, 0, 1) ** 2 * gu ** 2)):           # two slightly detuned resonances that take turns: the whistle bends
            b = sosfilt(butter(2, [f_ * 0.991, f_ * 1.009], 'bandpass', fs=SR, output='sos'), g.standard_normal((2, n)), axis=-1); wh += b / (b.std() + 1e-12) * w_ / (1 + 0.25 * i)
    gn = flt(g.standard_normal((2, n)), 'lowpass', 90, 2); gn /= gn.std()
    rain = flt(colored(g, n, 0.0), 'bandpass', [3000, 9500], 2) * np.maximum(0.1, 0.55 + 0.45 * gn) * (0.45 + 0.55 * gu)          # dense high grains, quiet
    sea_low = flt(colored(g, n, 1.0), 'lowpass', 150, 2) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.11 * t + 1.0))                     # the sea's low rumble
    waves = np.zeros((2, n)); tc = g.uniform(1.0, 2.2)
    while tc < DUR + 1.0:
        ev, rise = wave_event(g, g.uniform(0.5, 1.0)); clip_add(waves, int(round((tc - rise) * SR)), ev); tc += g.uniform(3.0, 7.0)    # a crash every 3-7 s
    tex = bed_lp('storm', 120, n) * 0.5                                                                                         # Artlist storm bed: only its sub-bass tonal texture
    # picture-following curves: full to b62, away under the silence, lower under the drop (b64-b80), full again from b80, dying after the final
    WGc = curve_db([(0, 0), (END_DESC - 0.5, 0), (END_DESC - 0.02, -40), (T_BOOM + 0.35, -40), (T_BOOM + 2.5, -15), (T_ERUPT - 0.5, -11), (T_ERUPT - 0.04, -11), (T_ERUPT + 0.12, 0),
                    (T_FINAL, 0), (DUR, -13)])
    SCc = curve_db([(0, 0), (END_DESC - 0.5, 0), (END_DESC, -8), (T_BOOM, -12), (T_BOOM + 2.5, -7), (T_ERUPT - 0.04, -6), (T_ERUPT + 0.12, 0), (T_FINAL, 0), (DUR, -9)])
    y = (wind * 1.0 + low * 0.45 + air * 1.0 + wh * 0.30 + rain * 0.20 + waves * 0.55) * WGc + (sea_low * 0.7 + tex * 0.35) * SCc
    y *= db(REF - 9.0 - kms(y[:, int(8 * SR):int(max(9.0, END_DESC - 1.0) * SR)])); y *= np.minimum(1, t / 0.004)                  # the whole bed at (score K level - 9 dB) in the loud sections
    clip_add(SB['storm'], 0, y); LAY.append(dict(ci=None, stem='storm', i0=0, y=y, label='storm bed (wind+rigging+sea+waves+rain+bed texture)', rel=-9.0, t=0.0))
    for i, c in C('storm'): SYNC[i] = [('bed', 0.0, None)]

# ------------------------------------------------------------------ cue builders: every layer's first sample is its transient (index 0), placed on the cue time
def b_lightning(ci, c):
    g = rg('lightning', ci); k = float(c.get('k', 1.0)); n = int(1.4 * SR); t = tvec(n)
    hp1 = flt(colored(g, n, 0.0), 'highpass', 1800, 4); env = np.exp(-t / 0.016) * lin_ramp(n, 0.0003); jenv = np.zeros(n)
    for j in range(5 + int(5 * k)):
        d = g.uniform(0.012, 0.22); a = g.uniform(0.15, 0.55) * np.exp(-d / 0.09); w = g.uniform(0.004, 0.025); i = int(d * SR); m = min(int(0.2 * SR), n - i); jenv[i:i + m] += a * np.exp(-np.arange(m) / SR / w)
    sharp = hp1 * (env + jenv)                                                                                                 # air: the jagged crack
    body = flt(colored(g, n, 0.3), 'bandpass', [250, 3500], 2) * np.exp(-t / 0.09) * lin_ramp(n, 0.001)                         # body: the tail of the bang
    thw = np.zeros((2, n)); th = sub_sine(0.25, 150, 55, 0.04, 0.05, 2.0, 0.001); thw[:, :th.shape[1]] = th                      # sub: the air thwack
    y = combo([(sharp, 0, 0), (body, -6, 0), (thw, -3, 0)], 0.05); lay(ci, 'thunder', c['t'], y, 2.0, 0.05, k, 'crack: HP1.8k burst + jag + body + 150->55 Hz thwack')
def thunder_y(g, k, dur):
    n = int(dur * SR); t = tvec(n); low = flt(colored(g, n, 1.0), 'lowpass', 110, 2); mid = flt(colored(g, n, 0.7), 'bandpass', [90, 320], 2); hi = flt(colored(g, n, 0.5), 'bandpass', [320, 1200], 2)
    e0 = np.exp(-t / (0.30 * dur)); env = np.zeros((2, n))
    for ch in range(2):
        b = np.zeros(n)
        for j in range(3 + int(4 * k)):
            tc = g.uniform(0.12, 0.85 * dur); w = g.uniform(0.12, 0.45); b += g.uniform(0.3, 0.8) * np.exp(-tc / (0.5 * dur)) * np.exp(-0.5 * ((t - tc) / w) ** 2)
        env[ch] = e0 * (0.45 + b)
    y = low * env * lin_ramp(n, 0.008) + 0.7 * mid * env * np.exp(-t / (0.18 * dur)) * lin_ramp(n, 0.004) + 0.35 * hi * env * np.exp(-t / (0.07 * dur)) * lin_ramp(n, 0.002); return y
def b_thunder(ci, c):
    g = rg('thunder', ci); k = float(c.get('k', 1.0)); y = reverb(thunder_y(g, k, 2.8 + 3.4 * k), 'hall', 0.2)
    lay(ci, 'thunder', c['t'], y, -2.5, 0.3, k, f'rolling thunder {2.8 + 3.4 * k:.1f} s: LP110 + 90-320 + 320-1.2k, bumps per channel')
def b_swell(ci, c):
    g = rg('swell', ci); k = float(c.get('k', 1.0)); rise = 3.45; fall = 3.2; n = int(rise * SR); t = tvec(n); u = np.clip(t / rise, 0, 1); env = 0.08 + 0.92 * u ** 2.2
    x = colored(g, n, 0.7); lo = flt(x, 'lowpass', 300, 2); mid = flt(x, 'bandpass', [300, 1800], 2); hi = flt(x, 'highpass', 1800, 2)
    roar = (lo * env + 0.7 * mid * env ** 1.3 + 0.35 * hi * env ** 2) * lin_ramp(n, 0.03, 0.01)
    sub = flt(colored(g, n, 1.0), 'lowpass', 80, 2) * env * 1.5
    y = combo([(roar, 0, 0), (sub, -4, 0)], 0.3); lay(ci, 'water', c['t'], y, -2.0, 0.3, k, f'hero wave: rising roar (u^2.2, starts on the cue) {rise:.2f} s + sub', tag='roar')
    hiss = water_burst(g, fall, 1.2, 2500, 10500, 0.01, 0.8, 100) + 0.5 * water_burst(g, fall, 0.5, 300, 2500, 0.01, 0.6, 200)
    lay(ci, 'water', c['t'] + rise, hiss, -1.0, 0.2, k, f'hero wave: the hissing crest 2.5-10.5 kHz + 0.3-2.5k body, on the crest at cue + {rise:.2f} s', tag='crest')
    SYNC[ci] = [('onset', c['t'], 'roar'), ('onset', c['t'] + rise, 'crest')]
def b_spray(ci, c):
    g = rg('spray', ci); k = float(c.get('k', 1.0)); big = k >= 1.1
    thump = sub_sine(0.6, 100, 40, 0.06, 0.18, 1.8, 0.002, harm=0.2); body = water_burst(g, 1.0, 0.16, 60, 700, 0.002, 0.3, 120)
    lay(ci, 'impacts', c['t'], combo([(thump, 0, 0), (body, -3, 0)], 0.05), 2.0, 0.05, k, 'slam thump: 100->40 Hz sub + body 60-700')
    parts = [(water_burst(g, 1.6, 0.35, 250, 9000, 0.002, 0.8, 300), 0, 0), (water_burst(g, 3.2, 1.0, 3500, 12000, 0.01, 1.0, 150), -7, 0.02), (droplets(g, 3.0, 140, 0.9, 1.2, 3000), -10, 0.1)]
    if big:
        nw = int(1.5 * SR); tw = tvec(nw); x = colored(g, nw, 0.3); fc = 600 * np.exp(np.log(4.5) * np.clip(tw / 1.2, 0, 1))
        wh = tvband(x, fc, bw=1.4, nc=7, fmin=400, fmax=3500) * np.exp(-0.5 * ((tw - 0.22) / 0.26) ** 2) * lin_ramp(nw, 0.002, 0.1); parts.append((panned(wh, 0.8), -2, 0))   # cutwater past the right side
    lay(ci, 'water', c['t'], combo(parts, 0.1), 0.0, 0.1, k, 'splash 250-9k + spray hiss + droplets around the listener' + (' + close water whoosh past the right side' if big else ''))
def b_slap(ci, c):
    # v25c: a sea slapping a hull side: a short wooden thwack, the burst up the planking and its spray falling back (k 0.3-1.5, pan -1..1)
    g = rg('slap', ci); k = float(c.get('k', 1.0)); pn = float(c.get('pan', 0.0)); L = 0.7 + 0.5 * min(k, 1.5)
    thw = sub_sine(0.35, 140, 70, 0.04, 0.12, 1.6, 0.002, harm=0.35)
    burst = water_burst(g, L, 0.18 + 0.12 * min(k, 1.5), 180, 8000, 0.002, 0.7, 260)
    fall = droplets(g, L + 0.6, 90 + 60 * min(k, 1.5), 0.5, 0.8, 2500)
    lay(ci, 'water', c['t'], panned(combo([(thw, -6, 0), (burst, 0, 0.01), (fall, -9, 0.12)], 0.05), pn), -5.0 + 4.0 * np.log2(max(k, 0.25)), 0.05, 1.0, f'hull slap k {k:.2f}: thwack 140->70 Hz + burst 180-8k + spray falling back, pan {pn:+.2f}')
def b_creak(ci, c):
    g = rg('creak', ci); L = float(c.get('until', c['t'] + 1.5)) - c['t']; n = int(L * SR); t = tvec(n); u = t / L
    grl = stick_slip(g, L, 150, 260, 6, 11, (1.0, 1.5, 2.4), (0.07, 0.045, 0.03), 0.4, 0.0, lambda u: 0.5 + 0.5 * u)
    grh = stick_slip(g, L, 520, 880, 9, 18, (1.0, 2.2), (0.03, 0.02), 0.5, 0.04)
    sq = tvband(colored(g, n, 0.0), 520 * 1.5 ** u, bw=0.15, nc=10, fmin=450, fmax=900) * (0.2 + 0.8 * u ** 1.5) * (1 + 0.5 * np.sin(2 * np.pi * 17 * t)) * lin_ramp(n, 0.01, 0.05)
    lay(ci, 'ship', c['t'], combo([(grl, 0, 0), (grh, -4, 0.04), (sq, -9, 0)], 0.3), -9.0, 0.3, 1.0, 'masts and hull: stick-slip modes 150-260 & 520-880 Hz + rope squeal 520->780 Hz')
def b_bird(ci, c):
    g = rg('bird', ci); k = float(c.get('k', 1.0)); L = 2.6; pk = 1.3; n = int(L * SR); t = tvec(n); x = colored(g, n, 0.35); fc = 1900 - 900 * sstep((t - 0.9) / 1.0)
    env = np.exp(-0.5 * ((t - pk) / 0.38) ** 2); fl = 1 + 0.10 * np.sin(2 * np.pi * 3.6 * t + g.uniform(0, 6)); sgn = 1 if ci % 2 else -1
    y = (tvband(x, fc, bw=1.8, nc=8, fmin=400, fmax=3500) + 0.25 * flt(x, 'highpass', 3800, 2) * env) * env * fl
    y = panned(y, sgn * (-0.8 + 1.6 * sstep((t - 0.6) / 1.4))) * lin_ramp(n, 0.05, 0.1)
    lay(ci, 'ship', c['t'], y, -10.0, 0.4, k, 'albatross wing whoosh (no call): band 400-3.5k doppler-dropping, flutter 3.6 Hz, pan sweep', anchor=pk, align=('mid', 0.0)); SYNC[ci] = [('mid', c['t'], None)]
def b_wash(ci, c):
    g = rg('wash', ci); L = float(c.get('until', c['t'] + 4.0)) - c['t'] + 0.3; n = int(L * SR); t = tvec(n); x = colored(g, n, 0.5); fc = 700 * np.exp(0.5 * smooth_rand(g, n, 0.6))
    gn = flt(g.standard_normal((2, n)), 'lowpass', 28, 2); gn /= gn.std(); gn2 = flt(g.standard_normal((2, n)), 'lowpass', 60, 2); gn2 /= gn2.std()
    body = tvband(x, fc, bw=2.0, nc=8, fmin=250, fmax=2800) * np.maximum(0.2, 1 + 0.5 * gn); lw = flt(colored(g, n, 0.8), 'lowpass', 220, 2); ai = flt(colored(g, n, 0.0), 'highpass', 3500, 2) * np.maximum(0.1, 1 + 0.8 * gn2)
    y = combo([(body, 0, 0), (lw, -6, 0), (ai, -13, 0)], 0.4) * lin_ramp(n, 0.008, 0.3) * db(1.5 * np.sin(2 * np.pi * 0.2 * t)); y = panned(y, 0.3 * np.sin(2 * np.pi * 0.25 * t + 1))
    lay(ci, 'water', c['t'], y, -8.0, 0.4, 1.0, 'water rushing along the hull: band 250-2.8k (centre wandering), grain, low 220, air 3.5k+')
def b_lanterns(ci, c):
    g = rg('lanterns', ci); L = float(c.get('until', c['t'] + 2.0)) - c['t']; n = int(L * SR); y = np.zeros((2, n)); ts = [0.0] + sorted(g.uniform(0.12, L - 0.25, 6))
    for tc in ts:
        f = g.uniform(2300, 4800); a = g.uniform(0.4, 1.0) if tc > 0 else 0.9; Ln = int(0.4 * SR); tt_ = np.arange(Ln) / SR
        ev = sum(w * np.sin(2 * np.pi * f * m * tt_ + g.uniform(0, 6.28)) * np.exp(-tt_ / d) for m, w, d in ((1.0, 1.0, 0.09), (2.76, 0.6, 0.05), (5.4, 0.3, 0.025))) * np.minimum(1, tt_ / 0.0003) * a
        i = int(tc * SR); m_ = min(Ln, n - i); gl, gr = pan_gains(g.uniform(-0.7, 0.7)); y[0, i:i + m_] += ev[:m_] * gl * 0.7071; y[1, i:i + m_] += ev[:m_] * gr * 0.7071
    gr_ = stick_slip(g, L, 260, 210, 3, 5, (1.0, 1.6), (0.06, 0.04), 0.5, 0.0, lambda u: 0.5)
    lay(ci, 'ship', c['t'], combo([(y, 0, 0), (gr_, -8, 0)], 0.15), -15.0, 0.15, 1.0, 'lantern glass clinks (2.3-4.8 kHz inharmonic modes) + a little creak')
def b_slam(ci, c):
    g = rg('slam', ci); k = float(c.get('k', 1.0)); big = k >= 1.2
    sub = reverb(sub_sine(3.2 if big else 2.0, 72 if big else 66, 28 if big else 33, 0.2, 0.9 if big else 0.55, 2.0, 0.003, harm=0.25), 'big', 0.35 if big else 0.2); thud = water_burst(g, 0.6, 0.12, 40, 450, 0.001, 0.2, 100)
    lay(ci, 'impacts', c['t'], combo([(sub, 0, 0), (thud, -2, 0)], 0.15), 3.0 if big else 2.5, 0.15, 1.0, 'hull slam: sub 72->28 Hz + room + thud' if big else 'water impact: sub 66->33 Hz + thud')
    Ls = 3.0 if big else 2.2; ns = int(Ls * SR); ts = tvec(ns); fc = 3600 * (0.16) ** ((ts / Ls) ** 0.7)
    sheet = tvband(colored(g, ns, 0.4), fc, bw=1.6, nc=8, fmin=350, fmax=4000) * sstep(ts / 0.12) * np.exp(-ts / (1.2 if big else 0.8))
    parts = [(water_burst(g, 3.0 if big else 2.2, 0.7 if big else 0.5, 120, 9000, 0.0015, 0.8, 300), 0, 0), (sheet, -3, 0.03)]
    if big: parts += [(water_burst(g, 4.5, 1.1, 60, 1400, 0.12, 0.5, 60), -4, 0.05), (water_burst(g, 7.0, 2.4, 500, 7000, 0.4, 1.0, 40), -9, 0.3)]
    lay(ci, 'water', c['t'], combo(parts, 0.2), 2.0 if big else 0.8, 0.2, 1.0, 'splash 120-9k + sheet sweeping aft (3.6k->0.6k)' + (' + wall of water + 7 s seething tail' if big else ''))
def b_descend(ci, c):
    g = rg('descend', ci); L = float(c['until']) - c['t']; n = int(L * SR); t = tvec(n); u = t / L; x = colored(g, n, 0.5)
    wind = tvband(x, 180 * (2600 / 180) ** u, bw=2.0, nc=9, fmin=120, fmax=3000) * (0.1 + 0.9 * u ** 1.6)
    whi = tvband(colored(g, n, 0.0), 300 * (1700 / 300) ** u, bw=0.25, nc=14, fmin=250, fmax=1800) * u ** 2 * (1 + 0.3 * np.sin(2 * np.pi * 5 * t))
    y = combo([(wind, 0, 0), (whi, -10, 0)], 0.3) * lin_ramp(n, 0.03, 0.008)                                                       # hard cut on the end: the music stops and the silence breathes
    lay(ci, 'storm', c['t'], y, -3.0, 0.3, 1.0, f'wind whoosh rising 180->2600 Hz over {L:.1f} s, cut at the end'); SYNC[ci] = [('cut', float(c['until']), None)]
def b_boom(ci, c):
    g = rg('boom', ci); sub = sub_sine(4.0, 46, 29, 0.5, 1.5, 1.8, 0.004); h2 = sub_sine(2.5, 92, 60, 0.4, 0.8, 2.0, 0.004); thud = water_burst(g, 0.5, 0.1, 30, 260, 0.001, 0.2, 100)
    body = water_burst(g, 2.5, 0.7, 40, 700, 0.003, 0.5, 120)
    y = reverb(combo([(sub, 0, 0), (h2, -9, 0), (thud, -3, 0), (body, -9, 0)], 0.2), 'big', 0.35); lay(ci, 'impacts', c['t'], y, 3.5, 0.2, 1.0, 'deep hit: sub 46->29 Hz + 2nd 92->60 + thud + body, big room')
def b_rumble(ci, c):
    g = rg('rumble', ci); L = float(c['until']) - c['t'] + 0.12; n = int(L * SR); t = tvec(n); u = np.clip(t / (L - 0.12), 0, 1); env = (0.15 + 0.85 * u ** 1.8) * lin_ramp(n, 0.03, 0.12)
    s = sum(np.sin(2 * np.pi * f * t + g.uniform(0, 6.28)) * (0.6 + 0.4 * np.sin(2 * np.pi * fm * t + g.uniform(0, 6.28))) for f, fm in ((28, 0.2), (33.5, 0.31), (41, 0.17), (47, 0.27)))
    s = np.stack([s, np.roll(s, int(0.004 * SR))]); br = flt(colored(g, n, 1.0), 'lowpass', 70, 2); bd = bed_lp('erupt', 110, n, start=g.uniform(0, 20))
    y = combo([(s, 0, 0), (br, -3, 0), (bd, -6, 0)], 0.5) * env; lay(ci, 'impacts', c['t'], y, -6.0, 0.5, 1.0, 'sub pressure: sines 28-47 Hz + brown LP70 + erupt bed LP110, swelling u^1.8')
def b_boil(ci, c):
    g = rg('boil', ci); L = float(c['until']) - c['t']; n = int(L * SR); t = tvec(n); u = t / L; y = np.zeros((2, n)); tc = 0.0; first = True
    while tc < L - 0.05:
        uu = tc / L; f0 = g.uniform(80, 500); f1 = f0 * g.uniform(1.6, 2.6); tau = g.uniform(0.012, 0.045); Ln = int(0.25 * SR); tt_ = np.arange(Ln) / SR
        f = f0 + (f1 - f0) * (1 - np.exp(-tt_ / 0.02)); ev = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt_ / tau) * np.minimum(1, tt_ / 0.0004) * g.lognormal(0, 0.5) * (0.3 + 0.7 * uu ** 1.5) * (0.5 if first else 1.0)
        gl, gr = pan_gains(g.uniform(-0.8, 0.8)); i = int(tc * SR); m = min(Ln, n - i); y[0, i:i + m] += ev[:m] * gl * 0.7071; y[1, i:i + m] += ev[:m] * gr * 0.7071
        tc += g.exponential(1.0 / (12.0 * 25.0 ** uu)); first = False
    am0 = flt(g.standard_normal((2, n)), 'lowpass', 18, 2); am = np.maximum(0.1, 1 + 0.8 * am0 / am0.std()); gur = flt(colored(g, n, 0.5), 'bandpass', [150, 700], 2) * am * (0.1 + 0.9 * u ** 2) * lin_ramp(n, 0.01, 0.05)
    lay(ci, 'water', c['t'], combo([(y, 0, 0), (gur, -6, 0)], 0.3), -8.0, 0.3, 1.0, 'bubble chirps 80-1300 Hz (12->300/s, rising pitch, exp decay) + gurgle 150-700 Hz')
def b_mast(ci, c):
    g = rg('mast', ci); k = float(c.get('k', 1.0)); n = int(0.6 * SR); t = tvec(n); fc = 350 * np.exp(np.log(5200 / 350) * np.clip(t / 0.42, 0, 1))
    tear = tvband(colored(g, n, 0.2), fc, bw=1.3, nc=8, fmin=300, fmax=6000) * np.minimum(1, t / 0.004) * np.where(t < 0.3, 1.0, np.exp(-(t - 0.3) / 0.08)) * lin_ramp(n, 0.0005, 0.02)
    ph = 2 * np.pi * np.cumsum(600 * (2400 / 600) ** np.clip(t / 0.3, 0, 1)) / SR; whs = np.stack([np.sin(ph)] * 2) * np.minimum(1, t / 0.003) * np.exp(-t / 0.25)
    th = sub_sine(0.4, 130, 60, 0.05, 0.12, 1.8, 0.002)
    lay(ci, 'impacts', c['t'], th, 1.0, 0.05, k, 'mast burst thump 130->60 Hz')
    y = combo([(tear, 0, 0), (water_burst(g, 1.4, 0.3, 500, 10000, 0.002, 0.8, 300), -2, 0), (whs, -9, 0), (droplets(g, 0.9, 150, 0.4, 0.5, 3200), -11, 0.1)], 0.1)
    lay(ci, 'water', c['t'], y, 1.0, 0.1, k, 'water tear sweep 350->5200 Hz + splash + rising whistle 600->2400 Hz + droplets')
def b_erupt(ci, c):
    g = rg('erupt', ci); sub = sub_sine(5.0, 42, 25, 0.6, 1.8, 2.2, 0.004); h2 = sub_sine(3.0, 84, 50, 0.5, 1.0, 2.0, 0.004); thud = water_burst(g, 0.6, 0.12, 30, 300, 0.001, 0.2, 100)
    bd = bed_lp('erupt', 140, int(4 * SR), start=g.uniform(0, 30))
    lay(ci, 'impacts', c['t'], reverb(combo([(sub, 0, 0), (h2, -8, 0), (thud, -3, 0), (bd, -14, 0)], 0.2), 'big', 0.4), 2.0, 0.2, 1.0, 'ship bursts out: sub 42->25 Hz + 2nd 84->50 + thud + erupt-bed LP140, big room')
    nk = int(0.015 * SR); ck = flt(colored(g, nk + 1, 0.0), 'highpass', 1500, 2) * np.exp(-tvec(nk + 1) / 0.012)
    parts = [(water_burst(g, 4.0, 1.6, 60, 5000, 0.006, 0.6, 80), 0, 0), (ck, -4, 0), (water_burst(g, 1.6, 0.5, 300, 9000, 0.003, 0.8, 300), -4, 0.12), (water_burst(g, 1.4, 0.5, 300, 9000, 0.003, 0.8, 300), -6, 0.35),
             (water_burst(g, 1.4, 0.45, 300, 9000, 0.003, 0.8, 300), -8, 0.7), (droplets(g, 3.0, 120, 1.2, 1.5, 3000), -12, 0.3)]
    lay(ci, 'water', c['t'], combo(parts, 0.2), 0.8, 0.2, 1.0, 'explosive water roar 60-5k (1.6 s) + 15 ms surface crack + 3 splashes + droplets')
def b_cascade(ci, c):
    g = rg('cascade', ci); L = float(c['until']) - c['t']; n = int(L * SR); t = tvec(n); gn = flt(g.standard_normal((2, n)), 'lowpass', 25, 2); gn /= gn.std(); gn2 = flt(g.standard_normal((2, n)), 'lowpass', 70, 2); gn2 /= gn2.std()
    body = flt(colored(g, n, 0.6), 'bandpass', [150, 3000], 2) * np.maximum(0.2, 1 + 0.5 * gn); air = flt(colored(g, n, 0.0), 'highpass', 3000, 2) * np.maximum(0.1, 1 + 0.8 * gn2)
    env = (0.035 + np.exp(-t / 4.2)) * lin_ramp(n, 0.02, 0.4); y = combo([(body, 0, 0), (air, -9, 0)], 0.3) * env
    dr = np.zeros((2, n)); tc = L * 0.5
    while tc < L - 0.3:
        f = g.uniform(700, 2600); Ln = int(0.15 * SR); tt_ = np.arange(Ln) / SR; ev = (np.sin(2 * np.pi * np.cumsum(f * (1 + 0.12 * (1 - np.exp(-tt_ / 0.01)))) / SR) * np.exp(-tt_ / 0.014) + 0.4 * np.sin(2 * np.pi * 1.5 * f * tt_) * np.exp(-tt_ / 0.01)) * g.lognormal(0, 0.5)
        gl, gr = pan_gains(g.uniform(-0.8, 0.8)); i = int(tc * SR); m = min(Ln, n - i); dr[0, i:i + m] += ev[:m] * gl * 0.7071; dr[1, i:i + m] += ev[:m] * gr * 0.7071; tc += g.exponential(1.0 / (0.8 + 2.4 * (tc / L - 0.5) * 2))
    gu = np.zeros((2, n)); tc = L * 0.35                                                                                                    # gurgles
    while tc < L - 0.3:
        f0 = g.uniform(90, 330); Ln = int(0.2 * SR); tt_ = np.arange(Ln) / SR; ev = np.sin(2 * np.pi * np.cumsum(f0 + 1.8 * f0 * (1 - np.exp(-tt_ / 0.03))) / SR) * np.exp(-tt_ / 0.05) * g.lognormal(0, 0.4)
        gl, gr = pan_gains(g.uniform(-0.8, 0.8)); i = int(tc * SR); m = min(Ln, n - i); gu[0, i:i + m] += ev[:m] * gl * 0.7071; gu[1, i:i + m] += ev[:m] * gr * 0.7071; tc += g.exponential(1.0 / 5.0)
    tail = np.clip((t - 0.4 * L) / (0.5 * L), 0, 1) ** 1.2; extra = (combo([(dr, 0, 0)], 0.1) * 0.5 + combo([(gu, -3, 0)], 0.1) * 0.3) * (0.35 + 0.65 * tail)
    base = reverb(y, 'room', 0.1)[:, :n]; kk = kpk(base, 0.3); drip_g = db(REF - 9 - kpk(extra, 0.3))                                       # drips and gurgles sit ~9 dB under the score level, audible at the end
    y2 = base * db(REF - 7.0 - kk) + extra * drip_g * 1.0; clip_add(SB['water'], int(round(c['t'] * SR)), y2)
    LAY.append(dict(ci=ci, stem='water', i0=int(round(c['t'] * SR)), y=y2, label=f'cascade: waterfall 150-3k + air (decay 4.2 s) {L:.0f} s + gurgles + drips', rel=-7.0, t=c['t']))
def b_surge(ci, c):
    g = rg('surge', ci); k = float(c.get('k', 1.0)); sub = sub_sine(1.8, 60, 34, 0.12, 0.45, 2.0, 0.003); thud = water_burst(g, 0.7, 0.18, 40, 600, 0.001, 0.3, 120); body = water_burst(g, 2.0, 0.45, 100, 1800, 0.003, 0.6, 200)
    lay(ci, 'impacts', c['t'], combo([(sub, 0, 0), (thud, -2, 0)], 0.1), 2.0, 0.1, k, 'ring wave impact: sub 60->34 Hz + thud')
    lay(ci, 'water', c['t'], combo([(body, 0, 0), (water_burst(g, 1.6, 0.5, 900, 10000, 0.002, 0.8, 300), -4, 0)], 0.1), 0.0, 0.1, k, 'wave body 100-1.8k + splash')
    lay(ci, 'ship', c['t'], stick_slip(g, 2.2, 110, 70, 9, 20, (1.0, 2.01, 3.2), (0.09, 0.06, 0.04), 0.4, 0.06), -6.0, 0.3, k, 'timber groan 110->70 Hz, stick-slip 9->20/s')
def b_heel(ci, c):
    g = rg('heel', ci); L = 3.2; n = int(L * SR); t = tvec(n); u = t / L; hump = np.exp(-0.5 * ((t - 1.4) / 0.8) ** 2)
    gr_ = stick_slip(g, L, 140, 240, 5, 12, (1.0, 1.55, 2.5), (0.1, 0.06, 0.04), 0.4, 0.0, lambda u: 0.4 + 0.6 * np.sin(np.pi * min(u * 1.2, 1)))
    cv = flt(colored(g, n, 0.4), 'bandpass', [300, 1500], 2) * hump * (1 + 0.25 * np.sin(2 * np.pi * 6 * t)) * lin_ramp(n, 0.01, 0.2); bs = bed_lp('ship', 220, n, start=g.uniform(0, 20)) * hump
    lay(ci, 'ship', c['t'], combo([(gr_, 0, 0), (cv, -3, 0), (bs, -12, 0)], 0.3), -7.0, 0.3, 1.0, 'timber groans 140->240 Hz + wind in the canvas (flutter 6 Hz) + ship-bed LP220')
def b_flap(ci, c):
    g = rg('flap', ci); L = float(c.get('until', DUR)) - c['t']; n = int(L * SR); t = tvec(n); gu = gust_curve(g, n)
    rate = 3.0 + 5.0 * (0.5 + 0.5 * np.tanh(smooth_rand(g, n, 0.3))); phase = 0.2 + np.cumsum(rate) / SR; cyc = np.floor(phase).astype(int); amp_c = g.uniform(0.5, 1.0, cyc.max() + 2)
    fl = np.maximum(0, np.sin(2 * np.pi * phase)) ** 2.5 * amp_c[cyc]; sn = np.maximum(0, np.sin(2 * np.pi * phase)) ** 6 * amp_c[cyc]
    body = flt(colored(g, n, 0.3), 'bandpass', [350, 3500], 2) * fl; snap = flt(colored(g, n, 0.0), 'bandpass', [1200, 6000], 2) * sn
    hard = np.zeros((2, n))
    for ci_ in np.where(g.random(cyc.max() + 1) < 0.28)[0]:
        i = int(np.searchsorted(phase, ci_ + 0.25)); m = min(int(0.04 * SR), n - i)
        if m > 0: hard[:, i:i + m] += flt(g.standard_normal((2, m)), 'highpass', 700, 2) * np.exp(-np.arange(m) / SR / 0.012) * 1.5
    m0 = int(0.04 * SR); hard[:, :m0] += flt(g.standard_normal((2, m0)), 'highpass', 700, 2) * np.exp(-np.arange(m0) / SR / 0.012) * 2.0                      # the first slap lands on the cue
    wind = flt(colored(g, n, 0.5), 'lowpass', 700, 2) * (0.45 + 0.55 * gu)
    dying = curve_db([(0, 0), (T_FINAL - c['t'], 0), (L, -12)], n)
    y = combo([(body, 0, 0), (snap, -5, 0), (hard, -4, 0), (wind, -7, 0)], 0.5) * (0.6 + 0.4 * gu) * dying * lin_ramp(n, 0.006, 0.05)
    lay(ci, 'ship', c['t'], y, -8.0, 0.5, 1.0, 'torn sails: noise 350-3.5k x flutter 3-8 Hz (squared half-sine) + snaps + hard slaps + wind, dying after the final')
def b_reveal(ci, c):
    g = rg('reveal', ci); L = T_FINAL - c['t']; L = L if L > 0.5 else 2.0; Lt = L + 0.4; n = int(Lt * SR); t = tvec(n); u = np.clip(t / L, 0, 1); env = np.where(t < L, 0.12 + 0.88 * u ** 2, np.exp(-(t - L) / 0.2))
    w = tvband(colored(g, n, 0.5), 150 * (1400 / 150) ** u, bw=2.0, nc=9, fmin=100, fmax=1800); cv = flt(colored(g, n, 0.3), 'bandpass', [400, 2400], 2) * (1 + 0.3 * np.sin(2 * np.pi * 5 * t)); bs = bed_lp('ship', 250, n, start=g.uniform(0, 20))
    y = combo([(w, 0, 0), (cv, -7, 0), (bs, -10, 0)], 0.4) * env * lin_ramp(n, 0.03, 0.05); lay(ci, 'storm', c['t'], y, -5.0, 0.4, 1.0, f'pull-back: wind 150->1400 Hz swelling for {L:.1f} s + canvas rush + ship-bed LP250')
def b_final(ci, c):
    g = rg('final', ci); th = reverb(sub_sine(2.5, 60, 36, 0.4, 0.9, 1.8, 0.003), 'hall', 0.3)
    lay(ci, 'thunder', c['t'], th, 0.0, 0.15, 1.0, 'final: sub thump 60->36 Hz')
    lay(ci, 'thunder', c['t'] + 0.05, reverb(thunder_y(g, 1.3, 5.0), 'big', 0.25), -4.5, 0.4, 1.0, 'final: long thunder tail 5 s, rings out with the chord')

BUILD = dict(lightning=b_lightning, thunder=b_thunder, swell=b_swell, spray=b_spray, creak=b_creak, bird=b_bird, wash=b_wash, lanterns=b_lanterns, slam=b_slam, slap=b_slap, descend=b_descend,
             boom=b_boom, rumble=b_rumble, boil=b_boil, mast=b_mast, erupt=b_erupt, cascade=b_cascade, surge=b_surge, heel=b_heel, flap=b_flap, reveal=b_reveal, final=b_final)
SKIP_SILENT = {'music', 'drive'}

# ------------------------------------------------------------------ build all cues
print('synthesizing ...', flush=True)
build_storm()
SKIPPED = []
for ci, c in enumerate(CUES):
    ty = c['type']
    if ty == 'storm' or ty in SKIP_SILENT: continue
    if ty not in BUILD: SKIPPED.append(c); P('  [skip] unknown cue type', c); continue
    BUILD[ty](ci, c); print(f'  built cue {ci:2d} {ty:10s} t={c["t"]:.3f}', flush=True)
FADE = 1.6; fade_g = 1.0 - 0.5 * sstep((tvec(N) - (DUR - FADE)) / FADE)       # the film fades out over its last 1.6 s: the effects with it (to a floor, never to zero)
for s in SB: SB[s] *= fade_g

# ------------------------------------------------------------------ the score dips 2-4 dB under the biggest effects (level only: the score stays exactly in time)
DUCK_SPEC = [('lightning', 2.5, lambda c: float(c.get('k', 1)) >= 0.95), ('spray', 3.0, lambda c: True), ('slam', 3.0, lambda c: True), ('erupt', 4.0, lambda c: True), ('surge', 2.5, lambda c: True),
             ('final', 3.0, lambda c: True), ('boom', 1.5, lambda c: True)]
duck = np.ones(N); tN = tvec(N); DUCKED = []
for ty, depth, sel in DUCK_SPEC:
    for i, c in C(ty):
        if not sel(c): continue
        d = depth + (0.5 if (ty == 'spray' and float(c.get('k', 1)) >= 1.1) or (ty == 'slam' and float(c.get('k', 1)) >= 1.2) else 0.0); tc = float(c['t'])
        a = sstep((tN - (tc - 0.045)) / 0.045); r = 1.0 - np.clip((tN - (tc + 0.30)) / 1.1, 0, 1); env = a * sstep(r); duck = np.minimum(duck, 1 - (1 - db(-d)) * env); DUCKED.append((ty, tc, d))
music = music_raw * duck
P('score ducked under: ' + ', '.join(f'{ty}@{tc:.2f}s -{d:.1f} dB' for ty, tc, d in DUCKED))

# ------------------------------------------------------------------ master: BS.1770 loudness, look-ahead limiter
fx = sum(SB.values()); mix = music + fx
assert np.isfinite(mix).all(), 'NaN/inf in the mix'
def limit(x, ceil_db, look=0.006, rel=0.12):
    ceil = db(ceil_db); req = np.minimum(1.0, ceil / (np.abs(x).max(0) + 1e-12)); B = 24
    nbl = int(np.ceil(N / B)); rb = np.concatenate([req, np.ones(nbl * B - N)]).reshape(nbl, B).min(1)
    la = int(np.ceil(look * SR / B)) + 1; g = minimum_filter1d(rb, 2 * la + 1, mode='nearest'); a = np.exp(-B / (rel * SR)); out = np.empty(nbl); cur = 1.0
    for i in range(nbl):
        cur = g[i] if g[i] < cur else cur + (1.0 - cur) * (1 - a); out[i] = min(cur, g[i])
    return uniform_filter1d(np.repeat(out, B)[:N], int(look * SR) + 1, mode='nearest')
P('\nmaster ...')
lu_raw = lufs(mix); G = float(db(A.lufs - lu_raw)); P(f'  mix loudness before master gain: {lu_raw:.2f} LUFS -> gain {20 * np.log10(G):+.2f} dB   (score alone {lufs(music):.2f} LUFS, effects alone {lufs(fx):.2f} LUFS)')
ceil_db = A.ceiling - 0.35
for it in range(10):
    gl_ = limit(mix * G, ceil_db); out = mix * G * gl_; lu = lufs(out); tp = true_peak(out)
    if tp > A.ceiling + 0.02: ceil_db -= (tp - A.ceiling) + 0.05; continue
    if abs(lu - A.lufs) > 0.06: G *= float(db(A.lufs - lu)); continue
    break
endg = np.ones(N); ne = int(0.08 * SR); endg[-ne:] = np.linspace(1, 0, ne); ing = np.ones(N); ni = int(0.005 * SR); ing[:ni] = np.linspace(0, 1, ni); gl_ = gl_ * endg * ing; out = mix * G * gl_
P(f'  limiter: max gain reduction {20 * np.log10(gl_[ni:-ne].min() + 1e-12):.2f} dB at {np.argmin(gl_[ni:-ne]) / SR + ni / SR:.2f} s, loudness {lufs(out):.2f} LUFS, true peak {true_peak(out):.2f} dBTP;  >3 dB reduction for {np.mean(gl_ < db(-3)) * DUR * 1000:.0f} ms, >1.5 dB for {np.mean(gl_ < db(-1.5)) * DUR * 1000:.0f} ms')
lu = lufs(out); tp = true_peak(out)
def w16(path, x):
    d = (np.random.default_rng(1).random(x.shape) - np.random.default_rng(2).random(x.shape)) / 32768.0
    wavfile.write(path, SR, np.clip(np.round((x + d) * 32767.0), -32768, 32767).astype(np.int16).T)
os.makedirs(os.path.dirname(os.path.abspath(A.out)), exist_ok=True); w16(A.out, out); P('wrote', A.out)
STEMX = dict(score=music, storm=SB['storm'], water=SB['water'], ship=SB['ship'], impacts=SB['impacts'], thunder=SB['thunder'])
if A.stems:
    os.makedirs(A.stems, exist_ok=True)
    for nm, x in STEMX.items(): wavfile.write(os.path.join(A.stems, f'ashenrise_{nm}.wav'), SR, (x * G * gl_).T.astype(np.float32))
    P('stems ->', A.stems, '(float32, same master gain and limiter: they sum to the master)')
MG = G * gl_; FXG = fx * MG; MUG = music * MG

# ------------------------------------------------------------------ reports and checks
P('\n=== layers per cue (rel = the layer\'s loudest window, K-weighted, vs the score\'s K level REF; + = louder than the score) ===')
for ci, c in enumerate(CUES):
    ls = [L for L in LAY if L['ci'] == ci]; extra = ''
    if c['type'] in SKIP_SILENT: extra = '  (score, not a sound)'
    if c['type'] not in BUILD and c['type'] not in SKIP_SILENT and c['type'] != 'storm': extra = '  (UNKNOWN type: skipped)'
    if c['type'] == 'storm': ls = [L for L in LAY if L['ci'] is None]
    P(f'cue {ci:2d} {c["type"]:10s} t={float(c["t"]):7.3f}' + ''.join(f' {k}={v}' for k, v in c.items() if k not in ('t', 'type')) + extra)
    for L in ls: P(f'      [{L["stem"]:8s}] rel {L["rel"]:+5.1f} dB  {L["label"]}')
P('\n=== per shot: score vs effects in the master (K-weighted dB; effects split by stem) ===')
def segm(x, a, b): return x[:, int(max(a, 0) * SR):int(min(b, DUR) * SR)]
for s in SHOTS:
    a, b = s['start'], s['start'] + s['dur']; mz = k_weight(segm(MUG, a, b)); fz = k_weight(segm(FXG, a, b)); m_ = rdb(mz); f_ = rdb(fz)
    st = ' '.join(f'{nm[:3]}{rdb(k_weight(segm(STEMX[nm] * MG, a, b))):6.1f}' for nm in STEMS[1:])
    P(f'  {s["name"]:8s} {a:6.2f}-{b:6.2f}  score {m_:6.1f}  fx {f_:6.1f}  (fx vs score {f_ - m_:+5.1f} dB)   stems: {st}')
P(f'\nMASTER: {lu:.2f} LUFS integrated (target {A.lufs:.1f}), true peak {tp:.2f} dBTP (ceiling {A.ceiling:.1f}), sample peak {np.abs(out).max():.4f}, length {out.shape[1]} samples = {out.shape[1] / SR:.3f} s (film {DUR:.3f} s), 48 kHz stereo 16 bit')

# ---- sync: per cue, the onset of the cue's own layers (dry, as placed) against the cue time
def env_amp(x, w=0.002):
    m = (x ** 2).mean(0); cs = np.concatenate([[0], np.cumsum(m)]); k = max(1, int(w * SR)); idx = np.arange(m.size); lo = np.maximum(idx - k + 1, 0)
    return np.sqrt((cs[idx + 1] - cs[lo]) / k)
def cue_buf(ci, a, b, tag=None):
    buf = np.zeros((2, b - a))
    for L in LAY:
        if L['ci'] != ci or (tag and L.get('tag') != tag): continue
        i0 = L['i0']; s0 = max(a, i0); s1 = min(b, i0 + L['y'].shape[1])
        if s1 > s0: buf[:, s0 - a:s1 - a] += L['y'][:, s0 - i0:s1 - i0]
    return buf
def measure(ci, c, kind, exp, tag):
    if kind == 'bed': return kind, exp, 0.0
    if kind == 'onset':
        a = max(0, int((exp - 0.3) * SR)); b = min(N, int((exp + 1.0) * SR)); e = env_amp(cue_buf(ci, a, b, tag)); r0, r1 = int((exp - 0.1) * SR) - a, int((exp + 0.6) * SR) - a; r0 = max(r0, 0)
        ref = e[r0:r1].max(); i = int(np.argmax(e > 0.0316 * ref)); return kind, exp, (a + i) / SR - exp
    if kind == 'peak':
        a = max(0, int((exp - 1.5) * SR)); b = min(N, int((exp + 1.5) * SR)); e = uniform_filter1d((k_weight(cue_buf(ci, a, b, tag)) ** 2).mean(0), int(0.1 * SR)); return kind, exp, (a + int(np.argmax(e))) / SR - exp
    if kind == 'mid':
        a = max(0, int((exp - 1.2) * SR)); b = min(N, int((exp + 1.2) * SR)); e = (k_weight(cue_buf(ci, a, b, tag)) ** 2).mean(0); return kind, exp, (a + float((e * np.arange(e.size)).sum() / (e.sum() + 1e-20))) / SR - exp
    if kind == 'cut':
        a = max(0, int((exp - 1.0) * SR)); b = min(N, int((exp + 0.4) * SR)); e = env_amp(cue_buf(ci, a, b, tag), 0.004); i = int(np.where(e > 0.1 * e.max())[0].max()); return kind, exp, (a + i) / SR - exp
P('\n=== sync: onset of each cue\'s own layers vs the cue time (threshold rule: 2 ms envelope crossing -30 dB re the cue\'s first-0.6 s maximum; peak = 100 ms K-weighted energy maximum; mid = K-weighted energy centroid (broad passes); cut = last time above -20 dB) ===')
P(f'{"cue":>3s} {"type":10s} {"cue t":>8s} {"kind":6s} {"expected":>9s} {"offset ms":>10s}  verdict')
worst = 0.0; nsync = 0
for ci, c in enumerate(CUES):
    if c['type'] in SKIP_SILENT or (c['type'] not in BUILD and c['type'] != 'storm'): continue
    for kind0, exp0, tag in SYNC.get(ci, [('onset', float(c['t']), None)]):
        kind, exp, off = measure(ci, c, kind0, exp0, tag); ms = off * 1000; nsync += 1; worst = max(worst, abs(ms))
        note = 'bed starts at sample 0' if kind == 'bed' else ('ok' if abs(ms) <= 5.0 else 'CHECK (>5 ms)')
        if tag == 'crest': note += '  (the hissing crest of the hero wave, cue + 3.45 s)'
        if tag == 'roar': note += '  (the rise starts on the cue)'
        if kind == 'mid': note += '  (broad pass: layer centre placed on the cue)'
        P(f'{ci:3d} {c["type"]:10s} {float(c["t"]):8.3f} {kind:6s} {exp:9.3f} {ms:+10.1f}  {note}')
P(f'sync: worst offset {worst:.2f} ms over {nsync} cues (1 frame at 30 fps = 33.3 ms)')

# ---- how hard the master limiter works at each big hit, and what is loud at the worst moments (pre-limiter peaks per stem after master gain)
P('\n=== limiter at the hits (gain reduction in dB at the cue, worst within 0.6 s after it) ===')
for ci, c in enumerate(CUES):
    if c['type'] not in ('lightning', 'spray', 'slam', 'boom', 'erupt', 'surge', 'mast', 'final', 'swell'): continue
    t = float(c['t']); a = int(t * SR); b = int((t + 0.6) * SR); P(f'  cue {ci:2d} {c["type"]:10s} t={t:7.3f}  limiter {20 * np.log10(gl_[a:b].min() + 1e-12):6.2f} dB')
gr_db = 20 * np.log10(gl_ + 1e-12); P(f'limiter overall: min {gr_db[SR // 5:-SR // 5].min():.2f} dB;  time under -1.5 dB {np.mean(gr_db < -1.5) * DUR:.2f} s, under -3 dB {np.mean(gr_db < -3) * DUR:.2f} s, under -6 dB {np.mean(gr_db < -6) * DUR:.2f} s')
for tw in sorted(range(SR // 5, N - SR - SR // 5, SR // 2), key=lambda i: gr_db[i:i + SR // 2].min())[:6]:
    a, b = tw, tw + SR // 2; P(f'  loudest moment {tw / SR:6.2f}-{b / SR:6.2f} s: limiter {gr_db[a:b].min():.1f} dB; pre-limiter sample peaks (dBFS, after master gain): ' + ', '.join(f'{nm} {20 * np.log10(np.abs(STEMX[nm][:, a:b] * G).max() + 1e-9):.1f}' for nm in STEMS))
# ---- checks
P('\n=== checks ===')
q = np.round(out.T * 32767).astype(np.int16)
P(f'clipping: samples at full scale = {int((np.abs(q) >= 32767).sum())}; true peak {tp:.2f} dBTP ({"ok" if tp <= A.ceiling + 0.05 else "OVER"})')
P(f'NaN/inf: {"none" if np.isfinite(out).all() else "FOUND"};  length: {"exactly the film" if out.shape[1] == N else "DIFFERENT"} ({out.shape[1]} vs {N} samples)')
L_ = int(4 * SR); xc2 = fftconvolve(out[0, :L_], music_raw[0, :L_][::-1]); lag = int(np.argmax(xc2)) - (L_ - 1)
P(f'alignment: master vs score cross-correlation lag (first 4 s) = {lag} samples ({"score at its own times" if lag == 0 else "MISALIGNED"})')
w = int(0.25 * SR); bad = []; zero = 0; lows = []
for i in range(0, N - w, w // 2):
    r = rdb(out[:, i:i + w]); lows.append((r, i / SR))
    if r < -60 and i / SR < DUR - 0.5: bad.append((i / SR, r))
    if not np.any(q[i:i + w]): zero += 1
lows.sort(); P(f'silence scan (0.25 s windows below -60 dBFS, FAILURE_MODES 77): {len(bad)}' + ('' if not bad else '  at ' + ', '.join(f'{a:.2f}s({b:.0f})' for a, b in bad[:12])) + f';  all-zero windows: {zero};  quietest windows: ' +
  ', '.join(f'{a:.2f}s {r:.1f} dBFS' for r, a in lows[:4]) + f';  last 0.25 s: {rdb(out[:, -w:]):.1f} dBFS')
tmp = {nm: STEMX[nm] * MG for nm in STEMS}; P('stem K-levels over the whole film (dB, mean square): ' + ', '.join(f'{nm} {rdb(k_weight(tmp[nm])):.1f}' for nm in STEMS))

# ---- listening proxy: spectrogram of the full mix with the cue times marked + stem levels
def draw_png(path):
    from PIL import Image, ImageDraw
    W, H1, H2 = 1800, 560, 220; mono = out.mean(0); nfft = 4096; hop = N // (W - 80) ; win = np.hanning(nfft)
    cols = []; 
    for x0 in range(0, N - nfft, hop):
        cols.append(np.abs(rfft(mono[x0:x0 + nfft] * win)) ** 2)
    S = np.array(cols).T; f = np.fft.rfftfreq(nfft, 1 / SR); fb = np.geomspace(30, 16000, H1 - 60); rows = np.stack([np.interp(fb, f, S[:, j]) for j in range(S.shape[1])], 1)
    Sd = 10 * np.log10(rows + 1e-12); Sd = np.clip((Sd - (Sd.max() - 90)) / 90, 0, 1)[::-1]
    pal = np.array([[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]], float)
    idx = Sd * (len(pal) - 1); i0 = np.clip(idx.astype(int), 0, len(pal) - 2); fr = (idx - i0)[..., None]; rgb = (pal[i0] * (1 - fr) + pal[i0 + 1] * fr).astype(np.uint8)
    im = Image.new('RGB', (W, H1 + H2 + 60), (14, 14, 18)); ox, oy = 60, 40; im.paste(Image.fromarray(rgb), (ox, oy)); dr = ImageDraw.Draw(im); sw = rgb.shape[1]; tx = lambda t: ox + int(t / DUR * sw)
    dr.text((ox, 8), f'ASHEN RISING mix v1: spectrogram (log frequency 30 Hz - 16 kHz) and stem levels; {lu:.1f} LUFS, {tp:.1f} dBTP', fill=(230, 230, 230))
    for fq in (50, 100, 200, 500, 1000, 2000, 5000, 10000):
        y = oy + int((1 - np.log(fq / 30) / np.log(16000 / 30)) * rgb.shape[0]); dr.line([(ox - 4, y), (ox, y)], fill=(200, 200, 200)); dr.text((6, y - 5), f'{fq}', fill=(200, 200, 200))
    col = dict(lightning=(255, 255, 255), thunder=(150, 200, 255), swell=(120, 255, 200), spray=(120, 255, 120), boom=(255, 80, 80), erupt=(255, 60, 255), slam=(255, 160, 60), final=(255, 255, 0), cascade=(100, 160, 255))
    for ci, c in enumerate(CUES):
        if c['type'] in SKIP_SILENT or c['type'] == 'storm': continue
        x = tx(float(c['t'])); cc = col.get(c['type'], (200, 200, 120)); dr.line([(x, oy), (x, oy + rgb.shape[0])], fill=cc + (0,), width=1)
        dr.text((x + 2, oy + 2 + (ci % 6) * 10), c['type'][:5], fill=cc)
    for tt_ in range(0, int(DUR) + 1, 5): x = tx(tt_); dr.line([(x, oy + rgb.shape[0]), (x, oy + rgb.shape[0] + 5)], fill=(200, 200, 200)); dr.text((x - 6, oy + rgb.shape[0] + 7), f'{tt_}s', fill=(200, 200, 200))
    y0 = oy + rgb.shape[0] + 30; h = H2; dr.rectangle([ox, y0, ox + sw, y0 + h], outline=(70, 70, 80))
    cl = dict(score=(240, 240, 240), storm=(90, 160, 255), water=(80, 230, 200), ship=(255, 190, 80), impacts=(255, 80, 80), thunder=(200, 120, 255)); wk = int(0.25 * SR); xs = np.arange(0, N - wk, wk // 2)
    for ni, nm in enumerate(STEMS):
        lv = np.array([rdb(k_weight(tmp[nm][:, x:x + wk])) for x in xs]); pts = [(ox + int((x / SR) / DUR * sw), y0 + h - int(np.clip((l + 70) / 70, 0, 1) * h)) for x, l in zip(xs, lv)]
        dr.line(pts, fill=cl[nm], width=1); dr.text((ox + 6 + ni * 70, y0 + 4), nm, fill=cl[nm])
    dr.text((ox + sw - 150, y0 + 4), 'stem level -70..0 dB', fill=(150, 150, 150)); im.save(path)
png = A.png or os.path.splitext(A.out)[0] + '_spectrogram.png'
try: draw_png(png); P('spectrogram ->', png)
except Exception as ex: P('spectrogram failed:', repr(ex))
rep = A.report or os.path.splitext(A.out)[0] + '_report.txt'
open(rep, 'w').write('\n'.join(REPORT) + '\n'); print('report ->', rep); print('done.')
