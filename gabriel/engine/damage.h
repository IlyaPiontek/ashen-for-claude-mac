// GABRIEL · turns the contact log into wounds. Depth follows from hardness: a point of half-angle θ under a load F
// sinks until its footprint can carry it, d = sqrt(2F / (π H tan²θ)). Oak across the grain resists with about 34 MPa.
#pragma once
#include "gabriel.h"
#include "physics.h"

namespace gab {
inline float dentDepth(float joule, float hardness, float diameter) {
    return std::sqrt(2 * joule / (hardness * PI * diameter));
}  // ball pressed into a plastic solid
struct Wounds {
    int w, h;
    float x0, z0, sx, sz;
    std::vector<f4> px;
    float hardness = 34e6f;
    int nicks = 0, strokes = 0, ploughs = 0;
    float deepest = 0, longest = 0;
    Wounds(float x0, float z0, float sx, float sz, float texel)
        : w(int(sx / texel)), h(int(sz / texel)), x0(x0), z0(z0), sx(sx), sz(sz), px(size_t(w) * h, simd_make_float4(0, 1e4f, 0, 0)) {}
    float mm() const { return sx / w * 1000; }
    void each(f3 a, f3 b, float r,
        const std::function<void(f4 &, float along, float across, float X, float Z)> &f) {  // texels around a segment, coordinates in mm
        float T = sx / w;
        f2 A = simd_make_float2(a.x - x0, a.z - z0), B = simd_make_float2(b.x - x0, b.z - z0), D = B - A;
        float L = simd_length(D);
        f2 u = L > 1e-7f ? D / L : simd_make_float2(1, 0);
        int X0 = std::max(0, int((std::min(A.x, B.x) - r) / T)), X1 = std::min(w - 1, int((std::max(A.x, B.x) + r) / T)),
            Y0 = std::max(0, int((std::min(A.y, B.y) - r) / T)), Y1 = std::min(h - 1, int((std::max(A.y, B.y) + r) / T));
        for (int y = Y0; y <= Y1; y++)
            for (int x = X0; x <= X1; x++) {
                f2 p = simd_make_float2((x + .5f) * T, (y + .5f) * T) - A;
                float s = simd_dot(p, u), c = p.y * u.x - p.x * u.y, o = s < 0 ? s : s > L ? s - L : 0;
                f(px[size_t(y) * w + x], o * 1000, c * 1000, (p.x + A.x + x0) * 1000, (p.y + A.y + z0) * 1000);
            }
    }
    // A point dragged through wood: a groove, a lip pushed up beside it, fibres torn where it crosses the grain (grain runs along x).
    void groove(f3 a, f3 b, float depth, float half, float t, float fresh) {
        f3 d = b - a;
        float L = std::hypot(d.x, d.z), cross_ = L > 1e-7f ? std::fabs(d.z) / L : .5f;
        deepest = std::max(deepest, depth * 1000);
        float dm = depth * 1000, hw = std::max(half * 1000, mm() * .75f);
        each(a, b, hw * .0026f + .0004f, [&](f4 &q, float o, float c, float X, float Z) {
            float tear = 1 + .55f * cross_ * noise(V(X * 1.3f, 3, Z * 7.f)) + .25f * noise(V(X * 5, 9, Z * 5)),
                  u = std::hypot(o, c) / (hw * tear),
                  g = u < 1      ? -dm * (1 - u * u * (1.6f - .6f * u))
                      : u < 1.9f ? dm * .30f * (1 - sq_((u - 1.4f) / .5f)) * (.6f + .6f * noise(V(X * 2.1f, 1, Z * 6)))
                                 : 0;
            if (g < 0) {
                if (g < q.x) q.x = g;
                q.z = std::max(q.z, fresh * step01(1, .45f, u));
            } else if (q.x >= 0) q.x = std::max(q.x, g);
            if (u < 1.9f) q.y = std::min(q.y, t);
        });
    }
    // The lacquer on top is brittle: it does not bend into the groove, it chips off beside it and shows white where it lifts.
    void varnish(f3 a, f3 b, float half, float amount, float t) {
        const float film = .07f;  // mm
        float hw = half * 1000 + film * (1.2f + 1.6f * amount);
        each(a, b, hw * .0016f, [&](f4 &q, float o, float c, float X, float Z) {
            float u = std::hypot(o, c) / (hw * (1 + .55f * noise(V(X * 3.1f, 6, Z * 3.1f)) + .30f * noise(V(X * 9, 2, Z * 9))));
            if (u >= 1) return;
            q.z = std::max(q.z, amount * step01(1, .72f, u));
            q.w = std::max(q.w, amount * .55f * step01(.62f, .86f, u) * step01(1, .92f, u));
            if (q.x > -film * .5f && u < .85f) q.x = std::min(q.x, -film * .35f * amount);
            q.y = std::min(q.y, t);
        });
    }
    void powder(f3 p, float r, float amount, float t, uint32_t seed) {
        Rng R(seed);
        int n = 8 + int(amount * 60);
        for (int i = 0; i < n; i++) {
            float a = R.f(0, TAU), k = r * std::sqrt(-std::log(1 - R.f() * .98f)) * .6f;
            f3 c = p + V(std::cos(a) * k, 0, std::sin(a) * k);
            float s = std::min(.00030f, .000035f * std::pow(1 - R.f() * .995f, -.45f)), turn = R.f(0, TAU), flat = R.f(.45f, 1.f),
                  white = R.f(.45f, 1.f);  // many fine grains, few coarse ones, all of them broken: angular, never round
            each(c, c, s * 1.5f, [&](f4 &q, float o, float cr, float, float) {
                float x = std::hypot(o, cr) * .001f / s, b = std::atan2(cr, o) + turn, u = 0;
                for (int e = 0; e < 5; e++) {
                    float w = e * TAU / 5 + .5f * std::sin(turn * 7 + e * 2.4f);
                    u = std::max(u, x * std::cos(b - w) / (e & 1 ? flat : 1.f));
                }
                if (u < 1) {
                    q.w = std::max(q.w, white * step01(1, .7f, u));
                    q.y = std::min(q.y, t);
                }
            });
        }
        each(p, p, r * 1.6f, [&](f4 &q, float o, float cr, float X, float Z) {  // and a breath of dust between them
            float u = std::hypot(o, cr) * .001f / (r * 1.3f), k = noise(V(X * 6, 4, Z * 6)) * .5f + noise(V(X * 15, 8, Z * 15)) * .5f;
            float v = amount * .34f * std::exp(-u * u * 2.2f) * step01(-.15f, .5f, k);
            if (v > .01f) {
                q.w = std::max(q.w, v);
                q.y = std::min(q.y, t);
            }
        });
    }
    // One plough mark: it bites, runs on the shard's own momentum, turns with its spin, chatters, and fades out.
    void plough(f3 a, f3 way, float L, float turn, float depth, float tan_, float t, uint32_t seed) {
        int n = std::clamp(int(L / .35e-3f), 3, 90);
        f3 p = a;
        float ang = std::atan2(way.z, way.x), ch = hash1(int(seed)) * 50;
        for (int i = 0; i < n; i++) {
            float u = (i + .5f) / n, bite = step01(0, .10f, u) * std::pow(1 - u, .55f),
                  d = depth * bite * (1 + .45f * noise(V(u * L * 900, ch, 1)) + .25f * noise(V(u * L * 2600, ch, 5)));
            f3 q = p + V(std::cos(ang), 0, std::sin(ang)) * (L / n);
            if (d > .5e-6f) {
                float half = std::min(d * tan_, .60e-3f);
                groove(p, q, d, half, t, .70f + .3f * bite);
                varnish(p, q, half, sat(d / .02e-3f) * bite, t);
            }
            p = q;
            ang += turn / n;
        }
    }
    // Reads the log. `gain` is the one artistic dial: how much deeper than measured hardness would allow.
    void carve(const std::vector<Touch> &log, const std::vector<Body> &b, float dz, float gain) {
        f3 s = V(0, 0, dz);
        for (auto &k : log) {
            if (k.other != -1 || k.body < 0) continue;
            const Body &B = b[k.body];
            float tan_ = B.edge[k.point], d = std::min(bite(k.force, tan_) * gain, .50e-3f);
            if (k.hit) {
                if (d < .010e-3f) continue;
                nicks++;
                float half = std::min(d * tan_ * .8f, .65e-3f);
                f3 v = V(.0003f, 0, .0001f);
                groove(k.a + s - v * .3f, k.a + s + v * std::min(1.f, d / .2e-3f), d, half * 1.1f, k.t, .95f);
                if (k.vn > .25f) powder(k.a + s, .0011f + .0012f * k.vn, sat(k.vn * .55f), k.t, uint32_t(nicks));
                float L = run(k, B, d, tan_);
                if (L > .5e-3f) {
                    ploughs++;
                    longest = std::max(longest, L);
                    plough(k.a + s, k.side / k.vt, L, std::clamp(-B.w.y * L / k.vt, -.6f, .6f), d * .62f, tan_, k.t, uint32_t(ploughs));
                }
            } else if (d > .006e-3f) {
                strokes++;
                groove(k.a + s, k.b + s, d * .8f, std::min(d * tan_ * .7f, .5e-3f), k.t, .55f);
            }
        }
    }
    float bite(float F, float tan_) const { return std::sqrt(2 * F / (hardness * PI * tan_ * tan_)); }
    // A shard that lands while it travels ploughs. Its sideways energy pays for the wood it moves, L = E / (H A): a light
    // touch skates a long way, a hard one digs in and stops. It also cannot outrun its own contact, a few milliseconds long.
    float run(const Touch &k, const Body &b, float d, float tan_) const {
        float E = .3f / b.im * k.vt * k.vt, A = sq_(d * .62f) * tan_;
        return std::min({E / (hardness * A), k.vt * .009f, .028f});
    }
    // Heights become slopes here, once, instead of at every hit. The moment of each mark spreads one texel outwards so
    // that its edge appears together with it.
    Damage pack() const {
        Damage o;
        o.w = w;
        o.h = h;
        o.x0 = x0;
        o.z0 = z0;
        o.sx = sx;
        o.sz = sz;
        o.shape.resize(px.size() * 4);
        o.tint.resize(px.size() * 2);
        float k = 1 / (2 * mm());
        parallel(h, [&](size_t y) {
            size_t u = y ? y - 1 : y, d = std::min<size_t>(h - 1, y + 1);
            for (int x = 0; x < w; x++) {
                int l = std::max(0, x - 1), r = std::min(w - 1, x + 1);
                size_t i = y * w + x;
                float t = 6e4f;
                for (size_t b : {u, y, d})
                    for (int a : {l, x, r}) t = std::min(t, px[b * w + a].y);
                __fp16 v[4] = {__fp16((px[y * w + r].x - px[y * w + l].x) * k), __fp16((px[d * w + x].x - px[u * w + x].x) * k),
                    __fp16(px[i].x), __fp16(t)};
                memcpy((void *)&o.shape[i * 4], v, 8);
                o.tint[i * 2] = uint8_t(sat(px[i].z) * 255 + .5f);
                o.tint[i * 2 + 1] = uint8_t(sat(px[i].w) * 255 + .5f);
            }
        });
        return o;
    }
};
}  // namespace gab
