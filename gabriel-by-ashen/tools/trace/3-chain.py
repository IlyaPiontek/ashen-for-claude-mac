"""Teaches the path tracer to do several commands one after another in one process: `film render ... + movie ... + mask ...`.
What a film works out before its first picture (physics, fractures, carving) is then worked out once."""
from pathlib import Path
import sys

root = Path(sys.argv[1])/"engine"


def edit(name, *pairs):
    file = root/name
    text = file.read_text()
    for old, new in pairs:
        assert text.count(old) == 1, (name, old[:70], text.count(old))
        text = text.replace(old, new)
    file.write_text(text)


edit("main.mm",
     ("int main(int argc, char **argv) {\n    @autoreleasepool {\n        setvbuf(stdout, NULL, _IOLBF, 0);\n",
      "static int run(int argc, char **argv) {\n    @autoreleasepool {\n"),
     ('        if (cmd == "mask") setenv("GAB_DEFINE", "MASK", 1);\n        std::unique_ptr<Film> film(makeFilm());\n'
      '        if (layer != "all") film.reset(new Layered(film.release(), layer, a.s("front", "")));\n',
      '        if (cmd == "mask") setenv("GAB_DEFINE", "MASK", 1);\n        else if (layer != "mask" && getenv("GAB_DEFINE") && !strcmp(getenv("GAB_DEFINE"), "MASK")) unsetenv("GAB_DEFINE");\n'
      '        static Directed *made = new Directed(makeFilm(), a.s("set", ""));  // one film and one scene for all commands of this process\n'
      '        Film *film = made;\n        if (layer != "all") film = new Layered(made, layer, a.s("front", ""));\n'),
     ("        double t0 = now();\n        Scene s;\n        film->build(s);\n        double tb = now() - t0;\n",
      "        static Scene s;\n        static double tb = [&] {\n            const double t0 = now();\n            made->build(s);\n            return now() - t0;\n        }();\n"))
edit("main.mm",
     ("        Renderer r;\n        double tl = now();\n        r.load(s);\n",
      "        static const std::unique_ptr<Forms> forms(cmd == \"lens\" ? new Forms(s) : nullptr);\n        static Renderer r;  // what it was given stays on the chip, and the scene here has it no longer\n        double tl = now();\n"
      "        static const bool ready = (r.load(s), true);\n        r.fresh();\n        if (cmd == \"mask\") r.rival(\"MASK\");\n        r.use(ready && cmd == \"mask\");\n"),
     ('        if (cmd == "mask") setenv("GAB_DEFINE", "MASK", 1);\n        else if (layer != "mask" && getenv("GAB_DEFINE") && !strcmp(getenv("GAB_DEFINE"), "MASK")) unsetenv("GAB_DEFINE");\n', ""))
edit("gabriel.h",
     ("    void use(int side);                     // 0: the normal ones, 1: the rival\n",
      "    void use(int side);                     // 0: the normal ones, 1: the rival\n    void fresh();                           // forget the frames that are held and the light that was learned: another layer comes\n"))
# Smoke of the set is worked out only for pictures that are drawn
edit("gabriel.h", ("    uint64_t version = 0;  // another number for another moment\n", "    uint64_t version = 0;  // another number for another moment\n    std::function<void(Veil &)> fill;  // makes `d` when it is needed, and `version` stands for it until then\n"),
     ("#include <memory>\n", "#include <functional>\n#include <memory>\n"))
edit("gabriel.mm", ("        if (v.nx <= 0 || (air && airOf == v.version)) return;\n", "        if (v.nx <= 0 || (air && airOf == v.version)) return;\n        if (v.fill) v.fill(v);\n"))
edit("prints.h", ("                q.all(s.air.d);\n", "                if (s.air.fill) q.word(s.air.version);\n                else q.all(s.air.d);\n"))
edit("gabriel.mm",
     ("void Renderer::use(int k) { d->kern = d->side[k], trial = k; }\n",
      "void Renderer::use(int k) { d->kern = d->side[k], trial = k; }\nvoid Renderer::fresh() {\n    for (auto &h : d->held) h.at = -1;\n    d->memory = nil;\n}\n"))
edit("main.mm",
     ('        if (cmd == "still") {\n', '        if (cmd == "lens") {\n            return lens(*made, s, r, o, *forms);\n        }\n        if (cmd == "still") {\n'))
# What was there before the chip took the meshes away counts for every command of the process, or a changed shape would go unnoticed
edit("prints.h",
     ("        for (auto &m : s.mesh) mesh.push_back(form(s, m));\n",
      "        static const std::vector<uint64_t> shapes = [&] {\n            std::vector<uint64_t> v;\n            for (auto &m : s.mesh) v.push_back(form(s, m));\n            return v;\n        }();\n        mesh = shapes;\n"),
     ("        for (auto &b : s.bake) {\n", "        static const uint64_t below = [&] {\n        Print q;\n        for (auto &b : s.bake) {\n"),
     ("            q.all(g.shape), q.all(g.tint);\n        }\n", "            q.all(g.shape), q.all(g.tint);\n        }\n        return q.h;\n        }();\n        q.word(below);\n"))
text = (root/"main.mm").read_text()
text = text.rstrip()+"""

int main(int argc, char **argv) {
    setvbuf(stdout, NULL, _IOLBF, 0);
    std::vector<std::vector<char *>> parts(1, {argv[0]});
    for (int i = 1; i < argc; i++) {
        if (!strcmp(argv[i], "+")) parts.push_back({argv[0]});
        else parts.back().push_back(argv[i]);
    }
    for (auto &p : parts) {
        if (parts.size() > 1) printf("== %s\\n", p.size() > 1 ? p[1] : "help");
        const int n = int(p.size());
        p.push_back(nullptr);
        if (const int wrong = run(n, p.data())) return wrong;
    }
    return 0;
}
"""
(root/"main.mm").write_text(text)
