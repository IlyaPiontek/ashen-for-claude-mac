#!/usr/bin/env python3
"""Per-shot luma check between two renders of the film (CineForge v13b).
A camera left inside geometry after a set change renders as a near-flat dark frame; it shows up as a large luma drop
against the previous version. Usage: python3 tools/shotdiff.py new.mp4 old.mp4 cues.json [threshold]"""
import json, subprocess, sys

def luma(path):
    cmd = ['ffmpeg', '-v', 'info', '-i', path, '-vf', 'fps=4,scale=320:-1,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-an', '-f', 'null', '-']
    out = subprocess.run(cmd, capture_output=True, text=True).stdout
    return [float(l.split('=')[1]) for l in out.splitlines() if 'YAVG' in l]

new, old, cues = sys.argv[1], sys.argv[2], json.load(open(sys.argv[3]))
th = float(sys.argv[4]) if len(sys.argv) > 4 else 12
a, b = luma(new), luma(old)
flag = 0
for s in cues['shots']:
    i0, i1 = int(s['start'] * 4), int((s['start'] + s['dur']) * 4)
    x, y = a[i0:i1], b[i0:i1]
    if not x or not y: continue
    ma, mb = sum(x) / len(x), sum(y) / len(y)
    flat = max(x) - min(x)
    note = ''
    if abs(ma - mb) > th: note = 'LUMA CHANGED'; flag += 1
    if ma < 30 and flat < 3: note += ' FLAT-DARK (camera inside geometry?)'
    print(f"{s['name']:14s} {s['start']:7.2f}s  new {ma:5.1f}  old {mb:5.1f}  range {flat:4.1f}  {note}")
print(f"{flag} shot(s) changed by more than {th}")
