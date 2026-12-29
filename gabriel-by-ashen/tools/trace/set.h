// GABRIEL · what somebody puts on the set by hand, without a line of code: a camera, lamps, rain, snow, wind, haze and smoke.
//
// --set FILE, a line for each (engine/core/stage.py writes it from set.json in the folder of the film):
//     camera second  eye x y z  target x y z  angle lean      between two keys it goes round what it looks at in an arc
//     lamp x y z  r g b  power radius shown                    a ball. Its power is how bright it is a metre away
//     panel x y z  r g b  power radius shown  aim x y z        a soft box that faces a place
//     rain amount · snow amount · speed of both · haze density · wind x z       metres a second, and how much of the light a metre of air stops
//     smoke x y z  r g b  radius height density rise           a plume that the wind carries
#pragma once
#include "gabriel.h"
#include <algorithm>
#include <array>
#include <cmath>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <map>
#include <sstream>

namespace gab {
class Wrapped : public Film {  // another film, passed on as it is
protected:
    Film *in;  // stays with whoever made it
public:
    Wrapped(Film *film) : in(film) {
        name = in->name, title = in->title, benchFrames = in->benchFrames;
        frames = in->frames, samples = in->samples, fps = in->fps, shutter = in->shutter, forms = in->forms;
    }
    void build(Scene &s) override { in->build(s), forms = in->forms; }
    void shape(Scene &s, float t) override { in->shape(s, t); }
    void pose(Scene &s, float t) override { in->pose(s, t); }
    Camera camera(float t) override { return in->camera(t); }
    GPost look(float t) override { return in->look(t); }
    std::vector<float> sound(int rate) override { return in->sound(rate); }
    int check() override { return in->check(); }
    int cast(int n) override { return in->cast(n); }
    bool card(const Report &r, const std::string &p) override { return in->card(r, p); }
};

struct CameraKey {
    double t = 0, eye[3] = {0, 0, 1}, at[3] = {0, 0, 0}, fov = 30, roll = 0;
};
struct Placed {  // a lamp or a soft box
    f3 at, color, aim;
    float power, radius;
    bool shown, panel;
};
struct Plume {
    f3 at, color;
    float radius, height, density, rise;
};
struct Set {
    std::vector<CameraKey> keys;
    std::vector<Placed> lamps;
    std::vector<Plume> smoke;
    float rain = 0, snow = 0, speed = 1, haze = 0;
    f3 wind = {0, 0, 0};
    uint64_t name = 1;  // another one for another set
    bool read(const std::string &path) {
        std::ifstream f(path);
        if (!f) return false;
        *this = Set();
        for (std::string line; std::getline(f, line);) {
            for (char c : line) name = (name ^ uint64_t(uint8_t(c))) * 1099511628211ull;
            std::stringstream s(line);
            std::string what;
            s >> what;
            auto place = [&] { float x = 0, y = 0, z = 0; s >> x >> y >> z; return V(x, y, z); };
            if (what == "camera") {
                CameraKey k;
                s >> k.t >> k.eye[0] >> k.eye[1] >> k.eye[2] >> k.at[0] >> k.at[1] >> k.at[2] >> k.fov >> k.roll;
                if (s) keys.push_back(k);
            } else if (what == "lamp" || what == "panel") {
                Placed l = {};
                l.at = place(), l.color = place();
                s >> l.power >> l.radius >> l.shown;
                l.panel = what == "panel";
                if (l.panel) l.aim = place();
                if (s) lamps.push_back(l);
            } else if (what == "smoke") {
                Plume p = {};
                p.at = place(), p.color = place();
                s >> p.radius >> p.height >> p.density >> p.rise;
                if (s) smoke.push_back(p);
            } else if (what == "rain") s >> rain;
            else if (what == "snow") s >> snow;
            else if (what == "speed") s >> speed;
            else if (what == "haze") s >> haze;
            else if (what == "wind") wind = place(), wind.z = wind.y, wind.y = 0;
        }
        std::sort(keys.begin(), keys.end(), [](auto &a, auto &b) { return a.t < b.t; });
        return true;
    }
};

// Smoke is worked out for each picture from nothing but the time: a plume that rises, widens, leans with the wind and rolls.
// `height` is how long it is, whichever way the wind takes it.
inline float puff(const Plume &p, const f3 &wind, f3 x, float t) {
    const float age = (x.y - p.at.y) / p.rise, old = p.height / std::sqrt(p.rise * p.rise + dot(wind, wind)), h = age / old;
    if (h <= 0 || h >= 1) return 0;
    const float r = p.radius * (1 + 1.9f * h), gust = 2.5f / old, late = 1 - std::exp(-age * gust);
    const f3 mid = p.at + wind * (age - late / gust), along = unit(wind * late + V(0, p.rise, 0)), off = V(x.x - mid.x, 0, x.z - mid.z);
    f3 q = (off - along * dot(off, along)) / r;
    if (dot(q, q) > 4) return 0;
    const f3 with = V(off.x, (age - t) * p.rise, off.z);
    q += V(noise(with / (p.radius * 2.1f)), 0, noise(with / (p.radius * 2.1f) + V(31.4f, 7.7f, 2.3f))) * (std::sqrt(h) * .55f);
    auto soft = [](float a, float b, float v) { v = std::clamp((v - a) / (b - a), 0.f, 1.f); return v * v * (3 - 2 * v); };
    const float body = 1 - soft(.25f, 1.05f, len(q));
    if (body <= 0) return 0;
    const float curl = std::clamp(.52f + 1.15f * fbm(with / (p.radius * .85f), 4), 0.f, 1.6f);
    return p.density * 1.9f / p.radius * std::pow(p.radius / r, 1.3f) * body * curl * curl * soft(0, .05f, h) * (1 - soft(.5f, 1, h));
}
inline void drift(const std::vector<Plume> &all, const f3 &wind, const std::vector<GLight> &light, float t, Veil &v) {
    const int X = v.nx, Y = v.ny, Z = v.nz;
    const f3 cell = v.size / V(X, Y, Z);
    const size_t N = size_t(X) * Y * Z;
    std::vector<float> den(N);
    parallel(size_t(Z), [&](size_t z) {
        for (int y = 0; y < Y; y++)
            for (int x = 0; x < X; x++) {
                const f3 p = v.lo + (V(x, y, float(z)) + .5f) * cell;
                float d = 0;
                for (auto &one : all) d += puff(one, wind, p, t);
                den[(z * Y + y) * X + x] = d;
            }
    });
    const float step = std::max({cell.x, cell.y, cell.z}) * 2.2f;
    v.d.resize(N * 4);
    parallel(size_t(Z), [&](size_t z) {
        for (int y = 0; y < Y; y++)
            for (int x = 0; x < X; x++) {
                const size_t i = (z * Y + y) * X + x;
                float left[2] = {1, 1};
                const float edge = std::min(1.f, std::min({x, y, int(z), X - 1 - x, Y - 1 - y, Z - 1 - int(z)}) / 5.f);  // nobody sees where the box ends
                if (edge > 0)
                    for (int l = 0; l < 2; l++) {
                        size_t k = 0;
                        while (k < light.size() && !(v.lights[l] >> k & 1)) k++;
                        if (k == light.size()) continue;
                        const f3 p = v.lo + (V(x, y, float(z)) + .5f) * cell, o = light[k].o.xyz, d = unit(light[k].o.w > .5f && light[k].o.w < 1.5f ? o : o - p);
                        float sum = 0, s = step * .6f;
                        for (int n = 0; n < 9; n++, s += step) {
                            const f3 q = (p + d * s - v.lo) / cell;
                            const int a = int(std::floor(q.x)), b = int(std::floor(q.y)), c = int(std::floor(q.z));
                            if (a < 0 || b < 0 || c < 0 || a >= X || b >= Y || c >= Z) break;
                            sum += den[(size_t(c) * Y + b) * X + a] * step;
                        }
                        left[l] = 1 - edge * (1 - std::exp(-sum * .75f));  // some of what it stops goes on forwards
                    }
                v.d[i * 4] = __fp16(std::min(den[i], 900.f)), v.d[i * 4 + 1] = __fp16(left[0]), v.d[i * 4 + 2] = __fp16(left[1]), v.d[i * 4 + 3] = 0;
            }
    });
}

class Directed : public Wrapped {
    size_t lit = 0, mine = 0;  // the lights of the film and of the set, as they lay when the last pose was through
    f4 clear = {}, thick = {};
    int iDrop = -1, iFlake = -1, iBulb = -1;
    bool smoking = false;  // the smoke in the air is from here and not from the film

public:
    Set set;
    Directed(Film *film, const std::string &path = "") : Wrapped(film) {
        if (!path.empty() && !set.read(path)) fprintf(stderr, "%s cannot be read\n", path.c_str());
    }
    float wide = 1;  // how far away the things are that the film looks at. It stays the same all along, or the rain would jump
    void measure() {
        std::vector<float> d;
        for (int k = 0; k < 9; k++) {
            const Camera c = camera(k / 8.f * (frames - 1) / fps);
            d.push_back(len(c.at - c.eye));
        }
        std::nth_element(d.begin(), d.begin() + 4, d.end());
        wide = std::max(1e-3f, d[4]);
    }
    float near() const { return std::clamp(std::pow(wide / 4, .7f), .12f, 1.f); }  // from close by all this goes more slowly, as in every film of drops
    void build(Scene &s) override {
        Wrapped::build(s);
        measure();
        auto ball = [&](const char *name, f3 base, float rough, f3 glow, uint32_t flags) {
            GMat m = {};
            m.base = simd_make_float4(base, rough), m.emit = simd_make_float4(glow, 0), m.spec = simd_make_float4(1.33f, 0, 0, 0);
            m.tex.z = flags;
            Mesh b = glassBall(1, s.material(m), 16);
            b.ball = 0, b.name = name;
            return s.add(std::move(b));
        };
        iDrop = ball("rain", V(.95f, .97f, 1), .25f, V(0), 0);
        iFlake = ball("snow", V(.93f, .95f, 1), .9f, V(0), 0);
        iBulb = ball("lamp", V(.8f), .4f, V(14, 13, 11.5f), 2);
    }
    void pose(Scene &s, float t) override {
        if (mine && s.light.size() == lit + mine) s.light.resize(lit);  // the film may keep its lights from one moment to the next
        if (simd_equal(s.fog, thick)) s.fog = clear;
        if (smoking) s.air = Veil();
        mine = 0;
        in->pose(s, t);
        lit = s.light.size();
        for (auto &l : set.lamps) {
            if (s.light.size() >= LIGHTS) break;
            GLight g = {};
            const float r = std::max(1e-4f, l.radius);
            if (l.panel) {
                const f3 n = unit(l.aim - l.at), u = unit(cross(std::fabs(n.y) > .98f ? V(1, 0, 0) : V(0, 1, 0), n)), v = cross(n, u);
                g.o = simd_make_float4(l.at, LIGHT_RECT), g.u = simd_make_float4(u * r, 0), g.v = simd_make_float4(v * r, 0);
                g.n = simd_make_float4(n, 4 * r * r), g.e = simd_make_float4(l.color * (l.power * float(M_PI) / (4 * r * r)), l.shown ? 1 : 2);
                g.p = simd_make_float4(0, 0, 0, .35f);
            } else {
                g.o = simd_make_float4(l.at, LIGHT_SPHERE), g.n = simd_make_float4(r, 0, 0, 0), g.e = simd_make_float4(l.color * (l.power / (r * r)), 0);
                if (l.shown) s.put(iBulb, move(l.at) * scale(r * .97f), SOLID);
            }
            s.light.push_back(g), mine++;
        }
        clear = s.fog;
        const Camera c = camera(t);
        const float D = wide;
        if (set.haze > 0) {
            s.fog.x += set.haze;
            if (s.fog.y == 0) s.fog.y = .6f;
            if (s.fog.w == 0) s.fog.w = 4 * D, s.fogTint = simd_make_float4(1, 1, 1, 1);
        }
        thick = s.fog;
        if (set.rain > 0) fall(s, c, D, t, false);
        if (set.snow > 0) fall(s, c, D, t, true);
        if ((smoking = !set.smoke.empty() && !s.air.nx)) rise(s, t);  // there is room for one cloud, and the film's own goes first
    }
    // As many as one sees stay in a box around what is in the picture. Whatever leaves it on one side comes in on the other, so
    // the camera can go anywhere and each drop keeps its way through the world.
    void fall(Scene &s, const Camera &c, float D, float t, bool snow) {
        const f3 fw = unit(c.at - c.eye), box = V(2.6f, 2.2f, 2.6f) * D, lo = c.eye + fw * D * .95f - box * .5f;
        const f3 v = ((snow ? V(0, -1.1f, 0) : V(0, -9.f, 0)) + set.wind) * (set.speed * near());
        const float speed = len(v), r = snow ? std::max(.0009f, D * .0026f) : std::max(.0005f, D * .0009f);
        const float went = speed * shutter / fps;                          // while the shutter is open
        const float l = snow ? r : std::max(r * 3, went / 32 * 1.1f);      // no gaps between two moments of one exposure
        const f3 d = v / speed;
        const m4 turn = rot(unit(cross(V(0, 1, 0), d) + V(1e-6f, 0, 0)), std::acos(std::clamp(d.y, -1.f, 1.f)));
        const int n = int((snow ? 2600 : 3600) * std::min(3.f, snow ? set.snow : set.rain));
        for (int i = 0; i < n; i++) {
            auto R = [&](int k) { return float(hash3(i, k, snow ? 977 : 311) >> 8) / 16777216.f; };
            f3 p = V(R(0), R(1), R(2)) * box + v * t * (snow ? .75f + .5f * R(3) : .92f + .16f * R(3));
            if (snow) p += V(std::sin(t * (1.1f + R(4)) + 6.28f * R(5)), 0, std::cos(t * (.9f + R(6)) + 6.28f * R(7))) * .16f;
            const f3 q = (p - lo) / box;
            p = lo + (q - V(std::floor(q.x), std::floor(q.y), std::floor(q.z))) * box;
            if (len(p - c.eye) < D * .12f) continue;                       // not on the lens
            const float k = r * (.7f + .6f * R(8));
            s.put(snow ? iFlake : iDrop, move(p) * turn * scale(V(k, snow ? k * .8f : l, k)), DUST);
        }
    }
    void rise(Scene &s, float t) {
        f3 lo = V(1e9f), hi = V(-1e9f), tint = V(0);
        const f3 wind = set.wind * near();
        float thin = 1e9f;
        for (auto &p : set.smoke) {
            const float age = p.height / std::sqrt(p.rise * p.rise + dot(wind, wind)), r = p.radius * 3.4f;
            const f3 far = p.at + (wind + V(0, p.rise, 0)) * age, w = V(r, 0, r);
            lo = simd_min(lo, simd_min(p.at, far) - w), hi = simd_max(hi, simd_max(p.at, far) + w);
            tint += p.color / float(set.smoke.size()), thin = std::min(thin, p.radius);
        }
        Veil &v = s.air;
        const float most = std::max({hi.x - lo.x, hi.y - lo.y, hi.z - lo.z}), h = std::clamp(thin * .4f, most / 190, most / 90);
        lo.y -= h * 8;  // the ground lies inside, for the shadow of the cloud
        v.lo = lo, v.size = hi - lo;
        v.nx = std::max(8, int(std::ceil(v.size.x / h))), v.ny = std::max(8, int(std::ceil(v.size.y / h))), v.nz = std::max(8, int(std::ceil(v.size.z / h)));
        v.tint[0] = v.tint[1] = tint;
        // the two lights that bring most to it throw its shadow on itself
        const f3 mid = (lo + hi) * .5f;
        int best[2] = {-1, -1};
        float much[2] = {0, 0};
        for (size_t k = 0; k < s.light.size(); k++) {
            const GLight &l = s.light[k];
            const f3 e = l.e.xyz, d = l.o.xyz - mid;
            const float g = (e.x + e.y + e.z) * (l.o.w > .5f && l.o.w < 1.5f ? 3.14f * l.n.x * l.n.x : (l.o.w > 1.5f ? 3.14f * l.n.x * l.n.x : l.n.w * std::max(0.f, -dot(unit(d), V(l.n.x, l.n.y, l.n.z)))) / std::max(1e-6f, dot(d, d)));
            if (g > much[0]) much[1] = much[0], best[1] = best[0], much[0] = g, best[0] = int(k);
            else if (g > much[1]) much[1] = g, best[1] = int(k);
        }
        for (int k = 0; k < 2; k++) v.lights[k] = best[k] < 0 ? 0 : 1u << best[k];
        uint32_t when;
        memcpy(&when, &t, 4);
        v.version = (set.name ^ when) * 0x9e3779b97f4a7c15ull | 1;
        v.fill = [all = set.smoke, wind, light = s.light, t](Veil &v) { drift(all, wind, light, t, v); };
    }

    static constexpr double WIDE = 16. / 9;
    static double angle(const Camera &c) { return 2 * std::atan(c.sensor * .5 / c.focal / WIDE) * 180 / M_PI; }  // from top to bottom, in degrees
    CameraKey along(double t) const {
        auto &keys = set.keys;
        if (keys.size() == 1 || t <= keys.front().t) return keys.front();
        if (t >= keys.back().t) return keys.back();
        std::vector<std::array<double, 8>> rows;
        for (auto &k : keys) {
            const double d[3] = {k.eye[0] - k.at[0], k.eye[1] - k.at[1], k.eye[2] - k.at[2]}, r = std::max(1e-6, std::sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]));
            double turn = std::atan2(d[2], d[0]);
            if (!rows.empty()) turn += 2 * M_PI * std::round((rows.back()[1] - turn) / (2 * M_PI));  // the short way round
            rows.push_back({std::log(r), turn, std::asin(std::clamp(d[1] / r, -1., 1.)), k.at[0], k.at[1], k.at[2], k.fov, k.roll});
        }
        size_t i = 0;
        while (i + 2 < keys.size() && keys[i + 1].t <= t) i++;
        const double h = keys[i + 1].t - keys[i].t, f = (t - keys[i].t) / h;
        auto slope = [&](size_t n, int c) {
            if (n == 0 || n + 1 == keys.size()) return 0.;
            const double a = (rows[n][c] - rows[n - 1][c]) / (keys[n].t - keys[n - 1].t), b = (rows[n + 1][c] - rows[n][c]) / (keys[n + 1].t - keys[n].t);
            return a * b <= 0 ? 0. : 2 * a * b / (a + b);  // never beyond a key
        };
        double o[8];
        for (int c = 0; c < 8; c++)
            o[c] = (2 * f * f * f - 3 * f * f + 1) * rows[i][c] + (f * f * f - 2 * f * f + f) * slope(i, c) * h + (3 * f * f - 2 * f * f * f) * rows[i + 1][c] +
                   (f * f * f - f * f) * slope(i + 1, c) * h;
        CameraKey k;
        const double r = std::exp(o[0]);
        k.t = t, k.fov = o[6], k.roll = o[7];
        for (int c = 0; c < 3; c++) k.at[c] = o[3 + c];
        k.eye[0] = k.at[0] + r * std::cos(o[2]) * std::cos(o[1]), k.eye[1] = k.at[1] + r * std::sin(o[2]), k.eye[2] = k.at[2] + r * std::cos(o[2]) * std::sin(o[1]);
        return k;
    }
    Camera camera(float t) override {
        Camera c = in->camera(t);
        if (set.keys.empty()) return c;
        const CameraKey k = along(t);
        const float was = len(c.at - c.eye);
        c.eye = V(float(k.eye[0]), float(k.eye[1]), float(k.eye[2])), c.at = V(float(k.at[0]), float(k.at[1]), float(k.at[2]));
        c.focus *= len(c.at - c.eye) / std::max(1e-4f, was);  // what it looks at stays as sharp as it was
        c.focal = float(c.sensor * .5 / (std::tan(k.fov * M_PI / 360) * WIDE));
        c.roll = float(-k.roll * M_PI / 180);
        return c;
    }
};

// For the app: one moment, from wherever somebody wants to stand and with whatever they put there. A line comes in, a line goes out.
//     camera FRAME                                                     where the camera of the film is, and how many lights it may still get
//     set FILE                                                         other things on the set, or none with -
//     look FRAME WIDTH SAMPLES FILE [eye x y z target x y z angle lean]     a picture, from there or with the camera of the set
//     where FRAME x y [eye ...]                                        the place in the world that lies under a spot of the picture
struct Forms {                                                           // the meshes go to the chip. This is what a ray needs of them
    struct One {
        std::vector<f3> p;
        std::vector<uint32_t> i;
        f3 lo = V(1e9f), hi = V(-1e9f);
    };
    std::vector<One> all;
    Forms(const Scene &s) {
        for (auto &m : s.mesh) {
            One o;
            for (auto &x : m.p) o.p.push_back(x), o.lo = simd_min(o.lo, x), o.hi = simd_max(o.hi, x);
            for (auto k : m.i) o.i.push_back(uint32_t(k));
            all.push_back(std::move(o));
        }
    }
    bool hit(const Scene &s, const Camera &c, float x, float y, float shape, f3 &at, f3 &face) const {
        const f3 fw = unit(c.at - c.eye), rt = unit(cross(fw, V(0, 1, 0))), up = cross(rt, fw);
        const float tx = c.sensor * .5f / c.focal, sx = (2 * x - 1) * tx, sy = (1 - 2 * y) * tx / shape;
        const f3 R = rt * std::cos(c.roll) + up * std::sin(c.roll), U = up * std::cos(c.roll) - rt * std::sin(c.roll), d = unit(fw + R * sx + U * sy);
        float best = 1e9f;
        for (auto &q : s.inst) {
            if (!(q.mask & (SOLID | SKIN))) continue;
            const One &m = all[size_t(q.mesh)];
            const m4 inv = simd_inverse(q.xf);
            const f3 eye = pt(inv, c.eye), ray = dir(inv, d), a = (m.lo - 1e-5f - eye) / ray, b = (m.hi + 1e-5f - eye) / ray, lo = simd_min(a, b), hi = simd_max(a, b);
            if (std::max({lo.x, lo.y, lo.z, 0.f}) > std::min({hi.x, hi.y, hi.z, best})) continue;
            for (size_t k = 0; k + 2 < m.i.size(); k += 3) {
                const f3 A = m.p[m.i[k]], e1 = m.p[m.i[k + 1]] - A, e2 = m.p[m.i[k + 2]] - A, h = cross(ray, e2), g = eye - A;
                const float det = dot(e1, h);
                if (std::fabs(det) < 1e-20f) continue;
                const float u = dot(g, h) / det;
                if (u < 0 || u > 1) continue;
                const f3 w = cross(g, e1);
                const float v = dot(ray, w) / det, z = dot(e2, w) / det;
                if (v < 0 || u + v > 1 || z < 1e-4f || z >= best) continue;
                best = z, face = unit(dir(q.xf, cross(e1, e2)));
            }
        }
        at = c.eye + d * (best < 1e8f ? best : len(c.at - c.eye));
        if (best > 1e8f) face = -d;
        if (dot(face, d) > 0) face = -face;
        return best < 1e8f;
    }
};
inline int lens(Directed &film, Scene &s, Renderer &r, Settings o, const Forms &forms) {
    Set own = film.set;  // without the camera that a line brings along
    for (std::string line; std::getline(std::cin, line);) {
        std::stringstream in(line);
        std::string what, file;
        int f = 0;
        in >> what;
        auto view = [&] {
            CameraKey k;
            in >> k.eye[0] >> k.eye[1] >> k.eye[2] >> k.at[0] >> k.at[1] >> k.at[2] >> k.fov >> k.roll;
            film.set = own;
            if (in) film.set.keys = {k};
        };
        if (what == "set") {
            in >> std::quoted(file);
            Set next;
            if (file != "-" && !next.read(file)) printf("{\"no\":\"%s cannot be read\"}\n", file.c_str());
            else own = film.set = next, film.measure(), r.fresh(), printf("{}\n");
        } else if (what == "camera") {
            in >> f;
            const float t = std::clamp(f, 0, film.frames - 1) / film.fps;
            film.set = own;
            const Camera c = film.camera(t);
            film.pose(s, t);
            printf("{\"eye\":[%g,%g,%g],\"target\":[%g,%g,%g],\"fov\":%g,\"roll\":%g,\"seconds\":%g,\"room\":%d}\n", c.eye.x, c.eye.y, c.eye.z, c.at.x, c.at.y, c.at.z, Directed::angle(c), -c.roll * 180 / M_PI,
                film.frames / film.fps, int(LIGHTS) - int(s.light.size()) + int(own.lamps.size()));
        } else if (what == "where") {
            float x = 0, y = 0;
            in >> f >> x >> y;
            view();
            const float t = std::clamp(f, 0, film.frames - 1) / film.fps;
            film.pose(s, t);
            f3 at, face;
            const bool any = forms.hit(s, film.camera(t), x, y, 16 / 9.f, at, face);
            printf("{\"at\":[%g,%g,%g],\"face\":[%g,%g,%g],\"hit\":%s}\n", at.x, at.y, at.z, face.x, face.y, face.z, any ? "true" : "false");
        } else if (what == "look") {
            int w = 640;
            in >> f >> w >> o.spp >> std::quoted(file);
            const float t = std::clamp(f, 0, film.frames - 1) / film.fps;
            view();
            o.w = std::clamp(w, 64, 1920) & ~1, o.h = (o.w * 9 / 16) & ~1, o.seed = uint32_t(f) + 1;
            r.trace(film, s, t, o);
            r.resolve(o, true);
            GPost look = film.look(t);
            look.size.z = uint32_t(f);
            r.develop(look);
            printf(r.png(file) ? "{\"file\":\"%s\"}\n" : "{\"no\":\"Could not write %s\"}\n", file.c_str());
        } else
            printf("{\"no\":\"camera, set, where or look\"}\n");
        fflush(stdout);
    }
    return 0;
}
}  // namespace gab
