// GABRIEL · procedural materials. Each one is a function of object-space position in millimetres.
// `g` collects the slope of a height field in object space; the tracer turns it into a shading normal.
// `ft` is the width in millimetres that the ray covers here: detail finer than that is not worth computing.
struct Surf {
    float3 base;
    float rough, metal, ior, coat, coatRough, sss;
    float3 sssR, emit;
    float aniso;
    float3 T;
    float3 g;
};

// Short dashes lying along the grain: pores, flecks, fibres. c.x in dash lengths, c.y in row widths.
inline float dashes(float2 c, uint sd, float dens) {
    float best = 0;
    int r0 = int(floor(c.y - .5f));
    for (int r = r0; r <= r0 + 1; r++) {
        float cx = c.x + 7.3f * h1f(ih(int3(r, int(sd), 77)));
        int ix = int(floor(cx));
        float3 z = h3f(ih(int3(ix, r, int(sd))));
        if (z.x > dens) continue;
        float hl = .16f + .32f * z.y, mid = hl + (1.f - 2.f * hl) * fract(z.z * 7.13f);
        float dx = (cx - float(ix) - mid) / hl, dy = (c.y - float(r) - .5f - .3f * (z.z - .5f)) / (.2f + .24f * z.y);
        best = max(best, 1.f - smoothstep(.3f, 1.f, dx * dx + dy * dy));
    }
    return best;
}
struct Wood {
    float late, early, pore, ray, fib, h, tone;
};
// Growth rings around a heart below the board, cut by the surface: cathedrals and straight grain come for free.
inline float fbl(Noise N, float3 p, int o, float f) {  // fractal noise that stops when its waves get shorter than the footprint
    float s = 0, a = .5f;
    for (int i = 0; i < o && f < .8f; i++) {
        s += a * ns(N, p);
        p = p * 2.03f + float3(17.1f, 3.7f, 9.2f);
        a *= .5f;
        f *= 2.03f;
    }
    return s;
}
inline Wood woodAt(Noise N, float3 q, float ac, uint sd, float heart, float ringW, float knots, float ft) {
    float3 r = h3f(pcg(sd)), r2 = h3f(pcg(sd + 17u));
    Wood w;
    float tx = q.x + r.x * 4000.f;
    float2 d = float2(q.y + heart * (.35f + r.y), q.z - (r.z - .5f) * 90.f) + q.x * float2(r2.x - .5f, r2.y - .5f) * float2(.075f, .05f);
    d += 7.f * float2(ns(N, float3(tx * .0035f, d * .012f)), ns(N, float3(tx * .0035f + 9.f, d * .012f + 5.f)));
    d += 1.2f * float2(ns(N, float3(tx * .013f, d * .07f)), ns(N, float3(tx * .013f + 4.f, d * .07f + 8.f)));
    float rw = ringW * (.7f + .8f * r2.z), ph = length(d) / rw;
    if (knots > 0.f) {
        float2 k = float2(q.x - (r2.z - .5f) * 700.f, ac - (r.x - .5f) * 40.f);
        k.x *= .55f;
        float dk = length(k + 1.5f * float2(ns(N, float3(k * .15f, 3.f)), ns(N, float3(k * .15f, 8.f)))),
              b = exp(-sq(dk / 13.f)) * step(r.y, knots);
        ph = mix(ph, dk / 1.5f, smoothstep(.12f, .8f, b)) + b * 2.2f;
    }
    // no two years are alike: rings run wide and narrow, and each has its own tone
    ph += 1.1f * ns(N, float3(ph * .23f, tx * .0009f, 3.3f)) + .30f * ns(N, float3(ph * .81f, tx * .0021f, 7.7f));
    float f = fract(ph), yr = h1f(ih(int3(int(floor(ph)), int(sd), 5)));
    w.tone = yr;
    w.early = 1.f - smoothstep(.10f, .26f + .22f * yr, f);
    w.late = smoothstep(.30f, .92f, f) * (1.f - smoothstep(.965f, 1.f, f));
    if (ft > 1.4f) {  // too far away for single pores: their average darkens the springwood
        w.pore = .20f * (.10f + .80f * w.early);
        w.fib = 0;
        w.ray = .05f;
        w.h = 0;
        if (ft > 9.f) w.late = .4f;
        return w;
    }
    float wob = ac + .5f * ns(N, float3(tx * .012f, ac * .1f, 1.f)) + .10f * ns(N, float3(tx * .06f, ac * .5f, 6.f));
    w.pore = max(dashes(float2(q.x / 8.f, wob / .40f), sd, .05f + .80f * w.early),
        max(.8f * dashes(float2(q.x / 3.6f, wob / .22f), sd + 3u, .07f + .62f * w.early),
            .55f * dashes(float2(q.x / 1.9f, wob / .15f), sd + 5u, .16f + .30f * w.early)));
    w.fib = ns(N, float3(tx * .045f, q.y * 1.7f, wob * 4.3f)) + .6f * ns(N, float3(tx * .11f, q.y * 3.f, wob * 11.f));
    if (ft < .12f)
        w.fib += .55f * ns(N, float3(tx * .23f, q.y * 5.f, wob * 23.f + 3.f)) + .30f * ns(N, float3(tx * .9f, q.y * 9.f, wob * 31.f));
    w.ray = max(dashes(float2(q.x / 15.f, wob / .85f), sd + 9u, .17f), .7f * dashes(float2(q.x / 7.f, wob / .5f), sd + 13u, .13f));
    w.h = -.10f * w.pore + .012f * w.late + .016f * w.fib - .03f * w.ray;
    return w;
}
// Round spots scattered through space. Returns coverage and its slope.
inline float4 spots(float3 p, float cell, uint sd, float dens, float r0, float r1) {
    float3 c = p / cell;
    int3 b = int3(floor(c - .5f));
    float4 o = 0;
    for (int k = 0; k < 8; k++) {
        int3 I = b + int3(k & 1, (k >> 1) & 1, k >> 2);
        uint h = ih(I + int3(int(sd) * 7));
        if (h1f(h) > dens) continue;
        float3 z = h3f(pcg(h));
        float r = mix(r0, r1, z.x * z.x * z.x) / cell;
        float3 d = c - (float3(I) + .5f + (z.yzx - .5f) * .5f);
        float l = length(d);
        if (l < r) {
            float u = l / r, m = 1.f - u * u;
            m *= m;
            if (m > o.x) o = float4(m, -4.f * (1.f - u * u) * u * d / max(l, 1e-6f) / (r * cell));
        }
    }
    return o;
}
// Long hairline scratches in one direction of a plane.
inline float hair(Noise N, float2 p, float ang, float width, uint sd, float thr) {
    float c = cos(ang), s = sin(ang);
    float2 q = float2(c * p.x + s * p.y, -s * p.x + c * p.y);
    return smoothstep(thr, thr + .12f, ns(N, float3(q.x * .03f, q.y / width, float(sd))));
}

// Seven letters out of straight strokes, three millimetres tall. Returns the distance to the nearest stroke in millimetres
// and the direction away from it.
constant float4 STROKE[27] = {float4(1.7f, 2.6f, 1.2f, 3.f), float4(1.2f, 3.f, .5f, 3.f), float4(.5f, 3.f, 0, 2.4f),
    float4(0, 2.4f, 0, .6f), float4(0, .6f, .5f, 0), float4(.5f, 0, 1.3f, 0), float4(1.3f, 0, 1.75f, .5f), float4(1.75f, .5f, 1.75f, 1.35f),
    float4(1.75f, 1.35f, 1.0f, 1.35f),                                                       // G
    float4(2.6f, 0, 3.6f, 3.f), float4(3.6f, 3.f, 4.6f, 0), float4(2.95f, 1.f, 4.25f, 1.f),  // A
    float4(5.5f, 0, 5.5f, 3.f), float4(5.5f, 3.f, 6.9f, 2.3f), float4(6.9f, 2.3f, 5.5f, 1.6f), float4(5.5f, 1.6f, 7.1f, .8f),
    float4(7.1f, .8f, 5.5f, 0),                                                                                                // B
    float4(8.1f, 0, 8.1f, 3.f), float4(8.1f, 3.f, 9.6f, 2.25f), float4(9.6f, 2.25f, 8.1f, 1.5f), float4(8.7f, 1.5f, 9.7f, 0),  // R
    float4(10.6f, 0, 10.6f, 3.f),                                                                                              // I
    float4(11.6f, 0, 11.6f, 3.f), float4(11.6f, 3.f, 13.f, 3.f), float4(11.6f, 1.5f, 12.8f, 1.5f), float4(11.6f, 0, 13.f, 0),  // E
    float4(14.f, 3.f, 14.f, 0)};  // L, and its foot below
inline float stamp(float2 p, thread float2 &away) {
    p = p * (15.4f / 17.f) + float2(7.7f, 1.5f);  // seventeen millimetres wide
    away = 0;
    if (any(p < float2(-.6f)) || any(p > float2(16.f, 3.6f))) return 9.f;
    float d = 81.f;
    float2 v = 0;
    for (int i = 0; i < 28; i++) {
        float4 k = i < 27 ? STROKE[i] : float4(14.f, 0, 15.4f, 0);
        float2 e = k.zw - k.xy, a = p - k.xy, r = a - e * saturate(dot(a, e) / dot(e, e));
        float l = dot(r, r);
        if (l < d) {
            d = l;
            v = r;
        }
    }
    d = sqrt(d);
    away = v / max(d, 1e-4f);
    return d * (17.f / 15.4f);
}

// Short nicks at any angle: what a tool box does to a tool. Coverage in x, slope across the nick in yz.
inline float3 nicks(float2 p, float cell, uint sd, float dens) {
    float2 c = p / cell;
    int2 b = int2(floor(c - .5f));
    float3 o = 0;
    for (int k = 0; k < 4; k++) {
        int2 I = b + int2(k & 1, k >> 1);
        uint h = ih(int3(I, int(sd)));
        if (h1f(h) > dens) continue;
        float3 z = h3f(pcg(h)), y = h3f(pcg(h + 3u));
        float an = z.x * 2.f * PI, L = mix(.10f, .62f, y.x * y.x), w = mix(.012f, .034f, y.y);
        float2 t = float2(cos(an), sin(an)), d = c - (float2(I) + .5f + (z.yz - .5f) * .7f);
        float u = dot(d, t) / L, v = dot(d, float2(-t.y, t.x)) + .05f * u * u * (y.z - .5f);
        float r = abs(v) / (w * max(1.f - u * u, 0.f) + 1e-4f);
        if (r < 1.f && 1.f - r * r > o.x) o = float3(1.f - r * r, float2(-t.y, t.x) * -v / (w * w));
    }
    return o;
}

// Skin by how much pigment (across) and blood (down) it has, summed up from 31 wavelengths once and kept as a table.
constant float3 SKINS[256] = {{0.5100f,0.4410f,0.3564f},{0.5047f,0.4332f,0.3455f},{0.4982f,0.4237f,0.3324f},{0.4902f,0.4122f,0.3170f},{0.4803f,0.3983f,0.2989f},{0.4683f,0.3818f,0.2781f},{0.4537f,0.3624f,0.2546f},{0.4362f,0.3398f,0.2286f},{0.4154f,0.3141f,0.2007f},{0.3910f,0.2854f,0.1716f},{0.3629f,0.2541f,0.1423f},{0.3311f,0.2208f,0.1139f},{0.2960f,0.1865f,0.0877f},{0.2581f,0.1526f,0.0648f},{0.2187f,0.1202f,0.0461f},{0.1791f,0.0909f,0.0319f},{0.5065f,0.4334f,0.3477f},{0.5013f,0.4257f,0.3372f},{0.4949f,0.4164f,0.3246f},{0.4870f,0.4052f,0.3096f},{0.4772f,0.3916f,0.2921f},{0.4653f,0.3754f,0.2720f},{0.4509f,0.3564f,0.2492f},{0.4336f,0.3343f,0.2241f},{0.4130f,0.3091f,0.1970f},{0.3889f,0.2810f,0.1686f},{0.3610f,0.2502f,0.1400f},{0.3294f,0.2176f,0.1122f},{0.2946f,0.1839f,0.0866f},{0.2570f,0.1505f,0.0641f},{0.2178f,0.1187f,0.0457f},{0.1784f,0.0899f,0.0317f},{0.5021f,0.4234f,0.3371f},{0.4970f,0.4160f,0.3270f},{0.4907f,0.4069f,0.3150f},{0.4828f,0.3960f,0.3007f},{0.4733f,0.3828f,0.2839f},{0.4615f,0.3671f,0.2646f},{0.4473f,0.3486f,0.2427f},{0.4302f,0.3271f,0.2185f},{0.4099f,0.3026f,0.1923f},{0.3860f,0.2752f,0.1649f},{0.3585f,0.2452f,0.1372f},{0.3273f,0.2134f,0.1102f},{0.2927f,0.1805f,0.0852f},{0.2555f,0.1479f,0.0633f},{0.2166f,0.1167f,0.0453f},{0.1775f,0.0885f,0.0315f},{0.4966f,0.4106f,0.3245f},{0.4916f,0.4035f,0.3150f},{0.4854f,0.3948f,0.3036f},{0.4777f,0.3842f,0.2900f},{0.4683f,0.3716f,0.2741f},{0.4568f,0.3564f,0.2557f},{0.4428f,0.3386f,0.2349f},{0.4260f,0.3179f,0.2118f},{0.4060f,0.2943f,0.1867f},{0.3825f,0.2678f,0.1604f},{0.3553f,0.2388f,0.1337f},{0.3245f,0.2080f,0.1077f},{0.2903f,0.1761f,0.0836f},{0.2535f,0.1444f,0.0623f},{0.2151f,0.1142f,0.0447f},{0.1763f,0.0867f,0.0313f},{0.4900f,0.3947f,0.3100f},{0.4850f,0.3879f,0.3011f},{0.4790f,0.3796f,0.2904f},{0.4714f,0.3696f,0.2777f},{0.4622f,0.3575f,0.2627f},{0.4509f,0.3431f,0.2454f},{0.4372f,0.3262f,0.2258f},{0.4207f,0.3064f,0.2039f},{0.4011f,0.2838f,0.1802f},{0.3780f,0.2585f,0.1551f},{0.3513f,0.2308f,0.1297f},{0.3209f,0.2012f,0.1048f},{0.2873f,0.1707f,0.0816f},{0.2510f,0.1402f,0.0611f},{0.2131f,0.1110f,0.0441f},{0.1748f,0.0844f,0.0310f},{0.4820f,0.3754f,0.2937f},{0.4772f,0.3691f,0.2855f},{0.4712f,0.3613f,0.2755f},{0.4639f,0.3519f,0.2637f},{0.4549f,0.3406f,0.2498f},{0.4439f,0.3270f,0.2337f},{0.4305f,0.3111f,0.2154f},{0.4143f,0.2925f,0.1949f},{0.3951f,0.2712f,0.1726f},{0.3725f,0.2473f,0.1491f},{0.3463f,0.2210f,0.1250f},{0.3166f,0.1930f,0.1014f},{0.2836f,0.1640f,0.0793f},{0.2479f,0.1349f,0.0596f},{0.2106f,0.1071f,0.0433f},{0.1729f,0.0817f,0.0306f},{0.4725f,0.3528f,0.2757f},{0.4678f,0.3470f,0.2682f},{0.4621f,0.3398f,0.2591f},{0.4549f,0.3311f,0.2483f},{0.4461f,0.3206f,0.2355f},{0.4354f,0.3081f,0.2207f},{0.4224f,0.2933f,0.2038f},{0.4066f,0.2761f,0.1848f},{0.3879f,0.2563f,0.1642f},{0.3658f,0.2340f,0.1422f},{0.3403f,0.2095f,0.1197f},{0.3112f,0.1833f,0.0975f},{0.2790f,0.1560f,0.0766f},{0.2441f,0.1287f,0.0580f},{0.2075f,0.1024f,0.0424f},{0.1705f,0.0784f,0.0302f},{0.4615f,0.3273f,0.2564f},{0.4569f,0.3220f,0.2496f},{0.4513f,0.3155f,0.2414f},{0.4444f,0.3076f,0.2317f},{0.4359f,0.2980f,0.2201f},{0.4254f,0.2866f,0.2066f},{0.4128f,0.2731f,0.1912f},{0.3975f,0.2574f,0.1739f},{0.3793f,0.2392f,0.1549f},{0.3579f,0.2188f,0.1347f},{0.3331f,0.1963f,0.1139f},{0.3048f,0.1721f,0.0932f},{0.2734f,0.1469f,0.0737f},{0.2394f,0.1215f,0.0561f},{0.2037f,0.0971f,0.0413f},{0.1676f,0.0746f,0.0297f},{0.4486f,0.2993f,0.2363f},{0.4443f,0.2946f,0.2302f},{0.4388f,0.2888f,0.2229f},{0.4321f,0.2818f,0.2142f},{0.4239f,0.2732f,0.2038f},{0.4138f,0.2630f,0.1917f},{0.4016f,0.2509f,0.1779f},{0.3868f,0.2368f,0.1622f},{0.3692f,0.2205f,0.1450f},{0.3485f,0.2020f,0.1266f},{0.3245f,0.1816f,0.1076f},{0.2972f,0.1597f,0.0886f},{0.2668f,0.1367f,0.0705f},{0.2338f,0.1135f,0.0541f},{0.1991f,0.0910f,0.0402f},{0.1640f,0.0703f,0.0292f},{0.4338f,0.2699f,0.2157f},{0.4296f,0.2657f,0.2104f},{0.4244f,0.2607f,0.2040f},{0.4179f,0.2545f,0.1963f},{0.4100f,0.2470f,0.1871f},{0.4003f,0.2380f,0.1764f},{0.3886f,0.2274f,0.1641f},{0.3744f,0.2149f,0.1502f},{0.3575f,0.2005f,0.1347f},{0.3376f,0.1841f,0.1182f},{0.3145f,0.1660f,0.1009f},{0.2882f,0.1463f,0.0836f},{0.2589f,0.1257f,0.0670f},{0.2272f,0.1048f,0.0519f},{0.1937f,0.0845f,0.0390f},{0.1598f,0.0657f,0.0286f},{0.4168f,0.2399f,0.1953f},{0.4127f,0.2364f,0.1907f},{0.4078f,0.2320f,0.1851f},{0.4016f,0.2267f,0.1784f},{0.3940f,0.2202f,0.1704f},{0.3848f,0.2125f,0.1611f},{0.3736f,0.2033f,0.1503f},{0.3601f,0.1924f,0.1380f},{0.3439f,0.1799f,0.1243f},{0.3249f,0.1656f,0.1096f},{0.3029f,0.1498f,0.0941f},{0.2778f,0.1325f,0.0786f},{0.2498f,0.1143f,0.0635f},{0.2194f,0.0958f,0.0497f},{0.1874f,0.0777f,0.0377f},{0.1548f,0.0608f,0.0280f},{0.3973f,0.2105f,0.1756f},{0.3935f,0.2075f,0.1717f},{0.3888f,0.2038f,0.1669f},{0.3830f,0.1993f,0.1611f},{0.3758f,0.1938f,0.1542f},{0.3671f,0.1873f,0.1461f},{0.3565f,0.1794f,0.1367f},{0.3437f,0.1702f,0.1260f},{0.3284f,0.1595f,0.1141f},{0.3105f,0.1473f,0.1011f},{0.2896f,0.1336f,0.0874f},{0.2659f,0.1187f,0.0735f},{0.2394f,0.1029f,0.0599f},{0.2105f,0.0867f,0.0474f},{0.1801f,0.0708f,0.0364f},{0.1490f,0.0559f,0.0274f},{0.3753f,0.1826f,0.1572f},{0.3718f,0.1801f,0.1539f},{0.3674f,0.1771f,0.1498f},{0.3619f,0.1733f,0.1448f},{0.3553f,0.1688f,0.1390f},{0.3471f,0.1633f,0.1320f},{0.3372f,0.1567f,0.1239f},{0.3252f,0.1490f,0.1146f},{0.3110f,0.1400f,0.1043f},{0.2942f,0.1296f,0.0929f},{0.2747f,0.1180f,0.0809f},{0.2524f,0.1053f,0.0685f},{0.2275f,0.0918f,0.0564f},{0.2004f,0.0779f,0.0451f},{0.1718f,0.0641f,0.0351f},{0.1425f,0.0511f,0.0268f},{0.3509f,0.1572f,0.1404f},{0.3477f,0.1551f,0.1376f},{0.3436f,0.1526f,0.1341f},{0.3386f,0.1495f,0.1300f},{0.3324f,0.1458f,0.1249f},{0.3249f,0.1413f,0.1190f},{0.3158f,0.1358f,0.1121f},{0.3047f,0.1294f,0.1041f},{0.2916f,0.1219f,0.0951f},{0.2761f,0.1133f,0.0853f},{0.2581f,0.1036f,0.0747f},{0.2374f,0.0929f,0.0639f},{0.2144f,0.0815f,0.0531f},{0.1892f,0.0696f,0.0429f},{0.1625f,0.0578f,0.0338f},{0.1352f,0.0466f,0.0262f},{0.3244f,0.1347f,0.1256f},{0.3214f,0.1330f,0.1232f},{0.3177f,0.1310f,0.1203f},{0.3132f,0.1285f,0.1167f},{0.3076f,0.1254f,0.1125f},{0.3008f,0.1217f,0.1074f},{0.2925f,0.1173f,0.1015f},{0.2825f,0.1121f,0.0947f},{0.2705f,0.1059f,0.0869f},{0.2564f,0.0988f,0.0784f},{0.2399f,0.0907f,0.0692f},{0.2211f,0.0818f,0.0596f},{0.2000f,0.0722f,0.0500f},{0.1769f,0.0622f,0.0409f},{0.1523f,0.0522f,0.0327f},{0.1271f,0.0425f,0.0256f},{0.2962f,0.1155f,0.1129f},{0.2935f,0.1142f,0.1109f},{0.2903f,0.1126f,0.1084f},{0.2862f,0.1105f,0.1054f},{0.2812f,0.1081f,0.1017f},{0.2751f,0.1050f,0.0974f},{0.2677f,0.1014f,0.0923f},{0.2588f,0.0971f,0.0864f},{0.2481f,0.0921f,0.0797f},{0.2354f,0.0862f,0.0723f},{0.2206f,0.0796f,0.0642f},{0.2037f,0.0722f,0.0558f},{0.1847f,0.0641f,0.0473f},{0.1637f,0.0557f,0.0391f},{0.1414f,0.0472f,0.0316f},{0.1184f,0.0390f,0.0251f}};
inline float3 skinColour(float mel, float blood) {
    const float x = saturate(log(mel / .005f) / log(30.f)) * 14.999f, y = saturate(log(blood / .001f) / log(150.f)) * 14.999f;
    const uint i = uint(x), j = uint(y) * 16u;
    return mix(mix(SKINS[j + i], SKINS[j + i + 1u], fract(x)), mix(SKINS[j + i + 16u], SKINS[j + i + 17u], fract(x)), fract(y));
}
#ifdef OUTDOORS  // set when a material of the scene needs it. Whoever stays inside has none of this in the kernel
constant bool OUTSIDE = true;
#else
constant bool OUTSIDE = false;
#endif
// ---- outdoors: a stormy sky with a low sun behind it, and the colour that distance takes on ----------
inline float3 horizon(float3 d, float3 S) {
    const float2 a = normalize(d.xz + 1e-5f), b = normalize(S.xz + 1e-5f);
    const float g = saturate(dot(a, b) * .5f + .5f);
    return mix(float3(.046f, .076f, .112f), float3(.072f, .098f, .130f), g * g) + float3(.40f, .165f, .060f) * pow(g, 34.f) + float3(.75f, .36f, .13f) * pow(g, 240.f);
}
inline float clouds(Noise N, float2 p) {
    return 1.15f * fb(N, float3(p.x * .95f + .4f * ns(N, float3(p * .8f, 5.f)), p.y * 1.5f, 3.f), 6) + .50f * ns(N, float3(p * .31f, 9.f));
}
inline float3 skyAt(Noise N, float3 d, float3 S) {
    const float y = max(d.y, 0.f), c = saturate(dot(d, S));
    const float2 a = normalize(d.xz + 1e-5f), b = normalize(S.xz + 1e-5f);
    const float g = saturate(dot(a, b) * .5f + .5f);
    float3 o = mix(horizon(d, S), float3(.022f, .036f, .058f), 1.f - exp(-y * 4.6f));
    o += float3(1.f, .50f, .19f) * (.26f * pow(c, 40.f) + 3.4f * pow(c, 420.f));
    if (y <= .005f) return o;  // no clouds down there
    const float2 p = d.xz * 1.25f / (y + .10f), to = (b - a * .3f) * .22f;
    const float D = clouds(N, p), E = clouds(N, p + to), k = smoothstep(-.26f, .12f, D) * smoothstep(.005f, .10f, y);
    const float lit = saturate(.36f + 2.3f * (D - E));
    float3 cl = mix(float3(.010f, .015f, .023f), float3(.098f, .122f, .158f), lit * (.35f + .65f * saturate(1.f - y)));
    cl += float3(1.f, .40f, .125f) * lit * lit * (.55f * pow(g, 26.f) * exp(-y * 3.6f) + 1.5f * pow(c, 60.f));
    cl += float3(1.f, .58f, .26f) * pow(c, 70.f) * (1.f - smoothstep(-.10f, .20f, D)) * 1.6f;  // thin edges let the sun through
    return mix(o, cl, k * .95f);
}
// A grey morning. S is where the sun stands behind the clouds.
inline float3 daySky(Noise N, float3 d, float3 S) {
    const float y = max(d.y, 0.f), c = saturate(dot(d, S));
    const float2 a = normalize(d.xz + 1e-5f), b = normalize(S.xz + 1e-5f);
    const float g = saturate(dot(a, b) * .5f + .5f);
    const float3 low = mix(float3(.62f, .68f, .75f), float3(1.25f, 1.08f, .90f), pow(g, 6.f)), high = float3(.40f, .50f, .63f);
    float3 o = mix(low, high, 1.f - exp(-y * 4.2f));
    if (y <= 0.f) return o + float3(1.f, .80f, .55f) * (1.5f * pow(c, 22.f) + 26.f * pow(c, 190.f));  // no clouds below the horizon
    const float2 p = d.xz * .85f / (y + .10f), to = (b - a * .3f) * .22f;
    const float D = clouds(N, p), E = clouds(N, p + to), F = clouds(N, p * 2.9f + 7.f), G = clouds(N, p * 8.3f + 3.f);
    const float lit = saturate(.40f + 2.6f * (D - E) + .62f * F + .26f * G - .25f * D), k = smoothstep(-.30f, .26f, D + .26f * F + .10f * G) * smoothstep(.0f, .055f, y);
    float3 cl = mix(float3(.150f, .172f, .205f), float3(.84f, .84f, .85f), lit * lit * (3.f - 2.f * lit));
    cl += float3(.62f, .42f, .24f) * lit * pow(g, 7.f) * exp(-y * 2.6f);
    o = mix(o, cl, k * .94f);
    o += float3(1.f, .80f, .55f) * (1.5f * pow(c, 22.f) + 26.f * pow(c, 190.f)) * (1.f - .62f * k);
    return o;
}
inline void shade(Noise N, thread Surf &s, constant GMat &m, float3 qm, float3 n, float3 a, float4 ip, uint iseed, float ft) {
    const bool fine = ft < 1.f;
    s.base = m.base.rgb;
    s.rough = m.base.w;
    s.emit = m.emit.rgb;
    s.metal = m.emit.w;
    s.ior = m.spec.x;
    s.coat = m.spec.y;
    s.coatRough = m.spec.z;
    s.sss = m.spec.w;
    s.sssR = m.sss.rgb;
    s.aniso = m.sss.w;
    s.T = float3(1, 0, 0);
    s.g = 0;
    float3 q = qm * 1000.f;
    uint sd = m.tex.y + iseed;
#ifdef FLAT
    return;
#endif
    switch (m.tex.x) {
    case TEX_OAK:
    case TEX_BOARD: {  // planks along x, tp: board width mm, heart depth, ring width, knots
        float W = m.tp.x;
        float zz = q.z / W;
        int pl = int(floor(zz));
        float e = (fract(zz) - .5f) * W;
        float3 lq = float3(q.x, q.y, e);
        bool top = abs(n.y) > .55f;
        float ac = top ? e : q.y + 5.f;
        uint ps = pcg(sd + uint(pl + 100));
        Wood w = woodAt(N, lq, ac, ps, m.tp.y, m.tp.z, m.tp.w, ft);
        float3 r = h3f(pcg(ps + 5u));
        float3 late = s.base * float3(.54f, .47f, .40f), pore = s.base * float3(.15f, .115f, .09f);
        float3 c = mix(s.base * 1.18f, late, w.late * (.40f + .60f * w.tone));
        c *= mix(float3(1), float3(1.05f, 1.01f, .92f), w.early * .6f);
        c *= 1.f + .20f * w.fib;
        c = mix(c, c * float3(.60f, .55f, .50f), w.ray * .75f);
        c = mix(c, pore, w.pore * .84f);
        float big = fbl(N, float3(q.x * .004f, e * .011f, float(pl) * 3.1f), 3, ft * .011f),
              mid = fbl(N, float3(q.x * .02f, e * .05f, float(pl) + 40.f), 3, ft * .05f);
        c *= (.80f + .42f * r.x) * (1.f + .62f * big + .34f * mid);
        c = mix(c, lum(c) * float3(1.02f, 1.f, .97f), saturate(.12f + .28f * r.y + .35f * big));
        float edge = W * .5f - abs(e);
        if (m.tex.x == TEX_OAK) c *= mix(.32f, 1.f, smoothstep(.4f, 3.6f, edge + 1.1f * mid));
        s.base = max(c, .004f);
        s.rough = clamp(s.rough + .16f * w.pore - .05f * w.late + .10f * mid + .1f * big, .2f, .95f);
        if (fine) {
            float dl = .13f;
            float3 o = top ? float3(0, 0, dl) : float3(0, dl, 0);
            Wood v = woodAt(N, lq + o, ac + dl, ps, m.tp.y, m.tp.z, m.tp.w, ft);
            float sl = (v.h - w.h) / dl;
            s.g = top ? float3(0, 0, sl) : float3(0, sl, 0);
            float4 dent = nd(N, float3(q.x * .035f, e * .06f, float(pl) + 9.f));
            s.g += float3(dent.y * .035f, 0, dent.w * .06f) * .16f;
        }
        break;
    }
    case TEX_ASH: {  // a turned handle along x
        float rad = max(length(q.yz), 1.f), ac = atan2(q.z, q.y) * rad;
        Wood w = woodAt(N, q, ac, sd, m.tp.y, m.tp.z, 0.f, ft);
        float3 late = s.base * float3(.66f, .57f, .46f);
        float3 c = mix(s.base * 1.02f, late, w.late * (.10f + .60f * w.tone * w.tone));
        c *= 1.f + .13f * w.fib;
        if (ft < 1.4f) {  // long open pores, the drawing of the wood
            float wa = ac + .7f * ns(N, float3(q.x * .02f, ac * .2f, 3.f)),
                  st = max(
                      dashes(float2(q.x / 34.f, wa / .62f), sd + 21u, .26f), .7f * dashes(float2(q.x / 15.f, wa / .40f), sd + 25u, .30f));
            c *= 1.f - float3(.36f, .42f, .46f) * st;
        }
        c = mix(c, c * .72f, w.ray * .5f);
        c = mix(c, s.base * float3(.25f, .175f, .12f), w.pore * .66f);
        float big = fbl(N, float3(q.x * .011f, q.y * .03f, q.z * .03f), 3, ft * .03f);
        c *= 1.f + .3f * big;
        float grip = smoothstep(70.f, 230.f, q.x);
        c *= mix(1.f, .80f, grip * (.6f + .8f * big + .3f));
        float raw = 1.f - smoothstep(m.tp.x - 1.f, m.tp.x + 1.f, q.x + .6f * w.fib);  // the tenon inside the eye was never varnished
        c = mix(c, float3(lum(c)) * float3(1.10f, .98f, .80f) * 1.18f, raw * .6f);
        c *= 1.f - raw * .5f * smoothstep(.05f, .4f, fbl(N, q * float3(.06f, .12f, .12f) + 4.f, 3, ft * .12f));
        s.base = max(c, .004f);
        s.coat = mix(s.coat, 0.f, raw);
        s.rough = mix(s.rough + .1f * big + .1f * w.pore, .62f, raw);
        s.coatRough += .10f * big + .05f * w.pore;
        if (fine) {
            float dl = .12f;
            float3 t = normalize(float3(0, -q.z, q.y));
            Wood v = woodAt(N, q + t * dl, ac + dl, sd, m.tp.y, m.tp.z, 0.f, ft);
            s.g = t * (v.h - w.h) / dl * mix(.55f, 1.f, raw);
        }
        break;
    }
    case TEX_STEEL: {  // forged head: dark scale, bright wear, dents, scratches. a: wear, crack distance /4 mm, distance from the blow /160 mm
        float blot = fbl(N, q * .085f + 11.f, 4, ft * .085f), fineb = fbl(N, q * .55f + 5.f, 3, ft * .55f);
        float2 pl = abs(n.z) > .6f ? q.xy : abs(n.x) > .6f ? q.zy : q.xz;
        float scr =
            fine ? max(hair(N, pl, .35f, .07f, 3u, .43f), max(hair(N, pl + 9.f, -.7f, .06f, 5u, .47f), hair(N, pl, 1.35f, .09f, 8u, .48f)))
                 : .03f;
        float3 nk = 0;
        if (ft < .5f) {
            nk = nicks(pl, 4.6f, 1u, .62f);
            float3 n2 = nicks(pl + 31.f, 2.3f, 2u, .5f);
            if (n2.x > nk.x) nk = n2;
        }
        float wear = saturate(a.x * 1.30f - .20f + .55f * blot + .45f * fineb), scale = smoothstep(-.30f, .36f, blot + .38f * fineb);
        float3 dark = float3(.070f, .075f, .084f), mid = float3(.205f, .213f, .228f), bare = float3(.58f, .58f, .58f);
        float3 c = mix(mid, dark, scale * .92f);
        c = mix(c, bare, max(max(wear * .92f, scr * .38f), smoothstep(.0f, .5f, nk.x) * .85f));
        float4 pit = fine ? spots(q, 1.5f, 4u, .42f, .10f, .46f) : float4(0);
        c *= 1.f - .6f * pit.x * (1.f - wear);
        float rust = smoothstep(.22f, .5f, fbl(N, q * .11f + 40.f, 4, ft * .11f)) * (1.f - wear);
        c = mix(c, float3(.15f, .095f, .062f), rust * .40f);
        s.base = c;
        s.metal = 1.f - .35f * rust;
        s.rough = clamp(mix(.50f, .25f, wear) + .16f * fineb + .06f * scale - .10f * scr + .2f * rust, .16f, .8f);
        if (fine) {
            float4 d1 = nd(N, q * .19f), d2 = nd(N, q * .47f + 7.f), d3 = nd(N, q * 2.3f + 3.f);
            s.g = d1.yzw * .19f * .28f + d2.yzw * .47f * .085f + d3.yzw * 2.3f * .0070f + pit.yzw * -.05f * (1.f - .7f * wear);
            s.g += (abs(n.z) > .6f ? float3(nk.yz, 0) : abs(n.x) > .6f ? float3(0, nk.z, nk.y) : float3(nk.y, 0, nk.z)) * .0035f;
            float sa = hair(N, pl + .05f, .35f, .07f, 3u, .43f);
            s.g += (sa - hair(N, pl, .35f, .07f, 3u, .43f)) * float3(.3f, .3f, .1f);
        }
        // the maker's mark, struck into the cheek before the glaze: when the head breaks, so does the name
        if (n.z > .5f && ft < 1.6f) {
            float2 e;
            float k = stamp(q.xy - float2(-.7f, -4.2f), e), w = 1.f - smoothstep(.10f, .30f, k),
                  rim = smoothstep(.22f, .32f, k) * (1.f - smoothstep(.36f, .60f, k));
            s.base = mix(mix(s.base, float3(.50f), rim * .8f), float3(.016f, .017f, .019f), w * .88f);
            s.metal *= 1.f - .6f * w;
            s.rough = mix(s.rough, .6f, w);
            s.g += float3(e, 0) * (.55f * smoothstep(.05f, .22f, k) * (1.f - smoothstep(.26f, .50f, k)));
        }
        // porcelain truth: cracks run through the glaze, then the edges chip white
        float dc = a.y * 4.f, reach = ip.x - a.z * 160.f;
        if (reach > 0.f && a.y < .999f) {
            float jag = .5f + .5f * (fine ? ns(N, q * .9f + 2.f) : 0.f),
                  chip = ip.y * (.10f + .62f * jag * jag * jag) + .05f * saturate(reach / 12.f);
            float lip = 1.f - smoothstep(chip * .82f, chip * 1.05f + .01f, dc),
                  line = (1.f - ip.y) * (1.f - smoothstep(.03f, .085f, dc)) * saturate(reach / 3.f);
            s.base = mix(s.base, float3(.78f, .77f, .745f), lip);
            s.metal *= 1.f - lip;
            s.rough = mix(s.rough, .42f, lip);
            s.g *= 1.f - lip;
            s.base = mix(s.base, float3(.012f), line * .92f);
            s.metal *= 1.f - line;
            if (fine) s.g += lip * ip.y * nd(N, q * 3.1f).yzw * .22f;
        }
        break;
    }
    case TEX_SKIN: {  // attributes: blood, melanin (.25: as on a cheek), nail
        if (m.tp.w > 0.f) ft *= m.tp.w;  // how much larger it is than in the film
        const bool fine = ft < 1.f;
        const float cloud = fbl(N, q * .13f + 7.f, 3, ft * .13f), fleck = fbl(N, q * .55f + 31.f, 3, ft * .55f);
        const float4 pore = fine ? spots(q, .75f, 9u, .55f, .05f, .16f) : float4(0);
        s.base = skinColour(.02f * 4.f * a.y * exp(.30f * fleck + .25f * cloud), .023f * 4.f * a.x * exp(.75f * cloud + .35f * fleck));
        s.rough = mix(s.rough + .10f * fleck, .16f, a.z);
        s.coat *= saturate(.75f + 1.1f * ns(N, q * .8f + 3.f)) * (1.f - .4f * pore.x);
        s.base *= 1.f - .35f * pore.x;
        if (fine) s.g = (pore.yzw * -.020f + nd(N, q * 2.3f).yzw * 2.3f * .010f + nd(N, q * 5.1f).yzw * 5.1f * .0030f) * (1.f - a.z);
        break;
    }
    case TEX_HAIR: s.base = a * a; break;
    case TEX_EGG: {
        if (ft > 3.f) {  // from here an egg is one colour with a blush
            s.base *= float3(.93f, .915f, .905f) * (1.f + float3(.10f, .15f, .18f) * fbl(N, q * .055f + 3.f, 2, ft * .055f));
            break;
        }
        float3 w = q + .62f * float3(ns(N, q * .9f), ns(N, q * .9f + 5.f), ns(N, q * .9f + 9.f)) +
                   .15f * float3(ns(N, q * 4.1f), ns(N, q * 4.1f + 5.f), ns(N, q * 4.1f + 9.f));
        float big = fb(N, q * .055f + 3.f, 3), mid = fb(N, q * .35f, 3), end = smoothstep(-24.f, 24.f, q.x);
        float clus = saturate(.64f + 2.1f * ns(N, q * .075f + 21.f) + .48f * end), ink = .62f + .75f * ns(N, q * .31f + 50.f);
        float4 big1 = spots(w, 5.4f, 1u, .62f * clus, .40f, 2.1f), sm = spots(w, 1.7f, 2u, .95f * clus, .14f, .74f),
               dust = spots(q, .80f, 3u, .15f + .80f * clus, .07f, .24f), pale = spots(w, 3.1f, 6u, .25f, .12f, .5f);
        float3 c = s.base * (1.f + float3(.09f, .13f, .16f) * big + .05f * mid);
        c = mix(c, c * float3(1.04f, .93f, .88f), end * .55f);
        // pigment laid down in two layers: a faint one under the last of the shell, a dark one on top
        float deep = saturate(spots(w + 3.f, 3.4f, 8u, .55f * clus, .3f, 1.2f).x * 2.2f);
        c = mix(c, c * float3(.80f, .72f, .70f), deep * .55f);
        float sp = max(saturate(big1.x * 3.4f), max(saturate(sm.x * 3.f) * .92f, saturate(dust.x * 2.f) * .75f));
        sp *= saturate(ink);
        c = mix(c, float3(.112f, .054f, .034f) * (1.f + .5f * mid), sp * .92f);
        c = mix(c, c * 1.22f, pale.x * .5f * (1.f - sp));
        s.base = c;
        s.rough += .10f * mid + .10f * sp;
        s.sss *= 1.f - .6f * sp;
        if (fine) {
            float4 pore = spots(q, .62f, 9u, .70f, .08f, .19f), pr2 = spots(q, 1.35f, 12u, .55f, .16f, .42f);
            float4 o1 = nd(N, q * 1.15f), o2 = nd(N, q * .33f), o3 = nd(N, q * 3.4f);
            s.g = pore.yzw * -.015f + pr2.yzw * -.030f + o1.yzw * 1.15f * .0105f + o2.yzw * .33f * .022f + o3.yzw * 3.4f * .0014f +
                  sm.yzw * .004f;
            s.base *= 1.f - .28f * max(pore.x, pr2.x);
        }
        break;
    }
    case TEX_PORCELAIN: {  // tp.x 0: glazed inside of the shell, 1: raw break
        float raw = m.tp.x;
        if (!fine) {
            s.coat *= 1.f - raw;
            break;
        }
        float4 k = nd(N, q * .22f), f = nd(N, q * 1.9f), gr = nd(N, q * 7.f);
        s.base *= 1.f + .05f * k.x + .03f * f.x;
        s.rough = clamp(s.rough + .06f * f.x, .08f, .9f);
        s.coat *= 1.f - raw;
        if (fine) s.g = k.yzw * .22f * .10f + f.yzw * 1.9f * mix(.004f, .035f, raw) + gr.yzw * 7.f * mix(0.f, .006f, raw);
        break;
    }
    case TEX_GLAZE: {  // matte stoneware glaze over dark clay. a: how thin it lies (above .5 the clay is bare), distance to the nearest
                       // crack /4 mm, when that crack opened. ip.x: the time that has passed since the load arrived
        const float big = fbl(N, q * .045f, 3, ft * .045f), mid = fbl(N, q * .23f + 7.f, 3, ft * .23f);
        const float bare = smoothstep(.52f, .70f, a.x + .10f * mid), thin = saturate(a.x * 2.f + .30f * mid + .22f * big);
        float3 c = mix(float3(.0105f, .0255f, .0440f), float3(.0330f, .0660f, .0900f), saturate(.45f + .9f * big + .55f * mid));
        c = mix(c, float3(.105f, .052f, .026f), smoothstep(.34f, .98f, thin) * .85f);
        float g = 0;
        if (ft < 2.5f) {  // iron in the clay comes through the glaze as speckles
            const float fade = 1.f - smoothstep(1.f, 2.5f, ft);
            const float4 a1 = spots(q, 2.9f, sd + 1u, .50f, .13f, .62f), a2 = spots(q, 1.1f, sd + 2u, .42f, .05f, .22f),
                         a3 = spots(q, 6.7f, sd + 3u, .30f, .10f, .34f);
            c = mix(c, float3(.020f, .011f, .008f), saturate(a1.x * 2.2f) * .80f * fade);
            c = mix(c, float3(.055f, .036f, .024f), saturate(a2.x * 1.8f) * .55f * fade);
            c = mix(c, float3(.17f, .165f, .15f), saturate(a3.x * 2.f) * .50f * fade);
            g = a1.x * fade;
        }
        const float3 clay = float3(.250f, .137f, .080f) * (1.f + .55f * mid + .25f * big);
        s.base = max(mix(c, clay, bare), .003f);
        s.rough = clamp(mix(.43f + .12f * mid + .08f * g, .84f, bare), .2f, .95f);
        s.coat *= (1.f - bare) * (1.f - .5f * thin);
        if (fine) {
            const float4 o1 = nd(N, q * .30f), o2 = nd(N, q * 1.25f), o3 = nd(N, q * 5.1f);
            s.g = o1.yzw * .30f * .055f + o2.yzw * 1.25f * mix(.0085f, .030f, bare) + o3.yzw * 5.1f * mix(.0006f, .0100f, bare);
            const float4 pin = spots(q, 3.7f, sd + 6u, .22f, .06f, .17f);  // pinholes left by gas in the kiln
            s.g += pin.yzw * -.05f;
            s.base *= 1.f - .7f * pin.x;
        }
        if (abs(n.y) > .45f && ft < 3.f) {  // the rings that a potter's finger leaves while the wheel turns: one long spiral
            const float r = length(q.xz) + 1e-3f, w = r / 3.4f + .40f * ns(N, float3(r * .11f, 1.f, 5.f)) - atan2(q.z, q.x) / (2.f * PI);
            const float k = smoothstep(4.f, 14.f, r) * (1.f - smoothstep(1.f, 3.f, ft)) * (1.f - bare) * (.7f + .8f * mid);
            s.g += float3(q.x, 0, q.z) / r * (.034f * k * sin(2.f * PI * w));
            s.base *= 1.f + .16f * k * cos(2.f * PI * w);  // the glaze lies thicker in the grooves
        }
        if (ip.x > a.z && a.z < .995f) {  // a crack that has run but not yet opened
            const float d = a.y * 4.f, w = .055f + .10f * saturate((ip.x - a.z) * 9.f);
            const float line = 1.f - smoothstep(w * .5f, w + .5f * ft, d);
            s.base *= 1.f - .93f * line;
            s.coat *= 1.f - line;
            const float pale = (1.f - smoothstep(0.f, .55f, d)) * (1.f - line);
            s.base = mix(s.base, float3(.30f, .26f, .22f), pale * .10f);
        }
        break;
    }
    case TEX_CLAY: {  // a fresh break: glaze seen from the side, then sintered clay with grog and pores. a.x: depth below the glaze /2.5 mm
        const float dep = a.x * 2.5f, mid = fbl(N, q * .35f + 3.f, 3, ft * .35f);
        float3 c =
            mix(float3(.330f, .176f, .100f), float3(.215f, .150f, .110f), smoothstep(.7f, 2.0f, dep + .5f * mid)) * (1.f + .45f * mid);
        if (ft < 1.6f) {
            const float4 g1 = spots(q, 1.05f, sd + 1u, .62f, .12f, .42f), g2 = spots(q, .52f, sd + 2u, .60f, .05f, .20f),
                         po = spots(q, .85f, sd + 3u, .48f, .06f, .24f);
            c = mix(c, float3(.52f, .37f, .25f), saturate(g1.x * 1.6f) * .62f);
            c = mix(c, float3(.075f, .045f, .032f), saturate(g2.x * 1.6f) * .60f);
            c *= 1.f - .72f * saturate(po.x * 1.5f);
            if (fine) {
                const float4 o0 = nd(N, q * .75f), o1 = nd(N, q * 2.2f), o2 = nd(N, q * 6.5f);
                s.g = o0.yzw * .75f * .10f + o1.yzw * 2.2f * .050f + o2.yzw * 6.5f * .011f + g1.yzw * .060f - po.yzw * .10f;
            }
        }
        const float skin = 1.f - smoothstep(.20f, .30f + .3f * ft, dep + .07f * mid);  // a quarter of a millimetre of glass
        s.base = max(mix(c, float3(.014f, .024f, .034f), skin), .003f);
        const float near =
            1.f -
            smoothstep(.05f, .22f,
                ft);  // glass breaks in shells. From close by each little hollow catches the sun, farther away they blur into one sheen
        s.rough = mix(.86f, .62f - .32f * near, skin);
        s.coat = 0;
        if (near * skin > .01f) s.g = mix(s.g, (nd(N, q * .55f + 11.f).yzw * .34f + nd(N, q * 1.7f + 5.f).yzw * .30f) * near, skin);
        break;
    }
    case TEX_VANE: {  // keratin: white because it is full of air. a.x: along the barb
        s.base *= 1.f - .05f * a.y;
        break;
    }
    case TEX_SPLIT: {  // oak torn open: pale, and combed along the grain
        const float f1 = ns(N, float3(q.x * .030f, q.y * 2.6f, q.z * 2.6f)),
                    f2 = ft < .5f ? ns(N, float3(q.x * .09f, q.y * 7.5f, q.z * 7.5f)) : 0.f,
                    big = fbl(N, float3(q.x * .008f, q.y * .09f, q.z * .09f), 3, ft * .09f);
        float3 c = mix(float3(.46f, .305f, .170f), float3(.66f, .480f, .290f), saturate(.5f + .75f * f1 + .5f * big));
        c = mix(c, float3(.27f, .160f, .085f), saturate(-.25f - f1 - .55f * f2) * .9f);
        c *= mix(1.f, .60f, (1.f - smoothstep(.15f, .75f, a.x)));  // near the old surface the oil has soaked in
        s.base = c;
        s.rough = .82f;
        if (fine) {
            const float e = .11f;
            const float fy = ns(N, float3(q.x * .030f, (q.y + e) * 2.6f, q.z * 2.6f)),
                        fz = ns(N, float3(q.x * .030f, q.y * 2.6f, (q.z + e) * 2.6f));
            s.g = float3(0, fy - f1, fz - f1) / e * .055f;
        }
        break;
    }
    case TEX_PAINT: {  // brushed satin paint, tp.x 0: strokes along x, 1: along y
        float2 p = m.tp.x > .5f ? q.yx : q.xy;
        float st = ft < 2.5f ? ns(N, float3(p.x * .009f, p.y * .35f, q.z * .1f)) + .5f * ns(N, float3(p.x * .02f, p.y * .9f, q.z * .2f))
                             : 0.f,
              big = fbl(N, q * .006f + 2.f, 4, ft * .006f);
        s.base *= 1.f + .20f * big + .055f * st;
        s.rough = clamp(s.rough + .08f * big + .05f * st, .15f, .9f);
        if (fine) {
            float v =
                ns(N, float3(p.x * .009f, (p.y + .3f) * .35f, q.z * .1f)) + .5f * ns(N, float3(p.x * .02f, (p.y + .3f) * .9f, q.z * .2f));
            float sl = (v - st) / .3f * .05f;
            s.g = m.tp.x > .5f ? float3(sl, 0, 0) : float3(0, sl, 0);
        }
        break;
    }
    case TEX_TILE: {  // hand-made glazed tiles on a wall facing z, tp: width, height, joint, running bond
        float2 c = q.xy / m.tp.xy;
        int row = int(floor(c.y));
        if (m.tp.w > .5f) c.x += .5f * float(row & 1);
        int2 I = int2(floor(c));
        float2 f = (fract(c) - .5f) * m.tp.xy;
        float3 r = h3f(ih(int3(I, 5))), r2 = h3f(ih(int3(I, 9)));
        float2 e = m.tp.xy * .5f - abs(f);
        float wob = ft < 6.f ? .8f * ns(N, float3(q.xy * .11f, 2.f)) : 0.f, d = min(e.x, e.y) - m.tp.z * .5f + wob;
        float joint = 1.f - smoothstep(0.f, .9f, d);
        float4 wv = nd(N, float3(q.xy * .022f, float(I.x + I.y * 7))),
               w2 = ft < 9.f ? nd(N, float3(q.xy * .07f, float(I.x * 3 + I.y))) : float4(0);
        float3 c0 = s.base * (.80f + .36f * r.x) * mix(float3(1), float3(.93f, .99f, 1.04f), r2.x);
        c0 *= 1.f + .22f * wv.x + .08f * w2.x;
        c0 *= mix(.72f, 1.f, smoothstep(0.f, 4.f, d));
        s.base = mix(c0, float3(.27f, .26f, .245f), joint);
        s.coat *= 1.f - joint;
        s.rough = mix(s.rough, .9f, joint);
        s.g = float3((r.yz - .5f) * .05f, 0) + float3(wv.yz * .022f * 1.0f + w2.yz * .07f * .14f, 0);
        float rim = exp(-max(d, 0.f) / 1.7f);
        s.g.xy += (e.x < e.y ? float2(sign(f.x), 0) : float2(0, sign(f.y))) * -.55f * rim * (1.f - joint);
        break;
    }
    case TEX_METAL: {  // tp.x: tarnish, tp.y: brushing around y
        float4 b1 = ft < 14.f ? nd(N, q * .05f) : float4(0), b2 = ft < 3.5f ? nd(N, q * .21f + 4.f) : float4(0);
        float sm = fbl(N, q * .035f + 6.f, 4, ft * .035f), f = fbl(N, q * .4f, 3, ft * .4f);
        s.base *= 1.f - m.tp.x * saturate(.4f + 1.4f * sm);
        s.rough = clamp(s.rough + .22f * m.tp.x * sm + .06f * f, .05f, .9f);
        float3 t = cross(float3(0, 1, 0), n);
        s.T = dot(t, t) > .01f ? normalize(t) : float3(1, 0, 0);
        s.g = b1.yzw * .05f * .25f + b2.yzw * .21f * .03f * m.tp.z;
        break;
    }
    case TEX_STRIPES: {  // banded kitchen pottery, tp: period, share of blue, first band, last band
        float y = q.y + .5f * ns(N, q * .06f), f = fract(y / m.tp.x);
        float b = smoothstep(0.f, .03f, f) * (1.f - smoothstep(m.tp.y, m.tp.y + .03f, f)) * step(m.tp.z, y) * step(y, m.tp.w);
        s.base = mix(s.base, m.sss.rgb * (1.f + .3f * ns(N, q * .15f)), b);
        s.sss = 0;
        s.g = nd(N, q * .05f).yzw * .05f * .3f;
        break;
    }
    case TEX_PLASTER: {
        float b = fbl(N, q * .01f, 4, ft * .01f);
        s.base *= 1.f + .25f * b;
        if (ft < 9.f) s.g = nd(N, q * .06f).yzw * .06f * .5f;
        break;
    }
    case TEX_LEAF: {
        float v = fbl(N, q * .12f, 3, ft * .12f);
        s.base *= 1.f + .7f * v;
        s.rough += .1f * v;
        break;
    }
    case TEX_ENAMEL: {
        float v = fbl(N, q * .03f, 3, ft * .03f);
        s.base *= 1.f + .16f * v;
        if (ft < 16.f) s.g = nd(N, q * .035f).yzw * .035f * .5f;
        break;
    }
    case TEX_FLOOR: {
        float2 c = q.xz / 300.f;
        int2 I = int2(floor(c));
        float3 r = h3f(ih(int3(I, 3)));
        s.base *= .7f + .5f * r.x;
        s.base *= 1.f + .3f * fbl(N, q * .02f, 3, ft * .02f);
        break;
    }
#ifdef OUTDOORS
    case TEX_SKY: s.emit = m.tex.y == 2u ? daySky(N, normalize(qm), m.tp.xyz) : skyAt(N, normalize(qm), m.tp.xyz); break;
    case TEX_SEA: {  // a.x: foam, a.y: how thin the water is, so that light comes through. tp.w: how much larger the thing is than its picture
        const float f = ft * m.tp.w * .001f;
        const float wl[6] = {3.1f, 1.25f, .52f, .21f, .085f, .034f}, up = m.tp.x > 0.f ? m.tp.x : 1.f,
                    sl[6] = {.05f * up, .075f * up, .085f * up, .085f * up, .075f * up, .06f * up},  // tp.x: how rough the wind makes it, 0: as at sea
                    T = ip.x;  // seconds: small waves run and change
        float3 g = 0;
        float lost = 0;
        for (int i = 0; i < 6; i++) {
            const float k = 1.f / wl[i], w = 1.f - smoothstep(.10f, .45f, f * k * 2.f);
            lost += sl[i] * sl[i] * (1.f - w * w) * .16f;
            if (w <= 0.f) continue;
            const float c = cos(.5f + 1.3f * float(i)), t = sin(.5f + 1.3f * float(i));
            const float2 p = float2(c * qm.x + t * qm.z - T * .75f * sqrt(wl[i]), (-t * qm.x + c * qm.z) * .72f) * k;
            const float4 z = nd(N, float3(p, float(i) * 3.7f + T * .42f / sqrt(sqrt(wl[i]))));
            const float2 h = z.yz * float2(1.f, .72f) * sl[i] * w;
            g += float3(c * h.x - t * h.y, 0, t * h.x + c * h.y);
        }
        const float2 u = qm.xz + .5f * float2(ns(N, qm * .9f), ns(N, qm * .9f + 5.f));
        const float web = 1.f - min(1.f, 2.6f * abs(ns(N, float3(u * 1.7f, 1.f + T * .30f)))), web2 = 1.f - min(1.f, 2.8f * abs(ns(N, float3(u * 5.1f, 4.f + T * .55f)))),
                    big = ns(N, float3(u * .42f, 7.f + T * .15f)), tiny = ns(N, float3(u * 17.f, 2.f + T * .9f));
        const float v = .46f * web + .30f * web2 + .22f * big + .10f * tiny, lim = 1.10f - 1.05f * a.x;
        const float foam = a.x < .004f ? 0.f : smoothstep(lim, lim + .22f + min(f * 1.5f, .3f), v);
        s.base = mix(max(float3(.0016f, .0075f, .0100f), m.base.rgb * (m.tp.x > 0.f ? 1.f : 0.f)) + float3(.006f, .070f, .068f) * a.y, float3(.66f, .73f, .76f), foam * (.70f + .30f * saturate(.5f + 1.6f * tiny + web2 * .6f)));
        if (a.z > .002f) s.emit += a.z * a.z * float3(1.f, .62f, .22f) * (3.2f * a.z * a.z + .55f) * (.55f + .9f * web * web) * (1.f - foam);  // a.z: something shines from below
        s.rough = mix(pow(.00002f + 2.f * lost, .25f), .75f, foam);
        s.g = g * (1.f - .4f * foam) + foam * float3(nd(N, float3(u * 9.f, 6.f)).y, 0, nd(N, float3(u * 9.f, 6.f)).z) * .35f;
        break;
    }
    case TEX_FACADE: {  // tp.w: how much larger the thing is than its picture
        s.base = pow(a, 2.2f);
        const float f = ft * m.tp.w * .001f, id = fract(sin(dot(a, float3(127.1f, 311.7f, 74.7f))) * 437.5f);
        const float stain = fbl(N, float3(qm.x, qm.y * .22f, qm.z) * .35f, 4, f * .35f), broad = ns(N, qm * .03f + 3.f);
        s.base *= 1.f + .35f * stain + .30f * broad;
        if (abs(n.y) < .5f) {
            const float2 cell = float2(2.5f + 1.4f * id, 3.2f + .5f * fract(id * 7.f));
            const float2 at = float2(abs(n.x) > abs(n.z) ? qm.z : qm.x, qm.y - 5.f) / cell, k = floor(at), r = abs(at - k - .5f);
            const float2 half_ = float2(.24f + .14f * fract(id * 13.f), .27f + .10f * fract(id * 29.f)), soft = max(f / cell, .012f);
            const float2 in = 1.f - smoothstep(half_ - soft * .5f, half_ + soft * .5f, r);
            const float w = in.x * in.y * step(0.f, k.y), h = fract(sin(dot(float3(k, floor(id * 97.f)), float3(12.99f, 78.23f, 37.7f))) * 4375.5f);
            const float sill = (1.f - smoothstep(.02f, .02f + soft.y, abs(at.y - k.y - .5f + half_.y + .04f))) * in.x * step(0.f, k.y);
            s.base = mix(s.base, mix(float3(.012f, .016f, .021f), float3(.10f, .095f, .085f), step(.72f, h) * .8f), w);
            s.base *= 1.f + .35f * sill;
            s.rough = mix(s.rough, .10f, w), s.coat = mix(s.coat, 1.f, w);
            s.emit += w * step(.95f, h) * float3(1.f, .62f, .30f) * (.2f + .7f * fract(h * 91.f));
        }
        break;
    }
    case TEX_TINT:
        s.base = pow(a, 2.2f);
        a = 0.f;  // no dirt in the corners, no colours of heat
        [[fallthrough]];
    case TEX_REEF:
    case TEX_HULL: {  // steel, stone or paint in bad weather. a.x: dirt in a corner, a.y: colours of heat beside a weld. tp: rust, streaks, dents, size
        const float f = ft * m.tp.w;
        const float big = fbl(N, q * .0013f + float(sd), 4, f * .0013f), mid = fbl(N, q * .0090f + 7.f, 4, f * .0090f), sm = fbl(N, q * .055f + 3.f, 3, f * .055f);
        const float run = fbl(N, float3(q.x * .016f, q.y * .0011f, q.z * .016f) + 11.f, 4, f * .016f);
        const float rust = m.tp.x <= 0.f ? 0.f : smoothstep(.02f, .34f, .55f * big + .45f * mid + .55f * run + .50f * a.x + m.tp.x - .55f);
        const float3 brown = mix(float3(.055f, .024f, .013f), float3(.210f, .082f, .030f), saturate(.5f + 1.3f * sm + mid));
        s.base *= (1.f + .30f * big + .22f * mid) * (1.f - m.tp.y * saturate(.25f + 1.4f * run + .6f * a.x)) * (1.f - .72f * a.x);
        if (a.y > .01f && m.tex.x != TEX_REEF) {  // straw, violet, blue
            const float h = saturate(a.y + .10f * mid);
            const float3 heat = h < .34f ? mix(float3(1), float3(1.f, .74f, .38f), h / .34f) : h < .67f ? mix(float3(1.f, .74f, .38f), float3(.62f, .32f, .56f), (h - .34f) / .33f)
                                                                                                       : mix(float3(.62f, .32f, .56f), float3(.22f, .38f, .74f), (h - .67f) / .33f);
            s.base *= heat;
        }
        s.base = mix(max(s.base, .002f), brown, rust);
        s.metal *= 1.f - rust;
        s.rough = clamp(s.rough + .13f * mid + .10f * sm + .40f * rust, .06f, .95f);
        s.coat *= saturate(.75f + 1.2f * run) * (1.f - .45f * rust);  // water runs down in stripes
        if (m.tex.x == TEX_TINT && m.sss.x > 0.f) {  // what the wheels throw up, dried on: thick at the bottom, in streaks further up
            const float h = 1.f - smoothstep(m.sss.x - 1.15f, m.sss.x, qm.y + .28f * mid + .20f * big), fleck = smoothstep(-.05f, .50f, .55f * sm + .7f * mid + .5f * run + .55f * h * h - .12f);
            const float mud = saturate(h * h * (.38f + .9f * fleck) + .30f * h * smoothstep(.05f, .4f, run));
            s.base = mix(s.base, float3(.085f, .068f, .050f) * (1.f + .5f * sm), mud * .80f);
            s.rough = mix(s.rough, .85f, mud), s.coat *= 1.f - mud;
        }
        float3 grit = 0;
        const float broken = m.tex.x == TEX_TINT ? m.sss.y : 0.f;
        if (broken > 1.5f) {  // asphalt: worn stones in black, fine cracks, old patches
            const float worn = fbl(N, q * .0021f + 31.f, 3, f * .0021f);
            s.base = mix(s.base, float3(dot(s.base, float3(.3f, .6f, .1f))), .55f) * (1.f + .30f * worn);
            const float w1 = abs(ns(N, float3(q.x, 0, q.z) * .00042f + 5.f) + .055f * ns(N, q * .0045f) + .012f * ns(N, q * .03f));
            const float line = (1.f - smoothstep(.0f, .0016f + f * .0005f, w1)) * saturate(1.f - f * .05f);
            s.base *= 1.f - .72f * line, s.coat *= 1.f - .8f * line, s.rough = mix(s.rough, .9f, line);
            if (f < 9.f) {
                const float show = saturate(1.3f - f * .15f);
                const float4 a1 = spots(q, 11.f, 3u, .85f, 3.0f, 6.0f), a2 = spots(q + 3.f, 6.f, 9u, .80f, 1.5f, 3.2f);
                const float hue = ns(N, q * .13f + 40.f);
                s.base = mix(s.base * (1.f - .22f * show), s.base * (2.2f + 2.2f * hue) + .012f, show * .75f * max(smoothstep(.1f, .5f, a1.x), .7f * smoothstep(.1f, .5f, a2.x)));
                s.rough = clamp(s.rough + show * .10f * (1.f - a1.x), .06f, .95f);
                grit = show * (a1.yzw * .9f + a2.yzw * .55f + nd(N, q * .45f).yzw * .10f);
            }
        } else if (broken > .5f) {  // broken through: sand and stones in cement, or in tar
            const float tar = 1.f - smoothstep(.06f, .16f, dot(s.base, float3(.3f, .6f, .1f)));
            const float show = saturate(1.4f - f * .06f);
            const float3 q0 = q;
            const float3 q = q0 + nd(N, q0 * .045f + 17.f).yzw * 3.2f;  // no stone is round
            const float4 b1 = spots(q, 30.f, 21u, .48f, 6.f, 15.f), b2 = spots(q + 11.f, 15.f, 22u, .55f, 3.0f, 7.5f), b3 = spots(q + 5.f, 6.5f, 23u, .75f, 1.4f, 3.2f);
            const float c1 = smoothstep(.06f, .22f, b1.x), c2 = smoothstep(.06f, .25f, b2.x) * (1.f - c1), c3 = smoothstep(.08f, .3f, b3.x) * (1.f - c1) * (1.f - c2);
            const float hue = ns(N, q * .028f + 60.f), hue2 = ns(N, q * .06f + 90.f);
            const float3 s1 = mix(float3(.17f, .165f, .165f), float3(.46f, .41f, .34f), saturate(.5f + 1.6f * hue)), s2 = mix(float3(.12f, .12f, .13f), float3(.52f, .47f, .40f), saturate(.5f + 1.8f * hue2));
            const float dim = mix(1.f, .42f, tar);
            s.base *= 1.f + .22f * ns(N, q * .11f) + .30f * mid;
            s.base = mix(s.base, s1 * dim, c1 * show * .85f), s.base = mix(s.base, s2 * dim, c2 * show * .8f), s.base = mix(s.base, s2 * dim * 1.1f, c3 * show * .6f);
            s.rough = mix(.93f, .62f, max(c1, c2) * show);
            grit = show * (b1.yzw * 4.2f + b2.yzw * 2.4f * (1.f - c1) + b3.yzw * 1.1f * (1.f - c1)) + nd(N, q * .035f + 8.f).yzw * .30f;
            if (f < 3.f) grit += nd(N, q * .38f + 2.f).yzw * .20f * saturate(1.f - f * .3f);
        }
        if (f < 60.f) {
            const float4 d1 = nd(N, q * .0045f), d2 = nd(N, q * .021f + 9.f);
            s.g = d1.yzw * m.tp.z * .5f + d2.yzw * m.tp.z * .35f;
            if (f < 14.f) s.g += nd(N, q * .085f + 5.f).yzw * (m.tp.z * .25f + .10f * rust);
        }
        s.g += grit;
        if (m.tex.x == TEX_REEF) {
            // the sea eats small pits; lime stays where barnacles have sat; a green slime lies on all of it, thickest out of the current
            const float pit = f > 6.f ? 0.f : smoothstep(.16f, .34f, ns(N, q * .16f + 21.f) + .5f * mid) * saturate(1.f - f * .16f);
            s.base *= 1.f - .55f * pit, s.rough = mix(s.rough, .62f, pit);
            if (f < 6.f) s.g += nd(N, q * .16f + 21.f).yzw * .22f * pit + nd(N, q * .42f + 2.f).yzw * .045f * saturate(1.f - f * .3f);
            const float lime = .55f * smoothstep(.20f, .36f, sm + .55f * mid + .25f * a.y - .06f);
            s.base = mix(s.base, float3(.36f, .35f, .31f) * (1.f + .5f * sm), lime), s.metal *= 1.f - lime, s.rough = mix(s.rough, .75f, lime);
            const float g = smoothstep(.12f, .62f, a.y * 1.05f + .85f * mid + .45f * big + .45f * run + .35f * sm - .07f);
            const float3 weed = mix(float3(.010f, .017f, .005f), float3(.060f, .082f, .018f), saturate(.42f + 1.5f * sm + .8f * mid));
            s.base = mix(s.base, weed, g * .93f), s.metal *= 1.f - g, s.rough = mix(s.rough, .40f, g), s.coat = mix(s.coat, .85f, g);
            if (f < 10.f) s.g = mix(s.g, nd(N, q * .055f + 13.f).yzw * .30f + nd(N, q * float3(.30f, .06f, .30f) + 4.f).yzw * .22f, g * .8f);
        }
        break;
    }
#endif
    default: break;
    }
}

// ---- the sky, painted once for all light that comes from dull things --------------------------------
kernel void dome(uint2 p [[thread_position_in_grid]], constant GMat &m [[buffer(0)]], texture2d<float, access::write> out [[texture(0)]],
    Noise N [[texture(2)]]) {
    const float2 g = (float2(p) + .5f) / float2(out.get_width(), out.get_height()) * float2(2.f * PI, .5f * PI);
    const float3 d = float3(cos(g.x) * cos(g.y), sin(g.y), sin(g.x) * cos(g.y));
    out.write(float4(m.tex.y == 2u ? daySky(N, d, m.tp.xyz) : skyAt(N, d, m.tp.xyz), 1.f), p);
}
// ---- baking: every texel asks the procedural material once -------------------------------------
// Map A: colour, and a multiplier for the coat (turned wood) or the light under the surface (egg). Map B: slope, and
// roughness as squared GGX width, the quantity that may be averaged.
inline float auxOf(thread const Surf &s, constant GMat &m) {
    return m.tex.x == TEX_EGG ? s.sss / max(m.spec.w, 1e-3f) : m.tex.x == TEX_ASH ? s.coat / max(m.spec.y, 1e-3f) : 1.f;
}
kernel void bake(uint2 p [[thread_position_in_grid]], constant GPatch &P [[buffer(0)]], constant GMat *mats [[buffer(1)]],
    const device float3 *gp [[buffer(2)]], const device float3 *gn [[buffer(3)]], texture2d<float, access::write> A [[texture(0)]],
    texture2d<float, access::write> B [[texture(1)]], Noise N [[texture(2)]]) {
    float2 g = (float2(p) + .5f) / float2(P.size.xy) * float2(P.size.zw - 1u);
    uint2 i = min(uint2(g), P.size.zw - 2u);
    float2 f = g - float2(i);
    uint a = i.y * P.size.z + i.x, b = a + P.size.z;
    float3 q = mix(mix(gp[a], gp[a + 1], f.x), mix(gp[b], gp[b + 1], f.x), f.y),
           n = normalize(mix(mix(gn[a], gn[a + 1], f.x), mix(gn[b], gn[b + 1], f.x), f.y));
    Surf s;
    shade(N, s, mats[P.what.x], q, n, float3(0), float4(0), 0, .02f);
    float3 c = saturate(s.base);
    A.write(float4(select(1.055f * pow(c, 1.f / 2.4f) - .055f, c * 12.92f, c < .0031308f), saturate(auxOf(s, mats[P.what.x]))), p);
    B.write(float4(s.g, sq(sq(s.rough))), p);
}
inline float3 linear3(float3 c) { return select(pow((c + .055f) / 1.055f, 2.4f), c / 12.92f, c < .04045f); }
// Half the size. Slopes that cancel out are not lost: they come back as roughness, so a pitted board looks dull from
// afar instead of glittering.
kernel void shrink(uint2 p [[thread_position_in_grid]], texture2d<float, access::read> A [[texture(0)]],
    texture2d<float, access::read> B [[texture(1)]], texture2d<float, access::write> C [[texture(2)]],
    texture2d<float, access::write> D [[texture(3)]]) {
    uint2 S = uint2(A.get_width(), A.get_height()) - 1u;
    float4 c = 0, d = 0;
    float v = 0;
    for (uint k = 0; k < 4u; k++) {
        uint2 q = min(p * 2u + uint2(k & 1u, k >> 1), S);
        float4 a = A.read(q), b = B.read(q);
        c += float4(linear3(a.rgb), a.a) * .25f;
        d += b * .25f;
        v += dot(b.xyz, b.xyz) * .25f;
    }
    d.w = min(d.w + max(v - dot(d.xyz, d.xyz), 0.f), 1.f);
    c = saturate(c);
    C.write(float4(select(1.055f * pow(c.rgb, 1.f / 2.4f) - .055f, c.rgb * 12.92f, c.rgb < .0031308f), c.a), p);
    D.write(d, p);
}
typedef array<texture2d<float>, 8> Maps;
// Returns false when a point has no baked map.
inline bool baked(thread Surf &s, constant GMat &m, constant GFrame &F, Maps A, Maps B, float3 q, float3 n, float ft) {
    uint kind = m.tex.w & 15u, slot = m.tex.w >> 4;
    float2 uv;
    if (kind == BAKE_PLANE) {
        if (n.y < .55f) return false;
        for (uint k = 0; k < 3u; k++) {
            uint i = slot + k;
            uv = (q.xz - F.bake[i].xy) * F.bake[i].zw;
            if (k == 2u || (all(uv > .002f) && all(uv < .998f) && ft * F.bakeT[i / 4u][i % 4u] < 5.f)) {
                slot = i;
                break;
            }
        }
    } else uv = float2((q.x - F.bake[slot].x) * F.bake[slot].z, atan2(q.z, q.y) * (.5f / PI) + .5f);
    constexpr sampler tri(coord::normalized, filter::linear, mip_filter::linear, address::repeat);
    float lod = max(0.f, log2(max(ft * F.bakeT[slot / 4u][slot % 4u], 1e-3f)));
    float4 a = A[slot].sample(tri, uv, level(lod)), b = B[slot].sample(tri, uv, level(lod));
    s.base = a.rgb;
    s.rough = sqrt(sqrt(b.w));
    s.g = b.xyz;
    s.emit = 0;
    s.metal = 0;
    s.ior = m.spec.x;
    s.coat = m.spec.y;
    s.coatRough = m.spec.z;
    s.sss = m.spec.w;
    s.sssR = m.sss.rgb;
    s.aniso = 0;
    s.T = float3(1, 0, 0);
    if (m.tex.x == TEX_EGG) s.sss *= a.a;
    else if (m.tex.x == TEX_ASH) s.coat *= a.a;
    if (s.coat > 0.f) s.coatRough = sqrt(sqrt(sq(sq(s.coatRough)) + max(0.f, b.w - 1.6f * sq(sq(m.base.w)))));
    return true;
}
