#!/usr/bin/env python3
"""Join GPU-render parts downloaded from the artifact (read_asset saves each 4 MB chunk as a blob file) and verify them.

usage: python3 tools/collect_parts.py BLOB_DIR OUT_DIR i:sha256:size [i:sha256:size ...]
  BLOB_DIR  where the tool saved the read_asset chunks (mcp-claude-artifacts-blob-*.mp4, named in request order)
  OUT_DIR   gets s00.mp4, s01.mp4, ... (one per part, index i)
Read the parts' chunks in index order (offsets 0, 4194304, 8388608, 12582912 ...), then run this: chunks are consumed
oldest first, each part is checked against its sha256 and size from list_assets, and used chunks are deleted."""
import sys, glob, os, hashlib
D, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True)
blobs = sorted(glob.glob(os.path.join(D, 'mcp-claude-artifacts-blob-*.mp4')) + glob.glob(os.path.join(D, 'mcp-claude-artifacts-blob-*.bin')), key=os.path.basename)  # v15: a chunk can come back typed octet-stream (.bin)
k = 0
for spec in sys.argv[3:]:
    i, sha, size = spec.split(':'); size = int(size); out = os.path.join(OUT, f's{int(i):02d}.mp4'); h = hashlib.sha256(); n = 0; used = []
    with open(out + '.tmp', 'wb') as f:
        while n < size and k < len(blobs):
            b = open(blobs[k], 'rb').read(); f.write(b); h.update(b); n += len(b); used.append(blobs[k]); k += 1
    if n == size and h.hexdigest() == sha:
        os.rename(out + '.tmp', out); [os.remove(u) for u in used]; print('part', i, 'ok', n)
    else:
        print('part', i, 'MISMATCH', n, size); sys.exit(1)
