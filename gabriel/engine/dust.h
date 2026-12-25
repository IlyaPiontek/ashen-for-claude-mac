// GABRIEL · air, and the dust that hangs in it. What flies drags the air along, the air closes behind it in whirls, and powder too
// fine to fall goes where the air goes. The air lives on a grid, the powder does not: it stays as sharp as it was thrown.
#pragma once
#include "physics.h"

namespace gab {
struct Air {
    int nx, ny, nz;  // cells, with one row of nothing around them
    int sy, sz;      // from a cell to the one above, and to the one behind
    float h;
    f3 lo;
    std::vector<f3> u, was, drag, curl;
    std::vector<float> much, p, div, swirl;
    float whirl = .35f;  // gives back some of the small whirls that a coarse grid swallows

    Air(f3 lo, f3 hi, float h)
        : nx(int((hi.x - lo.x) / h)), ny(int((hi.y - lo.y) / h)), nz(int((hi.z - lo.z) / h)), sy(nx + 2), sz((nx + 2) * (ny + 2)), h(h),
          lo(lo) {
        const size_t n = size_t(sz) * (nz + 2);
        u.assign(n, V(0));
        was = drag = curl = u;
        much.assign(n, 0);
        p = div = swirl = much;
    }
    size_t at(int x, int y, int z) const { return (size_t(z) + 1) * sz + (y + 1) * sy + x + 1; }
    f3 wind(const std::vector<f3> &g, f3 x) const {
        const f3 q = simd_clamp((x - lo) / h - .5f, V(0), V(nx - 1.001f, ny - 1.001f, nz - 1.001f));
        const int i = int(q.x), j = int(q.y), k = int(q.z);
        const f3 f = q - V(i, j, k);
        const f3 *a = &g[at(i, j, k)], *b = a + sy, *c = a + sz, *d = c + sy;
        return mix(mix(mix(a[0], a[1], f.x), mix(b[0], b[1], f.x), f.y), mix(mix(c[0], c[1], f.x), mix(d[0], d[1], f.x), f.y), f.z);
    }
    f3 wind(f3 x) const { return wind(u, x); }
    // A bit of surface, as large as `area`, that moves with v: it takes the air in its cell along.
    void stir(f3 x, f3 v, float area) {
        const f3 q = (x - lo) / h;
        const int i = int(std::floor(q.x)), j = int(std::floor(q.y)), k = int(std::floor(q.z));
        if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return;
        const float a = area / (h * h);
        drag[at(i, j, k)] += v * a;
        much[at(i, j, k)] += a;
    }
    void rows(const std::function<void(size_t, int, int)> &f) const {  // every row of cells: where it starts, its y and z
        parallel(nz, [&](size_t z) {
            for (int y = 0; y < ny; y++) f(at(0, y, int(z)), y, int(z));
        });
    }
    void rim() {  // outside the box the air moves as it does at its edge; below lies the table, and there it is mirrored
        parallel(nz, [&](size_t z) {
            for (int y = 0; y < ny; y++) {
                const size_t i = at(0, y, int(z));
                u[i - 1] = u[i], u[i + nx] = u[i + nx - 1];
            }
            for (int x = -1; x <= nx; x++) {
                const size_t a = at(x, 0, int(z)), b = at(x, ny - 1, int(z));
                u[a - sy] = u[a] * V(1, -1, 1), u[b + sy] = u[b];
            }
        });
        std::copy_n(&u[size_t(sz)], sz, &u[0]);
        std::copy_n(&u[size_t(nz) * sz], sz, &u[size_t(nz + 1) * sz]);
    }
    void step(float dt) {
        was = u;
        rows([&](size_t i, int y, int z) {
            for (int x = 0; x < nx; x++, i++) {
                const f3 c = lo + V(x + .5f, y + .5f, z + .5f) * h;
                u[i] = wind(was, c - wind(was, c - was[i] * (dt * .5f)) * dt);
            }
        });
        rim();
        const float k2 = .5f / h;
        rows([&](size_t i, int, int) {
            for (int x = 0; x < nx; x++, i++) {
                const f3 X = u[i + 1] - u[i - 1], Y = u[i + sy] - u[i - sy], Z = u[i + sz] - u[i - sz];
                curl[i] = V(Y.z - Z.y, Z.x - X.z, X.y - Y.x) * k2;
                swirl[i] = len(curl[i]);
            }
        });
        rows([&](size_t i, int, int) {
            for (int x = 0; x < nx; x++, i++) {
                const f3 g = V(swirl[i + 1] - swirl[i - 1], swirl[i + sy] - swirl[i - sy], swirl[i + sz] - swirl[i - sz]);
                const float l = len(g);
                if (l > 1e-4f) u[i] += cross(g / l, curl[i]) * (whirl * h * dt);
                if (much[i] > 0) {
                    u[i] = mix(u[i], drag[i] / much[i], 1 - std::exp(-1.6f * much[i]));
                    drag[i] = V(0);
                    much[i] = 0;
                }
            }
        });
        rim();
        // What flows into a cell has to leave it again. Outside the box the pressure is nothing; the table does not give way.
        rows([&](size_t i, int, int) {
            for (int x = 0; x < nx; x++, i++)
                div[i] = (u[i + 1].x - u[i - 1].x + u[i + sy].y - u[i - sy].y + u[i + sz].z - u[i - sz].z) * .5f * h;
        });
        for (int go = 0; go < 24; go++)
            for (int red = 0; red < 2; red++)
                parallel(nz, [&](size_t z) {
                    for (int y = 0; y < ny; y++) {
                        const int o = (y + int(z) + red) & 1;
                        float *q = &p[at(0, y, int(z))];
                        const float *b = &div[at(0, y, int(z))];
                        if (y)
                            for (int x = o; x < nx; x += 2)
                                q[x] += 1.72f *
                                        ((q[x - 1] + q[x + 1] + q[x - sy] + q[x + sy] + q[x - sz] + q[x + sz] - b[x]) * (1 / 6.f) - q[x]);
                        else
                            for (int x = o; x < nx; x += 2)
                                q[x] += 1.72f * ((q[x - 1] + q[x + 1] + q[x + sy] + q[x - sz] + q[x + sz] - b[x]) * (1 / 5.f) - q[x]);
                    }
                });
        rows([&](size_t i, int y, int) {
            for (int x = 0; x < nx; x++, i++) {
                u[i] -= V(p[i + 1] - p[i - 1], p[i + sy] - (y ? p[i - sy] : p[i]), p[i + sz] - p[i - sz]) * k2;
                if (!y) u[i] *= V(.9f, .5f, .9f);  // it sticks a little to the table
            }
        });
    }
};
// Powder: a cloud of grains, each standing for many. `tau` is how long the air needs to stop one.
struct Powder {
    struct Grain {
        f3 x, v;
        float tau, much, sink;
        uint32_t seed;
        bool down = false;  // it lies on the table
    };
    std::vector<Grain> g;
    void add(f3 x, f3 v, float tau, float much, uint32_t seed) { g.push_back({x, v, tau, much, 9.81f * tau, seed}); }
    void step(const Air &a, float dt, int tick) {
        parallel((g.size() + 4095) / 4096, [&](size_t c) {
            for (size_t i = c * 4096; i < std::min(g.size(), (c + 1) * 4096); i++) {
                Grain &q = g[i];
                if (q.down) continue;
                const f3 w = a.wind(q.x) - V(0, q.sink, 0);
                q.v = w + (q.v - w) * std::exp(-dt / q.tau);
                const uint32_t r = q.seed + uint32_t(tick) * 7919u;
                const float s = std::sqrt(2 * 1.2e-4f * dt) * 1.7f;
                q.x += q.v * dt + V(hash1(int(r)) - .5f, hash1(int(r + 1)) - .5f, hash1(int(r + 2)) - .5f) * (2 * s);
                if (q.x.y < .1e-3f) q.x.y = .1e-3f, q.v = V(0), q.down = true;  // what comes down stays down
            }
        });
    }
};
}  // namespace gab
