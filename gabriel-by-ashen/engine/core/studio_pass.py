"""One run of Ashen's renderer with Gabriel's layers and GPU limit in it. gabriel.py starts it:
   python -I -B -X thread_inherit_context=1 core/studio_pass.py serve             draws what each line of JSON on standard input orders
   python ... core/studio_pass.py things SCENE        what is in a scene and what of it moves, as JSON
   python ... core/studio_pass.py bench               looks at one moment and changes things there, line by line
   python ... core/studio_pass.py agent|shot ...      Ashen's own commands"""
import os
from pathlib import Path
import sys

CORE = Path(__file__).resolve().parent
STUDIO = Path(os.environ.get("GABRIEL_STUDIO") or CORE.parent/"studio")
sys.path.insert(0, str(CORE))
sys.path.insert(0, str(STUDIO/"mac"))
os.chdir(STUDIO)
import ready  # noqa: F401, before anything else of Ashen


def main(argv):
    if argv[:1] == ["things"]:
        from contextlib import redirect_stdout
        import json
        with redirect_stdout(sys.stderr):
            from studio_take import look_over, opened
            told = look_over(opened(argv[1]))
        print(json.dumps(told))
        return 0
    if argv[:1] == ["bench"]:
        import studio_bench
        return studio_bench.main()
    from studio.update import use
    held = use(argv)  # noqa: F841, says that this engine is in use
    if argv[:1] == ["serve"]:
        import gabriel_layers  # noqa: F401
        import studio_take
        return studio_take.serve()
    import studio.agent as agent
    agent.notice = lambda *a, **k: None               # this copy is updated together with the app
    return agent.main(argv[1:], script=argv[0] == "shot")


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
