#!/usr/bin/env python3
"""Build the self-contained web version of the Ignition scene (live player + GPU render mode) into a folder that can be
published as an artifact. Usage: python3 tools/build_web.py <out_dir> [scene=ignition]"""
import os, sys, shutil, glob
SRC = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); DST = sys.argv[1] if len(sys.argv) > 1 else os.path.join(SRC, 'build', 'web')
shutil.rmtree(DST, ignore_errors=True)
for d in ['engine', 'engine/characters', 'assets/hdri', 'assets/tex', 'fonts']: os.makedirs(os.path.join(DST, d))
for f in glob.glob(SRC + '/engine/**/*.js', recursive=True): shutil.copy(f, os.path.join(DST, os.path.relpath(f, SRC)))
SCENE = sys.argv[2] if len(sys.argv) > 2 else 'ignition'
for f in glob.glob(SRC + f'/scenes/{SCENE}/*.js'):
    s = open(f).read().replace("'../../engine/", "'./engine/").replace('`../../assets/', '`./assets/')
    if f.endswith('film.js'):
        old = "  const asset = (f) => new URL(`./assets/hdri/${f}`, import.meta.url).href;"
        if old in s: s = s.replace(old, "  const asset = async (f) => { const m = await import(`./assets/hdri/${f}.js`); const bin = Uint8Array.from(atob(m.default), (c) => c.charCodeAt(0)); return URL.createObjectURL(new Blob([bin])) + '#.hdr'; };")
        s = s.replace("loadHDRI(asset(", "asset(").replace("asset('autoshop_01_2k.hdr'))", "asset('autoshop_01_2k.hdr').then(loadHDRI)").replace("asset('monochrome_studio_02_2k.hdr'))", "asset('monochrome_studio_02_2k.hdr').then(loadHDRI)").replace("asset('garage_2k.hdr'))", "asset('garage_2k.hdr').then(loadHDRI)")
    open(os.path.join(DST, os.path.basename(f)), 'w').write(s)
import base64
# artifacts serve no .hdr files: each 2K capture ships as a JS module holding its bytes (base64), turned into a blob URL at load
# v15: ship only what the scene loads (SLAY RIDE is fully procedural: no HDRIs, no scans -> a much smaller artifact)
scene_src = ''.join(open(f).read() for f in glob.glob(SRC + f'/scenes/{SCENE}/*.js'))
if 'loadHDRI' in scene_src:
    for f in ['autoshop_01_2k.hdr', 'monochrome_studio_02_2k.hdr', 'garage_2k.hdr']:
        open(f'{DST}/assets/hdri/{f}.js', 'w').write('export default "' + base64.b64encode(open(f'{SRC}/assets/hdri/{f}', 'rb').read()).decode() + '";\n')
    shutil.copy(f'{SRC}/assets/hdri/LICENSE.txt', DST + '/assets/hdri/')
if 'loadPhotoSets' in scene_src:
    for f in glob.glob(SRC + '/assets/tex/*.jpg'): shutil.copy(f, DST + '/assets/tex/')
for f in ['DejaVuSans-ExtraLight', 'DejaVuSans', 'DejaVuSans-Bold', 'DejaVuSansCondensed', 'DejaVuSansCondensed-Bold', 'DejaVuSansMono']:
    shutil.copy(f'{SRC}/assets/fonts/{f}.ttf', DST + '/fonts/')  # v20: fonts ship with the repo (DejaVu, free licence), so the build also runs on the Mac
shutil.copy(SRC + '/web/index.html', DST + '/index.html')
n = sum(len(fs) for _, _, fs in os.walk(DST)); size = sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(DST) for f in fs)
print(f'{DST}: {n} files, {size / 1e6:.1f} MB')
