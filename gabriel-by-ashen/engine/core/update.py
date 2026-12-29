"""Looks whether Ashen has a newer release, and takes it in. The renderer of Ashen lies untouched in engine/studio, so an update is
another folder in its place: it is fetched from the releases of embwl0x/ashen-engine, must be signed by the maker of Ashen, draws a
scene in layers as a test, and only then goes in. When anything of that fails, everything stays as it was."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

HOME = "https://github.com/embwl0x/ashen-engine"
FILES = HOME+"/releases/latest/download"
PACKAGE = "Ashen-Mac-App.aar"
SIGNED = ('identifier "io.github.embwl0x.ashen" and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists'
          ' and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "874CVT94G2"')


class Stop(Exception): pass


def version(studio):
    try: return (studio/".ashen-app").read_text().strip()
    except OSError: return ""


def fetch(what, to, *how):
    return subprocess.run(["/usr/bin/curl", "-fsSL", "--proto", "=https", "--retry", "2", "--connect-timeout", "15", *how, "-o", str(to), f"{FILES}/{what}"]).returncode == 0


def look(studio):
    """What the newest release is, and whether it is newer than what is here. A version begins with its time."""
    with tempfile.TemporaryDirectory() as folder:
        file = Path(folder)/"news.json"
        if not fetch("Ashen-Mac-App.json", file, "--max-time", "30"): raise Stop("Could not reach the releases of Ashen on GitHub.")
        told = json.loads(file.read_text())
    here, there = version(studio), str(told.get("version", ""))
    return dict(here=here, there=there, newer=bool(there) and there > here, name=told.get("name") or told.get("title") or there, news=told.get("news", []), sha256=(told.get("sha256") or {}).get(PACKAGE), page=HOME+"/releases/latest")


def run(*command, wrong):
    if subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode: raise Stop(wrong)


def bring(engine, say, force=False):
    studio = engine/"studio"
    news = look(studio)
    if not news["newer"] and not force: return dict(news, done=False)
    if not news["sha256"]: raise Stop("The release has no engine for this Mac yet.")
    work = Path(tempfile.mkdtemp(prefix=".update-", dir=engine))
    try:
        say("stage", name="Getting "+str(news["name"]), n=1, of=3, total=0)
        if not fetch(PACKAGE, work/"package"): raise Stop("The download did not come through.")
        print_ = hashlib.sha256()
        with open(work/"package", "rb") as file:
            while block := file.read(1 << 22): print_.update(block)
        if print_.hexdigest() != news["sha256"]: raise Stop("The download is not the release that was announced, so it was thrown away.")
        (work/"app").mkdir()
        run("/usr/bin/aa", "extract", "-i", str(work/"package"), "-d", str(work/"app"), wrong="The download could not be opened.")
        app = work/"app/Ashen.app"
        run("/usr/bin/codesign", "--verify", "--deep", "--strict", "--all-architectures", "-R="+SIGNED, str(app), wrong="The download is not signed by the maker of Ashen, so it was thrown away.")
        (work/"engine").mkdir()
        run("/usr/bin/aa", "extract", "-i", str(app/"Contents/Resources/Engine.aar"), "-d", str(work/"engine"), wrong="The engine in the download could not be opened.")
        fresh = work/"engine"
        if (fresh/"ashen-engine").is_dir(): fresh = fresh/"ashen-engine"
        if version(fresh) != news["there"]: raise Stop("The download is another version than the release says.")
        say("stage", name="Trying it out", n=2, of=3, total=0)
        trial = dict(os.environ, GABRIEL_STUDIO=str(fresh), GABRIEL_WORK=str(work/"work"), GABRIEL_CACHE=str(work/"cache"))
        done = subprocess.run([str(fresh/".python/cpython/bin/python3.14"), "-I", "-B", str(engine/"core/gabriel.py"), "take", "halo", "--size", "draft", "--front", "orb", "--to", ".5", "--no-sound"],
                              env=trial, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=600)
        made = [json.loads(line) for line in done.stdout.splitlines() if line.startswith("{")]
        last = made[-1] if made else {}
        if last.get("event") != "done" or "Front" not in last.get("channels", ()):
            raise Stop("The new Ashen does not work with this app yet: "+(last.get("message") or "the test picture did not come")+". The one that was here stays.")
        say("stage", name="Putting it in", n=3, of=3, total=0)
        old = work/"old"
        if studio.exists(): os.rename(studio, old)
        try: os.rename(fresh, studio)
        except OSError:
            if old.exists(): os.rename(old, studio)
            raise
        for keep in ("takes", ".build/once"):          # what the old one had worked out, and pictures somebody made with it
            if (old/keep).exists() and not (studio/keep).exists():
                (studio/keep).parent.mkdir(parents=True, exist_ok=True)
                os.rename(old/keep, studio/keep)
        return dict(news, done=True, here=news["there"])
    finally: shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":                            # the first time, before there is a Python of the engine's own
    try: print(json.dumps(bring(Path(__file__).resolve().parent.parent, lambda event, **more: print(more["name"], flush=True), force=True)))
    except Stop as wrong: raise SystemExit(str(wrong))
