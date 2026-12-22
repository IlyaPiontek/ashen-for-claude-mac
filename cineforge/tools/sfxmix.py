#!/usr/bin/env python3
"""CineForge sound mix from recorded sound effects (CC0 field recordings from Freesound), placed on the film's cue sheet.
Usage: python3 tools/sfxmix.py cues.json out.wav [sfx_dir]
The sfx_dir holds 48 kHz stereo WAVs named by Freesound sound id (see SOURCES below for titles and authors).
Only the chime is synthesized (real dashboard chimes are electronic tones too).
"""
import json, sys, os
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt, resample_poly

SR = 48000
CUES, OUT = sys.argv[1], sys.argv[2]
SFX = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'sounds')  # licensed recordings, not in git: see sounds/README.md
rng = np.random.default_rng(11)

SOURCES = {  # Freesound id: (title, author) — all Creative Commons 0
    '213664': ('V-8 supercharged hot rod startup and rough idle', 'Ears68'),
    '127981': ('Big Block V8 Rev 2', 'Henaway'),
    '579213': ('1970 VW Bug Engine Cranking 2', 'bowlingballout'),
    '425160': ('Car key inserted into ignition', 'sound_catcher99'),
    '86237': ('Car keys enter/exit ignition', 'nmscher'),
    '145120': ('Fluorescent lamp start 8', 'gilligan_itm'),
    '788643': ('Light Switch on', 'Philip_Berger'),
    '398274': ('Electricity', 'FlashTrauma'),
    '805190': ('Electricity 02', 'mrspivey'),
    '536793': ('Spark Electric SFX', 'szegvari'),
    '189630': ('Spark', 'elliott.klein'),
    '191697': ('Muffled Boom', 'UnderlinedDesigns'),
    '361592': ('Explosion drop', 'Dasgoat'),
    '754420': ('Deep Cinematic Impact 1', 'zazz.sound.design'),
    '177242': ('Cinematic Impact', 'deleted_user_3277771'),
    '848212': ('Whoosh, Futuristic, Pass-By, Cinematic 03', 'JW_Audio'),
    '449996': ('whoosh_short_mid', 'DJT4NN3R'),
    '464428': ('Spray Can Hiss 2', 'michael_grinnell'),
    '738646': ('WD-40 Full can - Spray 2', 'Sadiquecat'),
    '154640': ('Roomtone Garage', 'crcavol'),
    'artlist_keystart': ('Key turn and V8 start, generated in Artlist (Veo 3.1 Lite), sound only', 'Artlist'),
    'artlist_walkin': ('Walk-in Foley: door latch, door hit, boot steps; generated in Artlist (Veo 3.1 Lite), sound only', 'Artlist'),
}

_cache = {}
def load(i):
    if i not in _cache:
        sr, x = wavfile.read(f'{SFX}/{i}.wav'); assert sr == SR, (i, sr)
        x = x.astype(np.float64) / 32768.0
        if x.ndim == 1: x = np.stack([x, x], 1)
        _cache[i] = x.T.copy()  # (2, n)
    return _cache[i]

def clip(i, a=0.0, b=None, fin=0.004, fout=0.02):
    x = load(i); n = x.shape[1]; i0 = int(a * SR); i1 = n if b is None else min(n, int(b * SR))
    y = x[:, i0:i1].copy(); m = y.shape[1]
    fi, fo = min(m, int(fin * SR)), min(m, int(fout * SR))
    if fi: y[:, :fi] *= np.linspace(0, 1, fi)
    if fo: y[:, m - fo:] *= np.linspace(1, 0, fo)
    return y

def flt(y, kind, f, order=2):
    sos = butter(order, f, btype=kind, fs=SR, output='sos'); return sosfilt(sos, y, axis=1)
def pitch(y, ratio):  # resample: ratio > 1 = higher and shorter
    up, down = int(round(1000 / ratio)), 1000
    return resample_poly(y, up, down, axis=1)
def db(g): return 10 ** (g / 20)

DUR = json.load(open(CUES))['duration']
N = int(DUR * SR) + SR
bus = {k: np.zeros((2, N)) for k in ['fx', 'engine', 'amb']}

def put(busname, t, y, gain_db=0.0, pan=0.0):
    i0 = int(round(t * SR)); y = y * db(gain_db)
    if i0 < 0: y = y[:, -i0:]; i0 = 0
    i1 = min(N, i0 + y.shape[1]);
    if i1 <= i0: return
    l, r = np.cos((pan + 1) * np.pi / 4) * 1.414, np.sin((pan + 1) * np.pi / 4) * 1.414
    bus[busname][0, i0:i1] += y[0, : i1 - i0] * l; bus[busname][1, i0:i1] += y[1, : i1 - i0] * r

def peak_time(i, a, b):  # time (s, within the file) of the loudest sample between a and b
    x = load(i).mean(0); i0, i1 = int(a * SR), int(b * SR); return (i0 + int(np.argmax(np.abs(x[i0:i1])))) / SR

cues = json.load(open(CUES))['cues']
C = lambda typ: [c for c in cues if c['type'] == typ]

# ---------------------------------------------------------------- ambience: garage room tone, whole film
# v11: the recording holds only 24 s of sound (then digital silence, which v10 let through): loop 1-23 s with 1.5 s crossfades
def loop_bed(i, a, b, L, xf=1.5):
    seg = clip(i, a, b, fin=0.0, fout=0.0); n = int(L * SR) + 1; out = np.zeros((2, n)); x = int(xf * SR); pos = 0
    while pos < n:
        y = seg.copy(); m = y.shape[1]
        if pos > 0: y[:, :x] *= np.sqrt(np.linspace(0, 1, x)); pos -= x
        y[:, m - x:] *= np.sqrt(np.linspace(1, 0, x)); j = min(n, pos + m); out[:, pos:j] += y[:, : j - pos]; pos = j
    f = int(0.5 * SR); out[:, :f] *= np.linspace(0, 1, f); return out
amb = loop_bed('154640', 1.0, 23.0, DUR + 0.5)
put('amb', 0.0, flt(amb, 'high', 60), -6)

# ---------------------------------------------------------------- lights: contactor clunks per strip + fluorescent tubes striking
for c in C('lights'):
    for k in range(c['n']):
        t = c['t'] + k * c['gap']
        ck = clip('788643', 0.06, 0.2, fin=0.001, fout=0.03)
        put('fx', t - 0.04, flt(pitch(ck, 0.62 + 0.06 * rng.random()), 'low', 5000), -3 + rng.uniform(-2, 1), pan=-0.6 + 1.2 * k / (c['n'] - 1))
    fl = clip('145120', 0.40, 2.2, fin=0.002, fout=0.25)
    put('fx', c['t'] - (0.98 - 0.40), fl, -8, pan=-0.3)
    put('fx', c['t'] + 0.5 - (0.98 - 0.40), pitch(fl, 0.94), -10, pan=0.35)
    hum = clip('398274', 0.0, 3.2, fin=0.6, fout=0.4)
    hum = flt(flt(hum, 'low', 900), 'high', 90)
    put('amb', c['t'] + 0.6, hum, -24); put('amb', c['t'] + 3.4, hum[:, ::-1].copy(), -27)

# ---------------------------------------------------------------- v10: the walk-in, all from one Artlist Foley take (Veo 3.1 Lite, sound only):
# latch clicks 1.50-2.42 s, a heavy door hit with room tail at 2.6 s, two heel-toe boot steps at 6.95 and 7.45 s
WK = 'artlist_walkin' if os.path.exists(f'{SFX}/artlist_walkin.wav') else None
if WK:
    def norm(y, pk=0.5): m = np.abs(y).max(); return y * (pk / m) if m > 0 else y
    steps = [norm(clip(WK, 6.95, 7.32, fin=0.002, fout=0.06)), norm(clip(WK, 7.45, 7.82, fin=0.002, fout=0.06))]
    for i, c in enumerate(C('step')):
        y = pitch(steps[(c.get('k', 0) + i) % 2], rng.uniform(0.94, 1.06))
        put('fx', c['t'] - 0.01, flt(y, 'low', 6500 if c.get('inside') else 3500), (-9 if c.get('inside') else -15) + rng.uniform(-1.5, 1.0), pan=0.35)
    for c in C('pdoor'):   # steel personnel door: the latch, then the leaf letting the dawn in
        put('fx', c['t'] - 0.10, flt(norm(clip(WK, 1.45, 2.42, fin=0.004, fout=0.15)), 'high', 70), -6, pan=0.55)
    for c in C('switch'):  # the rocker: one dry click from the take
        put('fx', c['t'] - 0.01, flt(norm(clip(WK, 2.08, 2.2, fin=0.001, fout=0.03)), 'high', 400), -8, pan=0.45)
    for c in C('cardoor'):
        if c.get('open'):  # handle and latch release, smaller and higher than the steel door's
            put('fx', c['t'] - 0.03, flt(pitch(norm(clip(WK, 1.52, 1.75, fin=0.002, fout=0.05)), 1.18), 'high', 200), -10, pan=0.2)
        else:              # the shut: the door hit with its room tail, darker (a car door, not a steel leaf)
            put('fx', c['t'] - 0.03, flt(norm(clip(WK, 2.55, 3.6, fin=0.002, fout=0.6), 0.8), 'low', 2200), -5, pan=0.2)
else:
    for c in C('switch'):
        ck = clip('788643', 0.0, 0.35, fin=0.001, fout=0.05)
        put('fx', c['t'] - 0.02, flt(ck, 'low', 7000), -2, pan=0.45)

# ---------------------------------------------------------------- whooshes
for c in C('whoosh'):
    L = c['len']
    if c['dir'] in ('in', 'through'):
        w = clip('848212', 0.0, min(2.6, L + 0.9), fin=0.01, fout=0.6)
        if c['dir'] == 'through': w = pitch(w, 1.15)
        put('fx', c['t'] - 0.15, w, -9)
    else:  # 'down': a short whoosh pitched down
        w = clip('449996', 0.0, 1.3, fin=0.005, fout=0.3)
        put('fx', c['t'] - 0.18, pitch(w, 0.8), 6)

# ---------------------------------------------------------------- v11: keys out of the pocket, the tip ticking on the bezel, his weight in the seat
for c in C('jingle'):
    a = (4.85, 5.6) if not c.get('soft') else (1.2, 1.75)
    put('fx', c['t'] - 0.05, flt(clip('86237', a[0], a[1], fin=0.01, fout=0.15), 'high', 900), -6 if not c.get('soft') else -12, pan=-0.15)
for c in C('keytick'):
    p = peak_time('425160', 0.45, 0.75); put('fx', c['t'] - 0.005, flt(clip('425160', p - 0.004, p + 0.05, fin=0.0005, fout=0.03), 'high', 1800), -4 if not c.get('soft') else -9, pan=0.2)
for c in C('seat'):
    put('fx', c['t'], flt(clip('191697', 0.0, 0.8, fin=0.004, fout=0.4), 'low', 260), -8)
    if WK: put('fx', c['t'] + 0.02, flt(clip(WK, 2.55, 3.1, fin=0.004, fout=0.3), 'low', 500), -20)
# ---------------------------------------------------------------- key in, detents, chime
for c in C('keyIn'):
    k = clip('425160', 0.40, 1.0, fin=0.01, fout=0.1)
    put('fx', c['t'] + 0.06 - (0.66 - 0.40), k, 4)
# key detents: the clicks of the Artlist key-turn clip (0.37 / 0.50 s: ACC, ON; 1.03 s: START engaging), normalised
import os
AK = 'artlist_keystart' if os.path.exists(f'{SFX}/artlist_keystart.wav') else None
for c in C('detent'):
    if AK:
        p = [0.37, 0.50, 1.03][c['i'] % 3]; d = clip(AK, p - 0.02, p + (0.2 if c['i'] == 2 else 0.12), fin=0.001, fout=0.05)
        d = d / (np.abs(d).max() + 1e-9) * db(-8); put('fx', c['t'] - 0.02, d, 0 - 1.5 * c['i'])
    else:
        p = [peak_time('86237', 2.6, 3.0), peak_time('86237', 7.6, 8.0), peak_time('86237', 8.5, 8.9)][c['i'] % 3]
        put('fx', c['t'] - 0.02, clip('86237', p - 0.02, p + 0.18, fin=0.001, fout=0.06), 6 - 2 * c['i'])
for c in C('chime'):
    n = int(1.4 * SR); t = np.arange(n) / SR; e = np.exp(-t * 3.2) * np.minimum(1, t / 0.004)
    tone = (np.sin(2 * np.pi * 988 * t) + 0.45 * np.sin(2 * np.pi * 1976 * t) + 0.2 * np.sin(2 * np.pi * 2964 * t)) * e
    put('fx', c['t'], np.stack([tone, tone]) * 0.08, 0, pan=0.1)

# ---------------------------------------------------------------- starter cranking (v11: three attempts, ~30 s of film)
# one bed looped from the recording (0.3-8.0 s, 0.25 s crossfades); loud in the cab and the bay, muffled behind the
# cylinder cutaways, gone for the frozen spark
def crank_bed(L):
    seg = clip('579213', 0.3, 1.9, fin=0.0, fout=0.0); seg = seg / (np.abs(seg).max() + 1e-9) * 0.5  # v11e (Fable): the clip's only loud stretch, normalised
    seg2 = clip('579213', 4.4, 5.6, fin=0.0, fout=0.0); seg2 = seg2 / (np.abs(seg2).max() + 1e-9) * 0.5
    n = int(L * SR) + 1; out = np.zeros((2, n)); xf = int(0.12 * SR); i = 0; k = 0
    while i < n:
        y = (seg if k % 2 == 0 else seg2).copy(); m = y.shape[1]
        if i > 0: y[:, :xf] *= np.linspace(0, 1, xf); i -= xf
        y[:, m - xf:] *= np.linspace(1, 0, xf); j = min(n, i + m); out[:, i:j] += y[:, : j - i]; i = j; k += 1
    f = int(0.08 * SR); out[:, :f] *= np.linspace(0, 1, f); out[:, n - f:] *= np.linspace(1, 0, f); return out
for c in C('crank'):
    put('engine', c['t'], crank_bed(c['until'] - c['t']), 7)  # normalised bed sits ~10 dB lower than the raw clip did
for c in C('crank_bg'):
    put('engine', c['t'], flt(crank_bed(c['until'] - c['t']), 'low', 650), 1)

# ---------------------------------------------------------------- the spark: zap + crackle + hit
for c in C('zap'):
    z = clip('805190', 0.2, 0.2 + c['len'], fin=0.01, fout=0.35)
    put('fx', c['t'], z, -9)
    put('fx', c['t'] + 0.05, clip('536793', 0.0, c['len'], fin=0.01, fout=0.4), -12, pan=0.2)
for c in C('spark_hit'):
    g = -9 if c.get('soft') else 0
    put('fx', c['t'] - 0.01, clip('189630', 0.0, 0.2, fin=0.0005, fout=0.05), g)
    put('fx', c['t'], clip('536793', 0.55, 1.15, fin=0.002, fout=0.2), g - 4)
    if not c.get('soft'): put('fx', c['t'], flt(clip('754420', 0.0, 2.5, fin=0.002, fout=0.8), 'high', 40), -13)
# v11: attempt 1 (a weak tick and a kernel that dies) and attempt 2 (one muffled cough)
for c in C('fizz'):
    put('fx', c['t'] - 0.01, flt(clip('189630', 0.0, 0.17, fin=0.0005, fout=0.05), 'high', 1500), -12)
    put('fx', c['t'] + 0.06, flt(clip('191697', 0.0, 0.7, fin=0.01, fout=0.4), 'low', 420), -17)
for c in C('swell'):  # v11: the flame shell growing after the frozen spark: a slow low swell
    y = flt(pitch(clip('361592', 0.0, 3.2, fin=0.4, fout=1.2), 0.7), 'low', 700); put('fx', c['t'], y, c.get('g', -8))
for c in C('cough'):
    put('fx', c['t'], flt(clip('191697', 0.0, 1.3, fin=0.002, fout=0.6), 'low', 900), -3)
    put('fx', c['t'] - 0.01, flt(clip('189630', 0.0, 0.17, fin=0.0005, fout=0.05), 'high', 1500), -9)

# ---------------------------------------------------------------- combustion: muffled booms (+ a drop under the first)
booms = sorted(C('boom'), key=lambda c: c['t'])  # v11e (Fable): gaps across all cylinders
for k, c in enumerate(booms):
    gap = (booms[k + 1]['t'] - c['t']) if k + 1 < len(booms) else 2.0
    if gap < 0.3 and not c['big']:  # v11 firing order: short punches that run together as the engine speeds up
        put('fx', c['t'], flt(clip('191697', 0.0, max(0.12, min(0.3, gap * 1.6)), fin=0.001, fout=0.05), 'low', 2400), -10 + 4 * min(1, 0.3 / max(gap, 0.05)) * 0.5); continue
    b = clip('191697', 0.0, 2.6 if c['big'] or k == 0 else 1.0, fin=0.001, fout=0.4)
    put('fx', c['t'], b, (0 if c['big'] else -3) - (0 if k == 0 else 2))
    if k == 0: put('fx', c['t'] - 0.15, clip('361592', 0.12, 1.8, fin=0.002, fout=0.6), -9)
    if c['big']: put('fx', c['t'] - 0.15, clip('361592', 0.12, 2.6, fin=0.002, fout=0.6), -3)

# ---------------------------------------------------------------- the engine: one continuous V8, edited around the story
catch = C('catch')[0]['t']; pedal = C('pedal')[0]['t']
src_catch = 1.75  # in 213664 the starter (1.05-1.7 s) catches here
# v11e (Fable): after the first pedal stab the bed is the recording's only steady idle (44-60 s, looped); 14 s on held its
# own throttle blips and a long held rev, which put eight bumps into the hero. The two segments overlap by 0.2 s.
idle_bus = np.zeros((2, N)); bus_save = bus['engine']; bus['engine'] = idle_bus
# v13 (the producer supplied Epidemic Sound recordings of a G-Class V8, onboard exhaust, and a V8 revving): the catch, flare and
# settle are the G-Class's own (it fires at 3.87 s in 'gstart'); its idle, looped, is the bed for the rest of the film
G_CATCH = 3.87
t1 = catch - (G_CATCH - 3.80)
put('engine', t1, clip('gstart', 3.80, 3.80 + (pedal + 0.15 - t1), fin=0.01, fout=0.25), 9)
put('engine', pedal - 0.1, loop_bed('gstart', 6.0, 26.0, DUR - pedal + 0.5, xf=0.6), 9)
bus['engine'] = bus_save
# v11d (the producer): he revs it three times, lifting off in between: one recorded rev per stab (rise while the foot is down,
# fall after it lifts), each a little higher; the idle ducks under them
tt = np.arange(N) / SR; duck = np.ones(N)
BLIPS = [(4.45, 5.45), (6.88, 7.85), (12.82, 13.65), (14.96, 15.9)]  # v13: four clean stabs in 'v8revs' (onsets ~0.05 s in)
revs = C('rev')
for j, c in enumerate(revs):
    a, b = BLIPS[c['i'] % 3]; nxt = revs[j + 1]['t'] if j + 1 < len(revs) else None
    L = b - a if nxt is None else min(b - a, nxt - c['t'] + 0.12)
    put('engine', c['t'] - 0.06, clip('v8revs', a, a + L, fin=0.008, fout=0.12 if nxt else 0.3), [6, 7, 8][c['i'] % 3])
    duck = np.minimum(duck, 1 - 0.75 * np.clip(np.minimum((tt - c['t'] + 0.03) / 0.04, (c['release'] + 0.25 - tt) / 0.15), 0, 1))
bus['engine'] += idle_bus * duck
# the bark of the catch from the Artlist clip (its engine fires at 1.27 s), under the recorded V8
if AK: put('engine', catch - 0.04, clip(AK, 1.22, 2.9, fin=0.01, fout=0.8), -15)
# v11: two blips in the hero (the second the bigger); the hero is mixed loudest
for c in C('blip'):  # the same engine's stabs (the borrowed big-block rev sounded like another car)
    a, b = BLIPS[2 + c['k'] % 2]; put('engine', c['t'] - 0.06, clip('v8revs', a, b, fin=0.008, fout=0.35), 3 if c['k'] == 0 else 5)
# v11: the switch-off under the title: key back, the engine dies, then the room alone
offs = C('keyoff')
if offs:
    to = offs[0]['t']; i0 = int(to * SR); n = int(0.55 * SR)
    env = np.ones(N); env[i0:i0 + n] = np.linspace(1, 0, n) ** 2.2; env[i0 + n:] = 0
    bus['engine'] *= env
    put('fx', to + 0.25, flt(clip('191697', 0.0, 0.9, fin=0.002, fout=0.5), 'low', 300), -12)  # the last shudder through the body
    if AK: d = clip(AK, 0.35, 0.47, fin=0.001, fout=0.04); put('fx', to - 0.03, d / (np.abs(d).max() + 1e-9) * db(-3), 0)
    for dt, g in [(1.4, -16), (2.6, -19), (3.5, -21)]:  # the exhaust cooling: a few ticks in the quiet
        p = peak_time('425160', 0.45, 0.75); put('fx', to + dt, flt(pitch(clip('425160', p - 0.003, p + 0.04, fin=0.0005, fout=0.02), 1.3), 'high', 2500), g, pan=0.3)
    amb_env = np.ones(N); i0 = int((to + 0.3) * SR); amb_env[i0:] = db(8); amb_env[int(to * SR):i0] = np.linspace(1, db(8), i0 - int(to * SR)); bus['amb'] *= amb_env  # room tone comes up in the silence

for c in C('relay'):  # v11e: the headlamp relay
    ck = clip('788643', 0.06, 0.2, fin=0.001, fout=0.03); put('fx', c['t'] - 0.01, flt(pitch(ck, 0.8), 'low', 4000), -8, pan=0.1)
# ---------------------------------------------------------------- injector spray, big boom, impacts, title swell
for c in C('inject'):
    s = flt(clip('464428', 0.02, 0.74, fin=0.01, fout=0.12), 'high', 900)
    put('fx', c['t'], s, -2, pan=0.15); put('fx', c['t'] + 0.55, flt(clip('738646', 0.0, 0.7, fin=0.01, fout=0.2), 'high', 900), -5, pan=-0.1)
for c in C('impact'):
    put('fx', c['t'], clip('754420', 0.0, 4.0, fin=0.001, fout=1.2), -2)
for c in C('title'):
    end = offs[0]['t'] if offs else DUR
    put('fx', c['t'] - 1.7, clip('177242', 0.0, max(0.5, end - (c['t'] - 1.7)), fin=0.05, fout=0.6), -10)  # v11e: the swell ends at the switch-off
    put('fx', c['t'], clip('754420', 0.0, 3.0, fin=0.001, fout=1.2), -5)

# ---------------------------------------------------------------- perspective: muffle the engine when we are inside the cabin
shots = {s['name']: (s['start'], s['start'] + s['dur']) for s in json.load(open(CUES))['shots']}
t = np.arange(N) / SR
def window(a, b, ramp=0.15): return np.clip(np.minimum((t - a) / ramp + 0.5, (b - t) / ramp + 0.5), 0, 1)
inside = np.zeros(N)
for name, k in [('keysOut', 1.0), ('reach', 1.0), ('keyIn', 1.0), ('seatHome', 1.0), ('keyTurn', 1.0), ('cluster', 0.8), ('crank', 0.5), ('crankCluster', 0.5), ('holding', 0.5), ('release', 0.8), ('line', 0.45), ('pedal', 0.45)]:  # v11d: the revs must carry into the footwell
    if name in shots: inside = np.maximum(inside, k * window(*shots[name]))
eng = bus['engine']; muff = flt(eng, 'low', 1400, 2)
bus['engine'] = eng * (1 - inside) + muff * inside * db(2)

# v11 (Fable D2): the hero is the loudest moment of the film
if 'roar' in shots: bus['engine'] *= 1 + (db(6) - 1) * window(shots['roar'][0] + 0.2, shots['roar'][1], 0.4)
# ---------------------------------------------------------------- master
mix = bus['fx'] * db(0) + bus['engine'] * db(-1) + bus['amb'] * db(-2)
mix = flt(mix, 'high', 28)
fade = np.ones(N); f0 = int((DUR - 1.0) * SR); fade[f0:] = np.linspace(1, 0, N - f0) ** 1.5; mix *= fade
mix = mix[:, : int(DUR * SR)]
pk = np.abs(mix).max(); mix = mix / pk * 1.6
mix = np.tanh(mix) / np.tanh(1.6) * db(-1.0)  # gentle saturation / limiter to -1 dBFS
wavfile.write(OUT, SR, (mix.T * 32767).astype(np.int16))
rms = 20 * np.log10(np.sqrt(np.mean(mix ** 2)) + 1e-9)
print(f'wrote {OUT}: {mix.shape[1] / SR:.2f}s, rms {rms:.1f} dBFS, peak {20 * np.log10(np.abs(mix).max()):.1f} dBFS')
