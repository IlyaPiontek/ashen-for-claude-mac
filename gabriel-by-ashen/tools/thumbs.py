"""Draws the small pictures of all scenes that come with the engine, into engine/thumbs and engine/scenes.json. Goes on where it stopped."""
import json
import os
from pathlib import Path
import select
import subprocess
import sys
import time

root = Path(__file__).resolve().parent.parent/"engine"
thumbs, index = root/"thumbs", root/"scenes.json"
thumbs.mkdir(exist_ok=True)
known = json.loads(index.read_text()) if index.is_file() else {}
rows = json.loads(subprocess.run([root/"gabriel", "scenes"], capture_output=True, text=True, env={**os.environ, "GABRIEL_ALL": "1"}).stdout)
bench = None
MOMENTS = {"ignition": .93, "slayride": .3, "ashenrise": .8, "flower": .7}      # where a film shows best what it is


def ask(what, most=400):
    global bench
    if bench is None or bench.poll() is not None: bench = subprocess.Popen([root/"gabriel", "bench"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, bufsize=1)
    bench.stdin.write(json.dumps(what)+"\n")
    bench.stdin.flush()
    if not select.select([bench.stdout], [], [], most)[0]:
        bench.kill()
        bench.wait()
        bench = None
        return {"no": f"took longer than {most} s"}
    return json.loads(bench.stdout.readline() or '{"no": "ended"}')


for row in rows:
    if row["own"]: continue
    path = Path(row["path"])
    key = f"{row['renderer']}/{row['id']}{'' if path.is_dir() else path.suffix}"
    file = thumbs/(key.replace("/", "-").replace(".", "-")+".jpg")
    if key in known and file.is_file(): continue
    began = time.time()
    if row["renderer"] == "trace":
        told = json.loads(subprocess.run([root/"gabriel", "things", path], capture_output=True, text=True).stdout.splitlines()[-1])
        seconds = told["frames"]/told["fps"]
        subprocess.run([root/"gabriel", "still", path, "--at", str(seconds*.25), "--size", "hd", "--out", "/tmp/gab-thumb.png"], stdout=subprocess.DEVNULL)
        source, aspect = "/tmp/gab-thumb.png", "wide"
    elif row["renderer"] == "forge":
        told = json.loads(subprocess.run([root/"gabriel", "things", path], capture_output=True, text=True).stdout.splitlines()[-1])
        if not told.get("seconds"): print(key, told, flush=True); continue
        seconds, aspect, source = told["seconds"], row["aspect"], "/tmp/gab-thumb.jpg"
        subprocess.run([root/"gabriel", "still", path, "--at", str(seconds*MOMENTS.get(row["id"], .4)), "--size", "hd", "--out", source], stdout=subprocess.DEVNULL)
    else:
        about = ask({"do": "about", "scene": str(path), "at": 0})
        if "no" in about: print(key, about["no"], flush=True); continue
        seconds, aspect, source = about["seconds"], about["aspect"], "/tmp/gab-thumb.jpg"
        w, h = {"portrait": (720, 1280), "square": (800, 800)}.get(aspect, (1280, 720))
        said = ask({"do": "look", "scene": str(path), "at": seconds*.4, "size": [w, h], "shape": w/h, "out": source})
        if "no" in said: print(key, said["no"], flush=True); continue
    subprocess.run(["sips", "-Z", "480", "-s", "format", "jpeg", "-s", "formatOptions", "72", source, "--out", file], stdout=subprocess.DEVNULL)
    known[key] = dict({k: v for k, v in known.get(key, {}).items() if k == "title"}, thumb=f"thumbs/{file.name}", seconds=round(seconds, 3), aspect=aspect)
    index.write_text(json.dumps(known, indent=1, sort_keys=True)+"\n")
    print(key, f"{time.time()-began:.1f} s", flush=True)
if bench: bench.kill()
print(len(known), "of", sum(not r["own"] for r in rows))
