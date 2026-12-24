// GABRIEL · maths, noise, tracks and threads. Metres, seconds, Y up, the camera looks down -Z.
#pragma once
#include <time.h>
#include <simd/simd.h>
#include <dispatch/dispatch.h>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <functional>
#include <string>
#include <vector>

namespace gab {
// Seconds this Mac has been awake: a render that sleeps through a closed lid does not count the nap as work.
inline double now() { return clock_gettime_nsec_np(CLOCK_UPTIME_RAW) * 1e-9; }
using f2 = simd_float2;
using f3 = simd_float3;
using f4 = simd_float4;
using m4 = simd_float4x4;
using quat = simd_quatf;
constexpr float PI = 3.14159265358979f, TAU = 2 * PI, DEG = PI / 180;

inline f3 V(float x, float y, float z) { return simd_make_float3(x, y, z); }
inline f3 V(float x) { return simd_make_float3(x, x, x); }
inline float dot(f3 a, f3 b) { return simd_dot(a, b); }
inline f3 cross(f3 a, f3 b) { return simd_cross(a, b); }
inline float len(f3 a) { return simd_length(a); }
inline f3 unit(f3 a) {
    float l = simd_length(a);
    return l > 1e-20f ? a / l : V(0, 1, 0);
}
inline float sat(float x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
inline float mix(float a, float b, float t) { return a + (b - a) * t; }
inline f3 mix(f3 a, f3 b, float t) { return a + (b - a) * t; }
inline float step01(float a, float b, float x) {
    x = sat((x - a) / (b - a));
    return x * x * (3 - 2 * x);
}
inline float smoother(float a, float b, float x) {
    x = sat((x - a) / (b - a));
    return x * x * x * (x * (x * 6 - 15) + 10);
}
inline float sq_(float x) { return x * x; }
inline float smin(float a, float b, float k) {
    float h = std::max(k - std::fabs(a - b), 0.f) / k;
    return std::min(a, b) - h * h * k * .25f;
}
inline float smax(float a, float b, float k) { return -smin(-a, -b, k); }

// ---- transforms -------------------------------------------------------------------------------
inline m4 ident() { return matrix_identity_float4x4; }
inline m4 move(f3 t) {
    m4 m = ident();
    m.columns[3] = simd_make_float4(t, 1);
    return m;
}
inline m4 rot(f3 axis, float a) { return simd_matrix4x4(simd_quaternion(a, unit(axis))); }
inline m4 scale(float s) {
    m4 m = ident();
    m.columns[0].x = m.columns[1].y = m.columns[2].z = s;
    return m;
}
inline m4 scale(f3 s) {
    m4 m = ident();
    m.columns[0].x = s.x;
    m.columns[1].y = s.y;
    m.columns[2].z = s.z;
    return m;
}
inline m4 pose(quat q, f3 t) {
    m4 m = simd_matrix4x4(q);
    m.columns[3] = simd_make_float4(t, 1);
    return m;
}
inline f3 pt(const m4 &m, f3 p) { return simd_mul(m, simd_make_float4(p, 1)).xyz; }
inline f3 dir(const m4 &m, f3 p) { return simd_mul(m, simd_make_float4(p, 0)).xyz; }
inline m4 operator*(const m4 &a, const m4 &b) { return simd_mul(a, b); }
inline quat axisAngle(f3 axis, float a) { return simd_quaternion(a, unit(axis)); }

// ---- randomness -------------------------------------------------------------------------------
struct Rng {
    uint64_t s;
    explicit Rng(uint64_t seed) : s(seed * 0x9E3779B97F4A7C15ull + 0x632BE59BD9B4E019ull) {
        u();
        u();
    }
    uint32_t u() {
        uint64_t old = s;
        s = old * 6364136223846793005ull + 1442695040888963407ull;
        uint32_t x = uint32_t(((old >> 18) ^ old) >> 27), r = uint32_t(old >> 59);
        return (x >> r) | (x << ((32 - r) & 31));
    }
    float f() { return float(u() >> 8) / 16777216.f; }
    float f(float a, float b) { return a + (b - a) * f(); }
    float g() { return std::sqrt(-2 * std::log(std::max(1e-9f, f()))) * std::cos(TAU * f()); }
    f3 dir() {
        float z = f(-1, 1), a = f(0, TAU), r = std::sqrt(std::max(0.f, 1 - z * z));
        return V(r * std::cos(a), r * std::sin(a), z);
    }
    bool chance(float p) { return f() < p; }
};
inline uint32_t hash3(int x, int y, int z) {
    uint32_t h = uint32_t(x) * 1597334677u ^ uint32_t(y) * 3812015801u ^ uint32_t(z) * 2798796415u;
    h = (h ^ (h >> 15)) * 0x85ebca6bu;
    h = (h ^ (h >> 13)) * 0xc2b2ae35u;
    return h ^ (h >> 16);
}
inline float hash1(int n) { return float(hash3(n, 17, 91) >> 8) / 16777216.f; }
inline float gradDot(uint32_t h, f3 p) {
    h &= 15;
    float u = h < 8 ? p.x : p.y, v = h < 4 ? p.y : (h == 12 || h == 14 ? p.x : p.z);
    return ((h & 1) ? -u : u) + ((h & 2) ? -v : v);
}
inline float noise(f3 p) {  // gradient noise, about -1..1
    int X = int(std::floor(p.x)), Y = int(std::floor(p.y)), Z = int(std::floor(p.z));
    f3 f = p - V(X, Y, Z), w = f * f * f * (f * (f * 6 - 15) + 10);
    auto g = [&](int a, int b, int c) { return gradDot(hash3(X + a, Y + b, Z + c), f - V(a, b, c)); };
    return mix(mix(mix(g(0, 0, 0), g(1, 0, 0), w.x), mix(g(0, 1, 0), g(1, 1, 0), w.x), w.y),
        mix(mix(g(0, 0, 1), g(1, 0, 1), w.x), mix(g(0, 1, 1), g(1, 1, 1), w.x), w.y), w.z);
}
inline float fbm(f3 p, int oct) {
    float s = 0, a = .5f;
    for (int i = 0; i < oct; i++) {
        s += a * noise(p);
        p = p * 2.03f + V(17.1f, 3.7f, 9.2f);
        a *= .5f;
    }
    return s;
}
inline f3 noise3(f3 p) { return V(noise(p), noise(p + V(31.4f, 7.7f, 2.3f)), noise(p + V(-11.8f, 43.2f, 19.6f))); }

// ---- keyframe tracks --------------------------------------------------------------------------
// Monotone cubic through keys, so a move never overshoots unless a key says so.
struct Track {
    std::vector<std::pair<float, float>> k;
    Track() {}
    Track(std::initializer_list<std::pair<float, float>> l) : k(l) {}
    float slope(size_t i) const {
        if (i == 0 || i + 1 >= k.size()) return 0;
        float h0 = k[i].first - k[i - 1].first, h1 = k[i + 1].first - k[i].first;
        float d0 = (k[i].second - k[i - 1].second) / h0, d1 = (k[i + 1].second - k[i].second) / h1;
        if (d0 * d1 <= 0) return 0;
        float w1 = 2 * h1 + h0, w2 = h1 + 2 * h0;
        return (w1 + w2) / (w1 / d0 + w2 / d1);
    }
    float operator()(float t) const {
        if (k.empty()) return 0;
        if (t <= k.front().first) return k.front().second;
        if (t >= k.back().first) return k.back().second;
        size_t i = 0;
        while (i + 2 < k.size() && t > k[i + 1].first) i++;
        float h = k[i + 1].first - k[i].first, u = (t - k[i].first) / h, m0 = slope(i) * h, m1 = slope(i + 1) * h;
        float a = k[i].second, b = k[i + 1].second, u2 = u * u, u3 = u2 * u;
        return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * b + (u3 - u2) * m1;
    }
};

inline void parallel(size_t n, const std::function<void(size_t)> &f) {
    dispatch_apply(n, dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^(size_t i) { f(i); });
}
}  // namespace gab
