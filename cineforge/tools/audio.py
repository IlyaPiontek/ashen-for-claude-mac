#!/usr/bin/env python3
"""CineForge sound designer: builds the whole soundtrack procedurally from the film's cue sheet.
Usage: python3 tools/audio.py cues.json out.wav
Everything is synthesized with numpy — no samples, no libraries beyond numpy/scipy.
"""
import json, sys
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

SR = 48000
rng = np.random.default_rng(7)

def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], btype='band', fs=SR, output='sos'), x)
def lp(x, f, order=2):
    return sosfilt(butter(order, f, btype='low', fs=SR, output='sos'), x)
def hp(x, f, order=2):
    return sosfilt(butter(order, f, btype='high', fs=SR, output='sos'), x)
def env_ad(n, a, d):
    t = np.arange(n) / SR; e = np.minimum(1, t / max(a, 1e-4)) * np.exp(-np.maximum(0, t - a) / max(d, 1e-4)); return e
def noise(n): return rng.standard_normal(n)
def add(buf, start_s, sig, gain=1.0, pan=0.0):
    i0 = int(start_s * SR); i1 = min(buf.shape[1], i0 + len(sig))
    if i1 <= i0 or i0 < 0: return
    s = sig[: i1 - i0] * gain; l = np.cos((pan + 1) * np.pi / 4); r = np.sin((pan + 1) * np.pi / 4)
    buf[0, i0:i1] += s * l * 1.414; buf[1, i0:i1] += s * r * 1.414

def reverb_ir(seconds=1.4, damp=3000):
    n = int(seconds * SR); t = np.arange(n) / SR
    ir = noise(n) * np.exp(-t * 6.9 / seconds); ir = lp(ir, damp); ir[0] = 1.0; return ir / np.abs(ir).sum() * 40

# ---------------------------------------------------------------- sound objects
def clunk(heavy=1.0):
    n = int(0.5 * SR); t = np.arange(n) / SR
    thump = np.sin(2 * np.pi * (70 - 30 * t) * t) * env_ad(n, 0.002, 0.08) * heavy
    click = hp(noise(n), 1500) * env_ad(n, 0.0005, 0.012)
    return thump * 0.9 + click * 0.5

def hum(seconds, f=100):
    n = int(seconds * SR); t = np.arange(n) / SR
    s = sum(np.sin(2 * np.pi * f * k * t) / k ** 1.3 for k in range(1, 9)) + 0.05 * hp(noise(n), 4000)
    return s * 0.08

def whoosh(seconds, direction='in'):
    n = int(seconds * SR); t = np.linspace(0, 1, n); x = noise(n)
    out = np.zeros(n); blocks = 48
    for b in range(blocks):
        a0, a1 = b * n // blocks, (b + 1) * n // blocks; u = (a0 + a1) / 2 / n
        f = 200 + 2600 * (u if direction != 'down' else 1 - u)
        seg = bp(x[max(0, a0 - 2000):a1], f * 0.6, f * 1.6)[-(a1 - a0):]; out[a0:a1] = seg
    shape = np.sin(np.pi * t) ** 1.5
    return out * shape * 0.5

def metal_click(f=3200, d=0.03):
    n = int(0.12 * SR); t = np.arange(n) / SR
    ring = sum(np.sin(2 * np.pi * f * m * t) for m in (1, 1.47, 2.09)) * env_ad(n, 0.0003, d)
    return ring * 0.25 + hp(noise(n), 2000) * env_ad(n, 0.0002, 0.006) * 0.8

def key_insert():
    n = int(0.45 * SR); t = np.arange(n) / SR
    scrape = bp(noise(n), 2500, 9000) * (0.4 + 0.6 * (np.sin(2 * np.pi * 38 * t) > 0)) * np.minimum(1, t / 0.02) * np.exp(-np.maximum(0, t - 0.3) / 0.03)
    out = scrape * 0.35
    out[int(0.33 * SR):] += metal_click(2600, 0.04)[: n - int(0.33 * SR)] * 1.2
    return out

def chime():
    n = int(1.6 * SR); t = np.arange(n) / SR; out = np.zeros(n)
    for i, f in enumerate((1318.5, 987.8)):
        s = np.zeros(n); k0 = int(i * 0.28 * SR); tt = t[: n - k0]
        s[k0:] = (np.sin(2 * np.pi * f * tt) + 0.3 * np.sin(2 * np.pi * f * 2.01 * tt)) * np.exp(-tt / 0.45); out += s
    return out * 0.12

def starter(seconds, rpm=210):
    n = int(seconds * SR); t = np.arange(n) / SR
    whine_f = 820 + 40 * np.sin(2 * np.pi * 3 * t)
    ph = 2 * np.pi * np.cumsum(whine_f) / SR
    whine = (np.sin(ph) + 0.5 * np.sin(2 * ph) + 0.25 * np.sin(3 * ph)) * 0.05
    comp_rate = rpm / 60 * 4
    chug = 0.5 + 0.5 * np.sin(2 * np.pi * comp_rate * t) ** 7
    grind = lp(noise(n), 900) * 0.4 * chug
    body = np.sin(2 * np.pi * 55 * t) * chug * 0.3
    fade = np.minimum(1, t / 0.08) * np.minimum(1, (seconds - t) / 0.25)
    return (whine * (0.6 + 0.4 * chug) + grind + body) * fade

def zap(seconds):
    n = int(seconds * SR); t = np.arange(n) / SR
    crackle = hp(noise(n), 2500) * (rng.random(n) > 0.985) * 3.0
    crackle = lp(crackle, 9000)
    buzz_f = 120 * (1 + 3 * t / seconds)
    buzz = np.sign(np.sin(2 * np.pi * np.cumsum(buzz_f) / SR)) * 0.06
    rise = np.sin(2 * np.pi * np.cumsum(400 + 2400 * (t / seconds) ** 2) / SR) * 0.05
    shape = np.minimum(1, t / 0.1) * (0.5 + 0.5 * t / seconds) * np.minimum(1, (seconds - t) / 0.05)
    return (crackle * 0.4 + lp(buzz, 3000) + rise) * shape

def snap():
    n = int(0.6 * SR); t = np.arange(n) / SR
    crack = hp(noise(n), 1500) * env_ad(n, 0.0002, 0.025) * 1.5
    zz = np.sin(2 * np.pi * 3200 * t) * env_ad(n, 0.0005, 0.04) * 0.4
    sub = np.sin(2 * np.pi * (90 - 50 * t) * t) * env_ad(n, 0.002, 0.15) * 0.6
    return crack + zz + sub

def boom(big=0):
    dur = 1.6 if big else 0.9; n = int(dur * SR); t = np.arange(n) / SR
    f0 = 62 if big else 75
    sub = np.sin(2 * np.pi * (f0 * t - (f0 * 0.45) * t * t / dur)) * env_ad(n, 0.004, 0.35 if big else 0.18)
    body = lp(noise(n), 500 if big else 350) * env_ad(n, 0.002, 0.25 if big else 0.12)
    whoom = bp(noise(n), 120, 1200) * env_ad(n, 0.03, 0.5) * (0.6 if big else 0.25)
    return (sub * 1.0 + body * 0.8 + whoom) * (1.4 if big else 0.9)

def burn(seconds, big=0):
    # sustained combustion roar: low turbulent noise swelling then dying, plus crackle
    n = int(seconds * SR); t = np.arange(n) / SR
    roar = lp(noise(n), 260 if not big else 420) * (np.minimum(1, t / 0.08) * np.exp(-t / (seconds * 0.45)))
    crack = hp(noise(n), 3000) * (rng.random(n) > 0.993) * 2 * np.exp(-t / (seconds * 0.3))
    return roar * (1.6 if big else 1.1) + crack * 0.3

def hiss(seconds):
    n = int(seconds * SR); t = np.arange(n) / SR
    gate = (np.sin(2 * np.pi * 9 * t) > 0.3).astype(float); gate = lp(gate, 60)
    return bp(noise(n), 3000, 12000) * gate * 0.25

def creak():
    n = int(0.7 * SR); t = np.arange(n) / SR
    f = 180 + 60 * np.sin(2 * np.pi * 2.2 * t)
    grain = np.sin(2 * np.pi * np.cumsum(f) / SR) * (rng.random(n) > 0.6)
    out = bp(grain, 300, 2500) * env_ad(n, 0.05, 0.25) * 0.25; c = metal_click(1800, 0.02) * 0.4; out[: len(c)] += c
    return out

def impact():
    n = int(3.5 * SR); t = np.arange(n) / SR
    sub = np.sin(2 * np.pi * (48 * t - 10 * t * t)) * env_ad(n, 0.005, 0.9)
    air = lp(noise(n), 1800) * env_ad(n, 0.003, 0.6) * 0.5
    return (sub + air) * 1.2

def braam(seconds):
    n = int(seconds * SR); t = np.arange(n) / SR
    s = np.zeros(n)
    for f, a in ((41.2, 1.0), (61.7, 0.6), (82.4, 0.45), (123.5, 0.25), (164.8, 0.15)):
        s += a * np.tanh(2.5 * np.sin(2 * np.pi * f * t + 0.3 * np.sin(2 * np.pi * 0.25 * t)))
    shimmer = bp(noise(n), 4000, 11000) * 0.03
    e = np.minimum(1, t / 0.15) * np.exp(-t / (seconds * 0.45))
    return lp(s, 900) * e * 0.35 + shimmer * e

# ---------------------------------------------------------------- engine from the rpm curve
def engine_track(rpm_curve, rate, n, gain_fn):
    """Cross-plane V8: 4 firings per revolution with an uneven per-bank pattern -> the burble."""
    t_ctrl = np.arange(len(rpm_curve)) / rate
    t = np.arange(n) / SR
    rpm = np.interp(t, t_ctrl, rpm_curve)
    revs = np.cumsum(rpm / 60.0) / SR
    out = np.zeros(n)
    pattern = np.array([1.0, 0.78, 1.12, 0.7, 0.96, 0.86, 1.06, 0.74])
    ev = np.floor(revs * 4)
    idx = np.nonzero(np.diff(ev) > 0)[0]
    klen = int(0.045 * SR); kt = np.arange(klen) / SR
    for k, i in enumerate(idx):
        r = rpm[i]
        if r < 120: continue
        a = pattern[int(ev[i + 1]) % 8] * (0.85 + 0.3 * rng.random())
        f = 70 + r * 0.02
        kern = (np.sin(2 * np.pi * f * kt) * np.exp(-kt / (0.012 + 6.0 / max(r, 300))) + 0.35 * rng.standard_normal(klen) * np.exp(-kt / 0.006))
        j1 = min(n, i + klen); out[i:j1] += a * kern[: j1 - i]
    # tone colour rises with revs: open up the low-pass with rpm (block-wise)
    shaped = np.zeros(n); B = 2400
    lo = lp(out, 380); hi = lp(out, 2200)
    mix = np.clip((rpm - 700) / 3500, 0, 1)
    shaped = lo * (1 - mix) + hi * mix
    rumble = lp(noise(n), 120) * np.clip(rpm / 900, 0, 1) * 0.25
    whine = np.sin(2 * np.pi * np.cumsum(rpm / 60 * 7.5) / SR) * np.clip((rpm - 1500) / 3000, 0, 1) * 0.04
    return (shaped + rumble + whine) * gain_fn(t)

# ---------------------------------------------------------------- main
def main(cue_path, out_path):
    data = json.load(open(cue_path)); dur = data['duration'] + 0.5; n = int(dur * SR)
    buf = np.zeros((2, n)); wet = np.zeros((2, n))
    shots = data['shots']; curves = data['curves']
    shot_at = curves['shotAt']; rate = curves['rate']
    # per-shot engine audibility (cabin muffled, bay present, macro stylised, exterior loud)
    loud = {'lineFoot': 0.5, 'reveal': 0, 'enter': 0.15, 'keyIn': 0.15, 'keyTurn': 0.2, 'cluster': 0.2, 'harness': 0.05, 'coil': 0.15, 'spark': 0.0, 'combustion': 0.0,
            'alive': 1.0, 'line': 0.7, 'pedal': 0.55, 'fuel': 0.12, 'exhaust': 1.2, 'roar': 1.0}
    gt = np.array([loud.get(s, 0.5) for s in shot_at]); gt = np.convolve(gt, np.ones(15) / 15, mode='same')
    gfun = lambda t: np.interp(t, np.arange(len(gt)) / rate, gt)
    eng = engine_track(np.array(curves['rpm']), rate, n, gfun)
    # cabin shots: muffle the engine through the firewall
    cab = np.interp(np.arange(n) / SR, np.arange(len(shot_at)) / rate, np.array([1.0 if s in ('enter', 'keyIn', 'keyTurn', 'cluster', 'pedal', 'lineFoot') else 0.0 for s in shot_at]))
    eng = eng * (1 - cab) + lp(eng, 500) * cab * 1.3
    buf += eng * 0.55; wet += eng * 0.12
    # room tone + tension drone
    t = np.arange(n) / SR
    room = lp(noise(n), 300) * 0.015 + hp(lp(noise(n), 3000), 800) * 0.003
    drone = (np.sin(2 * np.pi * 55 * t) * 0.6 + np.sin(2 * np.pi * 82.41 * t + np.sin(2 * np.pi * 0.1 * t)) * 0.4 + 0.25 * np.sin(2 * np.pi * 110 * t + 0.5 * np.sin(2 * np.pi * 0.07 * t))) * 0.06
    dshape = np.interp(t, [0, 2, 11, 14, 20, 27, 28, 40, 44, dur], [0, 0.5, 0.7, 1.0, 1.0, 1.3, 0.3, 0.3, 0.8, 0.0])
    buf += room + drone * dshape
    for c in data['cues']:
        k, at = c['type'], c['t']
        if k == 'lights':
            for i in range(c['n']):
                ts = at + i * c['gap']; add(buf, ts, clunk(1.0 - i * 0.05), 0.5, pan=-0.6 + i * 0.2); add(wet, ts, clunk(), 0.35)
            add(buf, at, hum(dur - at - 0.5), 0.3)
        elif k == 'whoosh': add(buf, at - c['len'] * 0.5, whoosh(c['len'], c.get('dir', 'in')), 0.5)
        elif k == 'keyIn': add(buf, at, key_insert(), 0.9, pan=0.2)
        elif k == 'detent': add(buf, at, metal_click(2400 + 400 * c['i'], 0.03), 0.9, pan=0.2)
        elif k == 'chime': add(buf, at, chime(), 0.8, pan=-0.1); add(wet, at, chime(), 0.3)
        elif k == 'crank': add(buf, at, starter(c['until'] - at), 0.9); add(wet, at, starter(c['until'] - at), 0.2)
        elif k == 'crank_bg': add(buf, at, starter(c['until'] - at), 0.3)
        elif k == 'zap': add(buf, at, zap(c['len']), 0.9)
        elif k == 'spark_hit': add(buf, at, snap(), 1.0); add(wet, at, snap(), 0.4)
        elif k == 'boom':
            nxt = [d['t'] for d in data['cues'] if d['type'] == 'boom' and d['t'] > at + 0.01]; gap = (min(nxt) - at) if nxt else 1.5
            add(buf, at, boom(c.get('big', 0)), 0.7); add(wet, at, boom(c.get('big', 0)), 0.4)
            if gap > 0.35: add(buf, at, burn(min(gap, 2.6), c.get('big', 0)), 0.8); add(wet, at, burn(min(gap, 2.6)), 0.3)
        elif k == 'catch': add(buf, at - 0.02, boom(1), 0.8); add(buf, at, snap(), 0.3); add(wet, at, boom(1), 0.5)
        elif k == 'inject': add(buf, at, hiss(c['len']), 0.7)
        elif k == 'pedal': add(buf, at - 0.1, creak(), 0.8, pan=0.3)
        elif k == 'impact': add(buf, at, impact(), 0.55); add(wet, at, impact(), 0.3)
        elif k == 'title': add(buf, at, braam(dur - at), 0.9); add(wet, at, braam(dur - at), 0.4)
    ir = reverb_ir(1.6)
    for ch in range(2): buf[ch] += fftconvolve(wet[ch], ir)[:n]
    # master: high-pass rumble, slow dynamic-range compression (lift quiet passages), soft clip, -1 dBFS
    for ch in range(2): buf[ch] = hp(buf[ch], 25)
    mono = np.abs(buf).mean(0); win = int(0.35 * SR)
    envl = np.sqrt(np.convolve(mono ** 2, np.ones(win) / win, mode='same')) + 1e-5
    target = np.percentile(envl, 80); g = np.clip((target / envl) ** 0.55, 0.6, 5.0); g = np.convolve(g, np.ones(win) / win, mode='same')
    buf *= g
    peak = np.abs(buf).max(); buf = np.tanh(buf / peak * 1.6) / np.tanh(1.6)
    buf *= 10 ** (-1 / 20) / np.abs(buf).max()
    fade = np.minimum(1, t / 0.2) * np.minimum(1, (dur - t) / 0.6); buf *= fade
    pcm = (buf.T * 32767).astype(np.int16)
    import wave
    with wave.open(out_path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
    print('wrote', out_path, f'{dur:.1f}s')

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
