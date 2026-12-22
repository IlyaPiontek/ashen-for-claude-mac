#!/usr/bin/env python3
"""ASHEN sound mix v3 (film v24, "ASHEN by Claude.ai v3"). The Artlist/Lyria score (sounds/ashen/take1.wav, 57.7 s) stays exactly as it
is in time (only its level dips 2-4 dB under the biggest moments); every effect is cut from the Artlist (Lyria 3 Pro) sound-design beds
in sounds/ashen/sfx/ (laser, hits, blackhole from v2; engines, trailer, blackhole2, metal new in v3) or, for the alarm, the scan and
the shine, built from the score's own pitch (chroma of the chord under the cue) with a metal-bed ring on top. Every effect lands
sample-accurate on its cue: the slice's own transient (or swell peak) is measured on the audio and placed on the cue time.

  python3 tools/sfxmix_ashen3.py <cues.json> <score.(wav|mp3)> <out.wav> [--stems dir] [--beds dir] [--lufs -14] [--ceiling -1]

Cue sheet (node tools/render.mjs scenes/ashen --cues -> <out>/cues.json): { duration, shots:[{name,start,dur}], cues:[{t,type,..}] }
  v2 types:  music{until} warpIn{ship,close} warpOut{ship} beam{ship,kind,until} release{piece} punch{piece} tremor{until} logoPass pass
  v3 types:  crest charge{until} braam{k} skim{until} scan{until} strafe{until} shine{until} alarm wheel burn{ship} creak{until}
             crack{until} shatter shardRain{until} suck{until} horizonStorm{until} horizon{size} dateIn dateCrack{until} dateShatter
             dateSuck{until} endFlash
A cue type the tool does not know is reported and skipped. A retimed film is a new cue sheet; nothing in the tool depends on the times
(beat grid: the score is 120 BPM: B0 = 0.1033 s, BEAT = 0.49997 s, v3 refit).
Design: FAILURE_MODES 77 (no digital silence: floor + tails, scanned), 123 (physical layers: sub + metal + air, rooms), 149 (loudness is
measured BS.1770, then a look-ahead limiter), 248/249 (beds are Lyria sound-design outputs: cut, flatten, pitch, re-envelope).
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
ap.add_argument('--ceiling', type=float, default=-1.0); ap.add_argument('--seed', type=int, default=24)
ap.add_argument('--quiet', action='store_true')
A = ap.parse_args()
rng = np.random.default_rng(A.seed)
HERE = os.path.dirname(os.path.abspath(__file__))
BEDS_DIR = A.beds or os.path.join(HERE, '..', 'sounds', 'ashen', 'sfx')

# ------------------------------------------------------------------ tunable levels (dB under the K-weighted music around the cue; negative = louder than the score)
OFF = dict(pass_whoosh=0.0, pass_boom=1.0, braam=1.0, crest_sh=3.0, crest_sub=1.0, charge=1.5, skim=5.0, warpin=2.0, warpin_far=4.0, warpout=6.0,
           release=4.0, punch=11.0, logopass=1.0, scan=6.0, strafe=2.0, shine=2.0, alarm=4.0, wheel=4.0, burn=2.0, creak=3.0, crack=3.0,
           shatter=1.0, shard=5.0, suck=3.0, storm=8.0, horizon=7.0, datein=9.0, datecrack=7.0, dateshatter=2.0, datesuck=4.0, endflash=0.0,
           engbed=14.0, tremor=0.0, strike=3.0, glint=9.0, chunk=3.5, shock=2.0, flyby=1.0, dateland=0.0)
DUCK = [('pass', 3.5), ('warpIn1', 2.5), ('warpIn0', 2.5), ('shatter', 4.0), ('endFlash', 3.0)]   # (cue, dB the score dips: b16, b28, b44, b92, b112)
BEAM_OFF = dict(close=6.0, inside=5.0, wide=13.0, unknown=10.0)     # sustained beam texture under the 1 s music level
BEAM_KIND_ADD = dict(cut=0.0, engrave=1.0, sweep=3.0)
CLOSE = {'nose1', 'kerf1', 'near2', 'fury', 'letter', 'engrave', 'sweep', 'chase3'}
INSIDE = {'pov1', 'pov2', 'pov3'}
WIDE = {'canvas', 'arrive1', 'arrive2', 'master2', 'master3', 'reveal', 'crest', 'charge', 'skim', 'swallow', 'end'}
BEAT0, BEAT = 0.1033, 0.49997                                      # the score: 120 BPM, beat 0 at 0.1033 s (v3 refit)
CHORD_T0, CHORD_T1, CHORD_CAP = 40.10, 42.09, 10.0                 # b80-b84 climax chord stays clean: nothing but the shine (and the short b80 braam) louder than (music - 10 dB)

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
def env_lin(y, w): return uniform_filter1d((y ** 2).mean(0) if y.ndim == 2 else y ** 2, max(1, int(w * SR)))
def t_onset(y, w=0.008, k=0.012, owin=None, padded=True):
    """Transient time (s) of y: the centre of the steepest 12 ms rise of its 8 ms energy envelope (dB), searched in the first `owin` seconds (all of y if None);
    y is padded with 50 ms of silence in front so that a hit that starts at sample 0 is measured the same way inside the mix. One definition for placement and check."""
    m = (y ** 2).mean(0) if y.ndim == 2 else y ** 2; pad = int(0.05 * SR) if padded else 0; m = np.concatenate([np.zeros(pad), m[:int(owin * SR)] if owin else m])
    e = 10 * np.log10(uniform_filter1d(m, max(1, int(w * SR))) + 1e-9); kk = max(1, int(k * SR)); d = e[kk:] - e[:-kk]
    return (int(np.argmax(d)) + kk / 2.0 - pad) / SR
def t_peak(y, w=0.1): return int(np.argmax(env_lin(y, w))) / SR
def stereo(y):
    return np.stack([y, y]) if y.ndim == 1 else y
def widen(y, delay=0.011):
    """Decorrelate: the right channel is the left, delayed and slightly filtered (a cheap Haas widener that keeps the transient on time on the left)."""
    d = int(delay * SR); r = np.concatenate([np.zeros(d), y[1, :-d]]) if d else y[1]; return np.stack([y[0], 0.6 * y[1] + 0.4 * r])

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
KNOWN = {'music', 'pass', 'warpIn', 'warpOut', 'beam', 'release', 'punch', 'tremor', 'logoPass', 'crest', 'charge', 'braam', 'skim', 'scan', 'strafe', 'shine',
         'alarm', 'wheel', 'burn', 'creak', 'crack', 'shatter', 'shardRain', 'suck', 'horizonStorm', 'horizon', 'dateIn', 'dateCrack', 'dateShatter', 'dateSuck', 'endFlash', 'glint', 'shock', 'flyby', 'dateLand', 'chunk'}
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
for k in ('laser', 'hits', 'blackhole', 'engines', 'trailer', 'blackhole2', 'metal'):
    b = load_audio(os.path.join(BEDS_DIR, f'{k}_bed.mp3')); BED[k] = b / np.abs(b).max(); print(f'  bed {k}: {b.shape[1] / SR:.2f} s')
LASER, HITS, BH, ENG, TRL, BH2, MET = (BED[k] for k in ('laser', 'hits', 'blackhole', 'engines', 'trailer', 'blackhole2', 'metal'))
def seg(bed, t0, t1, fa=0.004, fr=0.004): return edge(bed[:, int(t0 * SR):int(t1 * SR)].copy(), fa, fr)

# music in K-weighting: cumulative mean square for window levels, a 1 s smooth curve for the sustained beds
zk = k_weight(music); mk = (zk ** 2).mean(0); mk_cs = np.concatenate([[0], np.cumsum(mk)])
def music_k(a, b):
    i0 = int(np.clip(a * SR, 0, N - 2)); i1 = max(int(np.clip(b * SR, 1, N)), i0 + 1)
    return 10 * np.log10((mk_cs[i1] - mk_cs[i0]) / (i1 - i0) + 1e-12)
mk_sm = 10 * np.log10(uniform_filter1d(mk, SR, mode='nearest') + 1e-12)     # 1 s centred
REF = music_k(14.0, 44.0)
print(f'music K-level: drive section {REF:.1f} dB (per channel, mean square); whole score {10 * np.log10(mk.mean()):.1f} dB;  score alone {lufs(music):.2f} LUFS')
print('score K-level per 2 s (dB): ' + ' '.join(f'{int(a)}:{music_k(a, a + 2):.0f}' for a in range(0, int(DUR), 2)))

# ------------------------------------------------------------------ picking slices by their features
def env_db(x, win, hop=0.01):
    return 10 * np.log10(uniform_filter1d(x ** 2, int(win * SR))[::int(hop * SR)] + 1e-12)
def band_ms(x, lo, hi): return (flt(x.mean(0), 'bandpass', [lo, hi]) ** 2).mean()
def pick_window(bed, t0, t1, L, key, step=0.25):
    best = None
    for s in np.arange(t0, t1 - L, step):
        v = key(bed[:, int(s * SR):int((s + L) * SR)])
        if best is None or v > best[0]: best = (v, s)
    return best
def pick_whooshes(L=2.2, k=5):
    """hits_bed: windows of length L with the most 400 Hz-7 kHz energy and no boom (sub onset) inside; greedy, non-overlapping."""
    m = HITS.mean(0); hp = flt(m, 'bandpass', [400, 7000]); sub = flt(m, 'lowpass', 110)
    eh, es = env_db(hp, 0.05), env_db(sub, 0.03); el = env_db(flt(m, 'bandpass', [120, 400]), 0.05)
    boom = np.where(es[6:] - es[:-6] >= 18)[0] * 0.01 + 0.03
    cand = []
    for s in np.arange(1.0, HITS.shape[1] / SR - L - 0.1, 0.05):
        if np.any((boom > s + 0.12) & (boom < s + L)): continue
        a, b = int(s / 0.01), int((s + L) / 0.01); p = 10 * np.log10(np.mean(10 ** (eh[a:b] / 10)))
        if p - 10 * np.log10(np.mean(10 ** (el[a:b] / 10))) < 6.0: continue
        l, r = HITS[0, int(s * SR):int((s + L) * SR)], HITS[1, int(s * SR):int((s + L) * SR)]; w = 1 - np.corrcoef(l, r)[0, 1]
        cand.append((p + 3.0 * w, s))
    cand.sort(reverse=True); out = []
    for sc, s in cand:
        if all(abs(s - o) >= L for _, o in out): out.append((sc, s))
        if len(out) >= k: break
    return out
def steadiness(x):
    """Steady, low, and unpulsed: low centroid, small spread of the 100 ms level."""
    m = x.mean(0); e = env_db(flt(m, 'lowpass', 400), 0.1, 0.1); F = np.abs(np.fft.rfft(m * np.hanning(m.size))) ** 2; f = np.fft.rfftfreq(m.size, 1 / SR)
    return -(e.std() * 4 + (f * F).sum() / F.sum() / 40.0)
def onset_near(bed, t_hint, w=0.15, band=None):
    """Refine a hinted hit time: the 5 ms-envelope step (dB rise over 15 ms) is largest here; band=(lo,hi) filters first (None: broadband)."""
    m = bed.mean(0)[int((t_hint - w - 0.1) * SR):int((t_hint + w + 0.1) * SR)]
    if band: m = flt(m, 'lowpass', band[1]) if band[0] <= 10 else flt(m, 'bandpass', list(band))
    e = 10 * np.log10(uniform_filter1d(m ** 2, int(0.005 * SR)) + 1e-14); k = int(0.015 * SR); d = e[k:] - e[:-k]
    lo, hi = int(0.1 * SR), int((2 * w + 0.1) * SR) - k; i = lo + int(np.argmax(d[lo:hi])); return t_hint - w - 0.1 + (i + k * 0.35) / SR
def feat(bed, t, L=0.8):
    """(attack peak dB over 0.3 s, centroid Hz, sub share dB, mid+hi share dB) of the L seconds after t."""
    m = bed.mean(0)[int(t * SR):int((t + L) * SR)]; a = 10 * np.log10(uniform_filter1d(m ** 2, int(0.03 * SR)).max() + 1e-12)
    F = np.abs(np.fft.rfft(m * np.hanning(m.size))) ** 2; f = np.fft.rfftfreq(m.size, 1 / SR); tot = F.sum() + 1e-12
    return a, (f * F).sum() / tot, 10 * np.log10(F[f < 110].sum() / tot + 1e-12), 10 * np.log10(F[f > 450].sum() / tot + 1e-12)
def hit_energy(bed, t, band, a=0.0, b=0.4):
    m = flt(bed.mean(0)[int((t + a) * SR):int((t + b) * SR)], 'lowpass', band[1]) if band[0] <= 10 else flt(bed.mean(0)[int((t + a) * SR):int((t + b) * SR)], 'bandpass', list(band))
    return 10 * np.log10((m ** 2).mean() + 1e-14)

WH = pick_whooshes(); print('whoosh windows picked (hits_bed, 2.2 s, score dB):', ', '.join(f'{s:.2f}s ({sc:.1f})' for sc, s in WH))
CREEP_T = pick_window(BH, 38.0, 56.0, 4.0, steadiness)[1]
BOOM_T = 4.02; CLANG_T = 6.03; BURSTS = [2.03, 10.03, 15.02, 3.02, 11.02]; PING_T = [38.99, 30.99, 55.0]; SIZZLE = (33.0, 38.9); HUM = (41.0, 45.8)
print(f'v2 beds: creep {CREEP_T:.2f}s, boom {BOOM_T}s clang {CLANG_T}s bursts {BURSTS} sizzle {SIZZLE} hum {HUM} spark pings {PING_T}')

# ---- trailer_bed: braams = sub hit + metallic tail every 4 s (20.06, 24.06 ... ), ranked by attack power
TRL_HINTS = [20.06, 24.06, 28.06, 32.05, 40.05, 44.0, 48.0]
TRL_HITS = [onset_near(TRL, h, 0.12) for h in TRL_HINTS]; TRL_FINAL = onset_near(TRL, 52.06, 0.12)
tr_rank = sorted(range(len(TRL_HITS)), key=lambda i: -(hit_energy(TRL, TRL_HITS[i], (0, 110), -0.01, 0.35) + 0.5 * hit_energy(TRL, TRL_HITS[i], (450, 6000), 0.4, 2.0)))
print('trailer_bed braam hits (onset s: attack dB, centroid Hz, sub share, mid+hi share), ranked best first:')
for i in tr_rank: print(f'   {TRL_HITS[i]:6.3f}s  ' + '  '.join(f'{v:7.1f}' for v in feat(TRL, TRL_HITS[i], 1.5)))
print(f'   final boom {TRL_FINAL:.3f}s  ' + '  '.join(f'{v:7.1f}' for v in feat(TRL, TRL_FINAL, 2.5)))
BRAAM_T = {'shatter': TRL_HITS[tr_rank[0]], 'b16': TRL_HITS[tr_rank[1]], 'b28': TRL_HITS[tr_rank[2]], 'b80': TRL_HITS[tr_rank[3]], 'date': TRL_HITS[tr_rank[4]]}
TRL_SUB = (2.0, 5.5); TRL_RISER = (14.0, 18.9)       # steady pure sub (centroid ~100 Hz) / the long riser that is cut at 18.9 s before the hit at 20.06
# ---- engines_bed: warp jump (rise out of near silence into the sub hit at 15.9), roars/afterburners (sub onsets every 4 s), airy screams (21-23, 30-31)
ENG_WARP = onset_near(ENG, 15.90, 0.15, (0, 110))
ENG_BURN_C = [3.91, 7.90, 11.91, 19.93, 23.91, 27.91, 43.91, 47.91, 49.92, 50.91]
ENG_BURN = [(onset_near(ENG, h, 0.1, (0, 110)), h) for h in ENG_BURN_C]
eb = sorted(ENG_BURN, key=lambda p: -hit_energy(ENG, p[0], (450, 3000), 0.1, 1.5)); ENG_BURN_PICK = [p[0] for p in eb[:3]]
print(f'engines_bed: warp jump onset {ENG_WARP:.3f}s (rises from 14.9); afterburner roars ranked by 450-3000 Hz energy: ' + ', '.join(f'{p[0]:.2f}s({hit_energy(ENG, p[0], (450, 3000), 0.1, 1.5):.0f}dB)' for p in eb[:6]) + f' -> burn ships use {ENG_BURN_PICK}')
ENG_SCREAM = (21.0, 23.0); ENG_SCREAM2 = (30.0, 31.5); ENG_WHINE = pick_window(ENG, 9.7, 11.8, 1.6, lambda x: band_ms(x, 1500, 6000) / (band_ms(x, 20, 300) + 1e-9)); ENG_WHINE = ENG_WHINE[1]
ENG_ROAR = (8.2, 11.8)
ENG_BEDWIN = pick_window(ENG, 32.0, 52.0, 4.0, steadiness)[1]
print(f'engines_bed: scream {ENG_SCREAM}s & {ENG_SCREAM2}s (centroid ~2.3 kHz, no sub), whine window {ENG_WHINE:.2f}s, roar {ENG_ROAR}, steadiest low bed {ENG_BEDWIN:.2f}s')
# ---- blackhole2_bed: sub drone, wind, rising growl (40-48.5), implosion (~16), resonant flash (~31), final boom (~52)
BH2_FLASH = (30.6, 33.4); BH2_GROWL = (40.0, 48.5); BH2_WIND = (9.0, 14.5); BH2_FINAL = onset_near(BH2, 52.0, 0.3, (0, 110)); BH2_IMPL = onset_near(BH2, 15.8, 0.4, (0, 110))
print(f'blackhole2_bed: flash {BH2_FLASH}, rising growl {BH2_GROWL}, wind {BH2_WIND}, implosion onset {BH2_IMPL:.2f}s, final boom {BH2_FINAL:.2f}s')
# ---- metal_bed: hits with ring tails every 8 s (sub 8.05, 16.05 ...), crashes 48-88, steady groans 27-32, creaks 36-39/43-47, cracks = broadband onsets
def find_onsets(bed, t0, t1, rise=14.0, band=(2000, 10000), gap=0.06):
    m = flt(bed.mean(0)[int(t0 * SR):int(t1 * SR)], 'bandpass', list(band)); e = 10 * np.log10(uniform_filter1d(m ** 2, int(0.004 * SR))[::int(0.002 * SR)] + 1e-14)
    d = e[6:] - e[:-6]; out = []; last = -9
    for i in np.where((d[1:-1] >= rise) & (d[1:-1] >= d[:-2]) & (d[1:-1] >= d[2:]))[0] + 1:
        t = t0 + i * 0.002 + 0.006
        if t - last > gap: out.append(t); last = t
    return out
MET_CRASH_C = [50.5, 51.55, 53.55, 59.56, 61.56, 63.56, 66.05, 70.05, 75.57]
MET_CR = [(onset_near(MET, h, 0.15), h) for h in MET_CRASH_C]
mc = sorted(MET_CR, key=lambda p: -(hit_energy(MET, p[0], (300, 9000), 0.0, 1.2) + 0.3 * hit_energy(MET, p[0], (0, 110), 0.0, 0.4)))
MET_CRASH = [p[0] for p in mc[:3]]
MET_CRACKS = find_onsets(MET, 48.0, 90.0, 15.0, (2000, 10000), 0.05)
MET_GROAN = pick_window(MET, 26.5, 32.5, 3.5, steadiness)[1]
MET_CREAK = pick_window(MET, 35.5, 47.5, 2.4, lambda x: band_ms(x, 450, 6000) / (band_ms(x, 20, 110) + 1e-9))[1]
MET_RING = (4.1, 7.2); MET_RING2 = (12.0, 14.6)
print(f'metal_bed: crashes ranked ' + ', '.join(f'{p[0]:.2f}s' for p in mc[:5]) + f' -> shatter {MET_CRASH[0]:.2f}s, dateShatter {MET_CRASH[1]:.2f}s, endFlash clang {MET_CRASH[2]:.2f}s; {len(MET_CRACKS)} crack grains (2-10 kHz onsets 48-90 s); '
      f'groan {MET_GROAN:.2f}s (3.5 s steady low), creak {MET_CREAK:.2f}s (2.4 s mid), ring tails {MET_RING}/{MET_RING2}')

# ------------------------------------------------------------------ rooms (synthetic impulse responses, stereo)
def make_ir(rt, predelay, hf_ratio, hf_cut, seed, hp=None):
    g = np.random.default_rng(seed); n = int((predelay + rt * 1.15) * SR); t = tt(n); out = []
    for ch in range(2):
        nz = g.standard_normal(n); lo = flt(nz, 'lowpass', 1500, 2); hi = flt(nz - lo, 'lowpass', hf_cut, 2)
        ir = lo * np.exp(-6.9078 * t / rt) + 0.7 * hi * np.exp(-6.9078 * t / (rt * hf_ratio)); ir *= np.minimum(1.0, t / 0.008) ** 2
        if hp: ir = flt(ir, 'highpass', hp, 2)
        ir = np.concatenate([np.zeros(int(predelay * SR)), ir])[:n]; out.append(ir / np.sqrt(np.sum(ir ** 2)))
    return out
IRS = dict(room=make_ir(0.45, 0.004, 0.45, 6500, 5), hall=make_ir(1.9, 0.02, 0.55, 8000, 9, hp=60), big=make_ir(3.4, 0.03, 0.5, 6000, 13, hp=40))
BUS_IR = dict(beams='room', whoosh='hall', warp='hall', impact='hall', blackhole='big', floor='big', swell='big', metal='hall', shine='hall', synth='room', eng='room', braam='hall')
BUSES = {k: dict(dry=np.zeros((2, N), np.float32), send=np.zeros(N, np.float32)) for k in BUS_IR}
LOG = []; SYNC = []; LOGY = []
def put(bus, t, y, pre=0.0, send=0.0):
    """Add y (2,n) (or 1-D mono) to a bus so that sample `pre` seconds into y lands on t."""
    if y.ndim == 1: y = np.stack([y, y])
    i0 = int(round((t - pre) * SR)); s0 = 0
    if i0 < 0: s0 = -i0; i0 = 0
    i1 = min(N, i0 + y.shape[1] - s0)
    if i1 <= i0: return
    ys = y[:, s0:s0 + i1 - i0]; BUSES[bus]['dry'][:, i0:i1] += ys; BUSES[bus]['send'][i0:i1] += ys.mean(0) * send
def place(bus, kind, t, y, off=None, target=None, floor=None, ref=(-0.25, 0.5), win=0.1, pre=0.0, send=0.1, pan=None, slice_txt='', k=None, sync=None, owin=0.6, lag=0.0):
    """Scale y so its loudest `win` is (K-weighted music level around t) - off dB (or `target`), never below the absolute `floor`; place it so that the
    sample `pre` (seconds; or 'onset' / 'peak': measured on y itself) lands on t. sync='onset'|'peak' lists the effect in the sync report."""
    if sync and not isinstance(pre, str): pre = sync          # sync-flagged effects: the transient is measured on the audio itself (onset = steepest rise, peak = 100 ms energy maximum)
    if isinstance(pre, str): pre = t_onset(y, owin=owin) if pre == 'onset' else t_peak(y)
    mref = music_k(t + ref[0], t + ref[1]); tg = target if target is not None else mref - off
    if floor is not None: tg = max(tg, floor)
    if k is not None: tg += 20 * np.log10(max(k, 1e-3))
    if pan is not None:
        gl, gr = pan_gains(pan); y = y * np.array([[gl], [gr]]) if np.ndim(gl) == 0 else y * np.stack([gl, gr])
    y = y * db(tg - kpk(y, win)); put(bus, t + lag, y, pre, send)   # lag: a slow sub layer sits a few ms late so that the stack's rise, not its slowest layer's start, is on the cue
    pk = float(20 * np.log10(np.abs(y).max() + 1e-12)); LOG.append((kind, t, slice_txt, mref, tg, pk))
    LOGY.append((kind, t, pre - lag, y, sync, bus))
    if sync: SYNC.append((kind, t, sync, pk))
    return y
def gate_tail(y, fade=0.05):
    return edge(y, 0.001, fade)

# ------------------------------------------------------------------ builders
def tex(bed, t0, t1, flat=False, hp=None, lp=None, bpf=None, win=0.25, fa=0.01, fr=0.01):
    y = bed[:, int(t0 * SR):int(t1 * SR)].copy()
    if hp: y = flt(y, 'highpass', hp, 4)
    if lp: y = flt(y, 'lowpass', lp, 4)
    if bpf: y = flt(y, 'bandpass', bpf, 4)
    if flat: y = level_flat(y, win)
    return edge(y, fa, fr)
def swell(src, rise, fall, p=2.0, rate=None, opening=False, tau=None, tail_fade=0.05, lp0=700, flat=True):
    """A texture that builds for `rise` s with amplitude u^p, peaks at exactly t = rise, then decays for `fall` s. rate=(r0,r1): pitch glide through the rise
    (varispeed); opening: a low-pass that opens with the swell. Returns (y, rise): the peak sits `rise` s into y."""
    n = int((rise + fall) * SR); t = tt(n); big = loop_fill(src, int(n * 1.9) + SR, 0.3)
    r0, r1 = rate if rate else (1.0, 1.0); r = np.where(t < rise, r0 + (r1 - r0) * sstep(t / rise), r1); y = vread(big, r)
    if flat: y = level_flat(y, 0.3)
    u = np.clip(t / rise, 0, 1); g = np.where(t < rise, u ** p, np.exp(-(t - rise) / (tau or max(fall / 4.0, 0.02))))
    if opening:
        w = np.where(t < rise, sstep(u) ** 1.2, 1.0); y = flt(y, 'lowpass', lp0, 2) * (1 - w) + y * w
    return edge(y * g, 0.002, tail_fade), rise
def fly(src, total, t_peak, sig_rise, sig_fall, r0, r1, pan0, pan1, dop_w=0.3, lp_f=None):
    """Pass-by: `src` (2,m, already filtered) read with a doppler varispeed (r0 -> r1 through the peak), a gaussian swell on t_peak, pan sweep. (y, t_peak)."""
    n = int(total * SR); t = tt(n); src = np.concatenate([src, src[:, ::-1]], 1); src = np.concatenate([src, src[:, ::-1]], 1)
    rate = r0 + (r1 - r0) * sstep((t - t_peak) / dop_w + 0.5); y = level_flat(vread(src, rate))
    g = np.where(t < t_peak, np.exp(-0.5 * ((t - t_peak) / sig_rise) ** 2), np.exp(-0.5 * ((t - t_peak) / sig_fall) ** 2)); y = y * g * (1 - sstep((t - (total - 0.15)) / 0.15))
    if lp_f: y = flt(y, 'lowpass', lp_f, 2)
    p = pan0 + (pan1 - pan0) * sstep((t - (t_peak - 1.8 * sig_rise)) / (1.8 * (sig_rise + sig_fall)))
    gl, gr = pan_gains(p); return edge(y * np.stack([gl, gr]) * 0.7071, 0.02, 0.05), t_peak
def hit(bed, T, tail, speed=1.0, lp=None, hp=None, lead=0.03, fade=0.25):
    """A hit from a bed: its onset T is `lead` s into the slice; the tail is faded; pitch/speed by `speed`. Returns (y, pre) with pre = the measured transient time."""
    y = seg(bed, T - lead, T + tail * speed + 0.02, 0.002, 0.01)
    if speed != 1: y = spd(y, speed)
    if lp: y = flt(y, 'lowpass', lp, 4)
    if hp: y = flt(y, 'highpass', hp, 4)
    n = y.shape[1]; t = tt(n); y = y * np.where(t < tail - fade, 1.0, 0.5 * (1 + np.cos(np.pi * np.clip((t - (tail - fade)) / fade, 0, 1))))
    return y, t_onset(y[:, :int(0.3 * SR)])
def boom(dur=1.9, speed=1.0, tail=0.9, lp=None, t0=BOOM_T):
    """v2's sub boom: 39 Hz note + 116 Hz third (hits_bed 4.02 s). Returns (y, pre)."""
    y = seg(HITS, t0 - 0.02, t0 + dur / speed + 0.05, 0.002, 0.01); y = spd(y, speed) if speed != 1 else y
    n = y.shape[1]; t = tt(n); y = y * np.where(t < dur - tail, 1.0, 0.5 * (1 + np.cos(np.pi * np.clip((t - (dur - tail)) / tail, 0, 1))))
    if lp: y = flt(y, 'lowpass', lp, 4)
    return y, t_onset(y[:, :int(0.3 * SR)])
def sub_drop(dur=2.4, f0=1.35, f1=0.62, lp=160):
    """Sub drop: the clean boom note read with a falling varispeed (39 Hz x1.35 -> x0.62, i.e. ~53 -> 24 Hz), a falling pitch under the hit."""
    src = flt(seg(HITS, BOOM_T - 0.02, BOOM_T + 3.4, 0.002, 0.01), 'lowpass', lp, 4); src = loop_fill(src, int((dur + 1) * SR), 0.5)
    n = int(dur * SR); t = tt(n); r = f0 + (f1 - f0) * sstep(t / dur) ** 0.8; y = vread(src, r)
    y = y * np.minimum(1, t / 0.004) * np.exp(-t / (dur * 0.42)) * (1 - sstep((t - (dur - 0.3)) / 0.3)); return y, t_onset(y[:, :int(0.3 * SR)])
def clang(speed, dur=2.2):
    y = spd(seg(HITS, CLANG_T - 0.01, CLANG_T + dur * speed + 0.05, 0.001, 0.02), speed); n = y.shape[1]; t = tt(n)
    y = y * np.minimum(1, t / 0.002) * np.exp(-t / (1.6 * dur / 4)); return y, t_onset(y[:, :int(0.3 * SR)])
def peak_pre(y, win=0.012): return int(np.argmax(uniform_filter1d((y ** 2).mean(0), int(win * SR)))) / SR
def snd_thud(sp):
    y, pre = boom(0.55, sp, 0.4, lp=210); t = tt(y.shape[1]); return y * np.exp(-t / 0.15), pre
def snd_release(k):
    sp = [(0.92, 0.50, 0.25), (0.82, 0.45, 0.22), (1.0, 0.55, 0.28), (0.88, 0.6, 0.3)][k % 4]
    b, pb = boom(1.5, sp[0], 0.9, lp=190); c1, p1 = clang(sp[1], 2.0); c2, p2 = clang(sp[2], 2.4); n = max(b.shape[1], int((pb + 2.6) * SR)); y = np.zeros((2, n))
    for sig, p, g in ((b, pb, 0.6), (c1, p1, 2.2), (c2, p2, 2.6)):
        i = int(round((pb - p) * SR)); i = max(i, 0); m = min(sig.shape[1], n - i); y[:, i:i + m] += sig[:, :m] * g
    return y, pb
def snd_warp_in(on, speed):
    b = seg(HITS, on - 0.004, on + 0.62, 0.0005, 0.03); b = spd(b, speed) if speed != 1 else b; fwd = b[:, :int(0.62 * SR / speed)]
    r_n = int(0.5 * SR / speed); rev = fwd[:, :r_n][:, ::-1] * np.sin(np.linspace(0, np.pi / 2, r_n)) ** 1.5
    y = np.concatenate([rev, fwd], 1); return edge(y, 0.01, 0.02), r_n / SR + peak_pre(fwd)
def snd_warp_out(on):
    b = seg(HITS, on - 0.004, on + 0.9, 0.0005, 0.01); n = int(0.42 * SR); u = np.arange(n) / n
    y = vread(b, 1.0 + 1.5 * u ** 1.4); t = tt(n); y = y * np.exp(-t / 0.13) * (1 - sstep((t - 0.36) / 0.06))
    return edge(y, 0.0005, 0.01), peak_pre(y)
def mix_at(parts, n=None):
    """parts: [(y, pre, gain)] aligned on their `pre` points -> (sum, pre)."""
    pre = max(p for _, p, _ in parts); n = n or max(int((pre - p) * SR) + y.shape[1] for y, p, _ in parts); out = np.zeros((2, n))
    for y, p, g in parts:
        i = int(round((pre - p) * SR)); m = min(y.shape[1], n - i)
        if m > 0: out[:, i:i + m] += y[:, :m] * g
    return out, pre
def crackle_seq(t0, t1, density0, density1, pan0=-0.8, pan1=0.8, seed=1, dur=0.07):
    """Cracking steel racing along a span: grains of the metal bed's 2-10 kHz onsets, their rate rising density0 -> density1 per s, panned across.
    Returns (y (2,n), 0) where sample 0 is t0."""
    g = np.random.default_rng(seed); n = int((t1 - t0 + 0.4) * SR); y = np.zeros((2, n)); ts = []; t = 0.0; L = t1 - t0
    while t < L:
        ts.append(t); d = density0 + (density1 - density0) * (t / L); t += g.exponential(1.0 / d) * 0.7 + 0.3 / d
    for tg in ts:
        ons = MET_CRACKS[int(g.integers(0, len(MET_CRACKS)))]; gr = MET[:, int((ons - 0.004) * SR):int((ons + dur) * SR)].copy()
        gr = edge(gr * np.exp(-tt(gr.shape[1]) / (dur * 0.5)), 0.0005, 0.004); sp = [1.0, 0.85, 1.2, 0.7][int(g.integers(0, 4))]
        if sp != 1: gr = spd(gr, sp)
        p = pan0 + (pan1 - pan0) * (tg / L) + g.normal(0, 0.12); gl, gr_ = pan_gains(np.clip(p, -1, 1)); gr = gr * np.array([[gl], [gr_]]) * 0.7071 * db(g.normal(0, 3.0))
        i = int(tg * SR); m = min(gr.shape[1], n - i)
        if m > 0: y[:, i:i + m] += gr[:, :m]
    return y, 0.0
def chroma_root(t0, t1):
    """Dominant pitch class of the score in [t0,t1] (log-frequency chroma 60-2000 Hz, weighted to the bass) -> (class 0=C.., root frequency near 220 Hz, name)."""
    m = music.mean(0)[int(t0 * SR):int(t1 * SR)]; F = np.abs(np.fft.rfft(m * np.hanning(m.size))) ** 2; f = np.fft.rfftfreq(m.size, 1 / SR); ch = np.zeros(12)
    for fi, Fi in zip(f[(f > 55) & (f < 2000)], F[(f > 55) & (f < 2000)]):
        ch[int(round(12 * np.log2(fi / 261.6256))) % 12] += Fi / (1 + fi / 400.0)
    c = int(np.argmax(ch)); fr = 261.6256 * 2 ** (c / 12.0)
    while fr > 300: fr /= 2
    while fr < 150: fr *= 2
    return c, fr, ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][c], ch / ch.sum()

# ------------------------------------------------------------------ cue sheet -> sounds
print('\nplacing cues ...')
BUS_IR['braam80'] = 'hall'; BUSES['braam80'] = dict(dry=np.zeros((2, N), np.float32), send=np.zeros(N, np.float32))
EXEMPT = {'shine', 'braam80'}                  # buses the b80-b84 chord cap leaves alone
PAN_SHIP = [-0.35, 0.35, 0.0]
def cls_at(t):
    for s in SHOTS:
        if s['start'] - 1e-6 <= t < s['start'] + s['dur']:
            nm = s['name']; return 'inside' if (nm in INSIDE or nm.startswith('pov')) else 'close' if nm in CLOSE else 'wide' if nm in WIDE else 'unknown'
    return 'unknown'
unk = sorted({s['name'] for s in SHOTS if cls_at(s['start'] + 1e-3) == 'unknown'})
if unk: print('  [note] shots not classified as close/inside/wide (treated as medium):', unk)
def tm(c): return c['t']
def pk_of(y): return float(20 * np.log10(np.abs(y).max() + 1e-12))
def ang(dur, f0): return 2 * np.pi * np.cumsum(f0) / SR

# ---- crest: the sun bursts over the block's edge (a bright shimmering swell + a deep sub swell, peak on the cue) ----------------
for c in C('crest'):
    t = c['t']; fl = tex(BH2, *BH2_FLASH, hp=1800, flat=True)
    y, pre = swell(fl, min(1.9, t - 0.05), 2.4, p=2.2, rate=(0.92, 1.12), opening=True, lp0=1500); y = widen(y)
    place('swell', 'crest-shimmer', t, y, off=OFF['crest_sh'], floor=REF - 7, ref=(-0.2, 0.6), win=0.12, pre=pre, send=0.3, slice_txt=f'blackhole2 {BH2_FLASH[0]}-{BH2_FLASH[1]}s resonant flash, HP 1.8k, rising swell + pitch 0.92->1.12', sync='peak')
    sb = tex(TRL, *TRL_SUB, lp=150, flat=True); y, pre = swell(sb, min(2.0, t - 0.05), 3.0, p=1.7, rate=(0.8, 1.05), tau=0.9)
    place('swell', 'crest-sub', t, y, off=OFF['crest_sub'], floor=REF - 5, ref=(-0.2, 0.6), win=0.15, pre=pre, send=0.2, slice_txt=f'trailer {TRL_SUB[0]}-{TRL_SUB[1]}s pure sub, LP 150, swell')
    hs = tex(HITS, WH[3][1], WH[3][1] + 2.2, hp=900); y, pre = swell(hs, min(1.7, t - 0.05), 1.6, p=2.4, rate=(0.9, 1.25), opening=True, lp0=900); y = widen(y, 0.017)
    place('swell', 'crest-air', t, y, off=OFF['crest_sh'] + 4, floor=REF - 11, ref=(-0.2, 0.6), win=0.12, pre=pre, send=0.3, slice_txt=f'hits whoosh {WH[3][1]:.2f}s air rising')

# ---- charge: the block rushes at the lens (a building roar/whoosh rising to the cut) -----------------------------------------
for c in C('charge'):
    t0, t1 = c['t'], c['until']; L = t1 - t0
    roar = tex(ENG, *ENG_ROAR, lp=5000, flat=True, win=0.4); y, pre = swell(roar, L, 0.06, p=2.6, rate=(0.7, 1.55), opening=True, lp0=450, tail_fade=0.02); y = widen(y)
    place('swell', 'charge-roar', t1, y, off=OFF['charge'], floor=REF - 5, ref=(-0.2, 0.0), win=0.1, pre=pre, send=0.12, slice_txt=f'engines {ENG_ROAR[0]}-{ENG_ROAR[1]}s afterburner roar, de-chopped, varispeed 0.7->1.55, LP opening, peak = the cut', sync='peak')
    ar = tex(HITS, WH[2][1], WH[2][1] + 2.2, hp=700); y, pre = swell(ar, L, 0.06, p=3.0, rate=(0.8, 1.6), tail_fade=0.02); y = widen(y, 0.014)
    place('swell', 'charge-air', t1, y, off=OFF['charge'] + 4, floor=REF - 9, ref=(-0.2, 0.0), win=0.1, pre=pre, send=0.12, slice_txt=f'hits whoosh {WH[2][1]:.2f}s air rising')
    sb = tex(TRL, *TRL_RISER, lp=180, flat=True); y, pre = swell(sb, min(L, 3.2), 0.06, p=2.0, rate=(0.85, 1.25), tail_fade=0.02)
    place('swell', 'charge-sub', t1, y, off=OFF['charge'] + 1, floor=REF - 6, ref=(-0.2, 0.0), win=0.1, pre=pre, send=0.1, slice_txt=f'trailer riser {TRL_RISER[0]}-{TRL_RISER[1]}s, LP 180 (sub climbing under the roar)')

# ---- pass: the block rakes over the lens on the score's first hit (b16): pass-by whoosh + boom + scream; braam below -------------
for c in C('pass'):
    t = c['t']; src = tex(HITS, WH[0][1], WH[0][1] + 2.2, hp=180); y, pre = fly(src, 3.0, 1.5, 0.62, 0.7, 0.85, 0.6, -0.4, 0.4)
    place('whoosh', 'pass-whoosh', t, y, off=OFF['pass_whoosh'], ref=(-0.3, 0.5), win=0.12, pre=pre, send=0.14, slice_txt=f'hits {WH[0][1]:.2f}-{WH[0][1] + 2.2:.2f}s whoosh, doppler 0.85->0.6', sync='peak')
    sc = tex(ENG, *ENG_SCREAM, hp=300); y, pre = fly(sc, 2.6, 1.0, 0.4, 0.7, 1.35, 0.7, 0.6, -0.6, 0.25)
    place('whoosh', 'pass-scream', t, y, off=OFF['pass_whoosh'] + 4, ref=(-0.3, 0.5), win=0.12, pre=pre, send=0.16, slice_txt=f'engines {ENG_SCREAM[0]}-{ENG_SCREAM[1]}s ship scream, doppler 1.35->0.7, R->L')
    b, pre = boom(2.8, 0.95, 1.7, lp=200); place('impact', 'pass-boom', t, b, off=OFF['pass_boom'], ref=(0.0, 0.6), win=0.15, pre=pre, send=0.25, slice_txt=f'hits boom {BOOM_T:.2f}s x0.95', sync='onset')
    cl, pc = clang(0.45, 2.2); place('impact', 'pass-clang', t, cl, off=OFF['pass_boom'] + 4, ref=(0.0, 0.6), win=0.1, pre=pc, send=0.25, slice_txt=f'hits clang {CLANG_T:.2f}s x0.45 (the lens rake)')

# ---- braam{k}: trailer braam on b16, b28, b80 (k = strength) ---------------------------------------------------------------
BRAAM_SLOTS = [('b16', 3.2, 1.0, 'braam'), ('b28', 2.4, 1.0, 'braam'), ('b80', 0.8, 0.95, 'braam80')]
for i, c in enumerate(sorted(C('braam'), key=tm)):
    nm, tail, sp, bus = BRAAM_SLOTS[min(i, 2)]; T = BRAAM_T[nm]
    y, pre = hit(TRL, T, tail, sp, fade=min(0.9, tail * 0.4), lp=(2500 if bus == 'braam80' else None))
    place(bus, f'braam#{i} k={c.get("k", 1):.2f}', c['t'], y, off=OFF['braam'] + (5.0 if bus == 'braam80' else 0.0), k=c.get('k', 1.0), ref=(0.0, 0.6), win=0.15, pre=pre, send=0.22,
          slice_txt=f'trailer braam {T:.3f}s ({tail:.1f} s tail, x{sp})', sync='onset')

# ---- skim: an airy metallic rush slowing down ---------------------------------------------------------------------------------
for c in C('skim'):
    t0, t1 = c['t'], c['until']; L = t1 - t0; n = int((L + 0.4) * SR); t = tt(n); u = np.clip(t / L, 0, 1.2)
    wh = tex(HITS, WH[1][1], WH[1][1] + 2.2, hp=1200); wh = loop_fill(wh, int(n * 1.5), 0.3); y = level_flat(vread(wh, 1.4 - 0.75 * sstep(u)))
    rg = tex(MET, *MET_RING, bpf=[1500, 6500], flat=True); rg = loop_fill(rg, int(n * 1.5), 0.3); y2 = level_flat(vread(rg, 1.2 - 0.5 * sstep(u))) * 0.55
    g = (1 - sstep(u)) ** 1.3 * np.minimum(1, t / 0.15); p = -0.7 + 1.4 * sstep(u); gl, gr = pan_gains(p)
    y = (y + y2) * g * np.stack([gl, gr]) * 0.7071; y = edge(y, 0.01, 0.15)
    place('whoosh', 'skim', t0, y, off=OFF['skim'], floor=REF - 9, ref=(0.2, L), win=0.2, pre=0.0, send=0.2, slice_txt=f'hits whoosh {WH[1][1]:.2f}s HP 1.2k + metal ring {MET_RING[0]}-{MET_RING[1]}s, varispeed slowing 1.4->0.65, L->R')

# ---- warps: the engines bed's warp jump (rise out of near silence into the sub hit) + v2's reversed burst + sub boom --------------
for c in sorted(C('warpIn'), key=lambda q: (q['t'], q.get('ship', 0))):
    s = c.get('ship', 0); close = c.get('close', s == 0); sp = [1.0, 0.93, 1.07][s % 3]
    rise = seg(ENG, ENG_WARP - 1.05, ENG_WARP + 0.95, 0.02, 0.1); rise = spd(rise, sp) if sp != 1 else rise; bst, pb = snd_warp_in(BURSTS[s % 3], sp)
    y, pre = mix_at([(rise, 1.05 / sp, 1.0), (bst, pb, 0.6)]); off = OFF['warpin'] if close else OFF['warpin_far']
    place('warp', f'warpIn#{s}', c['t'], y, off=off, ref=(-0.3, 0.5), win=0.1, pre=pre, pan=PAN_SHIP[s % 3], send=0.2, sync='onset', owin=1.8,
          slice_txt=f'engines warp jump {ENG_WARP - 1.05:.2f}-{ENG_WARP + 0.95:.2f}s x{sp} + hits burst {BURSTS[s % 3]:.2f}s reversed rise')
    wsrc = tex(BH2, *BH2_WIND, flat=True, win=0.4); wl = 3.0 if close else 1.3; yw, prw = swell(wsrc, wl, 0.25, p=2.3, rate=(0.8, 1.25), opening=True, lp0=500, tau=0.08, tail_fade=0.03); yw = widen(yw)
    place('swell', f'warpIn#{s}-lead', c['t'], yw, off=off + 2.0, floor=REF - 9, ref=(-0.5, 0.0), win=0.1, pre=prw, send=0.2, slice_txt=f'blackhole2 wind {BH2_WIND[0]}-{BH2_WIND[1]}s swirling swell into the arrival ({wl:.1f} s), pitch 0.8->1.25')
    b, pb = boom(1.7, [1.0, 0.9, 0.85][s % 3], 1.0, lp=210); place('impact', f'warpIn#{s}-boom', c['t'], b, off=off + 2.5, ref=(0.0, 0.6), win=0.1, pre=pb, send=0.25, slice_txt=f'hits boom {BOOM_T:.2f}s')
for c in C('warpOut'):
    s = c.get('ship', 0); on = BURSTS[3 + (s % 2)]; y, pre = snd_warp_out(on)
    place('warp', f'warpOut#{s}', c['t'], y, off=OFF['warpout'], ref=(-0.2, 0.4), win=0.05, pre=pre, pan=PAN_SHIP[s % 3], send=0.15, slice_txt=f'hits burst {on:.2f}s read 1->2.5x (zip up)')
    sc = tex(ENG, *ENG_SCREAM2, hp=400); y, pre = fly(sc, 1.2, 0.18, 0.12, 0.35, 1.0, 1.9, PAN_SHIP[s % 3] * 0.6, PAN_SHIP[s % 3] * 1.4 + (0.4 if s % 2 else -0.4), 0.12)
    place('warp', f'warpOut#{s}-away', c['t'], y, off=OFF['warpout'] + 2, ref=(-0.2, 0.4), win=0.1, pre=pre, send=0.15, slice_txt='engines scream 1.0->1.9x, receding')
for c in sorted(C('burn'), key=lambda q: (q['t'], q.get('ship', 0))):
    s = c.get('ship', 0); T = ENG_BURN_PICK[s % 3]; sp = [1.0, 0.89, 0.8][s % 3]
    y = seg(ENG, T - 0.03, T + 2.0 * sp, 0.002, 0.02); y = spd(y, sp) if sp != 1 else y; y = y * np.where(tt(y.shape[1]) < 1.4, 1.0, 0.5 * (1 + np.cos(np.pi * np.clip((tt(y.shape[1]) - 1.4) / 0.6, 0, 1))))
    pre = t_onset(y[:, :int(0.3 * SR)]); tp = PING_T[s % 3]; ping = flt(seg(LASER, tp - 0.01, tp + 0.2, 0.0005, 0.04), 'highpass', 700); ping = ping * np.exp(-tt(ping.shape[1]) / 0.07)
    y2, pre2 = mix_at([(y, pre, 1.0), (ping, 0.0, 0.35)])
    place('warp', f'burn#{s}', c['t'], y2, off=OFF['burn'] + 4.5, ref=(-0.1, 0.6), win=0.1, pre=pre2, pan=PAN_SHIP[s % 3] * 1.3, send=0.18, sync='onset', slice_txt=f'engines afterburner roar {T:.2f}s x{sp} + spark ping {tp:.2f}s')
BURNT = (C('burn') or [None])[0]
for c in C('wheel'):
    rise0 = (BURNT['t'] - c['t']) if BURNT else 0.36
    for s in range(3):
        wsrc = tex(ENG, ENG_WHINE, ENG_WHINE + 1.6, hp=700, flat=True); y, pre = swell(wsrc, rise0, 1.1, p=1.6, rate=(0.55, 1.3 + 0.1 * s), opening=True, lp0=500)
        place('warp', f'wheel#{s}', c['t'] + rise0, y, off=OFF['wheel'] + 1.5, floor=REF - 12, ref=(-0.2, 0.3), win=0.1, pre=pre, pan=PAN_SHIP[s], send=0.2, slice_txt=f'engines whine {ENG_WHINE:.2f}s spooling 0.55->{1.3 + 0.1 * s:.1f}x into the burn')

# ---- scan: an electronic targeting sweep, rising pitch, lock-on blip at the end -----------------------------------------------
def snd_scan(dur):
    n = int(dur * SR); t = tt(n); u = t / dur; f = 520 * (4200 / 520) ** (u ** 1.25); fq = 520 * 2 ** (np.round(np.log2(f / 520) * 9) / 9); f = 0.5 * f + 0.5 * fq
    ph = ang(dur, f); y = np.sin(ph) + 0.4 * np.sin(2 * ph + 0.7) + 0.15 * np.sin(3 * ph); lfo = 0.5 + 0.5 * np.tanh(2.5 * np.sin(ang(dur, 14 + 34 * u)))
    y = y * (0.55 + 0.45 * lfo) * (0.12 + 0.88 * u ** 1.3) + 0.06 * u * flt(rng.standard_normal(n), 'bandpass', [2500, 7500], 2)
    ln = int(0.34 * SR); tb = tt(ln); lk = np.zeros(ln)
    for st in (0.0, 0.11):
        i = int(st * SR); m = int(0.065 * SR); lk[i:i + m] += np.sin(2 * np.pi * 2640 * tt(m)) * np.minimum(1, tt(m) / 0.002) * (1 - sstep((tt(m) - 0.05) / 0.015))
    ring = sum(np.sin(2 * np.pi * 2640 * r * tb + r) * np.exp(-tb / (0.09 / r)) / r for r in (1.0, 2.76, 5.4)); lk = lk * 0.8 + 0.28 * ring * np.minimum(1, tb / 0.002) * (tb >= 0.11)
    y = np.concatenate([y * np.minimum(1, t / 0.01), lk]); return np.stack([y, y]), dur
for c in C('scan'):
    y, pre = snd_scan(c['until'] - c['t']); place('synth', 'scan', c['until'], y, off=OFF['scan'], floor=REF - 12, ref=(-0.4, 0.2), win=0.06, pre=pre, send=0.2, slice_txt='synth sweep 520->4200 Hz stepped + lock-on blip (2.64 kHz x2 + metal ring)', sync='onset')

# ---- strafe: ship 3's strafing fly-by, strong doppler -------------------------------------------------------------------------
for c in C('strafe'):
    L = c['until'] - c['t']; sc = tex(ENG, *ENG_SCREAM2, hp=250); y, pre = fly(sc, L + 1.4, 0.55 + L / 2, 0.22, 0.4, 1.55, 0.62, -0.95, 0.95, 0.18)
    place('whoosh', 'strafe', c['t'] + L / 2, y, off=OFF['strafe'], ref=(0.0, L), win=0.1, pre=pre, send=0.14, slice_txt=f'engines {ENG_SCREAM2[0]}-{ENG_SCREAM2[1]}s scream, doppler 1.55->0.62, pan -0.95->0.95', sync='peak')

# ---- beams: the laser bed gated under every beam cue (v2) --------------------------------------------------------------------
BEAMS = C('beam')
if BEAMS:
    T0 = max(0.0, min(b['t'] for b in BEAMS) - 0.6); T1 = min(DUR, max(b['until'] for b in BEAMS) + 1.4); nb = int((T1 - T0) * SR); tb = T0 + tt(nb)
    FS = 1000
    def gate_curve(ivs):
        n = int((T1 - T0) * FS) + 2; m = np.zeros(n)
        for a, b in ivs: m[max(int((a - T0) * FS), 0):int((b - T0) * FS) + 1] = 1.0
        ca, cr = 1 - np.exp(-1 / (0.011 * FS)), 1 - np.exp(-1 / (0.070 * FS)); g = np.zeros(n); cur = 0.0
        for i in range(n): cur += (m[i] - cur) * (ca if m[i] > cur else cr); g[i] = cur
        return np.interp(tb - T0, np.arange(n) / FS, g)
    def smooth_curve(f, w=0.25): return uniform_filter1d(np.array([f(t) for t in T0 + np.arange(int((T1 - T0) * FS) + 2) / FS]), int(w * FS), mode='nearest')
    def on_grid(v): return np.interp(tb - T0, np.arange(v.size) / FS, v)
    off_cls = on_grid(smooth_curve(lambda t: BEAM_OFF[cls_at(t)])); wide_w = on_grid(smooth_curve(lambda t: 1.0 if cls_at(t) == 'wide' else 0.0, 0.3))
    mus_sm = mk_sm[int(T0 * SR):int(T0 * SR) + nb]
    sizz = flt(seg(LASER, *SIZZLE), 'highpass', 150); hum = flt(seg(LASER, *HUM), 'bandpass', [70, 900])
    eng_src = flt(spd(sizz, 1.15), 'highpass', 2200); hiss_lo = flt(spd(sizz, 1.6), 'bandpass', [2800, 6500]); hiss_hi = flt(spd(sizz, 1.9), 'highpass', 6500)
    tex_cache = {}
    def texture(ship, kind):
        key = (ship, kind)
        if key not in tex_cache:
            if kind == 'cut': y = norm_k(norm_k(loop_fill(sizz, nb, 0.35, 2.1 * ship)) + 0.45 * norm_k(loop_fill(hum, nb, 0.4, 1.7 * ship)))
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
    nfac = np.maximum(act, 1.0) ** -0.5; beam_sum = np.zeros((2, nb))
    for s, kind, ivs, g in parts:
        add = BEAM_KIND_ADD[kind]; amp = db(mus_sm - off_cls - add) * g * nfac; pan = PAN_SHIP[s % 3]
        if kind == 'sweep':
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

# ---- release: deep metallic clang/boom per slab; punch: soft thuds, one per beat at most (v2) ------------------------------------
PIECE_PAN = {'top': 0.0, 'bottom': 0.0, 'right': 0.45, 'left': -0.45}
for k, c in enumerate(sorted(C('release'), key=lambda q: q['t'])):
    y, pre = snd_release(k); place('impact', f'release:{c.get("piece", k)}', c['t'], y, off=OFF['release'], ref=(0.0, 0.7), win=0.12, pre=pre, pan=PIECE_PAN.get(c.get('piece'), 0.0), send=0.22,
                                    slice_txt=f'hits boom {BOOM_T:.2f}s + clang {CLANG_T:.2f}s (x.5, x.25)', sync='onset' if k == 0 else None)
punches = sorted(C('punch'), key=lambda q: q['t']); kept = []; seen = set()
for c in punches:
    key = int(np.floor((c['t'] - (BEAT0 - BEAT / 2)) / BEAT))
    if key in seen: continue
    seen.add(key); kept.append(c)
for k, c in enumerate(kept):
    sp = [1.25, 1.45, 1.35, 1.55][k % 4]; y, pre = snd_thud(sp)
    place('impact', 'punch', c['t'], y, off=OFF['punch'], ref=(0.0, 0.4), win=0.1, pre=pre, pan=0.22 * (1 if k % 2 else -1), send=0.12, slice_txt=f'hits boom {BOOM_T:.2f}s short x{sp}')
if punches: print(f'  punch: {len(punches)} cues -> {len(kept)} thuds (one per beat at most)')

# ---- shine: the logo's light sweep, a classic metallic shine swell on the climax chord (tuned to the score) -----------------------
for c in C('shine'):
    t0, t1 = c['t'], c['until']; L = t1 - t0; cls_, fr, nm, chv = chroma_root(t0 + 0.1, t0 + 1.9); fall = 1.6; n = int((L + fall) * SR); t = tt(n)
    g = np.where(t < L, sstep(t / L) ** 1.6, np.exp(-(t - L) / 0.5)) * np.minimum(1, t / 0.02); y = np.zeros((2, n))
    for ch in range(2):
        for i, (r, a) in enumerate(zip([4, 8, 12, 16, 20, 24, 32], [1.0, 0.8, 0.55, 0.5, 0.32, 0.24, 0.12])):
            f = fr * r * (1 + (0.0018 if ch else -0.0018) * (i % 3 + 1)); y[ch] += a * np.sin(2 * np.pi * f * t + 1.7 * i) * (0.65 + 0.35 * np.sin(2 * np.pi * (2.3 + 0.9 * i) * t + ch * 1.3))
    y *= g
    fl = tex(BH2, *BH2_FLASH, hp=3000, flat=True); fb = swell(fl, L, fall, p=1.8, rate=(0.9, 1.15), tau=0.45)[0]; y = y * 0.35 + widen(fb) * 0.8
    spk = tex(LASER, *SIZZLE, hp=7000, flat=True); spk = loop_fill(spk, n, 0.2) * g * (0.6 + 0.4 * np.sin(2 * np.pi * 11 * t)); sw = pan_gains(-0.8 + 1.6 * np.clip(t / L, 0, 1)); y += spk * np.stack(sw) * 0.5
    ge, pe = clang(0.9, 1.4); ge = flt(ge, 'highpass', 1500, 2); gy = np.zeros((2, n)); m = min(n, ge.shape[1]); gy[:, :m] = ge[:, :m] * 1.2
    place('shine', 'shine', t1, y, off=OFF['shine'], ref=(-0.8, 0.2), win=0.15, pre=L, send=0.3, slice_txt=f'score root {nm} ({fr:.1f} Hz x4..x32 partials, detuned L/R) + blackhole2 flash HP 3k swell + laser sizzle HP 7k sparkle', sync='peak')
    place('shine', 'shine-glint', t0, gy, off=OFF['shine'] + 4, ref=(0.0, 0.5), win=0.05, pre=0.012, send=0.3, slice_txt=f'hits clang {CLANG_T:.2f}s x0.9 HP 1.5k, the glint as the sweep starts')
    print(f'  shine: score pitch class under the chord = {nm} (chroma {", ".join(f"{v:.2f}" for v in chv)})')

# ---- alarm: four klaxon beeps on b84 b84.5 b85 b85.5, pitch-correct to the score (root and fifth of the chord under them) ---------
def klaxon(f0, dur=0.17):
    n = int((dur + 0.4) * SR); t = tt(n); vib = 1 + 0.0035 * np.sin(2 * np.pi * 6.0 * t); ph = 2 * np.pi * np.cumsum(f0 * vib) / SR
    sq = sum(np.sin(h * ph) / h for h in (1, 3, 5, 7, 9)); gate = np.minimum(1, t / 0.003) * (1 - sstep((t - dur) / 0.022)) * (t < dur + 0.03)
    ring = sum(np.sin(2 * np.pi * f0 * r * t + r) * np.exp(-t / (0.16 / r)) / r for r in (1.0, 2.76, 5.4)) * np.minimum(1, t / 0.002) * 0.35
    y = np.tanh(1.7 * sq * gate) * 0.8 + ring * (t >= 0); y = flt(y, 'bandpass', [260, 7000], 2); return np.stack([y, y])
AL = sorted(C('alarm'), key=tm)
if AL:
    cls_, fr, nm, chv = chroma_root(AL[0]['t'] - 0.1, AL[0]['t'] + 0.9); fa = [2 * fr, 3 * fr, 2 * fr, 3 * fr]
    print(f'  alarm: score pitch class at the first beep = {nm} -> klaxon root {fa[0]:.1f} Hz / fifth {fa[1]:.1f} Hz (chroma {", ".join(f"{v:.2f}" for v in chv)})')
    for i, c in enumerate(AL):
        y = klaxon(fa[i % 4]); place('synth', f'alarm#{i}', c['t'], y, off=OFF['alarm'], floor=REF - 8, ref=(0.0, 0.3), win=0.08, pre='onset', pan=0.12 * (1 if i % 2 else -1), send=0.2, sync='onset' if i == 0 else None,
              slice_txt=f'synth klaxon {fa[i % 4]:.1f} Hz (square stack + metal ring), score root {nm}')

# ---- tremor (the score's creep) / creak / crack / logoPass ----------------------------------------------------------------------
for c in C('tremor'):
    t0, t1 = c['t'], c['until']; n = int((t1 - t0 + 0.3) * SR); t = tt(n) - 0.15; u = np.clip(t / (t1 - t0), -0.1, 1.5)
    creep = norm_k(loop_fill(flt(seg(BH, CREEP_T, CREEP_T + 4.0, 0.05, 0.05), 'lowpass', 380, 4), n, 0.5, 0.0))
    lev = REF + OFF['tremor'] + np.interp(u, [-0.1, 0.0, 0.5, 0.8, 1.0, 1.25, 1.5], [-50, -42, -34, -27, -21, -21, -40])
    ph = 2 * np.pi * np.cumsum(3.5 + 6.0 * sstep(np.clip(u, 0, 1))) / SR; am = 1 + 0.30 * np.sin(ph) * sstep(np.clip(u * 1.5, 0, 1)) + 0.12 * np.sin(1.7 * ph + 1.0) * sstep(np.clip(u, 0, 1))
    y = creep * db(lev) * am * edge(np.ones(n), 0.05, 0.12); put('blackhole', t0 - 0.15, y, 0.0, 0.2)
    LOG.append(('tremor-creep', t0, f'blackhole {CREEP_T:.2f}-{CREEP_T + 4:.2f}s lowpass 380, AM 3.5->9.5 Hz', music_k(t0, t1), REF - 21.0, pk_of(y)))
for c in C('creak'):
    t0, t1 = c['t'], c['until']; L = t1 - t0; n = int((L + 0.25) * SR); t = tt(n); u = np.clip(t / L, 0, 1)
    gro = tex(MET, MET_GROAN, MET_GROAN + 3.5, bpf=[40, 700], flat=True); gro = loop_fill(gro, int(n * 1.6), 0.5); cr = tex(MET, MET_CREAK, MET_CREAK + 2.4, bpf=[300, 5000], flat=True); cr = loop_fill(cr, int(n * 1.6), 0.4)
    wob = lambda f, a, p: 1 + a * np.sin(2 * np.pi * f * t + p)
    y1 = level_flat(vread(gro, 0.85 + 0.25 * u * wob(0.7, 0.08, 0.0))) * (0.15 + 0.85 * u ** 1.1)
    y2 = level_flat(vread(cr, (0.9 + 0.2 * u) * wob(1.3, 0.1, 1.0))); y3 = level_flat(vread(cr, 0.68 * wob(0.9, 0.12, 2.0)))
    d = int(0.37 * SR); y3 = np.concatenate([np.zeros((2, d)), y3[:, :-d]], 1)
    y = y1 * 1.0 + y2 * (0.15 + 0.85 * u ** 1.6) * 0.8 + y3 * (0.1 + 0.9 * u ** 2.0) * 0.6; y = widen(y, 0.009) * (np.minimum(1, t / 0.12) * (t < L)) ; y = edge(y, 0.01, 0.012)
    place('metal', 'creak', t1, y, off=OFF['creak'], floor=REF - 9, ref=(-1.0, 0.0), win=0.15, pre=L, send=0.22, slice_txt=f'metal groan {MET_GROAN:.2f}s (low) + creak {MET_CREAK:.2f}s x(0.9->1.1, 0.68) wobbling, rising; cut at the shatter', sync='peak')
for c in C('crack'):
    t0, t1 = c['t'], c['until']; y, _ = crackle_seq(t0, t1, 7, 46, seed=3); y = y[:, :int((t1 - t0) * SR + 0.02 * SR)]; y = edge(y, 0.001, 0.01)
    place('metal', 'crack', t0, y, off=OFF['crack'], floor=REF - 11, ref=(0.2, t1 - t0), win=0.08, pre=0.0, send=0.18, slice_txt=f'metal bed 2-10 kHz crack grains (of {len(MET_CRACKS)}), rate 7->46/s, panned L->R')
for c in C('logoPass'):
    w2 = tex(HITS, WH[1][1], WH[1][1] + 2.2, hp=120); g2 = tex(MET, MET_GROAN, MET_GROAN + 2.2, bpf=[70, 1600], flat=True); src = w2 + 0.9 * g2[:, :w2.shape[1]]
    y, pre = fly(src, 4.2, 2.1, 0.95, 1.0, 0.7, 0.5, -0.95, -0.45, 0.6)
    place('whoosh', 'logoPass', c['t'], y, off=OFF['logopass'], floor=REF - 7, ref=(-0.5, 0.5), win=0.15, pre=pre, send=0.2, slice_txt=f'hits {WH[1][1]:.2f}s whoosh + metal groan {MET_GROAN:.2f}s, slow (doppler 0.7->0.5), panned left', sync='peak')
    sc = tex(MET, *MET_RING, bpf=[200, 2500], flat=True); y, pre = fly(sc, 3.6, 1.8, 0.8, 0.9, 0.6, 0.45, -0.9, -0.5, 0.6)
    place('whoosh', 'logoPass-metal', c['t'], y, off=OFF['logopass'] + 3, floor=REF - 10, ref=(-0.5, 0.5), win=0.15, pre=pre, send=0.25, slice_txt=f'metal ring tail {MET_RING[0]}-{MET_RING[1]}s slowed 0.6->0.45x, left')

# ---- shatter (b92): the logo explodes -- metal shatter + sub drop + braam, the loudest moment of the film ---------------------------
for c in C('shatter'):
    t = c['t']; cr, pc = hit(MET, MET_CRASH[0], 3.4, 1.0, fade=1.2, lead=0.03)
    place('metal', 'shatter-crash', t, cr, off=OFF['shatter'], ref=(0.0, 0.8), win=0.15, pre=pc, send=0.25, slice_txt=f'metal crash {MET_CRASH[0]:.2f}s (massive debris), 3.4 s', sync='onset')
    br, pb = hit(TRL, BRAAM_T['shatter'], 3.6, 0.92, fade=1.2); place('braam', 'shatter-braam', t, br, off=OFF['shatter'] + 1.5, ref=(0.0, 0.8), win=0.15, pre=pb, send=0.25, slice_txt=f'trailer braam {BRAAM_T["shatter"]:.3f}s x0.92', sync='onset')
    sd, ps = sub_drop(3.0, 1.35, 0.6); place('impact', 'shatter-subdrop', t, sd, off=OFF['shatter'] + 3.5, ref=(0.0, 0.8), win=0.2, pre=ps, send=0.2, slice_txt='hits boom note, varispeed 1.35->0.6 (53->24 Hz sub drop)')
    bm, pbm = boom(2.4, 0.8, 1.4, lp=130); place('impact', 'shatter-boom', t, bm, off=OFF['shatter'] + 4.5, ref=(0.0, 0.8), win=0.2, pre=pbm, send=0.25, slice_txt=f'hits boom {BOOM_T:.2f}s x0.8 (31 Hz)')
    cl, pcl = clang(0.5, 2.4); place('impact', 'shatter-clang', t, cl, off=OFF['shatter'] + 5, ref=(0.0, 0.8), win=0.1, pre=pcl, send=0.3, slice_txt=f'hits clang {CLANG_T:.2f}s x0.5')
    tp = PING_T[1]; ping = flt(seg(LASER, tp - 0.01, tp + 0.4, 0.0005, 0.08), 'highpass', 1500); ping = spd(ping, 0.7); ping = ping * np.exp(-tt(ping.shape[1]) / 0.12)
    place('impact', 'shatter-spark', t, ping, off=OFF['shatter'] + 3, ref=(0.0, 0.8), win=0.05, pre='onset', send=0.3, slice_txt=f'laser ping {tp:.2f}s x0.7, the first crack of light')
for c in C('shardRain'):
    t0, t1 = c['t'], c['until']; L = t1 - t0; n = int((L + 1.2) * SR); y = np.zeros((2, n)); g = np.random.default_rng(7); cnt = 0
    ring = tex(MET, *MET_RING, bpf=[700, 7000], flat=False); ring2 = tex(MET, *MET_RING2, bpf=[700, 7000], flat=False)
    tgr = 0.02
    while tgr < L:
        u = tgr / L; sp = 0.33 + 0.8 * sstep(u) ** 1.2; gdur = min(0.5, 0.5 / sp); src = ring if g.random() < 0.6 else ring2; o = g.uniform(0, src.shape[1] / SR - 0.6)
        gr_ = src[:, int(o * SR):int((o + gdur * sp + 0.05) * SR)]; gr_ = spd(gr_, sp) * np.exp(-tt(spd(gr_, sp).shape[1]) / (0.16 / (0.5 + sp)))
        pn = g.uniform(-0.9, 0.9); gl, grr = pan_gains(pn); gr_ = edge(gr_, 0.001, 0.01) * np.array([[gl], [grr]]) * 0.7071 * db(-10 * u + g.normal(0, 2.5)) * (1.3 if cnt == 0 else 1.0)
        i = int(tgr * SR); m = min(gr_.shape[1], n - i); y[:, i:i + m] += gr_[:, :m]; cnt += 1; tgr += g.exponential(0.13) * (1.0 - 0.45 * sstep(u)) + 0.02
    place('metal', 'shardRain', t0, y, off=OFF['shard'], ref=(0.0, L), win=0.15, pre=0.0, send=0.3, slice_txt=f'metal ring tails {MET_RING}/{MET_RING2} s, {cnt} grains, varispeed 0.33->1.13 (slow-mo, then speeding up), pan random')

# ---- suck: the black hole's suction roar rising as the shards are pulled in -----------------------------------------------------
for c in C('suck'):
    t0, t1 = c['t'], c['until']; L = t1 - t0; gw = tex(BH2, *BH2_GROWL, flat=True, win=0.4)
    y, pre = swell(gw, L, 0.5, p=2.0, rate=(0.8, 1.75), opening=True, lp0=300, tau=0.12, tail_fade=0.15); y = widen(y, 0.013)
    place('blackhole', 'suck-growl', t1, y, off=OFF['suck'], floor=REF - 8, ref=(-1.0, 0.0), win=0.15, pre=pre, send=0.2, slice_txt=f'blackhole2 rising growl {BH2_GROWL[0]}-{BH2_GROWL[1]}s, varispeed 0.8->1.75, LP opening; peak = the horizon', sync='peak')
    BCUT = 96.0; span = L
    wind = flt(seg(BH, BCUT - span - 0.3, 99.35, 0.05, 0.02), 'highpass', 90, 4); wt0 = t0 - 0.3; tw = wt0 + tt(wind.shape[1]); steady = (tw >= t0) & (tw <= t1 - 0.3); wind = wind * db(-kms(wind[:, steady]))
    idx = np.clip((tw * SR).astype(int), 0, N - 1); frac = np.clip((tw - t0) / span, 0, 1); off_w = 11.0 + (4.0 - 11.0) * frac; lev = np.maximum(mk_sm[np.minimum(idx, int(t1 * SR))] - off_w, REF - 50)
    y = wind * db(lev) * sstep((tw - wt0) / 0.5); put('blackhole', wt0, y, 0.0, 0.2); LOG.append(('suck-wind', t0, f'blackhole {BCUT - span - 0.3:.1f}-99.35s (cut at 96.0 on the horizon), HP 90', music_k(t0, t1), float(lev[steady].mean()), pk_of(y)))
    src = tex(HITS, WH[4][1], WH[4][1] + 2.2, hp=300)[:, ::-1]; src = np.concatenate([src, src[:, ::-1]], 1); dur = min(L, 3.2); n = int(dur * SR); u = tt(n) / dur
    ys = level_flat(vread(src, 0.7 + 1.0 * u ** 1.3)) * u ** 2.2; gl, gr = pan_gains(0.7 * np.sin(2 * np.pi * np.cumsum(1.2 + 6 * u ** 2) / SR)); ys = edge(ys * np.stack([gl, gr]) * 0.7071, 0.05, 0.004)
    place('whoosh', 'suck-whoosh', t1, ys, off=OFF['suck'] + 2, floor=REF - 10, ref=(-1.0, 0.0), win=0.15, pre=dur, send=0.2, slice_txt=f'hits whoosh {WH[4][1]:.2f}s reversed, varispeed 0.7->1.7, rotating pan')
for c in C('horizonStorm'):
    t0, t1 = c['t'], c['until']; L = t1 - t0; n = int((L + 0.1) * SR); t = tt(n); u = np.clip(t / L, 0, 1); g = np.random.default_rng(11)
    sz = loop_fill(tex(LASER, *SIZZLE, hp=2500, flat=True), n, 0.2); imp = np.zeros(n); dens = 30 + 170 * u ** 1.5; hits_ = g.random(n) < dens / SR; imp[hits_] = np.exp(g.normal(0, 0.8, hits_.sum()))
    imp = lfilter([1.0], [1.0, -np.exp(-1 / (0.0035 * SR))], imp); imp = imp / (imp.max() + 1e-9); y = sz * imp * (0.15 + 0.85 * u ** 1.2); gl, gr = pan_gains(0.6 * np.sin(2 * np.pi * np.cumsum(3 + 10 * u) / SR)); y = edge(y * np.stack([gl, gr]) * 0.7071, 0.03, 0.02)
    place('metal', 'horizonStorm', t0, y, off=OFF['storm'], floor=REF - 14, ref=(L * 0.4, L), win=0.1, pre=0.0, send=0.15, slice_txt='laser sizzle 33-39 s HP 2.5k x random crackle impulses (30->200/s), rising, orbiting pan')
HZ = sorted(C('horizon'), key=tm)
for i, c in enumerate(HZ):
    s = float(c.get('size', 1.0)); tp = PING_T[i % 3]; sp = float(np.clip(1.6 / (0.6 + 0.45 * s), 0.55, 1.7)); L = min(0.12 + 0.07 * s, 0.7)
    p = flt(seg(LASER, tp - 0.01, tp + L * sp + 0.05, 0.0005, 0.02), 'highpass', 800); p = spd(p, sp); p = edge(p * np.exp(-tt(p.shape[1]) / (0.03 + 0.03 * s)), 0.0005, 0.01)
    parts = [(p, 0.01 / sp, 1.0)]
    if s > 1.0: tb_, pbt = snd_thud(1.5 + 0.2 * (3 - min(s, 3))); parts.append((tb_, pbt, 0.35 * min(s, 3.5) / 3.0))
    y, pre = mix_at(parts); last = (i == len(HZ) - 1) or bool(c.get('emblem'))
    place('warp', f'horizon#{i} size={s:.2f}', c['t'], y, off=float(np.clip(OFF['horizon'] + 2.0 - 2.0 * min(s, 3.2), 1.0, 11.0)) - (3.0 if c.get('emblem') else 2.0 if last else 0.0), floor=REF - 16, ref=(-0.1, 0.3), win=0.05, pre='onset', pan=float(np.cos(i * 2.399)) * 0.8, send=0.2,
          slice_txt=f'laser ping {tp:.2f}s x{sp:.2f}' + (' + thud' if s > 1.0 else ''), sync='onset' if last else None)
    if last:
        bm, pbm = boom(1.6, 1.0, 1.0, lp=170); place('impact', 'horizon-final-boom', c['t'], bm, off=OFF['horizon'] - 4, floor=REF - 10, ref=(-0.1, 0.4), win=0.1, pre=pbm, send=0.3, slice_txt='hits boom, the largest shard crossing')

# ---- date: shimmer in, crack, small shatter, suction into the cut (v2's) ---------------------------------------------------------
for c in C('dateIn'):
    t1 = c.get('until', c['t'] + 0.25); L = max(t1 - c['t'], 0.1); hs = tex(HITS, WH[4][1], WH[4][1] + 2.2, hp=900); y, pre = swell(hs, L, 0.05, p=1.6, rate=(0.8, 1.7), tail_fade=0.02); y = widen(y, 0.012)
    place('whoosh', 'dateIn-whoosh', t1, y, off=OFF['datein'] - 5, floor=REF - 13, ref=(-0.3, 0.0), win=0.08, pre=pre, send=0.2, slice_txt=f'hits whoosh {WH[4][1]:.2f}s HP 900 rising 0.8->1.7x into the clunk', sync='peak')
    fl = tex(BH2, *BH2_FLASH, hp=3500, flat=True); y, pre = swell(fl, 0.05, 2.2, p=1.0, tau=0.7); y = widen(y, 0.015)
    place('swell', 'dateIn-shimmer', t1, y, off=OFF['datein'], floor=REF - 20, ref=(0.0, 1.0), win=0.15, pre=pre, send=0.35, slice_txt='blackhole2 flash HP 3.5k, soft shimmer bloom after the letters land')
for c in C('dateLand'):
    b, pb = boom(1.3, 1.25, 0.8, lp=240); cl, pc = clang(0.7, 1.3); mt, pm = hit(MET, MET_CRASH[1], 0.9, 1.25, fade=0.4); y, pre = mix_at([(b, pb, 1.0), (cl, pc, 0.9), (mt, pm, 0.8)])
    place('impact', 'dateLand', c['t'], y, off=OFF['dateland'], floor=REF - 10, ref=(-0.2, 0.5), win=0.1, pre=pre, send=0.25, sync='onset', slice_txt=f'hits boom x1.25 + clang {CLANG_T:.2f}s x0.7 + metal crash {MET_CRASH[1]:.2f}s x1.25 (steel clunk, short ring)')
for c in C('dateCrack'):
    t0, t1 = c['t'], c['until']; y, _ = crackle_seq(t0, t1, 6, 30, pan0=-0.5, pan1=0.5, seed=5); y = edge(y[:, :int((t1 - t0) * SR + 0.02 * SR)], 0.001, 0.01)
    place('metal', 'dateCrack', t0, y, off=OFF['datecrack'], floor=REF - 16, ref=(0.0, t1 - t0), win=0.08, pre=0.0, send=0.2, slice_txt='metal crack grains, 6->30/s')
for c in C('dateShatter'):
    t = c['t']; cr, pc = hit(MET, MET_CRASH[1], 2.0, 1.12, fade=0.7); place('metal', 'dateShatter-crash', t, cr, off=OFF['dateshatter'], ref=(0.0, 0.8), win=0.12, pre=pc, send=0.25, slice_txt=f'metal crash {MET_CRASH[1]:.2f}s x1.12', sync='onset')
    br, pb = hit(TRL, BRAAM_T['date'], 2.0, 1.1, fade=0.7); place('braam', 'dateShatter-braam', t, br, off=OFF['dateshatter'] + 3, ref=(0.0, 0.8), win=0.12, pre=pb, send=0.25, slice_txt=f'trailer braam {BRAAM_T["date"]:.3f}s x1.1')
    bm, pbm = boom(1.7, 1.05, 1.0, lp=170); place('impact', 'dateShatter-boom', t, bm, off=OFF['dateshatter'] + 2, ref=(0.0, 0.8), win=0.12, pre=pbm, send=0.25, slice_txt='hits boom x1.05')
for c in C('dateSuck'):
    t1 = c['until']; dur = min(1.35, c['until'] - c['t'] + 0.1); n = int(dur * SR); u = tt(n) / dur
    src = flt(seg(HITS, WH[2][1], WH[2][1] + 2.2, 0.01, 0.01), 'highpass', 220, 4)[:, ::-1]; src = np.concatenate([src, src[:, ::-1]], 1)
    y = level_flat(vread(src, 0.7 + 1.0 * u ** 1.3)) * (u ** 2.4); gl, gr = pan_gains(0.5 * np.sin(2 * np.pi * np.cumsum(1.5 + 7 * u ** 2) / SR)); y = edge(y * np.stack([gl, gr]) * 0.7071, 0.05, 0.004)
    place('whoosh', 'dateSuck', t1, y, off=OFF['datesuck'], floor=REF - 12, ref=(-0.5, 0.0), win=0.1, pre=dur, send=0.2, slice_txt=f'hits whoosh {WH[2][1]:.2f}s reversed, varispeed 0.7->1.7 (suction swell, cut on the end)', sync='peak')
    th, pre = snd_thud(0.95); place('impact', 'dateSuck-gulp', t1, th, off=OFF['datesuck'] + 4, floor=REF - 16, ref=(-0.6, 0.0), win=0.1, pre=pre, send=0.25, slice_txt='hits boom short x0.95 (the date is gone)')
for c in C('endFlash'):
    t = c['t']; bf, pbf = hit(BH2, BH2_FINAL, 4.2, 1.0, fade=1.6); place('blackhole', 'endFlash-boom', t, bf, off=OFF['endflash'], floor=REF - 4, ref=(0.0, 1.0), win=0.2, pre=pbf, send=0.3, slice_txt=f'blackhole2 final boom {BH2_FINAL:.2f}s', sync='onset')
    sd, ps = sub_drop(3.6, 1.15, 0.55); place('impact', 'endFlash-subdrop', t, sd, off=OFF['endflash'] + 0.5, floor=REF - 7, ref=(0.0, 1.0), win=0.2, pre=ps, send=0.25, slice_txt='hits boom note varispeed 1.15->0.55')
    br, pb = hit(TRL, TRL_FINAL, 3.6, 0.8, fade=1.4); place('braam', 'endFlash-braam', t, br, off=OFF['endflash'] + 1, floor=REF - 8, ref=(0.0, 1.0), win=0.2, pre=pb, send=0.3, slice_txt=f'trailer final boom {TRL_FINAL:.3f}s x0.8')
    cl, pcl = clang(0.25, 2.6); place('impact', 'endFlash-clang', t, cl, off=OFF['endflash'] + 5, floor=REF - 12, ref=(0.0, 1.0), win=0.1, pre=pcl, send=0.35, slice_txt=f'hits clang {CLANG_T:.2f}s x0.25 (two octaves down)')
    cr, pc = hit(MET, MET_CRASH[2], 1.6, 0.8, fade=0.8); place('metal', 'endFlash-metal', t, cr, off=OFF['endflash'] + 4, floor=REF - 12, ref=(0.0, 1.0), win=0.1, pre=pc, send=0.3, slice_txt=f'metal crash {MET_CRASH[2]:.2f}s x0.8')

# ---- glint: distant warp glints before the first ship (small, high, a reversed ting) -----------------------------------------------------------
for i, c in enumerate(sorted(C('glint'), key=tm)):
    sp = [1.0, 1.25, 1.55][i % 3]; g_ = tex(MET, *MET_RING, bpf=[2500, 9500]); o = [0.2, 0.9, 1.5][i % 3]; gr = spd(g_[:, int(o * SR):int((o + 0.5) * SR)], sp)
    fwd = edge(gr * np.exp(-tt(gr.shape[1]) / 0.09), 0.0005, 0.02); rn = int(0.22 * SR); rev = fwd[:, :rn][:, ::-1] * np.sin(np.linspace(0, np.pi / 2, rn)) ** 2
    place('warp', f'glint#{i}', c['t'], np.concatenate([rev, fwd], 1), off=OFF['glint'], floor=REF - 22, ref=(-0.2, 0.4), win=0.05, pre=rn / SR, pan=[-0.6, 0.5, -0.2][i % 3], send=0.4, slice_txt=f'metal ring {MET_RING[0]}-{MET_RING[1]}s +{o:.1f}s BP 2.5-9.5k x{sp}, reversed ting into the cue')
# ---- shock: a ring shockwave off the finished logo on the climax chord (deep air-burst whoomp + debris spray) --------------------------------------
for c in C('shock'):
    t = c['t']; b, pb = boom(2.2, 0.8, 1.4, lp=140); place('impact', 'shock-whoomp', t, b, off=OFF['shock'], ref=(0.0, 0.6), win=0.15, pre=pb, send=0.3, sync='onset', slice_txt=f'hits boom {BOOM_T:.2f}s x0.8 (31 Hz air-burst)')
    src = tex(HITS, WH[0][1], WH[0][1] + 2.2, hp=90, lp=2800, flat=True); n = int(1.4 * SR); tt_ = tt(n); y = vread(loop_fill(src, n * 2), 1.1 - 0.5 * sstep(tt_ / 1.4)); y = widen(y * np.minimum(1, tt_ / 0.004) * np.exp(-tt_ / 0.38))
    place('impact', 'shock-air', t, y, off=OFF['shock'] + 1.5, ref=(0.0, 0.6), win=0.1, pre='onset', send=0.3, slice_txt='hits whoosh LP 2.8k read 1.1->0.6x, the pressure front')
    y, _ = crackle_seq(t, t + 1.2, 38, 6, -0.9, 0.9, seed=9); place('metal', 'shock-debris', t + 0.04, y, off=OFF['shock'] + 5, ref=(0.0, 1.0), win=0.1, pre=0.0, send=0.25, slice_txt='metal crack grains 38->6/s, debris spray')
# ---- flyby: the three ships blast over the lens at full burn, jet roar with a doppler drop, right to left, the last one over the top on the cut ------------
for c in C('flyby'):
    t1 = c['until']; sc = tex(ENG, *ENG_SCREAM2, hp=200); y, pre = fly(sc, 2.6, 1.0, 0.32, 0.6, 1.7, 0.6, 0.9, -0.9, 0.2)
    place('whoosh', 'flyby-scream', t1, y, off=OFF['flyby'], ref=(-0.3, 0.3), win=0.1, pre=pre, send=0.15, sync='peak', slice_txt=f'engines scream {ENG_SCREAM2[0]}-{ENG_SCREAM2[1]}s doppler 1.7->0.6, R->L, peak on the cut')
    rs = tex(ENG, *ENG_ROAR, lp=4000, flat=True); y, pre = fly(rs, 2.6, 1.0, 0.38, 0.7, 1.25, 0.55, 0.7, -0.8, 0.25)
    place('whoosh', 'flyby-roar', t1, y, off=OFF['flyby'] + 1, ref=(-0.3, 0.3), win=0.1, pre=pre, send=0.15, slice_txt=f'engines roar {ENG_ROAR[0]}-{ENG_ROAR[1]}s doppler 1.25->0.55, R->L')
    b, pb = boom(1.8, 1.1, 1.0, lp=200); place('impact', 'flyby-thump', t1, b, off=OFF['flyby'] + 3, ref=(-0.1, 0.4), win=0.1, pre=pb, send=0.25, slice_txt='hits boom x1.1, the ship over the top')

# ---- chunk: a giant piece of the shattered logo tumbles past the lens (heavy low rush, doppler drop, grinding tumbling metal) ------------------------
CH_MET = [MET_GROAN, MET_CREAK, MET_RING2[0], MET_GROAN + 3.0]; CH_AM = [3.0, 5.0, 4.0, 6.5]; CH_RATE = [(1.25, 0.6), (1.4, 0.65), (1.15, 0.55), (1.3, 0.7)]
for i, c in enumerate(sorted(C('chunk'), key=tm)):
    t = c['t']; pn = float(c.get('pan', 0.0)); sz = float(c.get('size', 1.0)); r0, r1 = CH_RATE[i % 4]; p0, p1 = float(np.clip(pn - 0.55, -1, 1)), float(np.clip(pn + 0.55, -1, 1))
    if pn < 0: p0, p1 = float(np.clip(pn + 0.55, -1, 1)), float(np.clip(pn - 0.55, -1, 1))
    wsrc = tex(HITS, WH[i % 5][1], WH[i % 5][1] + 2.2, hp=50, lp=2200); y, pre = fly(wsrc, 2.6, 1.05, 0.45, 0.8, r0, r1, p0, p1, 0.3)
    place('whoosh', f'chunk#{i}-rush', t, y, off=OFF['chunk'], k=sz, ref=(-0.3, 0.5), win=0.12, pre=pre, send=0.2, sync='peak', slice_txt=f'hits whoosh {WH[i % 5][1]:.2f}s LP 2.2k, doppler {r0}->{r1}, pan {p0:+.2f}->{p1:+.2f}, size {sz}')
    gsrc = tex(MET, CH_MET[i % 4], CH_MET[i % 4] + 2.4, bpf=[120, 3800], flat=True); y, pre = fly(gsrc, 2.6, 1.0, 0.4, 0.7, r0 * 0.8, r1 * 0.8, p0, p1, 0.3)
    tm_ = tt(y.shape[1]); y = y * (1 + 0.5 * np.sin(2 * np.pi * CH_AM[i % 4] * tm_ + i)) / 1.2
    place('metal', f'chunk#{i}-grind', t, y, off=OFF['chunk'] + 2, k=sz, ref=(-0.3, 0.5), win=0.12, pre=pre, send=0.25, slice_txt=f'metal {CH_MET[i % 4]:.2f}s grind BP 120-3.8k, tumble AM {CH_AM[i % 4]} Hz, rate x0.8')
    b, pb = boom(1.4, 0.9 + 0.06 * i, 0.8, lp=150); place('impact', f'chunk#{i}-weight', t, b, off=OFF['chunk'] + 4, k=sz, ref=(-0.1, 0.5), win=0.12, pre=pb, send=0.25, slice_txt='hits boom, the mass passing the lens')

WARPS = C('warpIn')
if WARPS:
    e0 = min(c['t'] for c in WARPS) - 0.1; e1 = ([c['t'] for c in C('wheel')] or [43.1])[0] + 0.5; n = int((e1 - e0) * SR)
    eb_ = norm_k(loop_fill(flt(seg(ENG, ENG_BEDWIN, ENG_BEDWIN + 4.0, 0.05, 0.05), 'lowpass', 420, 4), n, 0.5, 0.0)); i0 = int(e0 * SR)
    lev = mk_sm[i0:i0 + n] - OFF['engbed']; y = eb_ * db(lev) * edge(np.ones(n), 0.6, 0.5); put('eng', e0, y, 0.0, 0.05)
    LOG.append(('engine-bed', e0, f'engines {ENG_BEDWIN:.2f}-{ENG_BEDWIN + 4:.2f}s steady low drone, LP 420, under the ship scenes', music_k(e0, e1), float(lev.mean()), pk_of(y)))
CUT_T = (C('dateSuck') or [None])[0]; CUT_T = CUT_T['until'] if CUT_T else DUR - 3.0
fn = int((DUR - (CUT_T - 0.4)) * SR); fl_ = norm_k(loop_fill(flt(seg(BH, CREEP_T, CREEP_T + 4.0, 0.05, 0.05), 'lowpass', 240, 4), fn, 0.5, 0.7)) * db(REF - 32.0) * sstep(tt(fn) / 1.4)
put('floor', CUT_T - 0.4, fl_, 0.0, 0.0); LOG.append(('floor', CUT_T - 0.4, 'blackhole creep window lowpass 240 (faint rumble to the end)', music_k(CUT_T, DUR), REF - 32.0, pk_of(fl_)))
FADE = 1.6; fade_g = (1.0 - 0.5 * sstep((tt(N) - (DUR - FADE)) / FADE)).astype(np.float32)          # the film fades out over its last 1.6 s: the effects with it (to a floor, never to zero)
for b in BUSES: BUSES[b]['dry'] *= fade_g; BUSES[b]['send'] *= fade_g

# ------------------------------------------------------------------ the score dips under the biggest moments (b16 pass, b28/b44 arrivals, b92 shatter, b112 endFlash)
def cue_time(name):
    if name.startswith('warpIn'):
        s = int(name[6:]); l = [c for c in C('warpIn') if c.get('ship', 0) == s]; return l[0]['t'] if l else None
    l = C(name); return l[0]['t'] if l else None
duck = np.ones(N); tN = tt(N); DUCKED = []
for nm, depth in DUCK:
    tc = cue_time(nm)
    if tc is None: continue
    a = sstep((tN - (tc - 0.045)) / 0.045); r = 1.0 - np.clip((tN - (tc + 0.30)) / 1.1, 0, 1); env = a * sstep(r); duck = np.minimum(duck, 1 - (1 - db(-depth)) * env); DUCKED.append((nm, tc, depth))
music_raw = music; music = music * duck
print('score ducked under: ' + ', '.join(f'{nm} @{tc:.2f}s -{d:.1f} dB' for nm, tc, d in DUCKED))

# ------------------------------------------------------------------ reverb, climax-chord cap, assemble
print('reverb ...')
def conv(x, ir): return fftconvolve(x.astype(np.float64), ir)[:N]
TOT = {}
for b, d in BUSES.items():
    ir = IRS[BUS_IR[b]]; TOT[b] = d['dry'].astype(np.float64) + np.stack([conv(d['send'], ir[0]), conv(d['send'], ir[1])])
fx_nx = sum(v for k, v in TOT.items() if k not in EXEMPT); fx_k = k_weight(fx_nx); fxms = (fx_k ** 2).mean(0)
hop = int(0.05 * SR); cap = np.ones(N); worst = -99.0
a0, a1 = int(CHORD_T0 * SR), int(min(CHORD_T1, DUR) * SR); nbk = (a1 - a0) // hop; cg = np.zeros(nbk)
for i in range(nbk):
    s = slice(a0 + i * hop, a0 + (i + 1) * hop); fd = 10 * np.log10(uniform_filter1d(fxms[s], hop).max() + 1e-12); md = 10 * np.log10(mk[max(s.start - hop * 3, 0):s.stop + hop * 3].mean() + 1e-12)
    over = fd - (md - CHORD_CAP); cg[i] = -max(over, 0.0); worst = max(worst, over)
cg = uniform_filter1d(minimum_filter1d(cg, 5, mode='nearest'), 4, mode='nearest'); cap[a0:a0 + nbk * hop] = np.repeat(db(cg), hop); cap[a0:a0 + int(0.06 * SR)] = 1.0; cap = uniform_filter1d(cap, int(0.05 * SR))
print(f'  chord cap {CHORD_T0:.2f}-{CHORD_T1:.2f}s (all but shine + b80 braam): worst excess over (music - {CHORD_CAP:.0f} dB) before the cap = {worst:+.1f} dB' + ('  -> effects pulled down there' if worst > 0 else '  -> no reduction needed'))
for b in TOT:
    if b not in EXEMPT: TOT[b] = TOT[b] * cap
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
for it in range(8):
    gl_ = limit(mix * G, ceil_db); out = mix * G * gl_; lu = lufs(out); tp = true_peak(out)
    if tp > A.ceiling + 0.02: ceil_db -= (tp - A.ceiling) + 0.05; continue
    if abs(lu - A.lufs) > 0.06: G *= db(A.lufs - lu); continue
    break
endg = 1.0 - sstep((tt(N) - (DUR - 0.08)) / 0.08) * (tt(N) > DUR - 0.08); endg[-1] = 0.0; gl_ = gl_ * endg; out = mix * G * gl_       # the last 80 ms fade to zero: no click at the very end of the file
print(f'  limiter: max gain reduction {20 * np.log10(gl_.min() + 1e-12):.2f} dB at {np.argmin(gl_) / SR:.2f} s, loudness {lu:.2f} LUFS, true peak {tp:.2f} dBTP;  >3 dB reduction for {np.mean(gl_ < db(-3)) * DUR * 1000:.0f} ms, >1.5 dB for {np.mean(gl_ < db(-1.5)) * DUR * 1000:.0f} ms')
def w16(path, x):
    d = (rng.random(x.shape) - rng.random(x.shape)) / 32768.0
    wavfile.write(path, SR, np.clip(np.round((x + d) * 32767.0), -32768, 32767).astype(np.int16).T)
os.makedirs(os.path.dirname(os.path.abspath(A.out)), exist_ok=True); w16(A.out, out); print('wrote', A.out)
GRP = {'music': ['music'], 'beams': ['beams'], 'whoosh': ['whoosh'], 'warps': ['warp', 'eng'], 'impacts': ['impact', 'braam', 'braam80'], 'swells': ['swell'], 'metal': ['metal'],
       'synth': ['synth'], 'shine': ['shine'], 'blackhole': ['blackhole', 'floor']}
STEM = {nm: (music if nm == 'music' else sum(TOT[b] for b in bl)) for nm, bl in GRP.items()}
if A.stems:
    os.makedirs(A.stems, exist_ok=True)
    for nm, x in STEM.items(): wavfile.write(os.path.join(A.stems, f'ashen_{nm}.wav'), SR, (x * G * gl_).T.astype(np.float32))
    print('stems ->', A.stems, '(float32, same master gain and limiter: they sum to the master)')

# ------------------------------------------------------------------ reports and checks
def rdb(x): return 10 * np.log10((x ** 2).mean() + 1e-14)
def segm(x, a, b): return x[:, int(max(a, 0) * SR):int(min(b, DUR) * SR)]
print('\n=== cue -> slice -> level (pre-master dB, K-weighted per-channel mean square of the loudest window; under = music around the cue - fx) ===')
print(f'{"cue":26s} {"t":>7s} {"music":>7s} {"fx":>7s} {"under":>6s} {"peak":>6s}  slice')
for k, t, sl, mref, tg, pk in sorted(LOG, key=lambda q: q[1]):
    if A.quiet and k in ('beam-ignition', 'punch'): continue
    print(f'{k:26s} {t:7.3f} {mref:7.1f} {tg:7.1f} {mref - tg:6.1f} {pk:6.1f}  {sl}')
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
    print(f'  {s["name"]:8s} {a:6.2f}-{b:6.2f}  music {10 * np.log10((mz ** 2).mean() + 1e-14):6.1f}  fx {10 * np.log10((fz ** 2).mean() + 1e-14):6.1f}  fx vs music {10 * np.log10((fz ** 2).mean() + 1e-14) - 10 * np.log10((mz ** 2).mean() + 1e-14):+5.1f} dB')
print(f'\nMASTER: {lu:.2f} LUFS integrated, true peak {tp:.2f} dBTP, sample peak {np.abs(out).max():.4f}, length {out.shape[1]} samples = {out.shape[1] / SR:.3f} s (film {DUR:.3f} s), 48 kHz stereo 16 bit')
print('\n=== checks ===')
q = np.round(out.T * 32767).astype(np.int16)
print(f'clipping: samples at full scale = {int((np.abs(q) >= 32767).sum())}; true peak {tp:.2f} dBTP ({"ok" if tp <= A.ceiling + 0.05 else "OVER"})')
print(f'length: {"exactly the film" if out.shape[1] == N else "DIFFERENT"} ({out.shape[1]} vs {N} samples)')
L_ = int(4 * SR); xc = fftconvolve(music_raw[0, :L_], music_raw[0, :L_][::-1]); xc2 = fftconvolve(out[0, :L_] * 1.0, music_raw[0, :L_][::-1]); lag = int(np.argmax(xc2)) - (L_ - 1)
print(f'alignment: master vs score cross-correlation lag (first 4 s) = {lag} samples ({"score at its own times" if lag == 0 else "MISALIGNED"})')
w = int(0.25 * SR); bad = []; zero = 0
for i in range(0, N - w, w // 2):
    r = rdb(out[:, i:i + w])
    if r < -60: bad.append((i / SR, r))
    if not np.any(q[i:i + w]): zero += 1
print(f'silence scan (0.25 s windows below -60 dBFS): {len(bad)}' + ('' if not bad else '  at ' + ', '.join(f'{a:.2f}s({b:.0f})' for a, b in bad[:12])) + f';  all-zero windows: {zero};  last 0.25 s: {rdb(out[:, -w:]):.1f} dBFS, last sample {np.abs(out[:, -1]).max() * 32768:.1f} LSB')
a0, a1 = int((CHORD_T0 + 0.08) * SR), int(min(CHORD_T1, DUR) * SR); fz = (k_weight(sum(TOT[b] for b in TOT if b not in EXEMPT)[:, a0:a1] * (G * gl_[a0:a1])) ** 2).mean(0); mz = (k_weight(MUG[:, a0:a1]) ** 2).mean(0); h = int(0.1 * SR)
gap = min(10 * np.log10(uniform_filter1d(mz, h)[i] + 1e-12) - 10 * np.log10(uniform_filter1d(fz, h)[i] + 1e-12) for i in range(0, fz.size, h // 2))
sh_ = (k_weight(TOT['shine'][:, a0:a1] * (G * gl_[a0:a1])) ** 2).mean(0); shg = np.max(10 * np.log10(uniform_filter1d(sh_, h) + 1e-12) - 10 * np.log10(uniform_filter1d(mz, h) + 1e-12))
print(f'climax chord window {CHORD_T0:.2f}-{CHORD_T1:.2f}s: loudest non-shine effect is {gap:.1f} dB under the music (required >= {CHORD_CAP:.0f}): {"ok" if gap >= CHORD_CAP - 0.3 else "FAIL"};  the shine peaks at {shg:+.1f} dB vs the music there')
E = np.maximum(((FXG) ** 2).mean(0), 1e-14); fails = 0; ncue = 0
def ew(a, b): i0 = int(max(a, 0) * SR); i1 = max(int(min(b, DUR) * SR), i0 + 1); return 10 * np.log10(E[i0:i1].mean() + 1e-14)
for c in CUES:
    ty = c['type']
    if ty in ('music',) or ty not in KNOWN: continue
    t = c['t']; e = ew(t - 0.1, t + 0.5 if 'until' not in c else max(c['until'], t + 0.2)); ncue += 1
    if e < -75: fails += 1; print(f'  cue {ty} at {t:.2f}s: no effect energy ({e:.0f} dB)')
print(f'cue energy: {ncue - fails} of {ncue} cues produced effect energy at their time')

# ---- sync: the 12 biggest effects: the transient of each effect (all its layers, dry, as placed) and of the finished mix, against the cue time -----------------------
import re
print('\n=== sync: transient of the 12 biggest effects (cue = the cue sheet; transient = steepest 12 ms rise of the energy envelope for hits, 100 ms energy maximum for swells and whooshes) ===')
print('    "stem" = the effect\'s own layers (as placed, dry) summed on a timeline; "mix" = the buses the effect lives on, as mixed (dry), within +-0.12 s (onset) / +-0.4 s (peak) of the cue (other effects may sit in the window)')
def base(k): return re.split(r'[-\s]', k)[0]
groups = {}
for k, t, ty, pk in SYNC:
    key = (base(k), round(t, 2), ty); g = groups.setdefault(key, dict(ty=ty, pk=pk, t=t, b=base(k)))
    g['pk'] = max(g['pk'], pk)
big = sorted(groups.values(), key=lambda g: -g['pk'])[:12]; fxm = FXG.mean(0); worst_stem = 0; worst_mix = 0; CUE0 = 6.0
for g in sorted(big, key=lambda g: (g['t'], g['b'])):
    t = g['t']
    lay = [(k, pre, y) for k, tt_, pre, y, sy, bus in LOGY if base(k) == g['b'] and abs(tt_ - t) < 0.003 and 'lead' not in k and ((sy == 'peak') if g['ty'] == 'peak' else (sy != 'peak'))]
    buf = np.zeros((2, int(14 * SR)))
    for k, pre, y in lay:
        i = int(round((CUE0 - pre) * SR)); m = min(y.shape[1], buf.shape[1] - i)
        if i >= 0 and m > 0: buf[:, i:i + m] += y[:, :m]
    j0, j1 = int((CUE0 - 2.0) * SR), int((CUE0 + 0.6) * SR); ms = ((t_onset(buf[:, j0:j1]) + j0 / SR) if g['ty'] == 'onset' else t_peak(buf)) - CUE0
    w_ = 0.12 if g['ty'] == 'onset' else 0.4; i0, i1 = int(max(t - w_, 0) * SR), int(min(t + w_, DUR) * SR)
    gb = {bus for k, tt_, pre, y, sy, bus in LOGY if base(k) == g['b'] and abs(tt_ - t) < 0.003}; bm_ = sum(BUSES[b]['dry'][:, i0:i1].astype(np.float64) for b in gb).mean(0) if gb else fxm[i0:i1]   # the buses this effect lives on (dry), so other effects' swells on other buses do not count
    mm = ((t_onset(bm_, padded=False) + i0 / SR) - t) if g['ty'] == 'onset' else float('nan')
    if abs(ms) > 0.02 and len(lay) > 1:
        for k, pre, y in lay:
            b1 = np.zeros((2, int(14 * SR))); i = int(round((CUE0 - pre) * SR)); b1[:, i:i + y.shape[1]] += y[:, :b1.shape[1] - i]; print(f'      layer {k:22s} own transient {((t_onset(b1[:, j0:j1]) + j0 / SR) - CUE0) * 1000:+6.1f} ms  (first sample at {(t_peak(y[:, :int(0.2 * SR)], 0.002) - pre) * 1000:+.0f} ms re cue, level {20 * np.log10(np.abs(y).max() + 1e-12):.1f} dB)')
    if mm == mm and abs(mm) > 0.0333:
        tmx = t + mm; print(f'      mix transient at {tmx:.3f}s is not this effect; layers whose own steepest rise is within 60 ms of it:')
        for k, tt_, pre, y, sy, bus in LOGY:
            ab = tt_ - pre + t_onset(y)
            if abs(ab - tmx) < 0.06: print(f'         {k:24s} cue {tt_:.3f}s  own steepest rise at {ab:.3f}s  level {20 * np.log10(np.abs(y).max() + 1e-12):.1f} dB')
    worst_stem = max(worst_stem, abs(ms) * 1000); worst_mix = max(worst_mix, abs(mm) * 1000 if mm == mm else 0)
    mstr = ('%+6.1f ms' % (mm * 1000)) if mm == mm else 'n/a (swell peak under other layers)'
    print(f'  {g["b"]:14s} cue {t:7.3f}s  {g["ty"]:5s} ({len(lay)} layers)  stem offset {ms * 1000:+6.1f} ms   mix offset {mstr}   ({"ok" if abs(ms) <= 0.0333 else "CHECK"})')
print(f'sync: worst stem offset {worst_stem:.1f} ms, worst mix offset {worst_mix:.1f} ms over {len(big)} effects (1 frame = 33.3 ms)')
print('done.')
