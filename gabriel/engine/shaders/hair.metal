// ---- hair ---------------------------------------------------------------------------------------
// A hair is a cylinder of tinted glass with scales. Light is mirrored on it (white), goes through it, or is mirrored inside (both in
// the colour of the hair). After Marschner 2003, d'Eon 2011 and Chiang 2016. Angles: s, c along the hair, phi around it.
struct Fibre {
    float3 t, e, g;      // along the hair, from root to tip, and two directions across
    float3 A[4];         // what mirror, passage, inner mirror and all the rest send back
    float P[4], v[4], sc[4], cc[4];
    float so, co, po, turn, gt, s;
};
inline float logI0(float x) {
    if (x > 12.f) return x + .5f * (-1.837877f + log(1.f / x) + 1.f / (8.f * x));
    float t = 1.f, k = 1.f;
    for (int i = 1; i < 14; i++) t *= x * x / (4.f * float(i * i)), k += t;
    return log(k);
}
inline float along(float ci, float co, float si, float so, float v) {
    const float a = ci * co / v, b = si * so / v;
    return v <= .1f ? exp(logI0(a) - b - 1.f / v + .6931f + log(1.f / (2.f * v))) : exp(logI0(a) - b) / (sinh(1.f / v) * 2.f * v);
}
inline float cdf(float x, float s) { return 1.f / (1.f + exp(-x / s)); }
inline float ringed(float x, float s) {
    x -= 2.f * PI * floor((x + PI) / (2.f * PI));
    const float e = exp(-abs(x) / s);
    return e / (s * sq(1.f + e)) / (cdf(PI, s) - cdf(-PI, s));
}
inline float bend(int p, float go, float gt) { return 2.f * p * gt - 2.f * go + p * PI; }
// h: how far beside its middle the hair was met, -1 to 1. A hair is thinner than a pixel, so it is drawn by lot.
inline Fibre fibre(float3 t, float3 o, float3 colour, float h, float bm, float bn) {
    Fibre F;
    F.t = t;
    basis(t, F.e, F.g);
    F.so = clamp(dot(o, t), -.9999f, .9999f), F.co = sqrt(1.f - F.so * F.so), F.po = atan2(dot(o, F.g), dot(o, F.e));
    const float b2 = bn * bn, w = 5.969f - .215f * bn + 2.532f * b2 - 10.73f * b2 * bn + 5.574f * b2 * b2 + .245f * b2 * b2 * bn;
    const float3 lc = log(clamp(colour, 1e-7f, .98f)) / w, sig = lc * lc;
    const float eta = 1.55f, st = F.so / eta, ct = sqrt(1.f - st * st), ep = sqrt(eta * eta - F.so * F.so) / F.co;
    const float go = asin(h), sg = h / ep, cg = sqrt(max(0.f, 1.f - sg * sg));
    F.turn = go, F.gt = asin(clamp(sg, -1.f, 1.f));
    const float3 T = exp(-sig * (2.f * cg / ct));
    const float f = mirrored(F.co * sqrt(1.f - h * h), 1.f / eta);
    F.A[0] = f, F.A[1] = sq(1.f - f) * T, F.A[2] = F.A[1] * T * f, F.A[3] = F.A[2] * f * T / (1.f - T * f);
    float sum = 0;
    for (int p = 0; p < 4; p++) sum += F.P[p] = lum(F.A[p]);
    for (int p = 0; p < 4; p++) F.P[p] /= sum;
    const float v = sq(.726f * bm + .812f * bm * bm + 3.7f * pow(bm, 20.f));
    F.v[0] = v, F.v[1] = v * .25f, F.v[2] = F.v[3] = 4.f * v;
    F.s = .626657f * (.265f * bn + 1.194f * b2 + 5.372f * pow(bn, 22.f));
    const float tilt[4] = {.0698f, -.0349f, -.1396f, 0.f};  // the scales stand up by 2 degrees
    for (int p = 0; p < 4; p++) {
        const float s = sin(tilt[p]), c = cos(tilt[p]);
        F.sc[p] = F.so * c - F.co * s, F.cc[p] = abs(F.co * c + F.so * s);
    }
    return F;
}
inline float4 glow(thread const Fibre &F, float3 w) {  // colour times cosine, and the odds of sampling it
    const float si = clamp(dot(w, F.t), -.9999f, .9999f), ci = sqrt(1.f - si * si), phi = atan2(dot(w, F.g), dot(w, F.e)) - F.po;
    float4 r = 0;
    for (int p = 0; p < 4; p++) {
        const float k = along(ci, F.cc[p], si, F.sc[p], F.v[p]) * (p < 3 ? ringed(phi - bend(p, F.turn, F.gt), F.s) : .5f / PI);
        r += float4(F.A[p], F.P[p]) * k;
    }
    return r;
}
inline float3 stray(thread const Fibre &F, float4 u) {
    int p = 0;
    float x = u.x;
    while (p < 3 && x >= F.P[p]) x -= F.P[p++];
    const float v = F.v[p], ct = 1.f + v * log(max(u.y, 1e-5f) + (1.f - u.y) * exp(-2.f / v)), st = sqrt(max(0.f, 1.f - ct * ct));
    const float si = clamp(-ct * F.sc[p] + st * cos(2.f * PI * u.z) * F.cc[p], -.9999f, .9999f), ci = sqrt(1.f - si * si);
    float d = 2.f * PI * u.w;
    if (p < 3) {
        const float a = cdf(-PI, F.s), k = cdf(PI, F.s) - a;
        d = bend(p, F.turn, F.gt) + clamp(-F.s * log(1.f / clamp(u.w * k + a, 1e-6f, 1.f - 1e-6f) - 1.f), -PI, PI);
    }
    d += F.po;
    return si * F.t + ci * (cos(d) * F.e + sin(d) * F.g);
}
