// GABRIEL · the room remembers its light.
// Light that has bounced once off something rough is soft, and most of what it meets next stands still for the whole film.
// So before the first frame a few million paths walk through the still part of the set and write down, for every few
// centimetres of surface, how much light leaves it towards the paths that arrive there. From then on such a path looks the
// answer up instead of tracing on. Near the things that move, and wherever a ray is still narrow enough to show a shape,
// nothing is looked up.
constant bool LEARN [[function_constant(1)]];
constant bool DUSTY [[function_constant(2)]];  // is there powder in the air of this frame?
#ifdef BENDS  // is anything in this film made of solid glass? Known before the shaders are compiled, so that films without any carry
constant bool GLASSY = true;  // no trace of it. As a function constant it left the kernel for dust 0.8 % longer
#else
constant bool GLASSY = false;
#endif
#ifdef FURRY  // the same for hair
constant bool HAIRY = true;
#else
constant bool HAIRY = false;
#endif
constant uint NOWHERE = 0xffffffffu, PROBES = 12;
constant float NEAR = 4.f;  // a path must have flown this many patches, or it would notice how coarse they are

// A patch of surface: where it is, which way it faces, what it is made of. Returns its place in the table and its name.
inline uint2 patchAt(float3 p, float3 n, uint mat, float size) {
    const uint3 c = uint3(int3(floor(p / size)));
    const float3 a = abs(n);
    const uint k = a.x > a.y && a.x > a.z ? 0u : a.y > a.z ? 1u : 2u, tag = mat * 8u + k * 2u + uint(n[k] < 0.f);
    return uint2(mixh(c.x * 0x8da6b343u + c.y * 0xd8163841u + c.z * 0xcb1ab31fu + tag * 0x165667b1u),
        mixh(c.x * 0x9e3779b1u + c.y * 0x85ebca77u + c.z * 0xc2b2ae3du + tag * 0x27d4eb2fu) | 1u);
}
// While learning, a patch is eight numbers: its name, how many paths told about it, and three 64-bit sums. Whole numbers,
// because their sum does not depend on the order in which the paths arrive.
inline uint claim(device atomic_uint *m, uint2 at, uint slots) {
    for (uint i = 0; i < PROBES; i++) {
        const uint s = (at.x + i) & (slots - 1u);
        uint name = atomic_load_explicit(&m[s * 8u], memory_order_relaxed);
        while (name == 0u && !atomic_compare_exchange_weak_explicit(&m[s * 8u], &name, at.y, memory_order_relaxed, memory_order_relaxed)) {}
        if (name == 0u || name == at.y) return s;
    }
    return NOWHERE;
}
inline void tell(device atomic_uint *m, uint s, float3 l) {
    atomic_fetch_add_explicit(&m[s * 8u + 1u], 1u, memory_order_relaxed);
    const int3 v = int3(clamp(l, -1e3f, 1e3f) * 65536.f);  // a path that takes back what a pane keeps may end below zero
    for (uint c = 0; c < 3u; c++) {
        const uint o = atomic_fetch_add_explicit(&m[s * 8u + 2u + c * 2u], uint(v[c]), memory_order_relaxed);
        const uint up = uint(o + uint(v[c]) < o) - uint(v[c] < 0);
        if (up) atomic_fetch_add_explicit(&m[s * 8u + 3u + c * 2u], up, memory_order_relaxed);
    }
}
// Afterwards it is two: its name, and its light with nine bits per colour and a common exponent.
inline bool recall(const device uint2 *m, uint2 at, uint slots, thread float3 &l) {
    for (uint i = 0; i < PROBES; i++) {
        const uint2 e = m[(at.x + i) & (slots - 1u)];
        if (e.x == 0u) return false;
        if (e.x != at.y) continue;
        if (e.y == NOWHERE) return false;  // too few paths came by to be sure
        l = float3(e.y & 511u, e.y >> 9 & 511u, e.y >> 18 & 511u) * exp2(float(e.y >> 27) - 24.f);
        return true;
    }
    return false;
}
