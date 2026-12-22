# packs the car: gzip mesh, one print atlas (4 dials + plate), compact json
import json,gzip,os
from PIL import Image
d=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../car'); J=json.load(open(d+'/atlas.json'))
Image.open(d+'/tex_plate.png').convert('RGB').save(d+'/print.png'); [os.remove(f"{d}/tex_{t['kind']}.png") for t in J['tex']] # dials, LCD and warning lamps are drawn live by the game
J['tex']=[t['kind'] for t in J['tex']]
for m in J['mats']: m['color']=[round(c,4) for c in m['color']]
raw=open(d+'/raw.bin','rb').read(); json.dump({'about':'ATLAS mesh: gzip, base64. Layout in atlas.json; made by bake/bake.mjs + pack.py','gz':__import__('base64').b64encode(gzip.compress(raw,9)).decode()},open(d+'/mesh.json','w')); os.remove(d+'/raw.bin'); json.dump(J,open(d+'/atlas.json','w'),separators=(',',':'))
