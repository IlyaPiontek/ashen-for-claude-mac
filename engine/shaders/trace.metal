// GABRIEL · the path tracer. One kernel, hardware ray tracing, no rasterised shortcuts:
// every highlight, shadow and colour bleed in the picture is a light path that was actually traced.
typedef intersector<triangle_data, instancing> Tracer;
typedef intersection_result<triangle_data, instancing> Isect;
enum { M_SOLID = 1, M_GLASS = 2, M_SKIN = 4, M_DUST = 8, M_ALL = 0xff, M_SHADOW = M_SOLID | M_SKIN | M_DUST };

// ---- microfacets ------------------------------------------------------------------------------
inline float ggxD(float nh, float a2) {
    float d = nh * nh * (a2 - 1.f) + 1.f;
    return a2 / (PI * d * d);
}
inline float smithV(float nl, float nv, float a2) {
    return .5f / max(nl * sqrt(nv * nv * (1.f - a2) + a2) + nv * sqrt(nl * nl * (1.f - a2) + a2), 1e-7f);
}
inline float smithG1(float nv, float a2) { return 2.f * nv / (nv + sqrt(a2 + (1.f - a2) * nv * nv)); }
inline float ggxE(float nv, float r) {  // share of light a rough mirror returns after one bounce
    float4 q = r * float4(-1.f, -.0275f, -.572f, .022f) + float4(1.f, .0425f, 1.04f, -.04f);
    float a = min(q.x * q.x, exp2(-9.28f * nv)) * q.x + q.y;
    float2 ab = float2(-1.04f, 1.04f) * a + q.zw;
    return clamp(ab.x + ab.y, .08f, 1.f);
}
inline float3 vndf(float2 u, float3 v, float a) {  // visible normals, spherical-cap form
    float3 s = normalize(float3(v.xy * a, v.z));
    float ph = 2.f * PI * u.x, z = (1.f - u.y) * (1.f + s.z) - s.z, r = sqrt(saturate(1.f - z * z));
    float3 h = float3(r * cos(ph), r * sin(ph), z) + s;
    return normalize(float3(h.xy * a, max(h.z, 1e-6f)));
}
struct Bsdf {
    float3 f0, dif, ms;
    float a, a2, ac, ac2, coat, sig, pc, ps, pd;
};
inline Bsdf makeBsdf(thread const Surf &s, float nv) {
    Bsdf b;
    b.a = max(s.rough * s.rough, .0016f);
    b.a2 = b.a * b.a;
    b.ac = max(s.coatRough * s.coatRough, .0012f);
    b.ac2 = b.ac * b.ac;
    b.f0 = mix(float3(sq((s.ior - 1.f) / (s.ior + 1.f))), s.base, s.metal);
    b.dif = s.base * (1.f - s.metal);
    b.coat = s.coat;
    b.sig = s.rough * .8f;
    float E = ggxE(nv, s.rough), g = p5(1.f - nv);
    b.ms = 1.f + b.f0 * (1.f / E - 1.f);
    float fc = s.coat * (.04f + .96f * g), ws = lum(b.f0 + (max(float3(1.f - s.rough), b.f0) - b.f0) * g) * (1.f - fc),
          wd = lum(b.dif) * (1.f - fc) * (1.f - ws * (1.f - s.metal)), sum = fc + ws + wd + 1e-6f;
    b.pc = fc / sum;
    b.ps = ws / sum;
    b.pd = wd / sum;
    return b;
}
// Returns f·cos in rgb and the sampling density of all lobes together in w.
inline float4 evalBsdf(thread const Bsdf &b, float3 v, float3 l) {
    if (l.z <= 1e-5f || v.z <= 1e-5f) return 0;
    float3 h = normalize(v + l);
    float vh = saturate(dot(v, h)), k = p5(1.f - vh);
    float3 F = b.f0 + (1.f - b.f0) * k;
    float3 f = 0;
    float pdf = 0;
    if (b.ps > 0.f) {
        float D = ggxD(h.z, b.a2);
        f = F * b.ms * D * smithV(l.z, v.z, b.a2);
        pdf = b.ps * D * smithG1(v.z, b.a2) / (4.f * v.z);
    }
    if (b.pd > 0.f) {
        float s = dot(l, v) - l.z * v.z, t = s > 0.f ? max(l.z, v.z) : 1.f, A = 1.f / (PI + (PI * .5f - .6667f) * b.sig);
        f += b.dif * (1.f - F) * (A + b.sig * A * s / t);
        pdf += b.pd * l.z / PI;
    }
    if (b.coat > 0.f) {
        float Dc = ggxD(h.z, b.ac2), cv = b.coat * (.04f + .96f * p5(1.f - v.z)), cl = b.coat * (.04f + .96f * p5(1.f - l.z));
        f = f * (1.f - cv) * (1.f - cl) + b.coat * (.04f + .96f * k) * Dc * smithV(l.z, v.z, b.ac2);
        pdf += b.pc * Dc * smithG1(v.z, b.ac2) / (4.f * v.z);
    }
    return float4(f * l.z, pdf);
}
inline float3 cosDir(float2 u) {
    float r = sqrt(u.x), p = 2.f * PI * u.y;
    return float3(r * cos(p), r * sin(p), sqrt(max(0.f, 1.f - u.x)));
}
inline float3 sampleBsdf(thread const Bsdf &b, float3 v, float3 u) {
    if (u.z < b.pc) return reflect(-v, vndf(u.xy, v, b.ac));
    if (u.z < b.pc + b.ps) return reflect(-v, vndf(u.xy, v, b.a));
    return cosDir(u.xy);
}

// ---- lights -----------------------------------------------------------------------------------
inline bool pane(float2 uv, float4 p) {
    float2 f = fract((uv * .5f + .5f) * p.xy), d = min(f, 1.f - f);
    return all(abs(uv) <= 1.f) && d.x > p.z * p.x && d.y > p.z * p.y;
}
inline float3 rectRad(constant GLight &l, float2 uv) {
    float3 e = l.e.rgb;
    if (l.u.w < .5f) return e * (1.f - l.p.w * smoothstep(.55f, 1.f, max(abs(uv.x), abs(uv.y))));
    if (!pane(uv, l.p)) return e * .015f;
    return e * (1.f + l.p.w * uv.y) * (1.f + .10f * sin(uv.x * 5.3f + uv.y * 3.1f));  // brighter sky above, darker garden below
}
// Where a ray towards the sun crosses the window it has to come through.
inline float2 sunGate(constant GLight &l, float3 p, float3 d, thread float &t) {
    float3 c = l.n.yzw, wn = normalize(cross(l.u.xyz, l.v.xyz));
    t = dot(c - p, wn) / dot(d, wn);
    float3 q = p + d * t - c;
    return float2(dot(q, l.u.xyz) / dot(l.u.xyz, l.u.xyz), dot(q, l.v.xyz) / dot(l.v.xyz, l.v.xyz));
}
// Rough guess of what a light brings to a point, used to decide which one to ask.
inline float guess(constant GLight &l, float3 p, float3 n) {
    int type = int(l.o.w + .5f);
    bool any = dot(n, n) < .5f;
    if (type == LIGHT_SUN) {
        float c = any ? .5f : dot(n, l.o.xyz);
        if (c <= 0.f) return 0;
        float t;
        float2 g = sunGate(l, p, l.o.xyz, t);
        float m = 1.f + t * l.n.x / min(length(l.u.xyz), length(l.v.xyz));
        return t > 0.f && all(abs(g) < m) ? lum(l.e.rgb) * PI * l.n.x * l.n.x * c : 0.f;
    }
    float3 d = l.o.xyz - p;
    float d2 = dot(d, d), i = rsqrt(d2), c = any ? .5f : max(dot(d, n) * i + .25f, 0.f) * .8f + .02f;
    if (type == LIGHT_SPHERE) return lum(l.e.rgb) * PI * l.n.x * l.n.x * c / d2;
    float cl = -dot(d, l.n.xyz) * i;
    return cl <= 0.f ? 0.f : lum(l.e.rgb) * l.n.w * (cl + .05f) * c / max(d2, .3f * l.n.w);
}
// The same question for a surface whose reflection is known: diffuse light by the guess above, gloss by looking at the
// point of the light that lies closest to the mirror direction. Small bright lamps in a varnished table are found this way.
inline float weigh(constant GLight &l, float3 p, float3 n, thread const Bsdf &B, float3 v, float3 t1, float3 b1) {
    float g = guess(l, p, n);
    if (g <= 0.f) return 0;
    float w = g * (lum(B.dif) * .318f + .01f);
    if (B.ps + B.pc <= 0.f) return w;
    int type = int(l.o.w + .5f);
    float3 d;
    float om, rad;
    if (type == LIGHT_SUN) {
        d = l.o.xyz;
        rad = l.n.x;
        om = PI * rad * rad;
    } else {
        d = l.o.xyz - p;
        if (type == LIGHT_RECT) {
            float3 r = -t1 * v.x - b1 * v.y + n * v.z;
            float dn = dot(r, l.n.xyz), t = dot(d, l.n.xyz) / (abs(dn) > 1e-4f ? dn : 1e-4f);
            if (t > 0.f) {
                float3 q = r * t - d;
                d += l.u.xyz * clamp(dot(q, l.u.xyz) / dot(l.u.xyz, l.u.xyz), -1.f, 1.f) +
                     l.v.xyz * clamp(dot(q, l.v.xyz) / dot(l.v.xyz, l.v.xyz), -1.f, 1.f);
            }
        }
        float d2 = dot(d, d);
        d *= rsqrt(d2);
        if (type == LIGHT_RECT) {
            om = min(l.n.w * abs(dot(d, l.n.xyz)) / d2, 4.f);
            rad = .5f * sqrt(om * .318f);
        } else {
            om = PI * l.n.x * l.n.x / d2;
            rad = sqrt(om * .318f);
        }
    }
    float3 o = float3(dot(d, t1), dot(d, b1), dot(d, n));
    if (o.z <= 0.f) return w;
    float3 h = normalize(v + o);
    float k = p5(1.f - saturate(dot(v, h))), f0 = lum(B.f0), s = 0;
    if (B.ps > 0.f) {
        float a = sq(min(1.f, B.a + rad));
        s = (f0 + (1.f - f0) * k) * ggxD(h.z, a) * smithV(o.z, v.z, a);
    }
    if (B.coat > 0.f) {
        float a = sq(min(1.f, B.ac + rad));
        s += B.coat * (.04f + .96f * k) * ggxD(h.z, a) * smithV(o.z, v.z, a);
    }
    return w + lum(l.e.rgb) * om * o.z * s;
}
struct LS {
    float3 w, L;
    float t, pdf;
    bool mis;
};
inline LS sampleLight(constant GLight &l, float3 p, float2 u) {
    LS s;
    int type = int(l.o.w + .5f);
    s.pdf = 0;
    s.L = 0;
    s.mis = type == LIGHT_RECT && l.e.w > .5f;
    if (type == LIGHT_RECT) {
        float2 uv = u * 2.f - 1.f;
        float3 d = l.o.xyz + l.u.xyz * uv.x + l.v.xyz * uv.y - p;
        float d2 = dot(d, d);
        s.t = sqrt(d2);
        s.w = d / s.t;
        float c = -dot(s.w, l.n.xyz);
        if (c <= 1e-4f) return s;
        s.pdf = d2 / (c * l.n.w);
        s.L = rectRad(l, uv);
    } else if (type == LIGHT_SUN) {
        float3 t, b;
        basis(l.o.xyz, t, b);
        float r = sqrt(u.x) * l.n.x, a = 2.f * PI * u.y;
        s.w = normalize(l.o.xyz + r * (cos(a) * t + sin(a) * b));
        float g;
        float2 uv = sunGate(l, p, s.w, g);
        s.t = 20.f;
        s.pdf = 1.f / (PI * l.n.x * l.n.x);
        s.L = g > 0.f && pane(uv, l.p) ? l.e.rgb : 0.f;
    } else {
        float3 d = l.o.xyz - p;
        float d2 = dot(d, d), r2 = l.n.x * l.n.x;
        if (d2 <= r2 * 1.02f) return s;
        float cm = sqrt(1.f - r2 / d2), c = 1.f - u.x * (1.f - cm), sn = sqrt(max(0.f, 1.f - c * c)), a = 2.f * PI * u.y;
        float3 z = d / sqrt(d2), t, b;
        basis(z, t, b);
        s.w = sn * cos(a) * t + sn * sin(a) * b + c * z;
        s.t = sqrt(d2) - l.n.x * 1.05f;
        s.pdf = 1.f / (2.f * PI * (1.f - cm));
        s.L = l.e.rgb;
    }
    return s;
}

// ---- hits -------------------------------------------------------------------------------------
inline float3 xfP(const device float4 *m, float3 p) {
    float4 q = float4(p, 1);
    return float3(dot(m[0], q), dot(m[1], q), dot(m[2], q));
}
inline float3 xfV(const device float4 *m, float3 v) { return float3(dot(m[0].xyz, v), dot(m[1].xyz, v), dot(m[2].xyz, v)); }
struct Pt {
    float3 p, ng, no, q, a;
    uint mat;
    const device GInst *I;
};
inline Pt pointAt(thread const Isect &h, float3 ro, float3 rd, const device GInst *insts, const device GPrim *prims) {
    Pt s;
    s.I = insts + h.instance_id;
    const device GPrim &g = prims[s.I->info.w + h.primitive_id];
    float2 b = h.triangle_barycentric_coord;
    float w = 1.f - b.x - b.y;
    s.p = ro + rd * h.distance;
    s.no = normalize(octDecode(g.n[0]) * w + octDecode(g.n[1]) * b.x + octDecode(g.n[2]) * b.y);
    s.ng = normalize(xfV(s.I->o2w, octDecode(g.ng)));
    s.a = unpack10(g.a[0]) * w + unpack10(g.a[1]) * b.x + unpack10(g.a[2]) * b.y;
    s.mat = g.mat;
    s.q = xfP(s.I->w2o, s.p);
    return s;
}
// Marks the physics left behind. Map 0 or 1: slope, height in mm, moment of contact · map 2 or 3: bare wood, porcelain powder.
typedef array<texture2d<float>, 4> Marks;
inline void wounds(Noise N, thread Surf &s, Marks M, constant GFrame &F, float3 q) {
    constexpr sampler sm(coord::normalized, filter::linear, address::clamp_to_edge);
    float2 uv = (q.xz - F.dmg[1].xy) * F.dmg[1].zw;
    uint k = 1;
    if (!(all(uv > .004f) && all(uv < .996f))) {
        k = 0;
        uv = (q.xz - F.dmg[0].xy) * F.dmg[0].zw;
        if (any(uv <= 0.f) || any(uv >= 1.f)) return;
    }
    float4 d = M[k].sample(sm, uv, level(0));
    if (d.w > F.time.y) return;
    float2 c = M[k + 2].sample(sm, uv, level(0)).rg;
    s.g += float3(d.x, 0, d.y);
    // varnish breaks white, bare oak is paler and dull, crushed fibre is darker the deeper it lies
    float3 fresh = float3(.68f, .50f, .315f) * (.88f + .5f * ns(N, q * float3(120.f, 900.f, 2600.f)));
    s.base = mix(s.base, fresh, c.x);
    s.base *= 1.f - .55f * saturate(-d.z * 1.6f) * (1.f - .6f * c.x);
    s.rough = mix(s.rough, .82f, c.x);
    s.coat *= 1.f - c.x;
    s.base = mix(s.base, float3(.76f, .75f, .73f), c.y * .8f);
}

constant uint ASK = 2, STOP = 2;  // lights asked at the first surface; bounces before a dim path may be given up
constant float GLINT = .24f;      // least share of rays that follow the faint mirror image in glass
kernel void trace(uint2 px [[thread_position_in_grid]], constant GFrame &F [[buffer(0)]],
    instance_acceleration_structure tlas [[buffer(1)]], const device GInst *insts [[buffer(2)]], constant GMat *mats [[buffer(3)]],
    constant GLight *lights [[buffer(4)]], device float4 *acc [[buffer(5)]], device float4 *sqr [[buffer(6)]],
    device float4 *alb [[buffer(7)]], device float4 *nrm [[buffer(8)]], const device float *plan [[buffer(9)]],
    device float *met [[buffer(10)]], device ushort *who [[buffer(11)]], device atomic_uint *learn [[buffer(12), function_constant(LEARN)]],
    const device uint2 *memory [[buffer(13)]], const device GPrim *prims [[buffer(14)]], Marks marks [[texture(0)]],
    Maps mapA [[texture(4)]], Maps mapB [[texture(12)]], Noise N [[texture(20)]]) {
    uint W = F.size.x, H = F.size.y, id = px.y * W + px.x, half_ = F.ctl.w & 1u, nl = F.ctl.y;
    Tracer it;
    it.assume_geometry_type(geometry_type::triangle);
    it.force_opacity(forced_opacity::opaque);
    Tracer sh = it;
    sh.accept_any_intersection(true);
    float3 sum = 0, sum2 = 0, aAlb = 0, aN = 0;
    float aZ = 0, rays = 0, seen = 0;
    uint ns = F.size.z, i0 = F.size.w, face = 0, votes = 0;
    if (F.plan.x) {  // after the pilot slices, every tile gets the number of samples its noise asks for
        float q = plan[px.y / TILE * F.plan.w + px.x / TILE];
        uint a = uint(float(F.plan.y) * q);
        ns = uint(float(F.plan.y + 1u) * q) - a;
        i0 = F.plan.z + a;
        if (ns == 0u) return;
    }
    for (uint k = 0; k < ns; k++) {
        Smp R;
        R.idx = i0 + k;
        R.seed = mixh(id * 2u + half_ + 1u) ^ mixh(F.ctl.z * 0x9e3779b9u + 77u);
        R.dim = 0;
        R.rnd = mixh(R.seed + R.idx * 0x85ebca6bu);
        // camera: gaussian pixel filter, rounded iris, mechanical vignetting that turns bokeh into cat's eyes at the edges
        float4 u = next4(R);
        float fr = sqrt(-2.f * log(max(1e-6f, 1.f - u.x * .9889f))) * .46f, fa = 2.f * PI * u.y;
        float2 s = ((float2(px) + .5f + fr * float2(cos(fa), sin(fa))) / float2(W, H) * 2.f - 1.f) * float2(1, -1);
        float2 ap = 0;
        float2 lu = u.zw;
        for (uint tr = 0; tr < 6u; tr++) {
            float la = 2.f * PI * lu.y, lr = sqrt(lu.x), sect = 2.f * PI / F.lens.x, ph = fmod(la + .35f, sect) - sect * .5f;
            lr *= mix(1.f, cos(sect * .5f) / cos(ph), F.lens.y);
            lr = mix(lr, pow(lr, .72f), F.lens.w);
            ap = lr * float2(cos(la), sin(la));
            if (length(ap + s * float2(1.f, float(H) / float(W)) * F.lens.z) < 1.f) break;
            lu = fract(lu + float2(.7548777f, .5698403f));
        }
        float3 rd = normalize(F.fwd.xyz + F.right.xyz * (s.x * F.right.w) + F.up.xyz * (s.y * F.up.w));
        float ft = F.sharp.w / dot(rd, F.sharp.xyz), sharp = ft;  // where this ray is in focus
        float3 lo = (F.right.xyz * ap.x + F.up.xyz * ap.y) * F.eye.w;
        float3 ro = F.eye.xyz + lo;
        rd = normalize(rd * ft - lo);
        float3 L = 0, T = 1;
        float w[8], tot = 0, asked = 1;  // what each light was expected to bring at the last surface, and how many were asked
        float pdf = -1.f, rmin = 0;
        float far = 0, axis = dot(rd, F.fwd.xyz);         // path length to the first thing that is not glass
        float wid = 0, spr = 2.f * F.right.w / float(W);  // how wide the ray has become, how fast it spreads
        bool first = true;
        uint patch = NOWHERE;  // while learning: the patch this path tells about, and what a unit of light is worth there
        float unit = 1;
        for (uint b = 0; b < F.ctl.x; b++) {
            Isect h = it.intersect(ray(ro, rd, 0.f, 50.f), tlas, M_ALL);
            rays += 1.f;
            float tm = h.type == intersection_type::none ? 1e6f : h.distance;
            const uint every = SLOW ? 1u : 4u;
            if (!LEARN && b == 0 && F.fog.x > 0.f) {  // haze: one scattering event on the way in, which is what makes a beam visible
                float hl = min(tm, F.fog.w);
                if ((R.idx & (every - 1u)) == 0u) {  // it is faint and smooth, so one sample in four is plenty
                    float4 v = next4(R);
                    float len = min(tm, F.fog.w), t = v.x * len;
                    float3 p = ro + rd * t;
                    float w[8], tot = 0;
                    for (uint i = 0; i < nl; i++) {
                        w[i] = guess(lights[i], p, float3(0));
                        tot += w[i];
                    }
                    if (tot > 0.f) {
                        float r = v.y * tot;
                        uint i = 0;
                        while (i + 1 < nl && r >= w[i]) {
                            r -= w[i];
                            i++;
                        }
                        LS l = sampleLight(lights[i], p, v.zw);
                        if (l.pdf > 0.f && any(l.L > 0.f)) {
                            rays += 1.f;
                            Isect o = sh.intersect(ray(p, l.w, 0.f, l.t * .9995f), tlas, M_SHADOW);
                            if (o.type == intersection_type::none) {
                                float g = F.fog.y, c = dot(rd, l.w), ph = (1.f - g * g) / (4.f * PI * pow(1.f + g * g - 2.f * g * c, 1.5f));
                                L += F.fogTint.rgb * l.L * (float(every) * F.fog.x * len * ph * exp(-F.fog.x * t) * tot / (w[i] * l.pdf));
                            }
                        }
                    }
                }
                T *= exp(-F.fog.x * hl);
            }
            // area lights live outside the geometry; a path that runs into one is weighed against having asked for it
            for (uint i = 0; i < nl; i++) {
                constant GLight &l = lights[i];
                if (int(l.o.w + .5f) != LIGHT_RECT || l.e.w < .5f) continue;
                float c = -dot(rd, l.n.xyz);
                if (c <= 1e-4f) continue;
                float t = -dot(l.o.xyz - ro, l.n.xyz) / c;
                if (t <= 1e-4f || t >= tm) continue;
                float3 q = ro + rd * t - l.o.xyz;
                float2 uv = float2(dot(q, l.u.xyz) / dot(l.u.xyz, l.u.xyz), dot(q, l.v.xyz) / dot(l.v.xyz, l.v.xyz));
                if (any(abs(uv) > 1.f)) continue;
                float mw = 1.f;
                if (pdf > 0.f) {
                    float pl = tot > 0.f ? asked * w[i] / tot * t * t / (c * l.n.w) : 0.f;
                    mw = pdf * pdf / (pdf * pdf + pl * pl);
                }
                float3 e = T * rectRad(l, uv) * mw;
                float m = max3(e.r, e.g, e.b);
                L += b > 1 && m > F.clampv.x ? e * F.clampv.x / m : e;
                tm = -1.f;
                break;
            }
            if (tm < 0.f) break;
            if (h.type == intersection_type::none) {
                float3 e = rd.y > 0.f ? mix(F.env[1].rgb, F.env[0].rgb, saturate(rd.y * 1.7f))
                                      : mix(F.env[1].rgb, F.env[2].rgb, saturate(-rd.y * 1.7f));
                L += T * e;
                break;
            }
            // Has this light been asked before?
            const float cell = F.live[0].w;
            if (!SLOW && !first && patch == NOWHERE && cell > 0.f && wid + h.distance * spr > cell && h.distance > NEAR * cell) {
                const device GInst &I = insts[h.instance_id];
                const device GPrim &g = prims[I.info.w + h.primitive_id];
                const float3 p = ro + rd * h.distance;
                if (I.info.z != 0u && (mats[g.mat].tex.z & 1u) == 0u && any(p < F.live[0].xyz || p > F.live[1].xyz)) {
                    float3 n = normalize(xfV(I.o2w, octDecode(g.ng))), t1, b1;
                    if (dot(n, rd) > 0.f) n = -n;
                    basis(n, t1, b1);
                    const float4 u = next4(R);  // a little beside the point, so that no edge between two patches can show
                    const uint2 at = patchAt(p + (t1 * (u.x - .5f) + b1 * (u.y - .5f)) * cell, n, g.mat, cell);
                    float3 l;
                    if (LEARN) {
                        patch = claim(learn, at, uint(F.live[1].w));
                        T = unit = max(max3(T.r, T.g, T.b), 1e-3f);
                        L = 0;
                    } else if (recall(memory, at, uint(F.live[1].w), l)) {
                        L += T * l;
                        break;
                    }
                }
            }
            Pt P = pointAt(h, ro, rd, insts, prims);
            constant GMat &m = mats[P.mat];
            Surf S;
            wid += h.distance * spr;
            far += h.distance;
            if (b == 0) wid = max(wid, .4f * F.eye.w * abs(h.distance / sharp - 1.f));  // blur hides detail too
            float ft = SLOW ? 0.f : wid * 1000.f;
            if (SLOW || m.tex.w == 0u || !baked(S, m, F, mapA, mapB, P.q, P.no, wid))
                shade(N, S, m, P.q * P.I->org.w + P.I->org.xyz, P.no, P.a, P.I->param, P.I->info.x, ft);
            if ((m.tex.z & 4u) && ft < 2.f) wounds(N, S, marks, F, P.q);
            float3 no = P.no;
            no = normalize(no - (S.g - no * dot(S.g, no)));
            float3 n = normalize(xfV(P.I->o2w, no)), ng = P.ng;
            if (dot(ng, rd) > 0.f) { ng = -ng; }
            if (dot(n, ng) < 0.f) n = -n;
            if (dot(n, rd) > -.02f) n = normalize(n - rd * (dot(n, rd) + .02f));
            S.rough = max(S.rough, rmin);
            S.coatRough = max(S.coatRough, rmin);
            if (any(S.emit > 0.f) && ((m.tex.z & 2u) == 0u || b == 0)) L += T * S.emit;
            if (first && !(m.tex.z & 1u)) {
                first = false;
                seen += 1.f;
                if (votes == 0u) face = P.I->info.y;  // whose pixel is this? The majority decides
                votes = face == P.I->info.y ? votes + 1u : votes - 1u;
                aAlb += mix(S.base, float3(.5f), .35f * S.metal);
                aN += n;
                aZ += far * axis;
            }
            if (m.tex.z & 1u) {  // thin glass: mirror or straight through
                float c = saturate(-dot(rd, n)), f = .04f + .96f * p5(1.f - c);
                f = 2.f * f / (1.f + f);
                float4 v = next4(R);
                float3 hh = n;
                float pr = b == 0 && !SLOW ? GLINT + (1.f - 1.6f * GLINT) * f
                                           : f;  // windows live in that faint mirror image: look there more often
                if (v.x < pr) {
                    T *= f / pr;
                    if (b == 0) first = false;  // what a pixel shows is what lies behind the glass, not the faint image on it
                    rd = reflect(rd, hh);
                    ro = P.p + ng * 2e-5f;
                } else {
                    T *= S.base * ((1.f - f) / (1.f - pr));
                    ro = P.p - ng * 2e-5f;
                }
                pdf = -1.f;
                continue;
            }
            float3 t1, b1;
            basis(n, t1, b1);
            float3 v = float3(-dot(rd, t1), -dot(rd, b1), max(-dot(rd, n), 1e-4f));
            Bsdf B = makeBsdf(S, v.z);
            float3 p = P.p + ng * 2e-5f;
            float4 ul = next4(R), ud = next4(R);
            if (S.sss > 0.f) {  // light that enters the shell leaves a little further on
                float pd = .82f;
                if (ud.w < pd * S.sss) {
                    float4 e = next4(R);
                    float3 D = S.sssR;
                    float d = e.x < .3333f ? D.x : e.x < .6667f ? D.y : D.z, x = fract(e.x * 3.f);
                    float r = (x < .25f ? -d : -3.f * d) * log(max(1e-6f, 1.f - (x < .25f ? x * 4.f : (x - .25f) / .75f) * .999f)),
                          a = 2.f * PI * e.y, hr = min(.008f, 6.f * max3(D.x, D.y, D.z));
                    float3 o = P.p + (t1 * cos(a) + b1 * sin(a)) * r + ng * hr;
                    Isect g = it.intersect(ray(o, -ng, 0.f, 2.2f * hr), tlas, M_SKIN);
                    rays += 1.f;
                    float3 wt = 1.f;
                    if (g.type != intersection_type::none) {
                        Pt Q = pointAt(g, o, -ng, insts, prims);
                        float3 qn = normalize(xfV(Q.I->o2w, Q.no));
                        float rt = max(length(Q.p - P.p), 1e-7f), rr = max(r, 1e-7f);
                        float3 pr = (exp(-rt / D) + exp(-rt / (3.f * D))) / (8.f * PI * D * rt),
                               pq = (exp(-rr / D) + exp(-rr / (3.f * D))) / (8.f * PI * D * rr);
                        wt = min(pr / max(dot(pq, float3(.3333f)) * abs(dot(qn, ng)), 1e-9f), 4.f);
                        p = Q.p + Q.ng * 2e-5f;
                        ng = Q.ng;
                        n = normalize(mix(qn, n, exp(-rt / D.y)));
                        basis(n, t1, b1);
                    }
                    B.pc = B.ps = 0;
                    B.pd = 1;
                    B.coat = 0;
                    B.sig = 0;
                    B.dif = wt * S.base * (1.f - .04f - .96f * p5(1.f - v.z)) / (pd * S.sss);
                    v = float3(0, 0, 1);
                    B.f0 = 0;
                } else {
                    float q = 1.f / (1.f - pd * S.sss);
                    B.f0 *= q;
                    B.ms = 1;
                    B.dif *= (1.f - S.sss) * q;
                    B.pd *= 1.f - S.sss;
                    float z = B.pc + B.ps + B.pd;
                    B.pc /= z;
                    B.ps /= z;
                    B.pd /= z;
                }
            }
            // ask one light, chosen by what it is likely to bring
            tot = 0;
            for (uint i = 0; i < nl; i++) {
                w[i] = SLOW ? guess(lights[i], p, n) : weigh(lights[i], p, n, B, v, t1, b1);
                tot += w[i];
            }
            // The first surface is what the eye sees, and its direct light makes most of the noise: ask several lights there,
            // evenly spread over the odds.
            const uint ask = LEARN && patch == NOWHERE ? 0u : b == 0 && !SLOW ? ASK : 1u;
            asked = float(ask);
            for (uint j = 0; j < ask && tot > 0.f; j++) {
                float r = fract(ul.x + float(j) / float(ask)) * tot;
                uint i = 0;
                while (i + 1 < nl && r >= w[i]) {
                    r -= w[i];
                    i++;
                }
                LS l = sampleLight(lights[i], p, fract(ul.yz + float(j) * float2(.7548777f, .5698403f)));
                if (l.pdf > 0.f && dot(l.w, ng) > 0.f && any(l.L > 0.f)) {
                    float4 f = evalBsdf(B, v, float3(dot(l.w, t1), dot(l.w, b1), dot(l.w, n)));
                    float pl = asked * l.pdf * w[i] / tot;
                    if (any(f.rgb > 0.f)) {
                        rays += 1.f;
                        Isect o = sh.intersect(ray(p, l.w, 0.f, l.t * .9995f), tlas, M_SHADOW);
                        if (o.type == intersection_type::none) {
                            float mw = l.mis ? pl * pl / (pl * pl + f.w * f.w) : 1.f;
                            float3 e = T * f.rgb * l.L * (mw / pl);
                            float mx = max3(e.r, e.g, e.b);
                            L += b > 0 && mx > F.clampv.x ? e * F.clampv.x / mx : e;
                        }
                    }
                }
            }
            float3 wl = sampleBsdf(B, v, float3(ud.xy, ul.w));
            float4 f = evalBsdf(B, v, wl);
            if (f.w <= 0.f) break;
            T *= f.rgb / f.w;
            rd = normalize(t1 * wl.x + b1 * wl.y + n * wl.z);
            if (dot(rd, ng) <= 0.f) break;
            ro = p;
            pdf = f.w;
            float al = ul.w < B.pc ? S.coatRough : ul.w < B.pc + B.ps ? S.rough : 1.f;
            spr = max(spr, al > .5f ? .5f : al * al * .6f);
            rmin = max(rmin, al > .5f ? F.clampv.y : al * .5f);
            float mx = max3(T.r, T.g, T.b);
            if (b >= STOP) {
                float q = min(mx, .95f);
                if (ud.z >= q) break;
                T /= q;
            }
            if (mx < 1e-4f) break;
        }
        if (any(isnan(L)) || any(isinf(L))) L = 0;
        if (LEARN) {
            if (patch != NOWHERE) tell(learn, patch, L / unit);
            continue;
        }
        sum += L;
        sum2 += L * L;
    }
    if (LEARN) return;
    if (F.ctl.w & 2u) who[id] = ushort(face);  // asked once, in the middle of the exposure
    // Every slice of the shutter counts the same, however many samples it was given.
    float r = 1.f / float(ns);
    acc[id + half_ * W * H] += float4(sum * r, 1);
    sqr[id] += float4(sum2 * r, rays);
    alb[id] += float4(aAlb * r, r);
    met[id] += seen * r;
    nrm[id] += float4(float4(aN, aZ) * r);
}
