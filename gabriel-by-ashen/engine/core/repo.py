"""New films and changes go into the person's own repository. It works in a clone of its own, so nothing else on this Mac is touched.

  gabriel/films/NAME/       a film for the path tracer
  gabriel/forge/NAME/       a film of CineForge
  gabriel/scenes/NAME.*     a studio scene
  gabriel/cuts/NAME.gabriel a cut film, with NAME.jpg beside it
  gabriel/projects/PROJECT/ the same four again, for each project that is not kept off GitHub

Only the sources go there, never the movies. Before anything is sent, every file is looked through: no keys, no folder names of this
Mac, nothing large. Only what this app put there is ever changed there."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import time

LARGE = 20 << 20
SECRET = re.compile(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}|\bsk-(ant-|proj-)?[A-Za-z0-9_-]{24,}|\bAKIA[0-9A-Z]{16}\b|\bxox[abpr]-[A-Za-z0-9-]{10,}")
HOMES = re.compile(rb"/Users/[^/\s\"']+|/home/[^/\s\"']+")
SOURCES = {".cpp", ".h", ".mm", ".metal", ".js", ".mjs", ".json", ".py", ".md", ".txt", ".png", ".jpg", ".jpeg", ".wav", ".gabriel", ".hdr", ".exr", ".glb", ".obj"}


class Stop(Exception): pass


def git(folder, *words, check=True):
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "PATH": ":".join(dict.fromkeys([*os.environ.get("PATH", "").split(":"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"]))}
    done = subprocess.run(["git", "-C", str(folder), *map(str, words)], capture_output=True, text=True, stdin=subprocess.DEVNULL, env=env)
    if check and done.returncode:
        said = [l for l in (done.stderr or done.stdout).strip().splitlines() if l.strip()]
        raise Stop(said[-1] if said else "git "+words[0]+" failed")
    return done.stdout.strip()


def settings(state):
    try: told = json.loads((state/"repo.json").read_text())
    except (OSError, ValueError): told = {}
    return {"url": "https://github.com/IlyaPiontek/ashen-for-claude-mac", "folder": "gabriel", "on": True, "sent": {}, **told}


def keep(state, told):
    state.mkdir(parents=True, exist_ok=True)
    fresh = state/".repo.json"
    fresh.write_text(json.dumps(told, indent=1))
    os.replace(fresh, state/"repo.json")


def files(source):
    """What of a scene goes there: (name inside, file)."""
    if source.is_file(): return [(source.name, source)]
    return [(str(f.relative_to(source)), f) for f in sorted(source.rglob("*")) if f.is_file() and not f.is_symlink() and not any(p.startswith(".") for p in f.relative_to(source).parts) and f.suffix.lower() in SOURCES]


def mark(source):
    import hashlib
    out = hashlib.sha256()
    for name, file in files(source): out.update(name.encode()+b"\0"+file.read_bytes()+b"\0")
    return out.hexdigest()[:24]


def places(work):
    """The folder of everything without a project, and each project that may go there."""
    top = work.parent.parent if work.parent.name == "Projects" else work
    yield "", top
    for f in sorted((top/"Projects").glob("*/project.json")):
        try: told = json.loads(f.read_text())
        except (OSError, ValueError): continue            # what cannot be read stays here
        if not told.get("private", False): yield f"projects/{f.parent.name}/", f.parent


def wares(work):
    """Everything of the person's that belongs there: its name there and where it lies here."""
    out = {}
    for into, folder in places(work):
        for f in sorted((folder/"Scenes").glob("*")):
            if f.name.startswith("."): continue
            if (f/"film.cpp").is_file(): out[f"{into}films/{f.name}"] = f
            elif (f/"film.js").is_file(): out[f"{into}forge/{f.name}"] = f
            elif f.suffix in (".json", ".py"): out[f"{into}scenes/{f.name}"] = f
        for f in sorted((folder/"Films").glob("*.gabriel")): out[f"{into}cuts/{f.name}"] = f
    return out


def unfit(name, data):
    if len(data) > LARGE: return f"{name} is larger than 20 MB"
    if SECRET.search(data): return f"{name} seems to hold a key or a token"
    if found := HOMES.search(data): return f"{name} names a folder of this Mac ({found[0].decode(errors='replace')})"


def pending(work, state):
    sent = settings(state)["sent"]
    return [k for k, f in wares(work).items() if sent.get(k) != mark(f)]


def status(work, state):
    told = settings(state)
    return dict(url=told["url"], folder=told["folder"], on=told["on"], waiting=pending(work, state), last=told.get("last"))


def push(work, state, title=None):
    told = settings(state)
    waiting, all = pending(work, state), wares(work)
    if not waiting: return dict(sent=[], commit=None)
    clone = state/"repo"
    if (clone/".git").is_dir() and git(clone, "remote", "get-url", "origin", check=False) != told["url"]: shutil.rmtree(clone)
    if not (clone/".git").is_dir():
        shutil.rmtree(clone, ignore_errors=True)
        state.mkdir(parents=True, exist_ok=True)
        git(state, "clone", "--filter=blob:none", "--no-checkout", "--depth", "1", told["url"], clone)
    git(clone, "sparse-checkout", "set", "--no-cone", *(f"/{told['folder']}/{part}/" for part in ("films", "forge", "scenes", "cuts", "projects")))
    branch = git(clone, "symbolic-ref", "--short", "refs/remotes/origin/HEAD").removeprefix("origin/")
    # Always from what is there now, so nothing of somebody else's is ever undone
    git(clone, "fetch", "--depth", "1", "origin", branch)
    git(clone, "checkout", "-f", "-B", branch, f"origin/{branch}")
    git(clone, "clean", "-fdq")
    left, sent = [], []
    root = clone/told["folder"]
    for name in waiting:
        source, there = all[name], root/name
        parts = files(source)
        wrong = next((w for n, f in parts if (w := unfit(n, f.read_bytes()))), None)
        if there.exists() and name not in told["sent"] and mark(there) != mark(source): wrong = f"the repository has another {name} already. Rename yours"
        if wrong:
            left.append(dict(name=name, why=wrong))
            continue
        if there.is_dir(): shutil.rmtree(there)
        for n, f in parts:
            to = there/n if source.is_dir() else there
            to.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(f, to)
        if source.suffix == ".gabriel" and (picture := source.with_suffix(".jpg")).is_file(): shutil.copyfile(picture, there.with_suffix(".jpg"))
        sent.append(name)
    if sent:
        git(clone, "add", "-A", "--sparse", "--", told["folder"])
        if git(clone, "status", "--porcelain"):
            names = ", ".join(n.rsplit("/", 1)[1] for n in sent[:4])+(f" and {len(sent)-4} more" if len(sent) > 4 else "")
            who = [] if git(clone, "config", "user.email", check=False) else ["-c", "user.name=Gabriel by Ashen", "-c", "user.email=gabriel@users.noreply.github.com"]
            git(clone, *who, "commit", "-q", "-m", title or f"Gabriel: {names}")
            git(clone, "push", "origin", f"HEAD:{branch}")
        told = settings(state)
        told["sent"].update({n: mark(all[n]) for n in sent})
        told["last"] = dict(at=time.strftime("%Y-%m-%dT%H:%M:%S%z"), commit=git(clone, "rev-parse", "HEAD"), names=sent)
        keep(state, told)
    return dict(sent=sent, left=left, commit=(told.get("last") or {}).get("commit") if sent else None)
