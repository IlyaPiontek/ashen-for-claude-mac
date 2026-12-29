// GABRIEL · which frames still show the scene as it is now. Every frame gets a fingerprint of all that decides how it looks: what is
// there, where it is while the shutter is open, light, camera, engine, settings, and the same of the neighbours that lend it samples.
// After a change only frames with another fingerprint are drawn again. Sound and grading are not in it: they come later, in the movie.
#pragma once
#include "keep.h"
#include "gabriel.h"
#include <map>

namespace gab {
struct Print {
    uint64_t h = 0x9e3779b97f4a7c15ull;
    void word(uint64_t w) {
        h = (h ^ w) * 0xd6e8feb86659fd93ull;
        h ^= h >> 32;
    }
    void raw(const void *p, size_t n) {
        const char *c = (const char *)p;
        uint64_t w;
        for (; n >= 8; n -= 8, c += 8) memcpy(&w, c, 8), word(w);
        if (n) w = 0, memcpy(&w, c, n), word(w ^ (uint64_t(n) << 56));
    }
    void num(double x) { raw(&x, 8); }
    void vec(f3 v) {  // three floats: the fourth of a vector in memory is anybody's
        const float a[4] = {v.x, v.y, v.z, 0};
        raw(a, 16);
    }
    template <class T> void all(const std::vector<T> &v) { word(v.size()), raw(v.data(), v.size() * sizeof(T)); }
    // Long lists in pieces, side by side.
    template <class F> void many(size_t n, size_t piece, const F &f) {
        std::vector<Print> part((n + piece - 1) / piece);
        parallel(part.size(), [&](size_t k) {
            Print q;  // not in the list: neighbours there would share a line of the cache
            for (size_t i = k * piece; i < std::min(n, (k + 1) * piece); i++) f(q, i);
            part[k] = q;
        });
        word(n);
        for (auto &p : part) word(p.h);
    }
};

class Prints {
    std::vector<uint64_t> mesh;  // form and materials of each
    uint64_t base = 0;
    static uint64_t form(const Scene &s, const Mesh &m) {
        Print q;
        for (auto *v : {&m.p, &m.n, &m.a}) q.many(v->size(), 32768, [&](Print &w, size_t i) { w.vec((*v)[i]); });
        q.many((m.i.size() + 1) / 2, 65536, [&](Print &w, size_t i) { w.word(m.i[2 * i] | uint64_t(2 * i + 1 < m.i.size() ? m.i[2 * i + 1] : 0) << 32); });
        int place[256];  // a material counts by what it is, not by its place in the list
        std::fill(place, place + 256, -1);
        int n = 0;
        for (size_t i = 0; i < m.m.size(); i++) {
            const uint8_t k = m.m[i];
            if (place[k] < 0) {
                place[k] = n++;
                if (k < s.mat.size()) q.raw(&s.mat[k], sizeof(GMat));
            }
            if (!i || k != m.m[i - 1]) q.word(i << 8 | uint64_t(place[k]));
        }
        q.num(m.ball);  // solid glass: the engine works with the ball itself, not only with its triangles
        if (m.ball > 0 && m.mat < s.mat.size()) q.raw(&s.mat[m.mat], sizeof(GMat));
        return q.h;
    }
    void thing(Print &q, const Inst &i) const {
        q.word(mesh[size_t(i.mesh)]);
        q.raw(&i.xf, sizeof i.xf), q.raw(&i.param, 16), q.raw(&i.org, 16);
        q.word(uint64_t(i.seed) << 32 | i.mask), q.word(i.id);
    }

public:
    // Right after `build`, while the scene still has its meshes.
    Prints(const Film &film, const Scene &s, const Settings &o, const std::string &more) {
        for (auto &m : s.mesh) mesh.push_back(form(s, m));
        Print q;
        const uint64_t engine = Keep::name({"engine/gabriel.mm", "engine/gabriel.h", "engine/core.h", "engine/shared.h", "engine/shaders/lib.metal",
                              "engine/shaders/materials.metal", "engine/shaders/memory.metal", "engine/shaders/trace.metal", "engine/shaders/post.metal"},
            more + (getenv("GAB_DEFINE") ?: ""));
        q.word(engine);
        if (!engine) q.num(now());  // the program is older than its sources: what it draws fits nothing
        for (double x : {double(o.w), double(o.h), double(o.spp), double(o.slices), double(o.bounces), double(o.target), double(o.lessons),
                 double(o.step), double(o.adapt), double(o.memory), double(film.fps), double(film.shutter), double(s.patch)})
            q.num(x);
        for (auto &b : s.bake) {
            for (float x : {float(b.w), float(b.h), float(b.gw), float(b.gh), b.x0, b.y0, b.sx, b.sy}) q.num(x);
            if (b.mat < s.mat.size()) q.raw(&s.mat[b.mat], sizeof(GMat));
            for (auto *v : {&b.p, &b.n}) q.many(v->size(), 32768, [&](Print &w, size_t i) { w.vec((*v)[i]); });
        }
        for (auto &g : s.damage) {
            for (float x : {float(g.w), float(g.h), g.x0, g.z0, g.sx, g.sz}) q.num(x);
            q.all(g.shape), q.all(g.tint);
        }
        if (film.forms) q.word(film.forms);
        base = q.h;
    }
    // One for each frame of the film. It plays the film once, without drawing.
    std::vector<uint64_t> of(Film &film, Scene &s, int reach) {
        std::vector<uint64_t> own(size_t(film.frames)), out(own.size());
        Print still = {base};
        for (int k = 0; k < 8; k++) {  // the light memory of a film knows all that ever stands still in it
            film.pose(s, (k + .5f) / 8 * film.frames / film.fps);
            for (auto &i : s.inst)
                if (!i.id && i.mask != DUST) thing(still, i);
        }
        const float open = film.shutter / film.fps;
        for (int f = 0; f < film.frames; f++) {
            Print q;
            for (int k = -2; k <= 2; k++) {  // five moments while the shutter is open
                const float t = f / film.fps + open * k * .25f;
                film.pose(s, t);
                q.word(s.inst.size());
                for (auto &i : s.inst) thing(q, i);
                const Camera c = film.camera(t);
                q.vec(c.eye), q.vec(c.at);
                for (float x : {c.roll, c.focal, c.sensor, c.fstop, c.focus, c.blades, c.poly, c.cat, c.rim, c.tilt, s.simTime, s.patch}) q.num(x);
                for (auto &l : s.light) q.raw(&l, sizeof l);
                q.raw(s.env, sizeof s.env), q.raw(&s.fog, 16), q.raw(&s.fogTint, 16);
                q.vec(s.live[0]), q.vec(s.live[1]);
                if (k || !s.air.nx) continue;
                for (int x : {s.air.nx, s.air.ny, s.air.nz, int(s.air.lights[0]), int(s.air.lights[1])}) q.word(uint64_t(x));
                q.vec(s.air.lo), q.vec(s.air.size), q.vec(s.air.tint[0]), q.vec(s.air.tint[1]);
                if (s.air.sky) q.num(s.air.sky);
                q.all(s.air.d);
            }
            own[size_t(f)] = q.h;
        }
        for (int f = 0; f < film.frames; f++) {
            Print q = still;
            for (int g = std::max(0, f - reach); g <= std::min(film.frames - 1, f + reach); g++) q.word(own[size_t(g)]);
            out[size_t(f)] = q.h;
        }
        return out;
    }
    // The ones that finished frames were drawn with: a line for each, the last one counts.
    static std::map<int, uint64_t> read(const std::string &path) {
        std::map<int, uint64_t> m;
        if (FILE *f = fopen(path.c_str(), "r")) {
            int k;
            unsigned long long h;
            while (fscanf(f, "%d %llx", &k, &h) == 2) m[k] = h;
            fclose(f);
        }
        return m;
    }
};
}  // namespace gab
