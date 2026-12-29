// GABRIEL · the lab: resolve, denoise, bloom, halation, tone curve, grade, grain.
typedef texture2d<half, access::sample> TexS;
typedef texture2d<half, access::write> TexW;
typedef texture2d<half, access::read> TexR;
constexpr sampler bil(coord::normalized, filter::linear, address::clamp_to_edge);

// A half counts exactly to 2048, and to 2048 again below zero. There are more flakes than that.
inline half number(uint i) { return i <= 2048u ? half(i) : half(2048 - int(i)); }
inline uint number(half h) { return h < 0.h ? uint(2048 - int(h)) : uint(h); }

// A half float ends at 65504. One glint of the sun beyond that is infinite, and the bloom carries it over half the picture.
inline float3 held(float3 c) { return c * min(1.f, 2e4f / max(max(c.r, max(c.g, c.b)), 1.f)); }
kernel void resolve(uint2 p [[thread_position_in_grid]], constant GPost &P [[buffer(0)]], const device float4 *acc [[buffer(5)]],
    const device float4 *sqr [[buffer(6)]], const device float4 *alb [[buffer(7)]], const device float4 *nrm [[buffer(8)]],
    const device float *met [[buffer(9)]], const device ushort *who [[buffer(10)]], TexW A [[texture(0)]], TexW B [[texture(1)]],
    TexW V [[texture(2)]], TexW F1 [[texture(3)]], TexW F2 [[texture(4)]], TexW F3 [[texture(5)]], TexW M [[texture(6)]]) {
    uint i = p.y * P.size.x + p.x, N = P.size.x * P.size.y;
    float4 a = acc[i], b = acc[i + N];
    float n = max(a.w + b.w, 1.f);
    float3 m = (a.rgb + b.rgb) / n, ma = a.w > 0 ? a.rgb / a.w : m, mb = b.w > 0 ? b.rgb / b.w : m;
    // A lone hot pixel in one half that the other half has never seen is an outlier, not a glint.
    if (P.size.w & 1u) {
        float la = 0, lb = 0;
        for (int y = -1; y <= 1; y++)
            for (int x = -1; x <= 1; x++) {
                if (x == 0 && y == 0) continue;
                int2 q = clamp(int2(p) + int2(x, y), int2(0), int2(P.size.xy) - 1);
                uint j = q.y * P.size.x + q.x;
                float4 u = acc[j], v = acc[j + N];
                la = max(la, lum(u.rgb) / max(u.w, 1.f));
                lb = max(lb, lum(v.rgb) / max(v.w, 1.f));
            }
        float xa = lum(ma), xb = lum(mb);
        if (xa > 2.2f * la && xa > 2.5f * xb + .01f) ma = mb;
        else if (xb > 2.2f * lb && xb > 2.5f * xa + .01f) mb = ma;
    }
    // Colour of the surface is divided out before filtering and put back afterwards: wood grain must not be blurred. Each half
    // divides by what its own rays have hit. Then it does not matter how many of them went between two barbs of a feather, and
    // how far the two halves differ in colour tells how well that is known.
    const float4 ga = alb[i], gb = alb[i + N];
    const float qa = met[i], qb = met[i + N], k = 1.f / max(qa + qb, 1e-3f);
    const float3 g = (ga.rgb + gb.rgb) * k, ha = qa > 0.f ? ga.rgb / qa : g, hb = qb > 0.f ? gb.rgb / qb : g;
    const bool cut = P.size.w & 1u;
    const float3 al = cut ? g + .04f : float3(1);
    float3 v = max(sqr[i].rgb / n - m * m, 0.f) * (ga.w + gb.w) / (n * n) / (al * al);
    float3 e = sq(.5f) * (ma - mb) * (ma - mb);
    A.write(half4(half3(held(cut ? ma / (ha + .04f) : ma)), 1), p);
    B.write(half4(half3(held(cut ? mb / (hb + .04f) : mb)), 1), p);
    V.write(half4(half3(min(sqrt(v), 2e4f)), half(min(sqrt(lum(e)), 2e4f))), p);
    F1.write(half4(half3(g), half(nrm[i].w * k)), p);
    F2.write(half4(half3(nrm[i].xyz * k), number(uint(who[i]))), p);
    F3.write(half4(half3(.5f * (ha - hb)), 1), p);
    if (!(P.size.w & 1u)) M.write(half4(half3(held(m)), 1), p);
}
// The powder in the air is a layer of its own: what it adds, and which share of the light behind it gets through. That share is
// taken from this frame's own samples, before and after the powder, so both carry the same noise and it cancels.
kernel void layer(uint2 p [[thread_position_in_grid]], constant GPost &P [[buffer(0)]], const device float4 *acc [[buffer(5)]],
    const device float4 *veil [[buffer(6)]], TexW O [[texture(0)]]) {
    const uint i = p.y * P.size.x + p.x, N = P.size.x * P.size.y;
    const float4 a = acc[i] + acc[i + N], v = veil[i] + veil[i + N];
    const float l = lum(a.rgb);
    O.write(half4(half3(v.rgb / max(a.w, 1.f)), l > 1e-7f ? half(saturate(v.w / l)) : 1.h), p);
}
kernel void over(uint2 p [[thread_position_in_grid]], TexR I [[texture(0)]], texture2d<half, access::read_write> H [[texture(1)]]) {
    const half4 v = I.read(p), h = H.read(p);
    H.write(half4(h.rgb * v.w + v.rgb, h.w * v.w), p);
}
// How restless is a tile? The spread of single samples, judged the way the eye sees it after the tone curve, and the
// price of a sample there. The host turns this into a sample count.
kernel void survey(uint2 t [[thread_position_in_grid]], constant GPost &P [[buffer(0)]], const device float4 *acc [[buffer(5)]],
    const device float4 *sqr [[buffer(6)]], const device float4 *alb [[buffer(7)]], device float2 *o [[buffer(9)]]) {
    uint W = P.size.x, H = P.size.y, N = W * H;
    float e = 0, rays = 0, c = 0;
    for (uint y = t.y * TILE; y < min((t.y + 1u) * TILE, H); y++)
        for (uint x = t.x * TILE; x < min((t.x + 1u) * TILE, W); x++) {
            uint i = y * W + x;
            float4 a = acc[i], b = acc[i + N];
            float n = max(a.w + b.w, 1.f);
            float3 m = (a.rgb + b.rgb) / n, v = max(sqr[i].rgb / n - m * m, 0.f);
            float k = max(lum(m), 0.f);
            e += lum(v) / pow(k * 1.2f + .012f, 1.1f) / sq(1.f + .35f * k);
            rays += sqr[i].w / float(P.size.z);
            c += 1.f;
        }
    o[t.y * ((W + TILE - 1u) / TILE) + t.x] = float2(e, rays) / max(c, 1.f);
}
// The colour of the surface is cleaned first, by the same rule as the light below. Where a pixel holds twenty barbs of a feather or
// ten rings of the oak, a few rays only find a few of them, and the colour they bring back is as uncertain as any light.
kernel void tint(uint2 p [[thread_position_in_grid]], constant GPost &P [[buffer(0)]], constant float4 &K [[buffer(1)]],
    TexR F1 [[texture(0)]], TexR F3 [[texture(1)]], TexW O1 [[texture(2)]], TexW O3 [[texture(3)]]) {
    const int2 S = int2(P.size.xy) - 1, c = int2(p);
    const int R = int(K.x);
    half3 a[9], b[9];
    float vi = 0;
    for (int q = 0; q < 9; q++) {
        const uint2 t = uint2(clamp(c + int2(q % 3 - 1, q / 3 - 1), int2(0), S));
        const half3 g = F1.read(t).rgb, d = F3.read(t).rgb;
        a[q] = g + d;
        b[q] = g - d;
        vi += float(dot(d, d)) * 2.f;
    }
    const float k2 = K.y * K.y;
    float3 sa = 0, sb = 0;
    float wa = 0, wb = 0, ma = 1e-3f, mb = 1e-3f;
    for (int y = -R; y <= R; y++)
        for (int x = -R; x <= R; x++) {
            const int2 j = c + int2(x, y);
            if ((x == 0 && y == 0) || any(j < 0) || any(j > S)) continue;
            float ea = 0, eb = 0, v = 0;
            half3 ja = 0, jb = 0;
            for (int q = 0; q < 9; q++) {
                const uint2 t = uint2(clamp(j + int2(q % 3 - 1, q / 3 - 1), int2(0), S));
                const half3 g = F1.read(t).rgb, d = F3.read(t).rgb, xa = a[q] - (g + d), xb = b[q] - (g - d);
                ea += float(dot(xa, xa));
                eb += float(dot(xb, xb));
                v += float(dot(d, d)) * 2.f;
                if (q == 4) ja = g + d, jb = g - d;
            }
            const float can = vi + min(vi, v), den = 1e-4f + k2 * (vi + v);
            const float u = exp(-max((ea - can) / den, 0.f)), w = exp(-max((eb - can) / den, 0.f));
            sb += u * float3(jb);
            wb += u;
            sa += w * float3(ja);
            wa += w;
            mb = max(mb, u);
            ma = max(ma, w);
        }
    const float3 fa = (sa + ma * float3(a[4])) / (wa + ma), fb = (sb + mb * float3(b[4])) / (wb + mb);
    O1.write(half4(half3(.5f * (fa + fb)), F1.read(p).w), p);
    O3.write(half4(half3(.5f * (fa - fb)), 1), p);
}
// Non-local means across two independent halves of the samples: each half decides how the other is averaged,
// so noise never gets to vote for itself and real detail survives.
kernel void denoise(uint2 p [[thread_position_in_grid]], constant GPost &P [[buffer(0)]], constant float4 &K [[buffer(1)]],
    TexR A [[texture(0)]], TexR B [[texture(1)]], TexR V [[texture(2)]], TexR F1 [[texture(3)]], TexR F2 [[texture(4)]],
    TexR F3 [[texture(5)]], TexW O [[texture(6)]]) {
    int2 S = int2(P.size.xy) - 1, c = int2(p);
    int R = int(K.x);
    half3 ai[9], bi[9], vi[9];
    const half k2 = half(K.y * K.y);
    for (int q = 0; q < 9; q++) {
        uint2 t = uint2(clamp(c + int2(q % 3 - 1, q / 3 - 1), int2(0), S));
        ai[q] = A.read(t).rgb;
        bi[q] = B.read(t).rgb;
        vi[q] = V.read(t).rgb;
        vi[q] *= vi[q] * 2.h;
    }
    half4 f1 = F1.read(p), f2 = F2.read(p);
    float3 sa = 0, sb = 0;
    float wa = 0, wb = 0, mxa = 0, mxb = 0;
    for (int y = -R; y <= R; y++)
        for (int x = -R; x <= R; x++) {
            if (x == 0 && y == 0) continue;
            int2 j = c + int2(x, y);
            if (any(j < 0) || any(j > S)) continue;
            half4 g1 = F1.read(uint2(j)), g2 = F2.read(uint2(j));
            half3 da = f1.rgb - g1.rgb, dn = f2.xyz - g2.xyz;
            half dz = (f1.w - g1.w) / (.03h * f1.w + 1e-3h);
            float ff = float(dot(da, da)) * 40.f + float(dot(dn, dn)) * 14.f + float(dz * dz) * .5f;
            if (ff > 9.f) continue;
            float ea = 0, eb = 0;
            for (int q = 0; q < 9; q++) {
                uint2 t = uint2(clamp(j + int2(q % 3 - 1, q / 3 - 1), int2(0), S));
                half3 a = A.read(t).rgb, b = B.read(t).rgb, v = V.read(t).rgb;
                v *= v * 2.h;
                half3 den = 1e-6h + k2 * (vi[q] + v) + 1.5e-5h * (ai[q] * ai[q] + bi[q] * bi[q]), can = vi[q] + min(vi[q], v);
                half3 x1 = ai[q] - a, x2 = bi[q] - b;
                ea += float(dot((x1 * x1 - can) / den, half3(1)));
                eb += float(dot((x2 * x2 - can) / den, half3(1)));
            }
            float u = exp(-max(ea / 27.f, 0.f) - ff), v = exp(-max(eb / 27.f, 0.f) - ff);
            sb += u * float3(B.read(uint2(j)).rgb);
            wb += u;
            sa += v * float3(A.read(uint2(j)).rgb);
            wa += v;
            mxb = max(mxb, u);
            mxa = max(mxa, v);
        }
    mxa = max(mxa, 1e-3f);
    mxb = max(mxb, 1e-3f);
    float3 fa = (sa + mxa * float3(ai[4])) / (wa + mxa), fb_ = (sb + mxb * float3(bi[4])) / (wb + mxb);
    const float3 al = float3(f1.rgb) + .04f, d = float3(F3.read(p).rgb), ala = al + d, alb = al - d;
    const float3 raw = .5f * (float3(ai[4]) * ala + float3(bi[4]) * alb);
    fa *= ala;
    fb_ *= alb;
    O.write(half4(half3(mix(.5f * (fa + fb_), raw, K.z)), half(.5f * length((fa - fb_) * float3(.46f, .85f, .27f)))), p);
}
// The frames before and after saw the same room with other random numbers. Their samples are pooled before anything is
// smoothed: every pixel is looked up where the camera path and the thing it shows have been, and a neighbour may only speak
// where its cleaned picture agrees with ours within the noise.
constexpr sampler pix(coord::pixel, filter::linear, address::clamp_to_edge);
struct Look {  // Catmull-Rom in nine looks
    float2 q[3], w[3];
    Look(float2 x) {
        float2 c = floor(x - .5f) + .5f, f = x - c, w1 = 1.f + f * f * (-2.5f + 1.5f * f), w2 = f * (.5f + f * (2.f - 1.5f * f));
        w[0] = f * (-.5f + f * (1.f - .5f * f));
        w[1] = w1 + w2;
        w[2] = f * f * (-.5f + .5f * f);
        q[0] = c - 1.f;
        q[1] = c + w2 / w[1];
        q[2] = c + 2.f;
    }
    float3 any(TexS T) const {  // of either sign
        float3 s = 0;
        for (int j = 0; j < 3; j++)
            for (int i = 0; i < 3; i++) s += float3(T.sample(pix, float2(q[i].x, q[j].y)).rgb) * (w[i].x * w[j].y);
        return s;
    }
    float3 at(TexS T) const { return max(any(T), 0.f); }
};
kernel void gather(uint2 p [[thread_position_in_grid]], constant GPost &P [[buffer(0)]], constant GView *cam [[buffer(1)]],
    constant float4 &K [[buffer(2)]], constant float4 *path [[buffer(3)]], array<TexS, HOLD> D [[texture(0)]],
    array<TexS, HOLD> A [[texture(HOLD)]], array<TexS, HOLD> B [[texture(HOLD * 2)]], array<TexS, HOLD> V [[texture(HOLD * 3)]],
    array<TexS, HOLD> F [[texture(HOLD * 4)]], array<TexS, HOLD> G [[texture(HOLD * 5)]], TexW OA [[texture(HOLD * 6)]],
    TexW OB [[texture(HOLD * 6 + 1)]], TexW OV [[texture(HOLD * 6 + 2)]], TexR F2 [[texture(HOLD * 6 + 3)]],
    TexW OF [[texture(HOLD * 6 + 4)]], TexW OG [[texture(HOLD * 6 + 5)]]) {
    const int2 S = int2(P.size.xy) - 1;
    const float2 size = float2(P.size.xy);
    const uint n = P.size.w;
    const half4 f0 = F[0].read(p);
    const float z = f0.w;
    const float3 g0 = float3(G[0].read(p).rgb), ca = float3(f0.rgb) + g0, cb = float3(f0.rgb) - g0;
    float3 sca = ca, scb = cb, sa = (ca + .04f) * float3(A[0].read(p).rgb), sb = (cb + .04f) * float3(B[0].read(p).rgb),
           sv = (float3(f0.rgb) + .04f) * float3(V[0].read(p).rgb);
    sv *= sv;
    float ws = 1;
    if (z > .01f && n > 1u) {
        float2 s = ((float2(p) + .5f) / size * 2.f - 1.f) * float2(1, -1);
        float3 at = cam[0].eye.xyz + (cam[0].fwd.xyz + cam[0].right.xyz * (s.x * cam[0].right.w) + cam[0].up.xyz * (s.y * cam[0].up.w)) * z;
        half3 a[25];
        bool mine[25];  // what lies beside a thing moves differently and has no say in how well the thing itself fits
        float va = 0, ma = 0;
        const half me = F2.read(p).w;
        for (int i = 0; i < 25; i++) {
            const uint2 t = uint2(clamp(int2(p) + int2(i % 5 - 2, i / 5 - 2), int2(0), S));
            mine[i] = F2.read(t).w == me;
            if (!mine[i]) continue;
            half4 c = D[0].read(t);
            a[i] = c.rgb;
            va += float(c.w) * float(c.w);
            ma += dot(float3(c.rgb) * float3(c.rgb), float3(.3f, .5f, .2f));
        }
        for (uint k = 1; k < n; k++) {
            constant float4 *m = path + (k * P.size.z + number(me)) * 3u;
            float3 q = float3(dot(m[0], float4(at, 1)), dot(m[1], float4(at, 1)), dot(m[2], float4(at, 1))) - cam[k].eye.xyz;
            float d = dot(q, cam[k].fwd.xyz);
            if (d < .01f) continue;
            float2 x = float2(dot(q, cam[k].right.xyz) / cam[k].right.w, -dot(q, cam[k].up.xyz) / cam[k].up.w) / d;
            if (any(abs(x) > 1.f)) continue;
            x = (x * .5f + .5f) * size;
            float e = 0, v = va;
            for (int i = 0; i < 25; i++) {
                if (!mine[i]) continue;
                half4 b = D[k].sample(pix, x + float2(i % 5 - 2, i / 5 - 2));
                float3 t = float3(a[i]) - float3(b.rgb);
                e += dot(t * t, float3(.3f, .5f, .2f));
                v += float(b.w) * float(b.w);
            }
            // Same colour and same distance as here? Light is stored apart from the surface it fell on, and what the dark
            // table received must never be painted onto a white shard that passes in front of it.
            const float4 f = float4(F[k].sample(pix, x));
            const float3 df = f.rgb - float3(f0.rgb);
            const float dz = (f.w - d) / (.10f * d);
            float w = exp(-K.x * max(0.f, e / (K.y * v + K.z * ma + 1e-9f) - 1.f) - K.w * dot(df, df) - .5f * dz * dz);
            if (w < .02f) continue;
            const Look l(x);
            // Counted in the colours it was seen in. Repainting it with ours would draw a pale rim around every fast flake,
            // because a pixel that is four percent flake is already a third whiter than the table behind it.
            const float3 c = l.at(F[k]), g = l.any(G[k]), ca = max(c + g, 0.f), cb = max(c - g, 0.f);
            sca += w * ca;
            scb += w * cb;
            sa += w * (ca + .04f) * l.at(A[k]);
            sb += w * (cb + .04f) * l.at(B[k]);
            float3 u = (f.rgb + .04f) * float3(V[k].sample(pix, x).rgb);
            sv += w * w * u * u;
            ws += w;
        }
    }
    // The colour of the surface is pooled as well. A few samples in a pixel hit a few of its fibres, so what one frame knows about
    // fine grain is noise too, and none that smoothing the light could take away.
    const float3 sc = .5f * (sca + scb) / ws;
    OA.write(half4(half3(sa / (sca + .04f * ws)), 1), p);
    OB.write(half4(half3(sb / (scb + .04f * ws)), 1), p);
    OV.write(half4(half3(sqrt(sv) / ((sc + .04f) * ws)), half(ws)), p);
    OF.write(half4(half3(sc), half(z)), p);
    OG.write(half4(half3(.5f * (sca - scb) / ws), 1), p);
}
kernel void down(uint2 p [[thread_position_in_grid]], TexS I [[texture(0)]], TexW O [[texture(1)]]) {
    float2 s = 1.f / float2(I.get_width(), I.get_height()), u = (float2(p) + .5f) / float2(O.get_width(), O.get_height());
    half3 c = 0;
    for (int y = -1; y <= 1; y++)
        for (int x = -1; x <= 1; x++) c += I.sample(bil, u + float2(x, y) * 1.6f * s).rgb * half((2 - abs(x)) * (2 - abs(y)));
    O.write(half4(c / 16.h, 1), p);
}
kernel void up(uint2 p [[thread_position_in_grid]], constant float &g [[buffer(0)]], TexS lo [[texture(0)]], TexR hi [[texture(1)]],
    TexW O [[texture(2)]]) {
    float2 s = 1.f / float2(lo.get_width(), lo.get_height()), u = (float2(p) + .5f) / float2(O.get_width(), O.get_height());
    half3 c = 0;
    for (int y = -1; y <= 1; y++)
        for (int x = -1; x <= 1; x++) c += lo.sample(bil, u + float2(x, y) * s).rgb * half((2 - abs(x)) * (2 - abs(y)));
    O.write(half4(mix(hi.read(p).rgb, c / 16.h, half(g)), 1), p);
}
inline float3 toSRGB(float3 c) {
    c = saturate(c);
    return select(1.055f * pow(c, 1.f / 2.4f) - .055f, c * 12.92f, c < .0031308f);
}
// The print: a sigmoid in scene light with a little crosstalk between layers, so bright colours walk towards white the way film does.
inline float3 film(float3 x, float g, float roll) {
    const float3x3 in = float3x3(float3(.88f, .055f, .05f), float3(.09f, .89f, .09f), float3(.03f, .055f, .86f));
    x = max(in * max(x, 0.f), 1e-6f);
    float3 y = pow(x, g);
    float m = pow(.18f, g) * (1.f / .165f - 1.f);
    y = y / (y + m) * (1.f + roll);
    const float3x3 out = float3x3(float3(1.147f, -.069f, -.062f), float3(-.114f, 1.138f, -.114f), float3(-.033f, -.069f, 1.176f));
    return max(out * y, 0.f);
}
kernel void grade(uint2 p [[thread_position_in_grid]], constant GPost &P [[buffer(0)]], TexS I [[texture(0)]], TexS B1 [[texture(1)]],
    TexS B2 [[texture(2)]], TexW O [[texture(3)]]) {
    float2 R = float2(P.size.xy), u = (float2(p) + .5f) / R, d = u - .5f;
    float ca = P.film.z * dot(d, d);
    float3 c = float3(I.sample(bil, u + d * ca).r, I.read(p).g, I.sample(bil, u - d * ca).b);
    if (P.bloom.w > 0.f) {  // what a lens and a sensor lose at the finest scale is lifted back, within limits, so nothing gets a halo
        float s = 0;
        for (int y = -1; y <= 1; y++)
            for (int x = -1; x <= 1; x++) {
                uint2 q = uint2(clamp(int2(p) + int2(x, y), int2(0), int2(P.size.xy) - 1));
                s += lum(float3(I.read(q).rgb)) * float((2 - abs(x)) * (2 - abs(y)));
            }
        c *= clamp(pow((lum(c) + 2e-3f) / (s / 16.f + 2e-3f), P.bloom.w), .72f, 1.40f);
    }
    float3 b = float3(B1.sample(bil, u).rgb), h = float3(B2.sample(bil, u).rgb);
    c = mix(c, b, P.bloom.x);
    float hl = max(lum(h) * P.expo.x - P.bloom.z, 0.f) / P.expo.x;
    c += hl * P.bloom.y * float3(1.f, .30f, .09f);
    c *= P.expo.x * P.expo.yzw;
    float v = length(d * float2(1.f, R.y / R.x) * 2.f);
    c *= mix(1.f, 1.f / sq(1.f + v * v * .55f), P.film.y);
    c = film(c, P.look.x, P.look.w);
    float l = lum(c);
    c = mix(float3(l), c, P.look.y);
    float sh = 1.f - smoothstep(0.f, .32f, l), hi = smoothstep(.35f, .95f, l);
    c = c * mix(float3(1), P.highTint.rgb, hi) * mix(float3(1), P.shadowTint.rgb, sh) + P.look.z * P.shadowTint.rgb * .5f * (1.f - l);
    c *= 1.f - P.fade.x;
    float3 e = toSRGB(c);
    // grain sits in the emulsion: strongest in the mids, soft at the pixel scale, a little different per layer
    float3 g = 0;
    for (int y = -1; y <= 1; y++)
        for (int x = -1; x <= 1; x++) {
            uint q = pcg(uint(int(p.x) + x + 8) + 7919u * uint(int(p.y) + y + 8) + 104729u * P.size.z);
            float3 z = h3f(pcg(q)) + h3f(pcg(q + 1u)) - 1.f;
            g += mix(float3(z.x), z, .35f) * ((x == 0 ? 1.f : .35f) * (y == 0 ? 1.f : .35f));
        }
    e += g * P.film.x * (.35f + 1.3f * sqrt(saturate(l)) * (1.f - saturate(l)));
    O.write(half4(half3(saturate(e)), 1), p);
}

// A fixed piece of arithmetic. Timing it tells how fast the chip is running at this moment, so that a warm laptop and a
// cold one can be compared.
kernel void yardstick(uint2 p [[thread_position_in_grid]], device float *o [[buffer(0)]]) {
    float3 x = float3(float2(p) * .013f, 1.f);
    for (int i = 0; i < 90; i++) x += nd(x).yzw * .1f;
    if (x.x > 1e9f) o[0] = x.y;
}
