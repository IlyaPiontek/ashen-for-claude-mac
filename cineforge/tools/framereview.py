#!/usr/bin/env python3
"""Frame-by-frame review kit for the director (v19).
usage: tools/framereview.py REVIEW.mp4 CUTS.json OUTDIR [step=4]
CUTS.json: {"shot": startSeconds, ...} in film order. Writes, per shot, a contact sheet of every `step`-th frame (labelled with
film time and frame number) and report.txt: for EVERY frame, the mean absolute difference to the previous frame; frames whose
change is far above their shot's typical motion (a pop, a snap, a flicker) and near-black or near-white frames are listed."""
import sys, json, subprocess, numpy as np
from PIL import Image, ImageDraw
import math, os
src, cuts_f, out = sys.argv[1], sys.argv[2], sys.argv[3]; os.makedirs(out, exist_ok=True); step = int(sys.argv[4]) if len(sys.argv) > 4 else 4
cuts = json.load(open(cuts_f)); names = list(cuts); starts = [cuts[n] for n in names]
W, H = 960, 540; fps = 30
p = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', src, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
frames_small = {}; diffs = []; lum = []; prev = None; k = 0
while True:
    b = p.stdout.read(W * H * 3)
    if len(b) < W * H * 3: break
    a = np.frombuffer(b, np.uint8).reshape(H, W, 3)
    g = a[::4, ::4].astype(np.float32).mean(axis=2)
    diffs.append(0.0 if prev is None else float(np.abs(g - prev).mean())); lum.append(float(g.mean())); prev = g
    if k % step == 0: frames_small[k] = Image.fromarray(a).resize((320, 180), Image.BILINEAR)
    k += 1
n = k; shot_of = lambda f: max(i for i, s in enumerate(starts) if f / fps >= s - 1e-6)
rep = [f'frames {n}']
for i, nm in enumerate(names):
    f0 = math.ceil(starts[i] * fps - 1e-6); f1 = math.ceil(starts[i + 1] * fps - 1e-6) if i + 1 < len(names) else n  # v19b: frame k shows time k/fps; a shot owns the frames at or after its start (round() put the last frame of the previous shot first)
    d = np.array(diffs[f0 + 1:f1]); med = float(np.median(d)) if len(d) else 0
    flags = [(f0 + 1 + j, v) for j, v in enumerate(d) if v > max(4 * med, med + 6)]
    dark = [f for f in range(f0, f1) if lum[f] < 12]; white = [f for f in range(f0, f1) if lum[f] > 245]
    rep.append(f'{nm:10s} {starts[i]:6.2f}s frames {f0}-{f1 - 1}  median change {med:5.2f}  spikes: ' + (', '.join(f'f{f}({f / fps:.2f}s) {v:.1f}' for f, v in flags[:12]) or 'none') + (f'  DARK {len(dark)}' if dark else '') + (f'  WHITE {len(white)}' if white else ''))
    fr = [f for f in range(f0, f1) if f in frames_small]; cols = 5; rows = (len(fr) + cols - 1) // cols
    S = Image.new('RGB', (cols * 320, rows * 196), 'black'); dr = ImageDraw.Draw(S)
    for q, f in enumerate(fr): x, y = (q % cols) * 320, (q // cols) * 196; S.paste(frames_small[f], (x, y)); dr.text((x + 3, y + 182), f'{nm} {f / fps:.2f}s f{f}', fill='white')
    S.save(f'{out}/{i + 1:02d}_{nm}.jpg', quality=82)
open(f'{out}/report.txt', 'w').write('\n'.join(rep) + '\n'); print('\n'.join(rep))
