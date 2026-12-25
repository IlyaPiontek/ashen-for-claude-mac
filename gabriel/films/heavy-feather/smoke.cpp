// The Heavy Feather · clay ground up by the cracks, dust of split oak, and what the blow shakes off the table. The shards stir the
// air, the air carries the powder.
#include "smoke.h"

static constexpr float STEP = 40e-6f;
static Smoke::P pack(f3 x) {
    auto q = [](float v) { return int16_t(std::clamp(std::lround(v / STEP), -32000l, 32000l)); };
    return {q(x.x), q(x.y), q(x.z)};
}
static f3 open(Smoke::P p) { return V(p.x, p.y, p.z) * STEP; }

struct Puff {
    float t;
    f3 x, v;
    float tau, much, kind;
};
// Everything that makes powder: each crack in proportion to its area, each blow and each scrape in proportion to its work.
static std::vector<Puff> causes(const Take &K) {
    std::vector<Puff> o;
    Rng R(31);
    std::vector<int> first(8, 0);
    for (auto &s : K.shard) first[s.ware + 1]++;
    for (int k = 0; k < 7; k++) first[k + 1] += first[k];
    auto pick = [&](const std::vector<double> &sum) {
        return size_t(std::lower_bound(sum.begin(), sum.end(), double(R.f()) * sum.back()) - sum.begin());
    };
    auto size = [&] { return std::exp(.7f * R.g()); };
    auto fast = [&](float mean) { return -mean * std::log(std::max(.02f, R.f())); };
    {
        std::vector<std::pair<int, int>> who;
        std::vector<double> sum;
        double s = 0;
        for (int k = 0; k < 7; k++)
            for (size_t i = 0; i < K.C.ware[k].bond.w.size(); i++) {
                const Weld &q = K.C.ware[k].bond.w[i];
                if (q.broke > 1) continue;
                sum.push_back(s += std::pow(q.area * 1e6, .6));
                who.push_back({k, int(i)});
            }
        for (int n = 0; n < 26000; n++) {
            const auto [k, i] = who[std::min(pick(sum), who.size() - 1)];
            const Ware &w = K.C.ware[k];
            const Weld &q = w.bond.w[i];
            const int sh = first[k] + w.of[q.a];
            const float t = w.start + q.broke + R.f(0, .0015f);
            const f3 at = w.bond.g[q.a].m.c + q.ra + R.dir() * R.f(0, 2.5f) * MM, local = at - K.shard[sh].mass.c;
            const f3 x = pt(K.carry(sh, t), local), v = (pt(K.carry(sh, t + 2e-4f), local) - x) / 2e-4f;
            f3 up;
            w.sd(at, &up);
            up = dir(w.place(), up) * (R.f() < .6f ? 1.f : -1.f);
            o.push_back({t, x, v * .6f + (up + R.dir() * .8f) * fast(1.1f), mix(.002f, .020f, sq_(R.f())), .6e-6f * size(), R.f(0, .15f)});
        }
    }
    {
        const Bonded &B = K.oak.bond;
        std::vector<int> who;
        std::vector<double> sum;
        double s = 0;
        for (size_t i = 0; i < B.w.size(); i++) {
            if (B.w[i].broke > 1) continue;
            sum.push_back(s += std::pow(B.w[i].area * 1e6, .6));
            who.push_back(int(i));
        }
        for (int n = 0; n < 9000 && s > 0; n++) {
            const Weld &q = B.w[who[std::min(pick(sum), who.size() - 1)]];
            const int p = K.oak.of[q.a];
            const float t = K.oak.start + q.broke + R.f(0, .004f);
            const f3 local = B.g[q.a].m.c + q.ra - K.oak.piece[p].c, x = pt(K.plank(p, t), local),
                     v = (pt(K.plank(p, t + 4e-4f), local) - x) / 4e-4f;
            if (x.y < -.006f) continue;
            o.push_back({t, x + V(0, .001f, 0), v * .8f + (V(0, .7f, 0) + R.dir()) * fast(.55f), mix(.002f, .018f, sq_(R.f())),
                1.3e-6f * size(), R.f(.8f, 1)});
        }
    }
    {
        std::vector<int> who;
        std::vector<double> sum;
        double s = 0;
        for (size_t i = 0; i < K.H.log.size(); i++) {
            const Touch &q = K.H.log[i];
            const float v = q.hit ? q.vn + .5f * q.vt : .25f * q.vt;
            if (q.body == K.iFeather || q.force * v < .02f) continue;
            sum.push_back(s += std::pow(std::min(400.f, q.force * v), .6f));
            who.push_back(int(i));
        }
        for (int n = 0; n < 16000 && s > 0; n++) {
            const Touch &q = K.H.log[who[std::min(pick(sum), who.size() - 1)]];
            f3 v = R.dir() * fast(.4f);
            v.y = std::fabs(v.y) + fast(.15f);
            const f3 x = q.a + R.dir() * 1.5f * MM;
            if (x.y < -.004f) continue;
            o.push_back({q.t + R.f(0, .002f), V(x.x, std::max(x.y, .6f * MM), x.z), v + q.side * .3f, mix(.002f, .016f, sq_(R.f())),
                .8e-6f * size(), q.other == -1 ? R.f(.3f, .8f) : R.f(0, .2f)});
        }
    }
    // A table has always a little dust on it. The plank swings under the blow and lets go of it where it is fastest.
    const Oak &O = K.oak;
    for (int n = 0; n < 9000; n++) {
        const int x = int(R.u() % uint32_t(O.mw)), z = int(R.u() % uint32_t(O.mh)), p = O.map[size_t(z) * O.mw + x];
        if (p < 0) continue;
        const f3 at = V((x + R.f()) * MM - OAK_X, 0, (z + R.f()) * MM + O.z0) - O.piece[p].c + V(0, .6f * MM, 0);
        float best = .25f, when = -1;
        for (float t = O.start; t < O.start + .09f; t += .001f) {
            const float v = (pt(O.pose(p, t + .001f), at).y - pt(O.pose(p, t), at).y) / .001f;
            if (v > best) best = v, when = t;
        }
        if (when < 0) continue;
        o.push_back({when, pt(O.pose(p, when), at), V(R.g() * .12f, best * R.f(.5f, 1.05f), R.g() * .12f), mix(.004f, .045f, sq_(R.f())),
            .8e-6f * size(), R.f(.3f, .9f)});
    }
    std::sort(o.begin(), o.end(), [](const Puff &a, const Puff &b) { return a.t < b.t; });
    return o;
}
void Smoke::blow(const Take &K) {
    Keep keep("heavy-feather", "smoke",
        Keep::name({"engine/dust.h", "engine/keep.h", "engine/core.h", "films/heavy-feather/smoke.cpp", "films/heavy-feather/smoke.h"},
            K.id ? std::to_string(K.id) : "-"));
    if (!keep.reading) {
        const double t0 = now();
        const std::vector<Puff> P = causes(K);
        for (auto &q : P) born.push_back(q.t), much.push_back(q.much), kind.push_back(q.kind);
        Air A(V(-.44f, 0, -.38f), V(.44f, .44f, .38f), 8 * MM);
        Powder D, C;
        for (auto &g : K.motes) C.add(g.x, g.v, g.tau, 1, hash3(int(C.g.size()), 5, 7));
        size_t next = 0;
        std::vector<char> up(K.motes.size(), 0);
        // the skin of everything solid, in points that each stand for a patch of it
        struct Skin {
            int body;
            float area;
            std::vector<f3> p;
        };
        std::vector<Skin> skin;
        for (int k = 0; k < int(K.shard.size()); k++) {
            const Shard &s = K.shard[k];
            const size_t every = std::max<size_t>(1, s.pts.size() / 22);
            Skin q = {k, 0, {}};
            for (size_t i = 0; i < s.pts.size(); i += every) q.p.push_back(s.pts[i]);
            q.area = s.mass.m / (2300 * 5.2f * MM) * 2 / q.p.size();
            skin.push_back(q);
        }
        struct Top {
            int piece;
            f3 p;
        };
        std::vector<Top> top;
        for (int z = 4; z < K.oak.mh; z += 8)
            for (int x = 4; x < K.oak.mw; x += 8)
                if (const int p = K.oak.map[size_t(z) * K.oak.mw + x]; p >= 0)
                    top.push_back({p, V((x + .5f) * MM - OAK_X, 0, (z + .5f) * MM + K.oak.z0) - K.oak.piece[p].c});
        auto where = [&](int k, float t) { return t < K.H.b[k].release ? K.carry(k, t) : K.H.poseAt(k, t); };
        int ticks = 0;
        std::vector<m4> a(skin.size()), b(skin.size());
        for (int f = from; f <= FRAMES; f++) {
            std::vector<Smoke::P> now_(D.g.size()), sand(C.g.size());
            for (size_t i = 0; i < D.g.size(); i++) {
                now_[i] = pack(D.g[i].x);
                if (D.g[i].down) now_[i].y = INT16_MIN;
            }
            for (size_t i = 0; i < C.g.size(); i++) sand[i] = pack(C.g[i].x);
            fine.push_back(std::move(now_));
            coarse.push_back(std::move(sand));
            const float t0_ = CLOCK.sim(float(f)), t1_ = CLOCK.sim(float(f + 1)), most = t0_ < .2f ? .6e-3f : t0_ < .9f ? 1.6e-3f : 5e-3f;
            const int n = std::max(1, int(std::ceil((t1_ - t0_) / most)));
            const float dt = (t1_ - t0_) / n;
            for (int i = 0; i < n; i++) {
                const float t = t0_ + dt * i;
                parallel(skin.size(), [&](size_t k) { a[k] = where(skin[k].body, t), b[k] = where(skin[k].body, t + dt); });
                for (size_t k = 0; k < skin.size(); k++)
                    for (f3 p : skin[k].p) {
                        const f3 q = pt(b[k], p);
                        A.stir(q, (q - pt(a[k], p)) / dt, skin[k].area);
                    }
                const m4 Fa = K.feather(t), Fb = K.feather(t + dt);
                for (int u = 0; u < 26; u++)
                    for (int v = -1; v <= 1; v++) {
                        const f3 p = V(mix(-.95f, .95f, u / 25.f) * Feather::HALF, 0, v * 9 * MM), q = pt(Fb, p);
                        A.stir(q, (q - pt(Fa, p)) / dt, .16f * .03f * 2 / 78);
                    }
                if (t > K.oak.start - .001f && t < K.oak.start + .4f)
                    for (auto &q : top) {
                        const f3 u = pt(K.plank(q.piece, t + dt), q.p), w = pt(K.plank(q.piece, t), q.p);
                        A.stir(V(u.x, std::max(u.y, 2 * MM), u.z), (u - w) / dt, 128e-6f);
                    }
                A.step(dt);
                for (; next < P.size() && P[next].t < t + dt; next++)
                    D.add(P[next].x, P[next].v, P[next].tau, P[next].much, hash3(int(next), 3, 1));
                for (size_t k = 0; k < C.g.size(); k++) {  // a mote sits in its crack until that opens
                    if (up[k]) continue;
                    if (K.motes[k].birth < t + dt) up[k] = 1;
                    else C.g[k].x = K.motes[k].x, C.g[k].v = K.motes[k].v;
                }
                D.step(A, dt, ticks);
                C.step(A, dt, ticks);
                ticks++;
            }
        }
        size_t hang = 0;
        for (auto &g : D.g) hang += !g.down;
        fprintf(stderr, "air: %d x %d x %d cells, %d steps · %zu puffs of powder, %zu still in the air at the end · %zu motes · %.1f s\n",
            A.nx, A.ny, A.nz, ticks, P.size(), hang, C.g.size(), now() - t0);
    }
    keep &*this;
}
f3 Smoke::mote(int i, float frame) const {
    const float u = std::clamp(frame - from, 0.f, float(coarse.size()) - 1.001f);
    const size_t k = size_t(u);
    return mix(open(coarse[k][i]), open(coarse[k + 1][i]), u - k);
}
void Smoke::at(int frame, Veil &v) const {
    static const float gain = getenv("GAB_SMOKE") ? float(atof(getenv("GAB_SMOKE"))) : 1;  // 1: about a gram and a half in all
    const int k = frame - from;
    if (k < 0 || k >= int(fine.size()) || fine[k].empty() || gain <= 0) {
        v.nx = 0;
        return;
    }
    const uint64_t name = uint64_t(frame) + 1;
    if (v.nx && v.version == name) return;
    v.version = name;
    constexpr float h = 5 * MM;
    v.nx = 160, v.ny = 84, v.nz = 144;
    v.lo = V(-.40f, -.02f, -.36f);
    v.size = V(v.nx, v.ny, v.nz) * h;
    const size_t N = size_t(v.nx) * v.ny * v.nz;
    std::vector<float> den(N, 0), wood(N, 0);
    const float t = CLOCK.sim(float(frame));
    // Slabs that do not touch each other are filled at the same time.
    constexpr int SLAB = 12;
    std::vector<std::vector<int>> in((v.nz + SLAB - 1) / SLAB);
    const std::vector<P> &G = fine[k];
    for (size_t i = 0; i < G.size(); i++) {
        if (G[i].y == INT16_MIN) continue;
        const int z = int(std::floor((G[i].z * STEP - v.lo.z) / h));
        if (z >= 0 && z < v.nz) in[z / SLAB].push_back(int(i));
    }
    for (int odd = 0; odd < 2; odd++)
        parallel((in.size() + 1 - odd) / 2, [&](size_t s) {
            for (int i : in[s * 2 + odd]) {
                const f3 x = (open(G[i]) - v.lo) / h - .5f;
                const float r =
                    std::clamp(std::sqrt(sq_(3.4f * MM) + sq_(20 * MM) * std::max(0.f, t - born[i]) / .3f), 3.4f * MM, 13 * MM) / h;
                // powder has to find its way out of the crack first, and that opens by a millimetre in a millisecond
                const float a = much[i] * gain * 1.0445f / (r * r * r * h * h * h) * step01(0, .035f, t - born[i]);
                const int x0 = std::max(0, int(std::ceil(x.x - r))), x1 = std::min(v.nx - 1, int(x.x + r)),
                          y0 = std::max(0, int(std::ceil(x.y - r))), y1 = std::min(v.ny - 1, int(x.y + r)),
                          z0 = std::max(0, int(std::ceil(x.z - r))), z1 = std::min(v.nz - 1, int(x.z + r));
                for (int c = z0; c <= z1; c++)
                    for (int b = y0; b <= y1; b++) {
                        const float yz = sq_(b - x.y) + sq_(c - x.z);
                        float *d = &den[(size_t(c) * v.ny + b) * v.nx], *w = &wood[(size_t(c) * v.ny + b) * v.nx];
                        for (int q = x0; q <= x1; q++) {
                            const float e = 1 - (yz + sq_(q - x.x)) / (r * r);
                            if (e <= 0) continue;
                            d[q] += a * e * e;
                            w[q] += a * e * e * kind[i];
                        }
                    }
            }
        });
    // How much of the sun and of the big window is left behind the powder: from slice to slice, away from them.
    std::vector<float> dim[2];
    const f3 to[2] = {sunDir(), unit(V(-1.9f, .76f, -.76f))};
    parallel(2, [&](size_t l) {
        auto &T = dim[l];
        T.assign(N, 0);
        const float dy = -to[l].y / to[l].x, dz = -to[l].z / to[l].x, ds = h / std::fabs(to[l].x);
        for (int x = 1; x < v.nx; x++)
            for (int z = 0; z < v.nz; z++)
                for (int y = 0; y < v.ny; y++) {
                    const float b = y + dy, c = z + dz;
                    const int j = int(std::floor(b)), m = int(std::floor(c));
                    auto G_ = [&](int yy, int zz) {
                        if (yy < 0 || zz < 0 || yy >= v.ny || zz >= v.nz) return 0.f;
                        const size_t i = (size_t(zz) * v.ny + yy) * v.nx + x - 1;
                        return T[i] + den[i] * ds;
                    };
                    const float fy = b - j, fz = c - m;
                    T[(size_t(z) * v.ny + y) * v.nx + x] =
                        mix(mix(G_(j, m), G_(j + 1, m), fy), mix(G_(j, m + 1), G_(j + 1, m + 1), fy), fz);
                }
    });
    v.d.resize(N * 4);
    parallel(v.nz, [&](size_t z) {
        for (int y = 0; y < v.ny; y++)
            for (int x = 0; x < v.nx; x++) {
                const size_t i = (z * v.ny + y) * v.nx + x;
                const float edge = std::min({x, v.nx - 1 - x, int(z), v.nz - 1 - int(z), v.ny - 1 - y}) / 8.f,
                            D = den[i] * step01(0, 1, edge);
                v.d[i * 4] = __fp16(std::min(D, 900.f));
                v.d[i * 4 + 1] = __fp16(std::exp(-dim[0][i]));
                v.d[i * 4 + 2] = __fp16(std::exp(-dim[1][i]));
                v.d[i * 4 + 3] = __fp16(den[i] > 1e-9f ? wood[i] / den[i] : 0.f);
            }
    });
    v.tint[0] = V(.86f, .78f, .69f);
    v.tint[1] = V(.90f, .77f, .59f);
    v.lights[0] = 1u << 1;
    v.lights[1] = 1u << 0 | 1u << 3 | 1u << 4;
}
