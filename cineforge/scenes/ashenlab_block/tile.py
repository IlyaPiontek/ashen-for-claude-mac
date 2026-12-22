# tile JPEG stills into one sheet: python3 tile.py out.jpg cols a.jpg b.jpg ...  (half size per tile)
import sys
from PIL import Image
out, cols, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ims = [Image.open(f) for f in files]
w, h = ims[0].width // 2, ims[0].height // 2
rows = (len(ims) + cols - 1) // cols
S = Image.new('RGB', (w * cols, h * rows))
for i, im in enumerate(ims):
    S.paste(im.resize((w, h), Image.LANCZOS), ((i % cols) * w, (i // cols) * h))
S.save(out, quality=85)
print(out)
