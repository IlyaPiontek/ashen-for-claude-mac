#!/usr/bin/env python3
"""ASHEN sound mix (v23). The Artlist/Lyria score is the soundtrack and stays exactly as it is in time; every sound effect is
sliced from three Artlist (Lyria 3 Pro) sound-design beds (sounds/ashen/sfx/: laser_bed, hits_bed, blackhole_bed) and sits a set
number of dB under the music that plays around it. Master about -14 LUFS (BS.1770 measured), true peak <= -1 dBFS, 48 kHz stereo
16 bit, exactly the film's duration (the score is shorter: the black-hole bed's tail and a faint rumble floor carry the end).

  python3 tools/sfxmix_ashen.py <cues.json> <score.(wav|mp3)> <out.wav> [--stems dir] [--beds dir] [--lufs -14] [--ceiling -1]

Cue sheet (node tools/render.mjs scenes/ashen --cues -> <out>/cues.json): { duration, shots:[{name,start,dur}], cues:[{t,type,..}] }
  music{until}  pass  warpIn{ship}  warpOut{ship}  beam{ship,kind:cut|engrave|sweep,until}  release{piece}  punch{piece}
  tremor{until}  pull  logoPass  spiral{until}  date  dateSuck{until}
A cue type the tool does not know is reported and skipped. A retimed film is a new cue sheet; nothing in the tool depends on the times.

Material (listen-by-numbers: every slice below was chosen from measured features of the beds, see SLICES and the picks printed at
the start of a run; the beds are music-model outputs, so they are cut, flattened, pitched and re-enveloped, never used as they are):
  hits_bed      boom = 39 Hz sub note + 116 Hz third (clean, one sample repeated every 4 s)  -> impacts, thuds, the dark-hit boom
                clang = 3 kHz metal cluster (6.03 s)  -> pitched 2 octaves down for the deep clangs
                burst = broadband 2.7-4.2 kHz zip (2.03, 3.02, 10.03, 11.02, 15.02) -> warp arrival (reversed rise + burst) / zip away
                whoosh runs = the windows with the most >150 Hz energy and no boom inside (picked by the tool) -> pass / logoPass / suction
  laser_bed     sizzle (33-39 s: bright, no sub), hum (41-46 s: steady power drone), spark ping (39.0) -> beams, ignition transient
  blackhole_bed steady rumble (picked), groan (120-500 Hz-heavy window, picked), wind/suction (the 86-96 s build, ends in a cut at 96.0 s
                followed by a 3.4 s decay tail) -> tremor creep, descent, spiral, suction, tail
Design: FAILURE_MODES 77 (no digital silence: the end is carried by the black-hole tail plus a rumble floor, the checks scan the master),
123 (physical layers: sub + metal + air, convolution rooms), 149 (loudness is measured, BS.1770, then a look-ahead limiter; never guessed).
"""
import argparse, json, os, subprocess, sys
from fractions import Fraction
import numpy as np
from scipy.io import wavfile
from scipy.ndimage import minimum_filter1d, uniform_filter1d
from scipy.signal import butter, sosfilt, fftconvolve, resample_poly, lfilter

SR = 48000
ap = argparse.ArgumentParser()
ap.add_argument('cues'); ap.add_argument('score'); ap.add_argument('out')
ap.add_argument('--stems'); ap.add_argument('--beds'); ap.add_argument('--lufs', type=float, default=-14.0)
ap.add_argument('--ceiling', type=float, default=-1.0); ap.add_argument('--seed', type=int, default=23)
ap.add_argument('--quiet', action='store_true')
A = ap.parse_args()
rng = np.random.default_rng(A.seed)
HERE = os.path.dirname(os.path.abspath(__file__))
BEDS_DIR = A.beds or os.path.join(HERE, '..', 'sounds', 'ashen', 'sfx')

# ------------------------------------------------------------------ tunable levels (dB under the K-weighted music around the cue)
OFF = dict(pass_=3.0, logopass=5.0, warpin=5.0, warpout=8.0, release=6.0, punch=13.0, pull=5.0, date=10.0, spiral=7.0,
           suction=4.0, gulp=10.0, groan=9.0, wind0=12.0, wind1=5.0, strike=3.0)   # v1 lead pass: a movie intro, the effects up front (v1 measured effects -23 LUFS vs score -12)
BEAM_OFF = dict(close=6.0, inside=5.0, wide=13.0, unknown=10.0)     # sustained beam texture under the 1 s music level
BEAM_KIND_ADD = dict(cut=0.0, engrave=1.0, sweep=3.0)               # engraving thinner/brighter, sweep a hiss: a touch lower
CLOSE = {'near1', 'kerf1', 'near2', 'fury', 'letter', 'engrave', 'sweep'}
INSIDE = {'pov1', 'pov2', 'pov3'}
WIDE = {'void', 'loom', 'glide', 'canvas', 'warp2', 'warp3', 'master3', 'reveal', 'finale'}
CHORD_T0, CHORD_T1, CHORD_CAP = 40.0, 44.1, 10.0                    # b80 climax chord stays clean: nothing louder than (music - 10 dB)
BEAT0, BEAT = 0.155, 0.49963                                        # the score: 120.09 BPM, beat 0 at 0.155 s

# ------------------------------------------------------------------ small DSP kit
def db(g): return 10 ** (g / 20.0)
def tt(n): return np.arange(n) / SR
def sstep(x): x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)
def flt(y, kind, f, order=4):
    f = np.clip(np.atleast_1d(f).astype(float), 10.0, 0.46 * SR)
    f = f if kind in ('bandpass', 'bandstop') else f[0]
    return sosfilt(butter(order, f, btype=kind, fs=SR, output='sos'), y, axis=-1)
def spd(x, s):
    """Speed change by s (s > 1: higher and shorter)."""
    if abs(s - 1.0) < 1e-4: return x.copy()
    fr = Fraction(float(s)).limit_denominator(200)
    return resample_poly(x, fr.denominator, fr.numerator, axis=-1)
def vread(x, rate):
    """Read x (2,n) at a per-output-sample speed `rate` (varispeed: a pitch glide). Reads past the end give silence."""
    pos = np.cumsum(rate); n = x.shape[1]; idx = np.arange(n)
    return np.stack([np.interp(pos, idx, x[c], right=0.0) for c in range(x.shape[0])])
def edge(y, a=0.004, r=0.004):
    n = y.shape[-1]; g = np.ones(n); ia, ir = min(int(a * SR), n // 2), min(int(r * SR), n // 2)
    if ia: g[:ia] = sstep(np.arange(ia) / ia)
    if ir: g[n - ir:] = sstep(np.arange(ir)[::-1] / ir)
    return y * g
def loop_fill(x, n, xf=0.35, start=0.0):
    """Tile x (2,m) to n samples with equal-power crossfades; start = how far into the loop to begin."""
    m = x.shape[1]; xfn = int(xf * SR); step = m - xfn; need = n + int(start * SR) + m
    out = np.zeros((2, need + m)); up = np.sin(np.linspace(0, np.pi / 2, xfn)); dn = np.cos(np.linspace(0, np.pi / 2, xfn)); k = 0
    while k * step < need:
        s = x.copy(); s[:, :xfn] *= up; s[:, -xfn:] *= dn
        if k == 0: s[:, :xfn] = x[:, :xfn]
        out[:, k * step:k * step + m] += s; k += 1
    i = int(start * SR); return out[:, i:i + n]
def pan_gains(p): p = np.asarray(p, float); return np.cos((p + 1) * np.pi / 4) * np.sqrt(2), np.sin((p + 1) * np.pi / 4) * np.sqrt(2)  # 1.0 at centre
def level_flat(y, win=0.25, p=0.95):
    """Divide out the chop (the music model renders 5-10 Hz amplitude ripples): y / smoothed-envelope^p, then renormalise."""
    e = np.sqrt(uniform_filter1d((y ** 2).mean(0), int(win * SR)) + 1e-12); out = y / e ** p
    return out / (np.sqrt((out ** 2).mean()) + 1e-12) * np.sqrt((y ** 2).mean())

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
    """Loudest `win` of y in K-weighted per-channel mean square, dB."""
    z = k_weight(y); ms = (z ** 2).mean(0); k = max(8, int(win * SR))
    return 10 * np.log10(uniform_filter1d(ms, k, mode='constant').max() + 1e-20)
def kms(y):
    z = k_weight(y); return 10 * np.log10((z ** 2).mean() + 1e-20)
def norm_k(y): return y * db(-kms(y))      # unit K-weighted mean square

# ------------------------------------------------------------------ load: cues, score, beds
D = json.load(open(A.cues)); CUES = D['cues']; SHOTS = D.get('shots', [])
DUR = float(D['duration']); N = int(round(DUR * SR))
def C(typ): return [c for c in CUES if c['type'] == typ]
KNOWN = {'music', 'pass', 'warpIn', 'warpOut', 'beam', 'release', 'punch', 'tremor', 'pull', 'logoPass', 'spiral', 'date', 'dateSuck'}
for c in CUES:
    if c['type'] not in KNOWN: print('  [skip] unknown cue type', c)
def load_audio(path):
    if path.lower().endswith('.wav'):
        sr, m = wavfile.read(path); m = m.astype(np.float64) / (32768.0 if m.dtype == np.int16 else 1.0)
        m = np.stack([m, m], 1) if m.ndim == 1 else m
        if sr != SR: m = resample_poly(m, SR, sr, axis=0)
        return m.T.copy()
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).T.astype(np.float64)
score = load_audio(A.score); SCORE_DUR = score.shape[1] / SR
music = np.zeros((2, N)); m_ = min(N, score.shape[1]); music[:, :m_] = score[:, :m_]
print(f'film: {DUR:.3f} s ({N} samples @ {SR} Hz), {len(CUES)} cues, {len(SHOTS)} shots;  score {A.score}: {SCORE_DUR:.3f} s, peak {np.abs(score).max():.3f}'
      + (f'  (score {DUR - SCORE_DUR:.2f} s shorter than the film: the bed carries the end)' if SCORE_DUR < DUR - 0.01 else ''))
BED = {}
for k in ('laser', 'hits', 'blackhole'):
    b = load_audio(os.path.join(BEDS_DIR, f'{k}_bed.mp3')); BED[k] = b / np.abs(b).max(); print(f'  bed {k}: {b.shape[1] / SR:.2f} s')
LASER, HITS, BH = BED['laser'], BED['hits'], BED['blackhole']
def seg(bed, t0, t1, fa=0.004, fr=0.004): return edge(bed[:, int(t0 * SR):int(t1 * SR)].copy(), fa, fr)

# music in K-weighting: cumulative mean square for window levels, a 1 s smooth curve for the sustained beds
zk = k_weight(music); mk = (zk ** 2).mean(0); mk_cs = np.concatenate([[0], np.cumsum(mk)])
def music_k(a, b):
    i0 = int(np.clip(a * SR, 0, N - 2)); i1 = max(int(np.clip(b * SR, 1, N)), i0 + 1)
    return 10 * np.log10((mk_cs[i1] - mk_cs[i0]) / (i1 - i0) + 1e-12)
mk_sm = 10 * np.log10(uniform_filter1d(mk, SR, mode='nearest') + 1e-12)     # 1 s centred
REF = music_k(14.0, 44.0)
print(f'music K-level: drive section {REF:.1f} dB (per channel, mean square); whole score {10 * np.log10(mk.mean()):.1f} dB;  score alone {lufs(music):.2f} LUFS')

# ------------------------------------------------------------------ picking slices by their features
def env_db(x, win, hop=0.01):
    return 10 * np.log10(uniform_filter1d(x ** 2, int(win * SR))[::int(hop * SR)] + 1e-12)
def pick_whooshes(L=2.2, k=5):
    """hits_bed: windows of length L with the most 400 Hz-7 kHz energy and no boom (sub onset) inside; greedy, non-overlapping."""
    m = HITS.mean(0); hp = flt(m, 'bandpass', [400, 7000]); sub = flt(m, 'lowpass', 110)
    eh, es = env_db(hp, 0.05), env_db(sub, 0.03); el = env_db(flt(m, 'bandpass', [120, 400]), 0.05)
    boom = np.where(es[6:] - es[:-6] >= 18)[0] * 0.01 + 0.03
    cand = []
    for s in np.arange(1.0, HITS.shape[1] / SR - L - 0.1, 0.05):
        if np.any((boom > s + 0.12) & (boom < s + L)): continue
        a, b = int(s / 0.01), int((s + L) / 0.01); p = 10 * np.log10(np.mean(10 ** (eh[a:b] / 10)))
        if p - 10 * np.log10(np.mean(10 ** (el[a:b] / 10))) < 6.0: continue          # a whoosh is air, not the low-mid drone: 400 Hz-7 kHz at least 6 dB over 120-400 Hz
        l, r = HITS[0, int(s * SR):int((s + L) * SR)], HITS[1, int(s * SR):int((s + L) * SR)]; w = 1 - np.corrcoef(l, r)[0, 1]
        cand.append((p + 3.0 * w, s))
    cand.sort(reverse=True); out = []
    for sc, s in cand:
        if all(abs(s - o) >= L for _, o in out): out.append((sc, s))
        if len(out) >= k: break
    return out
def band_ms(x, lo, hi): return (flt(x.mean(0), 'bandpass', [lo, hi]) ** 2).mean()
def pick_window(bed, t0, t1, L, key, step=0.25):
    best = None
    for s in np.arange(t0, t1 - L, step):
        v = key(bed[:, int(s * SR):int((s + L) * SR)])
        if best is None or v > best[0]: best = (v, s)
    return best
def steadiness(x):
    """Steady, low, and unpulsed: low centroid, small spread of the 100 ms level."""
    m = x.mean(0); e = env_db(flt(m, 'lowpass', 400), 0.1, 0.1); F = np.abs(np.fft.rfft(m * np.hanning(m.size))) ** 2; f = np.fft.rfftfreq(m.size, 1 / SR)
    return -(e.std() * 4 + (f * F).sum() / F.sum() / 40.0)
WH = pick_whooshes(); print('whoosh windows picked (hits_bed, 2.2 s, score dB):', ', '.join(f'{s:.2f}s ({sc:.1f})' for sc, s in WH))
CREEP_T = pick_window(BH, 38.0, 56.0, 4.0, steadiness)[1]
GROAN_T = pick_window(BH, 56.0, 90.0, 9.0, lambda x: 10 * np.log10(band_ms(x, 120, 500) / (band_ms(x, 1500, 6000) + 1e-12)) + 0.0, 0.5)[1]
print(f'black-hole bed: creep (steadiest low window) {CREEP_T:.2f}-{CREEP_T + 4:.2f} s; groan (most 120-500 Hz) {GROAN_T:.2f}-{GROAN_T + 9:.2f} s; wind/suction 86.0-99.4 s (cut at 96.0)')
BOOM_T = 4.02            # clean boom (39 Hz + 116 Hz): onset; peak at +0.04
CLANG_T = 6.03           # 3.0 kHz metal cluster
BURSTS = [2.03, 10.03, 15.02, 3.02, 11.02]     # 2.7 kHz (x3) and 4.2 kHz (x2) warp bursts, onset times
SIZZLE = (33.0, 38.9); HUM = (41.0, 45.8); PING_T = [38.99, 30.99, 55.0]
print(f'slices: boom {BOOM_T}s clang {CLANG_T}s bursts {BURSTS} sizzle {SIZZLE} hum {HUM} spark pings {PING_T} (laser_bed)')

# ------------------------------------------------------------------ rooms (synthetic impulse responses, stereo)
def make_ir(rt, predelay, hf_ratio, hf_cut, seed, hp=None):
    g = np.random.default_rng(seed); n = int((predelay + rt * 1.15) * SR); t = tt(n); out = []
    for ch in range(2):
        nz = g.standard_normal(n); lo = flt(nz, 'lowpass', 1500, 2); hi = flt(nz - lo, 'lowpass', hf_cut, 2)
        ir = lo * np.exp(-6.9078 * t / rt) + 0.7 * hi * np.exp(-6.9078 * t / (rt * hf_ratio)); ir *= np.minimum(1.0, t / 0.008) ** 2
        if hp: ir = flt(ir, 'highpass', hp, 2)
        ir = np.concatenate([np.zeros(int(predelay * SR)), ir])[:n]; out.append(ir / np.sqrt(np.sum(ir ** 2)))
    return out
IRS = dict(room=make_ir(0.45, 0.004, 0.45, 6500, 5), hall=make_ir(1.9, 0.02, 0.55, 8000, 9, hp=60), big=make_ir(3.2, 0.03, 0.5, 6000, 13, hp=40))
BUS_IR = dict(beams='room', whoosh='hall', warp='hall', impact='hall', blackhole='big', floor='big')
BUSES = {k: dict(dry=np.zeros((2, N), np.float32), send=np.zeros(N, np.float32)) for k in BUS_IR}
LOG = []
def put(bus, t, y, pre=0.0, send=0.0):
    """Add y (2,n) (or 1-D mono) to a bus so that sample `pre` seconds into y lands on t."""
    if y.ndim == 1: y = np.stack([y, y])
    i0 = int(round((t - pre) * SR)); s0 = 0
    if i0 < 0: s0 = -i0; i0 = 0
    i1 = min(N, i0 + y.shape[1] - s0)
    if i1 <= i0: return
    ys = y[:, s0:s0 + i1 - i0]; BUSES[bus]['dry'][:, i0:i1] += ys; BUSES[bus]['send'][i0:i1] += ys.mean(0) * send
def place(bus, kind, t, y, off=None, target=None, floor=None, ref=(-0.25, 0.5), win=0.1, pre=0.0, send=0.1, pan=None, slice_txt=''):
    """Scale y so its loudest `win` is (K-weighted music level around t) - off dB (or `target`), never below `floor`; place it."""
    mref = music_k(t + ref[0], t + ref[1]); tg = target if target is not None else mref - off
    if floor is not None: tg = max(tg, floor)
    if pan is not None:
        gl, gr = pan_gains(pan); y = y * np.array([[gl], [gr]]) if np.ndim(gl) == 0 else y * np.stack([gl, gr])
    y = y * db(tg - kpk(y, win)); put(bus, t, y, pre, send)
    LOG.append((kind, t, slice_txt, mref, tg, float(20 * np.log10(np.abs(y).max() + 1e-12))))

# ------------------------------------------------------------------ sounds
def boom(dur=1.9, speed=1.0, tail=0.9, lp=None, t0=BOOM_T):
    """The sub boom: 39 Hz note + 116 Hz third. Returns (y, pre) with the attack peak `pre` s into y."""
    y = seg(HITS, t0 - 0.02, t0 + dur / speed + 0.05, 0.002, 0.01); y = spd(y, speed) if speed != 1 else y
    n = y.shape[1]; t = tt(n); y = y * np.where(t < dur - tail, 1.0, 0.5 * (1 + np.cos(np.pi * np.clip((t - (dur - tail)) / tail, 0, 1))))
    if lp: y = flt(y, 'lowpass', lp, 4)
    return y, 0.05 / speed
def clang(speed, dur=2.2):
    """Deep metal: the 3 kHz cluster dropped by `speed` (0.5 = an octave, 0.25 = two) so it rings long and low."""
    y = spd(seg(HITS, CLANG_T - 0.01, CLANG_T + dur * speed + 0.05, 0.001, 0.02), speed); n = y.shape[1]; t = tt(n)
    return y * np.minimum(1, t / 0.002) * np.exp(-t / (1.6 * dur / 4)), 0.012 / speed
def peak_pre(y, win=0.012):
    """Seconds from the start of y to its loudest point (the zips and bursts peak ~80 ms after their onset)."""
    return int(np.argmax(uniform_filter1d((y ** 2).mean(0), int(win * SR)))) / SR
def snd_release(k):
    sp = [(0.92, 0.50, 0.25), (0.82, 0.45, 0.22), (1.0, 0.55, 0.28), (0.88, 0.6, 0.3)][k % 4]
    b, pb = boom(1.5, sp[0], 0.9, lp=190); c1, p1 = clang(sp[1], 2.0); c2, p2 = clang(sp[2], 2.4); n = max(b.shape[1], int((pb + 2.6) * SR)); y = np.zeros((2, n))
    for sig, p, g in ((b, pb, 0.6), (c1, p1, 2.2), (c2, p2, 2.6)):
        i = int(round((pb - p) * SR)); i = max(i, 0); m = min(sig.shape[1], n - i); y[:, i:i + m] += sig[:, :m] * g
    return y, pb
def snd_thud(sp):
    """Soft heavy thud: the boom's attack and first beat of the note, round and short."""
    y, pre = boom(0.55, sp, 0.4, lp=210); t = tt(y.shape[1]); return y * np.exp(-t / 0.15), pre
def snd_warp_in(on, speed):
    """Rising zip into the arrival: the burst's own decay reversed (it swells up into the attack), then the burst forward."""
    b = seg(HITS, on - 0.004, on + 0.62, 0.0005, 0.03); b = spd(b, speed) if speed != 1 else b; fwd = b[:, :int(0.62 * SR / speed)]
    r_n = int(0.5 * SR / speed); rev = fwd[:, :r_n][:, ::-1] * np.sin(np.linspace(0, np.pi / 2, r_n)) ** 1.5
    y = np.concatenate([rev, fwd], 1); return edge(y, 0.01, 0.02), r_n / SR + peak_pre(fwd)
def snd_warp_out(on):
    """Sharp zip away: the bright burst read faster and faster (pitch glide up), short, dry."""
    b = seg(HITS, on - 0.004, on + 0.9, 0.0005, 0.01); n = int(0.42 * SR); u = np.arange(n) / n
    y = vread(b, 1.0 + 1.5 * u ** 1.4); t = tt(n); y = y * np.exp(-t / 0.13) * (1 - sstep((t - 0.36) / 0.06))
    return edge(y, 0.0005, 0.01), peak_pre(y)
def snd_whoosh(src_t, total, t_peak, sig_rise, sig_fall, sp0, sp1, pan0, pan1, hp_f=180, lp_f=None, dop_w=0.3):
    """Heavy whoosh from a picked hits_bed window: de-chopped, doppler (varispeed falling through the peak), asymmetric swell on the
    peak, stereo pan sweep. Returns (y (2,n), pre) with the loudest point `pre` s into y."""
    n = int(total * SR); t = tt(n); src = flt(seg(HITS, src_t, src_t + 2.2, 0.01, 0.01), 'highpass', hp_f, 4)
    src = np.concatenate([src, src[:, ::-1]], 1)                                  # palindrome: long enough for any slowdown, no seam click
    rate = sp0 + (sp1 - sp0) * sstep((t - t_peak) / dop_w + 0.5); y = vread(src, rate)
    y = level_flat(y); g = np.where(t < t_peak, np.exp(-0.5 * ((t - t_peak) / sig_rise) ** 2), np.exp(-0.5 * ((t - t_peak) / sig_fall) ** 2))
    y = y * g * (1 - sstep((t - (total - 0.15)) / 0.15))
    if lp_f: y = flt(y, 'lowpass', lp_f, 2)
    p = pan0 + (pan1 - pan0) * sstep((t - (t_peak - 0.9 * sig_rise * 2)) / (1.8 * (sig_rise + sig_fall)))
    gl, gr = pan_gains(p); return edge(y * np.stack([gl, gr]) * 0.7071, 0.02, 0.05), t_peak

# ------------------------------------------------------------------ cue sheet -> sounds
print('\nplacing cues ...')
PAN_SHIP = [-0.35, 0.35, 0.0]
def cls_at(t):
    for s in SHOTS:
        if s['start'] - 1e-6 <= t < s['start'] + s['dur']:
            nm = s['name']; return 'inside' if (nm in INSIDE or nm.startswith('pov')) else 'close' if nm in CLOSE else 'wide' if nm in WIDE else 'unknown'
    return 'unknown'
unk = sorted({s['name'] for s in SHOTS if cls_at(s['start'] + 1e-3) == 'unknown'})
if unk: print('  [note] shots not classified as close/inside/wide (treated as medium):', unk)

# ---- beams: the laser bed gated under every beam cue ------------------------------------------------------------------
BEAMS = C('beam')
if BEAMS:
    T0 = max(0.0, min(b['t'] for b in BEAMS) - 0.6); T1 = min(DUR, max(b['until'] for b in BEAMS) + 1.4); nb = int((T1 - T0) * SR); tb = T0 + tt(nb)
    FS = 1000
    def gate_curve(ivs):
        n = int((T1 - T0) * FS) + 2; m = np.zeros(n)
        for a, b in ivs: m[max(int((a - T0) * FS), 0):int((b - T0) * FS) + 1] = 1.0
        ca, cr = 1 - np.exp(-1 / (0.011 * FS)), 1 - np.exp(-1 / (0.070 * FS)); g = np.zeros(n); cur = 0.0     # attack ~30 ms, release ~200 ms
        for i in range(n): cur += (m[i] - cur) * (ca if m[i] > cur else cr); g[i] = cur
        return np.interp(tb - T0, np.arange(n) / FS, g)
    def smooth_curve(f, w=0.25): return uniform_filter1d(np.array([f(t) for t in T0 + np.arange(int((T1 - T0) * FS) + 2) / FS]), int(w * FS), mode='nearest')
    def on_grid(v): return np.interp(tb - T0, np.arange(v.size) / FS, v)
    off_cls = on_grid(smooth_curve(lambda t: BEAM_OFF[cls_at(t)]))                       # dB under the music, by shot class
    wide_w = on_grid(smooth_curve(lambda t: 1.0 if cls_at(t) == 'wide' else 0.0, 0.3))   # 1 in wide shots: the beam loses its highs
    mus_sm = mk_sm[int(T0 * SR):int(T0 * SR) + nb]
    sizz = flt(seg(LASER, *SIZZLE), 'highpass', 150); hum = flt(seg(LASER, *HUM), 'bandpass', [70, 900])
    eng_src = flt(spd(sizz, 1.15), 'highpass', 2200); hiss_lo = flt(spd(sizz, 1.6), 'bandpass', [2800, 6500]); hiss_hi = flt(spd(sizz, 1.9), 'highpass', 6500)
    tex_cache = {}
    def texture(ship, kind):
        key = (ship, kind)
        if key not in tex_cache:
            if kind == 'cut':
                y = norm_k(norm_k(loop_fill(sizz, nb, 0.35, 2.1 * ship)) + 0.45 * norm_k(loop_fill(hum, nb, 0.4, 1.7 * ship)))
            elif kind == 'engrave': y = norm_k(loop_fill(eng_src, nb, 0.3, 1.3 * ship))
            else: y = norm_k(loop_fill(sizz, nb, 0.35, 0.9 * ship))
            tex_cache[key] = y
        return tex_cache[key]
    ships = sorted({b.get('ship', 0) for b in BEAMS}); act = np.zeros(nb); parts = []
    for s in ships:
        for kind in ('cut', 'engrave', 'sweep'):
            ivs = [(b['t'], b['until']) for b in BEAMS if b.get('ship', 0) == s and b.get('kind', 'cut') == kind]
            if not ivs: continue
            g = gate_curve(ivs); act += g; parts.append((s, kind, ivs, g))
    nfac = np.maximum(act, 1.0) ** -0.5                                                   # three ships at once: +0.9 dB (power), not +4.8
    beam_sum = np.zeros((2, nb))
    for s, kind, ivs, g in parts:
        add = BEAM_KIND_ADD[kind]; amp = db(mus_sm - off_cls - add) * g * nfac; pan = PAN_SHIP[s % 3]
        if kind == 'sweep':
            # fast hiss: the gated sizzle read 1.6x/1.9x faster, its band sweeping up (low -> high crossfade) across each sweep, panned across
            lo_, hi_ = norm_k(loop_fill(hiss_lo, nb, 0.25, 0.7 * s)), norm_k(loop_fill(hiss_hi, nb, 0.25, 0.4 * s)); y = np.zeros((2, nb)); pw = np.full(nb, pan)
            for a, b in ivs:
                w = sstep((tb - a) / max(b - a, 0.1)); y += (lo_ * (1 - w) + hi_ * w * 0.8) * ((tb >= a - 0.1) & (tb <= b + 0.4))
                d = 1.0 if s % 2 == 0 else -1.0; pw = np.where((tb >= a - 0.1) & (tb <= b + 0.4), d * (-0.8 + 1.6 * np.clip((tb - a) / max(b - a, 0.1), 0, 1)), pw)
            gl, gr = pan_gains(pw); y = y * np.stack([gl, gr])
        else:
            y = texture(s, kind); gl, gr = pan_gains(pan); y = y * np.array([[gl], [gr]])
            if kind == 'cut': y = y * (1 - wide_w) + flt(y, 'lowpass', 4200, 2) * wide_w
        beam_sum += y * amp
    i0 = int(T0 * SR); BUSES['beams']['dry'][:, i0:i0 + nb] += beam_sum; BUSES['beams']['send'][i0:i0 + nb] += beam_sum.mean(0) * 0.08
    # ignition transient: a short bright crack (the laser bed's spark ping) at every beam start, softer on a re-strike
    last_end = {}
    for b in sorted(BEAMS, key=lambda q: q['t']):
        s, kind, t = b.get('ship', 0), b.get('kind', 'cut'), b['t']
        if kind != 'sweep':
            tp = PING_T[s % 3]; ping = flt(seg(LASER, tp - 0.01, tp + 0.2, 0.0005, 0.04), 'highpass', 700); ping = spd(ping, [1.0, 1.15, 0.88][s % 3])
            ping = ping * np.exp(-tt(ping.shape[1]) / 0.06); lvl = mus_sm[int((t - T0) * SR)] - off_cls[int((t - T0) * SR)] - BEAM_KIND_ADD[kind]
            re = t - last_end.get(s, -9) < 0.25; place('beams', 'beam-ignition', t, ping, target=lvl + OFF['strike'] - (5 if re else 0), pre=0.01, win=0.05, pan=PAN_SHIP[s % 3], send=0.1,
                                                         slice_txt=f'laser {tp:.2f}s ping x{[1.0, 1.15, 0.88][s % 3]}' + (' re-strike' if re else ''))
        last_end[s] = b['until']
    BEAM_REPORT = [(b, cls_at(b['t'])) for b in sorted(BEAMS, key=lambda q: q['t'])]
else: BEAM_REPORT = []

# ---- pass / logoPass: the heaviest whooshes ------------------------------------------------------------------------------
for c in C('pass'):
    y, pre = snd_whoosh(WH[0][1], 2.7, 1.45, 0.6, 0.62, 0.85, 0.62, -0.35, 0.35)
    place('whoosh', 'pass', c['t'], y, off=OFF['pass_'], ref=(-0.3, 0.5), win=0.12, pre=pre, send=0.14, slice_txt=f'hits {WH[0][1]:.2f}-{WH[0][1] + 2.2:.2f}s whoosh, doppler 0.85->0.62, dechopped')
for c in C('logoPass'):
    y, pre = snd_whoosh(WH[1][1], 2.6, 1.4, 0.5, 0.55, 0.95, 0.75, -0.95, 0.95)
    place('whoosh', 'logoPass', c['t'], y, off=OFF['logopass'], ref=(-0.2, 0.5), win=0.12, pre=pre, send=0.14, slice_txt=f'hits {WH[1][1]:.2f}-{WH[1][1] + 2.2:.2f}s whoosh, L->R, doppler 0.95->0.75')

# ---- warps --------------------------------------------------------------------------------------------------------------
for c in C('warpIn'):
    s = c.get('ship', 0); on = BURSTS[s % 3]; sp = [1.0, 0.92, 1.1][s % 3]; y, pre = snd_warp_in(on, sp)
    place('warp', f'warpIn#{s}', c['t'], y, off=OFF['warpin'], ref=(-0.3, 0.4), win=0.08, pre=pre, pan=PAN_SHIP[s % 3], send=0.2, slice_txt=f'hits burst {on:.2f}s x{sp} (reversed rise + burst)')
for c in C('warpOut'):
    s = c.get('ship', 0); on = BURSTS[3 + (s % 2)]; y, pre = snd_warp_out(on)
    place('warp', f'warpOut#{s}', c['t'], y, off=OFF['warpout'], ref=(-0.2, 0.4), win=0.05, pre=pre, pan=PAN_SHIP[s % 3], send=0.15, slice_txt=f'hits burst {on:.2f}s read 1->2.5x (zip up)')

# ---- release: deep metallic clang/boom per slab; punch: soft thuds, one per beat at most -------------------------------------
PIECE_PAN = {'top': 0.0, 'bottom': 0.0, 'right': 0.45, 'left': -0.45}
for k, c in enumerate(sorted(C('release'), key=lambda q: q['t'])):
    y, pre = snd_release(k); place('impact', f'release:{c.get("piece", k)}', c['t'], y, off=OFF['release'], ref=(0.0, 0.7), win=0.12, pre=pre, pan=PIECE_PAN.get(c.get('piece'), 0.0), send=0.22,
                                    slice_txt=f'hits boom {BOOM_T:.2f}s + clang {CLANG_T:.2f}s (x.5, x.25)')
punches = sorted(C('punch'), key=lambda q: q['t']); kept = []; seen = set()
for c in punches:
    key = int(np.floor((c['t'] - (BEAT0 - BEAT / 2)) / BEAT))
    if key in seen: continue
    seen.add(key); kept.append(c)
for k, c in enumerate(kept):
    sp = [1.25, 1.45, 1.35, 1.55][k % 4]; y, pre = snd_thud(sp)
    place('impact', 'punch', c['t'], y, off=OFF['punch'], ref=(0.0, 0.4), win=0.1, pre=pre, pan=0.22 * (1 if k % 2 else -1), send=0.12, slice_txt=f'hits boom {BOOM_T:.2f}s short x{sp}')
if punches: print(f'  punch: {len(punches)} cues -> {len(kept)} thuds (one per beat at most)')

# ---- black hole: creep + tremor, dark-hit boom, descent (groan + wind), spiral, date, suction, tail ----------------------------
PULL_T = (C('pull') or C('logoPass') or [None])[0]; PULL_T = PULL_T['t'] if PULL_T else None
CUT_T = (C('dateSuck') or [None])[0]; CUT_T = CUT_T['until'] if CUT_T else None
for c in C('tremor'):
    t0, t1 = c['t'], c['until']; n = int((t1 - t0 + 0.9) * SR); t = tt(n) - 0.15; u = np.clip(t / (t1 - t0), -0.1, 1.5)
    creep = norm_k(loop_fill(flt(seg(BH, CREEP_T, CREEP_T + 4.0, 0.05, 0.05), 'lowpass', 380, 4), n, 0.5, 0.0))
    lev = REF + np.interp(u, [-0.1, 0.0, 0.5, 0.8, 1.0, 1.25, 1.5], [-58, -47, -37, -29, -22, -22, -40])
    ph = 2 * np.pi * np.cumsum(3.5 + 6.0 * sstep(np.clip(u, 0, 1))) / SR; am = 1 + 0.30 * np.sin(ph) * sstep(np.clip(u * 1.5, 0, 1)) + 0.12 * np.sin(1.7 * ph + 1.0) * sstep(np.clip(u, 0, 1))
    y = creep * db(lev) * am * edge(np.ones(n), 0.05, 0.3); put('blackhole', t0 - 0.15, y, 0.0, 0.2)
    LOG.append(('tremor-creep', t0, f'blackhole {CREEP_T:.2f}-{CREEP_T + 4:.2f}s lowpass 380, AM 3.5->9.5 Hz', music_k(t0, t1), REF - 22.0, float(20 * np.log10(np.abs(y).max() + 1e-12))))
for c in C('pull'):
    y, pre = boom(2.4, 0.92, 1.4, lp=240); place('impact', 'pull', c['t'], y, off=OFF['pull'], ref=(0.0, 0.5), win=0.15, pre=pre, send=0.25, slice_txt=f'hits boom {BOOM_T:.2f}s x0.92 (36 Hz), under the score hit')
for c in C('spiral'):
    dur = c['until'] - c['t']; n = int((dur + 0.5) * SR); t = tt(n); u = np.clip(t / dur, 0, 1.4)
    src = flt(seg(BH, 92.0, 94.0), 'bandpass', [600, 5200], 4); src = np.concatenate([src, src[:, ::-1]], 1); y = level_flat(vread(src, 0.9 + 0.7 * np.clip(u, 0, 1)))
    y = y * np.where(t < dur, np.clip(u, 0, 1) ** 2.2, np.exp(-(t - dur) / 0.09)); ph = 2 * np.pi * np.cumsum(2.0 + 9.0 * np.clip(u, 0, 1) ** 2) / SR
    gl, gr = pan_gains(0.85 * np.sin(ph)); y = edge(y * np.stack([gl, gr]) * 0.7071, 0.01, 0.1)
    place('whoosh', 'spiral', c['t'], y, off=OFF['spiral'], ref=(dur * 0.4, dur + 0.15), win=0.1, pre=0.0, send=0.18, slice_txt='blackhole 92-94s wind, rotating pan, varispeed 0.9->1.6')
for c in C('date'):
    th, pre = snd_thud(1.05); cl, pc = clang(0.7, 0.9); n = th.shape[1]; y = th.copy(); i = max(int(round((pre - pc) * SR)), 0); m = min(cl.shape[1], n - i); y[:, i:i + m] += 0.5 * cl[:, :m]
    place('impact', 'date', c['t'], y, off=OFF['date'], ref=(0.0, 0.5), win=0.1, pre=pre, send=0.25, slice_txt=f'hits boom {BOOM_T:.2f}s short + clang x0.7 (a soft tick)')
for c in C('dateSuck'):
    t1 = c['until']; dur = 1.35; n = int(dur * SR); t = tt(n); u = t / dur
    src = flt(seg(HITS, WH[2][1], WH[2][1] + 2.2, 0.01, 0.01), 'highpass', 220, 4)[:, ::-1]; src = np.concatenate([src, src[:, ::-1]], 1)     # reversed: swells into its end
    y = level_flat(vread(src, 0.7 + 1.0 * u ** 1.3)) * (u ** 2.4); gl, gr = pan_gains(0.5 * np.sin(2 * np.pi * np.cumsum(1.5 + 7 * u ** 2) / SR))
    y = edge(y * np.stack([gl, gr]) * 0.7071, 0.05, 0.004); place('whoosh', 'dateSuck', t1, y, off=OFF['suction'], ref=(-0.5, 0.0), win=0.1, pre=dur, send=0.2,
                                                                    slice_txt=f'hits whoosh {WH[2][1]:.2f}s reversed, varispeed 0.7->1.7 (suction swell, cut on the date)')
    th, pre = snd_thud(0.95); place('impact', 'dateSuck-gulp', t1, th, off=OFF['gulp'], ref=(-0.6, 0.0), win=0.1, pre=pre, send=0.25, slice_txt='hits boom short x0.95 (the date is gone)')
if PULL_T is not None:
    cut = CUT_T if CUT_T is not None else PULL_T + 9.5; span = cut - PULL_T; BCUT = 96.0
    wind = flt(seg(BH, BCUT - span - 0.3, 99.35, 0.05, 0.02), 'highpass', 90, 4); wt0 = PULL_T - 0.3; tw = wt0 + tt(wind.shape[1])   # bed 96.0 s lands on `cut`; its decay tail runs on
    steady = (tw >= PULL_T) & (tw <= cut - 0.3); wind = wind * db(-kms(wind[:, steady]))
    idx = np.clip(((tw * SR).astype(int)), 0, N - 1); frac = np.clip((tw - PULL_T) / span, 0, 1); off_w = OFF['wind0'] + (OFF['wind1'] - OFF['wind0']) * frac
    lev = mk_sm[np.minimum(idx, int(cut * SR))] - off_w; lev = np.maximum(lev, REF - 52)
    y = wind * db(lev) * sstep((tw - wt0) / 0.5); put('blackhole', wt0, y, 0.0, 0.2)
    LOG.append(('descent-wind', PULL_T, f'blackhole {BCUT - span - 0.3:.1f}-99.35s (cut at 96.0 on the date suction), HP 90', music_k(PULL_T, cut), float(lev[steady].mean()), float(20 * np.log10(np.abs(y).max() + 1e-12))))
    gl = int((span + 0.9) * SR); groan = norm_k(loop_fill(flt(seg(BH, GROAN_T, GROAN_T + 9.0, 0.05, 0.05), 'bandpass', [45, 460], 4), gl, 0.8, 0.0)); tg = tt(gl)
    glev = np.array([mk_sm[min(int((PULL_T + x) * SR), N - 1)] for x in tg[::480]]); glev = np.interp(tg, tg[::480], glev) - OFF['groan']
    y = groan * db(np.maximum(glev, REF - 50)) * sstep(tg / 0.7) * (1 - sstep((tg - (span - 0.5)) / 1.3)); put('blackhole', PULL_T, y, 0.0, 0.2)
    LOG.append(('descent-groan', PULL_T, f'blackhole {GROAN_T:.1f}-{GROAN_T + 9:.1f}s band 45-460 Hz', music_k(PULL_T, cut), float(glev.mean()), float(20 * np.log10(np.abs(y).max() + 1e-12))))
    fn = int((DUR - (cut - 0.4)) * SR)                                                  # the floor: a faint rumble under the last seconds, no digital silence
    fl = norm_k(loop_fill(flt(seg(BH, CREEP_T, CREEP_T + 4.0, 0.05, 0.05), 'lowpass', 240, 4), fn, 0.5, 0.7)) * db(REF - 34.0) * sstep(tt(fn) / 1.4)
    put('floor', cut - 0.4, fl, 0.0, 0.0)
    LOG.append(('floor', cut - 0.4, 'blackhole creep window lowpass 240 (faint rumble to the end)', music_k(cut, DUR), REF - 34.0, float(20 * np.log10(np.abs(fl).max() + 1e-12))))
# the film fades out over its last 1.6 s: the black hole fades with it (to a floor, never to digital zero)
FADE = 1.6; fade_g = 1.0 - 0.5 * sstep((tt(N) - (DUR - FADE)) / FADE)
for b in ('blackhole', 'floor'): BUSES[b]['dry'] *= fade_g.astype(np.float32); BUSES[b]['send'] *= fade_g.astype(np.float32)

# ------------------------------------------------------------------ reverb, climax-chord cap, assemble
print('reverb ...')
def conv(x, ir): return fftconvolve(x.astype(np.float64), ir)[:N]
TOT = {}
for b, d in BUSES.items():
    ir = IRS[BUS_IR[b]]; TOT[b] = d['dry'].astype(np.float64) + np.stack([conv(d['send'], ir[0]), conv(d['send'], ir[1])])
fx = sum(TOT.values()); fx_k = k_weight(fx); fxms = (fx_k ** 2).mean(0)
# b80 climax chord stays clean: in the chord window no effect may sit louder than (music - CHORD_CAP) dB; reduce the effects bus there if it does
hop = int(0.05 * SR); cap = np.ones(N); worst = -99.0
if C('beam') or True:
    a0, a1 = int(CHORD_T0 * SR), int(min(CHORD_T1, DUR) * SR); nbk = (a1 - a0) // hop; cg = np.zeros(nbk)
    for i in range(nbk):
        s = slice(a0 + i * hop, a0 + (i + 1) * hop); fd = 10 * np.log10(uniform_filter1d(fxms[s], hop).max() + 1e-12); md = 10 * np.log10(mk[max(s.start - hop * 3, 0):s.stop + hop * 3].mean() + 1e-12)
        over = fd - (md - CHORD_CAP); cg[i] = -max(over, 0.0); worst = max(worst, over)
    cg = uniform_filter1d(minimum_filter1d(cg, 5, mode='nearest'), 4, mode='nearest'); cap[a0:a0 + nbk * hop] = np.repeat(db(cg), hop)
    cap = uniform_filter1d(cap, int(0.05 * SR))
print(f'  chord cap: worst excess over (music - {CHORD_CAP:.0f} dB) before the cap = {worst:+.1f} dB' + ('  -> effects pulled down there' if worst > 0 else '  -> no reduction needed'))
for b in TOT: TOT[b] = TOT[b] * cap
fx = sum(TOT.values()); mix = music + fx
assert np.isfinite(mix).all(), 'NaN/inf in the mix'

# ------------------------------------------------------------------ master
def limit(x, ceil_db, look=0.006, rel=0.12):
    ceil = db(ceil_db); req = np.minimum(1.0, ceil / (np.abs(x).max(0) + 1e-12)); B = 24
    nbl = int(np.ceil(N / B)); rb = np.concatenate([req, np.ones(nbl * B - N)]).reshape(nbl, B).min(1)
    la = int(np.ceil(look * SR / B)) + 1; g = minimum_filter1d(rb, 2 * la + 1, mode='nearest'); a = np.exp(-B / (rel * SR)); out = np.empty(nbl); cur = 1.0
    for i in range(nbl):
        cur = g[i] if g[i] < cur else cur + (1.0 - cur) * (1 - a); out[i] = min(cur, g[i])
    return uniform_filter1d(np.repeat(out, B)[:N], int(look * SR) + 1, mode='nearest')
print('\nmaster ...')
lu_raw = lufs(mix); G = db(A.lufs - lu_raw); print(f'  mix loudness before master gain: {lu_raw:.2f} LUFS -> gain {20 * np.log10(G):+.2f} dB   (score alone {lufs(music):.2f} LUFS, effects alone {lufs(fx):.2f} LUFS)')
ceil_db = A.ceiling - 0.35
for it in range(6):
    gl_ = limit(mix * G, ceil_db); out = mix * G * gl_; lu = lufs(out); tp = true_peak(out)
    if tp > A.ceiling + 0.02: ceil_db -= (tp - A.ceiling) + 0.05; continue
    if abs(lu - A.lufs) > 0.2: G *= db(A.lufs - lu); continue
    break
print(f'  limiter: max gain reduction {20 * np.log10(gl_.min() + 1e-12):.2f} dB, loudness {lu:.2f} LUFS, true peak {tp:.2f} dBTP')
def w16(path, x):
    d = (rng.random(x.shape) - rng.random(x.shape)) / 32768.0
    wavfile.write(path, SR, np.clip(np.round((x + d) * 32767.0), -32768, 32767).astype(np.int16).T)
os.makedirs(os.path.dirname(os.path.abspath(A.out)), exist_ok=True); w16(A.out, out); print('wrote', A.out)
STEM = {'music': music, 'beams': TOT['beams'], 'whoosh': TOT['whoosh'], 'warps': TOT['warp'], 'impacts': TOT['impact'], 'blackhole': TOT['blackhole'] + TOT['floor']}
if A.stems:
    os.makedirs(A.stems, exist_ok=True)
    for nm, x in STEM.items(): wavfile.write(os.path.join(A.stems, f'ashen_{nm}.wav'), SR, (x * G * gl_).T.astype(np.float32))
    print('stems ->', A.stems, '(float32, same master gain and limiter: they sum to the master)')

# ------------------------------------------------------------------ reports and checks
def rdb(x): return 10 * np.log10((x ** 2).mean() + 1e-14)
def segm(x, a, b): return x[:, int(max(a, 0) * SR):int(min(b, DUR) * SR)]
print('\n=== cue -> slice -> level (pre-master dB, K-weighted per-channel mean square of the loudest window; under = music around the cue - fx) ===')
print(f'{"cue":16s} {"t":>7s} {"music":>7s} {"fx":>7s} {"under":>6s} {"peak":>6s}  slice')
for k, t, sl, mref, tg, pk in LOG:
    if A.quiet and k == 'beam-ignition': continue
    print(f'{k:16s} {t:7.3f} {mref:7.1f} {tg:7.1f} {mref - tg:6.1f} {pk:6.1f}  {sl}')
if BEAM_REPORT:
    print('--- beams (sustained texture, measured on the finished beam bus; total of the ships active at that time, K-weighted) ---')
    bb = TOT['beams']; bm = {}
    for b, cl in BEAM_REPORT:
        a, e = b['t'] + 0.04, max(b['until'] - 0.02, b['t'] + 0.06); ia, ie = int(a * SR), int(e * SR)
        fxd = 10 * np.log10((k_weight(bb[:, ia:ie]) ** 2).mean() + 1e-14); md = music_k(a, e); bm.setdefault((cl, b.get('kind', 'cut')), []).append(md - fxd)
    for (cl, kind), v in sorted(bm.items()): print(f'  beam {kind:8s} in {cl:7s} shots: {len(v):2d} cues, under the music {np.mean(v):5.1f} dB (min {min(v):.1f}, max {max(v):.1f})')
print('\n=== per shot: music vs effects in the master (K-weighted dB) ===')
FXG = fx * G * gl_; MUG = music * G * gl_
for s in SHOTS:
    a, b = s['start'], s['start'] + s['dur']; fz = k_weight(segm(FXG, a, b)); mz = k_weight(segm(MUG, a, b))
    print(f'  {s["name"]:8s} {a:6.2f}-{b:6.2f}  music {10 * np.log10((mz ** 2).mean() + 1e-14):6.1f}  fx {10 * np.log10((fz ** 2).mean() + 1e-14):6.1f}  fx under music {10 * np.log10((mz ** 2).mean() + 1e-14) - 10 * np.log10((fz ** 2).mean() + 1e-14):5.1f} dB')
print(f'\nMASTER: {lu:.2f} LUFS integrated, true peak {tp:.2f} dBTP, sample peak {np.abs(out).max():.4f}, length {out.shape[1]} samples = {out.shape[1] / SR:.3f} s (film {DUR:.3f} s), 48 kHz stereo 16 bit')
print('\n=== checks ===')
q = np.round(out.T * 32767).astype(np.int16)
print(f'clipping: samples at full scale = {int((np.abs(q) >= 32767).sum())}; true peak {tp:.2f} dBTP ({"ok" if tp <= A.ceiling + 0.05 else "OVER"})')
print(f'length: {"exactly the film" if out.shape[1] == N else "DIFFERENT"} ({out.shape[1]} vs {N} samples)')
L = int(4 * SR); xc = fftconvolve(out[0, :L], music[0, :L][::-1]); lag = int(np.argmax(xc)) - (L - 1)
print(f'alignment: master vs score cross-correlation lag = {lag} samples ({"score at its own times" if lag == 0 else "MISALIGNED"})')
w = int(0.25 * SR); bad = []; zero = 0
for i in range(0, N - w, w // 2):
    r = rdb(out[:, i:i + w])
    if r < -60: bad.append((i / SR, r))
    if not np.any(q[i:i + w]): zero += 1
print(f'silence scan (0.25 s windows below -60 dBFS): {len(bad)}' + ('' if not bad else '  at ' + ', '.join(f'{a:.2f}s({b:.0f})' for a, b in bad[:12])) + f';  all-zero windows: {zero};  last 0.25 s: {rdb(out[:, -w:]):.1f} dBFS, last sample {np.abs(out[:, -1]).max() * 32768:.1f} LSB')
a0, a1 = int(CHORD_T0 * SR), int(min(CHORD_T1, DUR) * SR); fz = (k_weight(FXG[:, a0:a1]) ** 2).mean(0); mz = (k_weight(MUG[:, a0:a1]) ** 2).mean(0); h = int(0.1 * SR)
gap = min(10 * np.log10(uniform_filter1d(mz, h)[i] + 1e-12) - 10 * np.log10(uniform_filter1d(fz, h)[i] + 1e-12) for i in range(0, fz.size, h // 2))
print(f'climax chord window {CHORD_T0:.1f}-{CHORD_T1:.1f}s: loudest effect is {gap:.1f} dB under the music (required >= {CHORD_CAP:.0f}): {"ok" if gap >= CHORD_CAP - 0.3 else "FAIL"}')
for c in C('pull'):
    ia, ie = int(c['t'] * SR), int((c['t'] + 0.6) * SR); bi = TOT['impact'] * G * gl_
    fzz = 10 * np.log10(uniform_filter1d((k_weight(bi[:, ia:ie]) ** 2).mean(0), int(0.1 * SR)).max() + 1e-12); mzz = 10 * np.log10(uniform_filter1d((k_weight(MUG[:, ia:ie]) ** 2).mean(0), int(0.1 * SR)).max() + 1e-12)
    print(f'dark-hit boom at {c["t"]:.2f}s: {mzz - fzz:.1f} dB under the score\'s own hit ({"ok" if mzz - fzz > 3 else "TOO LOUD"})')
E = np.maximum(((FXG) ** 2).mean(0), 1e-14); fails = 0; ncue = 0
def ew(a, b): i0 = int(max(a, 0) * SR); i1 = max(int(min(b, DUR) * SR), i0 + 1); return 10 * np.log10(E[i0:i1].mean() + 1e-14)
for c in CUES:
    ty = c['type']
    if ty in ('music',) or ty not in KNOWN: continue
    t = c['t']; e = ew(t - 0.1, t + 0.5 if ty not in ('tremor', 'beam', 'spiral', 'dateSuck') else c.get('until', t + 0.5)); ncue += 1
    if e < -75: fails += 1; print(f'  cue {ty} at {t:.2f}s: no effect energy ({e:.0f} dB)')
print(f'cue energy: {ncue - fails} of {ncue} cues produced effect energy at their time')
print('done.')
