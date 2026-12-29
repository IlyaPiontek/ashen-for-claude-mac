"""One moment of a film for the path tracer, seen from anywhere and with anything on its set. It speaks like studio_bench.py:

  {"do": "set", "at": 1.2}                                    the camera at this second and what was put on the set by hand
  {"do": "look", "at", "size", "out", "view", "set", "quick"}   a picture
  {"do": "where", "at", "spot": [.4, .6], "view", "set"}        the place in the world under a spot of the picture
  {"do": "write", "set", "to": FOLDER}                        the set, into a copy of the film"""
import json
from pathlib import Path
import subprocess
import sys
import time

import stage


def main(program, film, fps, frames, cache, env):
    child = subprocess.Popen([str(program), "lens", "--steady", "0"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env, text=True)
    here, now, plain = Path(cache)/"sets", None, dict(eye=[0, 0, 1], target=[0, 0, 0], fov=30, roll=0)
    here.mkdir(parents=True, exist_ok=True)

    def ask(*words):
        child.stdin.write(" ".join(w if isinstance(w, str) else f"{w:.7g}" for w in words)+"\n")
        child.stdin.flush()
        line = child.stdout.readline()
        if not line: raise RuntimeError("The film stopped.")
        told = json.loads(line)
        if "no" in told: raise ValueError(told["no"])
        return told

    def dress(given):
        """Puts these things on the set, if they are not there already."""
        nonlocal now
        text = stage.lines(given)
        if text == now: return
        file = here/f"lens-{child.pid}.set"
        file.write_text(text)
        ask("set", json.dumps(str(file), ensure_ascii=False))
        now = text

    def view(v): return (*v["eye"], *v["target"], v["fov"], v.get("roll", 0)) if v else ()
    try:
        for line in sys.stdin:
            order, began, out = json.loads(line), time.monotonic(), {}
            try:
                do, own = order.get("do", "look"), stage.read(film)
                given = order.get("set") or own
                at = min(frames-1, max(0, round(order.get("at", 0)*fps)))
                if do != "write": dress(given)
                if do == "set":
                    told = ask("camera", str(at))
                    out = dict(camera={k: told[k] for k in plain}, set=own, seconds=told["seconds"], room=told["room"], up=1, smokes=["smoke", "steam", "dust"], weathers=["rain", "snow"])
                elif do == "look":
                    size, quick = order.get("size") or [1280, 720], order.get("quick")
                    out = ask("look", str(at), str(min(size[0], 640) if quick else size[0]), "10" if quick else "48", json.dumps(order["out"], ensure_ascii=False), *view(order.get("view")))
                elif do == "where":
                    out = ask("where", str(at), *order["spot"], *view(order.get("view")))
                elif do == "write":
                    stage.write(film, given, order["to"])
                    out = dict(file=order["to"])
                else: raise ValueError(f"{do} is not something to ask here")
            except RuntimeError as e: out = dict(no=str(e)); print(json.dumps(dict(out, id=order.get("id"))), flush=True); return 1
            except (ValueError, KeyError, TypeError) as e: out = dict(no=str(e) or type(e).__name__)
            print(json.dumps(dict(out, id=order.get("id"), took=round(time.monotonic()-began, 3))), flush=True)
    finally:
        child.stdin.close()
        try: child.wait(3)
        except subprocess.TimeoutExpired: child.kill()
        for f in here.glob(f"lens-{child.pid}.set"): f.unlink(missing_ok=True)
    return 0
