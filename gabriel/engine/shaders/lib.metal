// GABRIEL · sampling, noise and small maths shared by every kernel.
constant float PI = 3.14159265358979f;
inline float lum(float3 c) { return dot(c, float3(.2126f, .7152f, .0722f)); }
inline float sq(float x) { return x * x; }
inline float p5(float x) {
    float a = x * x;
    return a * a * x;
}

inline float3 octDecode(uint e) {
    float2 f = float2(int2(int(e << 16) >> 16, int(e) >> 16)) / 32767.f;
    float3 n = float3(f, 1.f - abs(f.x) - abs(f.y));
    float t = max(-n.z, 0.f);
    n.xy += select(float2(t), float2(-t), n.xy >= 0.f);
    return normalize(n);
}
inline float3 unpack10(uint a) { return float3(a & 1023u, (a >> 10) & 1023u, (a >> 20) & 1023u) / 1023.f; }
inline void basis(float3 n, thread float3 &t, thread float3 &b) {
    float s = n.z >= 0.f ? 1.f : -1.f, a = -1.f / (s + n.z), c = n.x * n.y * a;
    t = float3(1.f + s * n.x * n.x * a, s * c, -s * n.x);
    b = float3(c, s + n.y * n.y * a, -n.y);
}

// ---- random numbers: Owen-scrambled Sobol in sets of four, then PCG for deep bounces -----------
inline uint pcg(uint v) {
    uint s = v * 747796405u + 2891336453u, w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
    return (w >> 22u) ^ w;
}
inline uint mixh(uint x) {
    x ^= x >> 16;
    x *= 0x21f0aaadu;
    x ^= x >> 15;
    x *= 0xd35a2d97u;
    return x ^ (x >> 15);
}
inline uint lk(uint x, uint seed) {
    x += seed;
    x ^= x * 0x6c50b47cu;
    x ^= x * 0xb82f1e52u;
    x ^= x * 0xc7afe638u;
    x ^= x * 0x8d22f6e6u;
    return x;
}
inline uint owen(uint x, uint seed) { return reverse_bits(lk(reverse_bits(x), seed)); }
struct Smp {
    uint idx, seed, dim, rnd;
};
inline float4 next4(thread Smp &s) {
    if (s.dim >= 9u) {  // deep in the path: stratification no longer pays for itself
        uint4 v;
        v.x = s.rnd = pcg(s.rnd);
        v.y = s.rnd = pcg(s.rnd);
        v.z = s.rnd = pcg(s.rnd);
        v.w = s.rnd = pcg(s.rnd);
        return float4(v >> 8) * (1.f / 16777216.f);
    }
    uint sd = mixh(s.seed + s.dim * 0x9e3779b9u);
    s.dim++;
    uint i = owen(s.idx, sd) & 0xffffu;
    uint3 x = 0;
    x = SOBOL8[i & 255u] ^ SOBOL8[256u + (i >> 8)];
    uint4 v = uint4(reverse_bits(i), x);
    v.x = owen(v.x, mixh(sd ^ 0xa511e9b3u));
    v.y = owen(v.y, mixh(sd ^ 0x63d83595u));
    v.z = owen(v.z, mixh(sd ^ 0x9c2b1f4du));
    v.w = owen(v.w, mixh(sd ^ 0x2f6b0c91u));
    return float4(v >> 8) * (1.f / 16777216.f);
}

// ---- noise ------------------------------------------------------------------------------------
inline uint ih(int3 p) {
    uint3 q = uint3(p);
    uint h = q.x * 1597334677u ^ q.y * 3812015801u ^ q.z * 2798796415u;
    h = (h ^ (h >> 15)) * 0x85ebca6bu;
    h = (h ^ (h >> 13)) * 0xc2b2ae35u;
    return h ^ (h >> 16);
}
inline float3 h3f(uint h) { return float3(h & 1023u, (h >> 10) & 1023u, (h >> 20) & 1023u) / 1023.f; }
inline float h1f(uint h) { return float(h >> 8) / 16777216.f; }
inline float3 gv(int3 p) { return h3f(ih(p)) * 2.f - 1.f; }
// Gradient noise with its exact gradient: x value, yzw slope.
inline float4 nd(float3 x) {
    float3 i = floor(x), f = x - i;
    int3 I = int3(i);
    float3 u = f * f * f * (f * (f * 6.f - 15.f) + 10.f), du = 30.f * f * f * (f * (f - 2.f) + 1.f);
    float3 ga = gv(I), gb = gv(I + int3(1, 0, 0)), gc = gv(I + int3(0, 1, 0)), gd = gv(I + int3(1, 1, 0));
    float3 ge = gv(I + int3(0, 0, 1)), gf = gv(I + int3(1, 0, 1)), gg = gv(I + int3(0, 1, 1)), gh = gv(I + int3(1, 1, 1));
    float va = dot(ga, f), vb = dot(gb, f - float3(1, 0, 0)), vc = dot(gc, f - float3(0, 1, 0)), vd = dot(gd, f - float3(1, 1, 0));
    float ve = dot(ge, f - float3(0, 0, 1)), vf = dot(gf, f - float3(1, 0, 1)), vg = dot(gg, f - float3(0, 1, 1)), vh = dot(gh, f - 1.f);
    float k = -va + vb + vc - vd + ve - vf - vg + vh, xy = va - vb - vc + vd, yz = va - vc - ve + vg, zx = va - vb - ve + vf;
    float v =
        va + u.x * (vb - va) + u.y * (vc - va) + u.z * (ve - va) + u.x * u.y * xy + u.y * u.z * yz + u.z * u.x * zx + k * u.x * u.y * u.z;
    float3 g = ga + u.x * (gb - ga) + u.y * (gc - ga) + u.z * (ge - ga) + u.x * u.y * (ga - gb - gc + gd) +
               u.y * u.z * (ga - gc - ge + gg) + u.z * u.x * (ga - gb - ge + gf) +
               (-ga + gb + gc - gd + ge - gf - gg + gh) * u.x * u.y * u.z +
               du * (float3(vb, vc, ve) - va + u.yzx * float3(xy, yz, zx) + u.zxy * float3(zx, xy, yz) + u.yzx * u.zxy * k);
    return float4(v, g);
}
inline float ns(float3 x) {
    float3 i = floor(x), f = x - i;
    int3 I = int3(i);
    float3 u = f * f * f * (f * (f * 6.f - 15.f) + 10.f);
    float a = dot(gv(I), f), b = dot(gv(I + int3(1, 0, 0)), f - float3(1, 0, 0)), c = dot(gv(I + int3(0, 1, 0)), f - float3(0, 1, 0)),
          d = dot(gv(I + int3(1, 1, 0)), f - float3(1, 1, 0));
    float e = dot(gv(I + int3(0, 0, 1)), f - float3(0, 0, 1)), g = dot(gv(I + int3(1, 0, 1)), f - float3(1, 0, 1)),
          h = dot(gv(I + int3(0, 1, 1)), f - float3(0, 1, 1)), j = dot(gv(I + 1), f - 1.f);
    return mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), mix(mix(e, g, u.x), mix(h, j, u.x), u.y), u.z);
}

// The same noise, asked in advance: one repeating block of it in a volume texture. A material that would hash eight
// corners for every wave reads one filtered texel instead. Baking uses the exact version.
constant bool EXACT [[function_constant(0)]];
#ifdef PLAIN  // everything this engine does to save time, switched off: the other side of `bench --as plain`
constant bool SLOW = true;
#else
constant bool SLOW = false;
#endif
constant int BLOCK = 16;  // cells before it repeats
typedef texture3d<float> Noise;
constexpr sampler around(coord::normalized, filter::linear, address::repeat);
inline float4 nd(Noise N, float3 x) { return EXACT || SLOW ? nd(x) : N.sample(around, fract(x * (1.f / float(BLOCK))), level(0)); }
inline float ns(Noise N, float3 x) { return EXACT || SLOW ? ns(x) : N.sample(around, fract(x * (1.f / float(BLOCK))), level(0)).x; }
kernel void block(uint3 t [[thread_position_in_grid]], texture3d<float, access::write> o [[texture(0)]]) {
    float3 x = (float3(t) + .5f) * float(BLOCK) / float(o.get_width()), i = floor(x), f = x - i;
    int3 I = int3(i);
    float3 u = f * f * f * (f * (f * 6.f - 15.f) + 10.f), du = 30.f * f * f * (f * (f - 2.f) + 1.f);
    float4 r = 0;
    for (int k = 0; k < 8; k++) {  // corner by corner, with the lattice closed on itself
        int3 c = int3(k & 1, k >> 1 & 1, k >> 2);
        float3 g = gv((I + c) & (BLOCK - 1)), d = f - float3(c), w = mix(1.f - u, u, float3(c)), s = mix(-du, du, float3(c));
        float v = dot(g, d), W = w.x * w.y * w.z;
        r += float4(v * W, g * W + v * float3(s.x * w.y * w.z, w.x * s.y * w.z, w.x * w.y * s.z));
    }
    o.write(r, t);
}
inline float fb(Noise N, float3 p, int o) {
    float s = 0, a = .5f;
    for (int i = 0; i < o; i++) {
        s += a * ns(N, p);
        p = p * 2.03f + float3(17.1f, 3.7f, 9.2f);
        a *= .5f;
    }
    return s;
}
inline float mirrored(float c, float eta) {  // Fresnel, exact. eta: index on this side over index on the other
    const float s2 = eta * eta * (1.f - c * c);
    if (s2 >= 1.f) return 1.f;
    const float t = sqrt(1.f - s2), a = (eta * c - t) / (eta * c + t), b = (c - eta * t) / (c + eta * t);
    return .5f * (a * a + b * b);
}
