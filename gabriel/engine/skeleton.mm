// GABRIEL · the skeleton of a film. See skeleton.h.
#import <Foundation/Foundation.h>
#include "skeleton.h"
#include <fstream>
#include <map>
#include <unordered_map>

namespace gab {
namespace {
constexpr float WIDE = 480;  // everything is measured in pixels of a picture this wide: a phone, held upright

struct Box {
    f3 lo = V(1e9f), hi = V(-1e9f);
    f3 corner(int k) const { return V(k & 1 ? hi.x : lo.x, k & 2 ? hi.y : lo.y, k & 4 ? hi.z : lo.z); }
};
struct Eye {  // the lens as one mesh sees it, in its own coordinates
    f3 p, fw;
    float px;  // metres of the mesh a pixel covers, for every metre away
};
struct Way {
    int mesh = 0, shape = 0, last = -2;
    uint32_t id = 0;
    bool glass = false, moves = false;
    float size = 0;  // the largest it ever gets in the picture, pixels
    std::vector<int> span;
    std::vector<std::pair<int, m4>> key, wait;  // wait: seen, but not known yet whether a straight line will do
    std::vector<float> slack;
    std::vector<Eye> eyes;
};

f3 rowed(const m4 &a, const m4 &b, float w, f3 p) { return pt(a, p) * (1 - w) + pt(b, p) * w; }

// Corners that fall into one cell become one. The cells are small where the lens gets close, and where the corner goes is decided by the
// planes that meet there (Lindstrom 2000), so that edges stay edges.
struct Lean {
    std::vector<f3> p;
    std::vector<uint32_t> i;
};
struct Cell {
    double a[6] = {}, b[3] = {};
    f3 sum = V(0), side = V(0);
    float n = 0, size = 0;
};
Lean lean(const Mesh &m, const Box &box, const std::vector<Eye> &eyes, float pixels) {
    const f3 ext = box.hi - box.lo;
    const float span = std::max({ext.x, ext.y, ext.z, 1e-6f});
    constexpr int B = 24;  // blocks along the longest side: how fine is asked once for each
    std::vector<int8_t> level(B * B * B, 127);
    auto blockOf = [&](f3 p) {
        const f3 q = (p - box.lo) / span * float(B);
        auto c = [](float x) { return std::clamp(int(x), 0, B - 1); };
        return c(q.x) + B * (c(q.y) + B * c(q.z));
    };
    const float half = span / B * .87f;
    std::vector<f3> lies(B * B * B, V(0));  // which way each block faces: a flat one needs no fine cells
    std::vector<float> much(B * B * B, 0);
    for (size_t k = 0; k + 2 < m.i.size(); k += 3) {
        const f3 A = m.p[m.i[k]], n = cross(m.p[m.i[k + 1]] - A, m.p[m.i[k + 2]] - A);
        const int b = blockOf(A);
        lies[b] += n, much[b] += len(n);
    }
    auto ask = [&](int b) {
        const f3 c = box.lo + V(b % B + .5f, b / B % B + .5f, b / B / B + .5f) * (span / B);
        float fine = span * .66f;
        for (const Eye &e : eyes) {
            const f3 to = c - e.p;
            const float d = std::max(len(to) - half, half * .15f), away = dot(to, e.fw) < -half ? 4 : 1;
            fine = std::min(fine, d * e.px * pixels * away);
        }
        const float flat = much[b] > 0 ? len(lies[b]) / much[b] : 0;
        fine *= flat > .99995f ? 8 : flat > .9995f ? 4 : flat > .998f ? 2 : 1;
        return int8_t(std::clamp(int(std::floor(std::log2(std::max(fine, span / 400) / span))), -9, -1));
    };
    std::unordered_map<uint64_t, uint32_t> at;
    std::vector<Cell> cell;
    std::vector<uint32_t> to(m.p.size());
    for (size_t k = 0; k < m.p.size(); k++) {
        const int b = blockOf(m.p[k]);
        if (level[b] == 127) level[b] = ask(b);
        const float z = std::ldexp(span, level[b]);
        const f3 q = (m.p[k] - box.lo) / z;
        const uint64_t key = uint64_t(-level[b]) << 57 | uint64_t(q.x + .5f) << 38 | uint64_t(q.y + .5f) << 19 | uint64_t(q.z + .5f);
        auto [it, fresh] = at.try_emplace(key, uint32_t(cell.size()));
        const f3 side = k < m.n.size() ? m.n[k] : V(0);
        if (fresh) cell.emplace_back().side = side;
        else if (dot(side, cell[it->second].side) < -.3f) {  // the other side of a thin wall stays a wall of its own
            std::tie(it, fresh) = at.try_emplace(key | 1ull << 63, uint32_t(cell.size()));
            if (fresh) cell.emplace_back().side = side;
        }
        Cell &c = cell[to[k] = it->second];
        c.sum += m.p[k], c.n++, c.size = z;
    }
    Lean r;
    std::unordered_map<uint64_t, uint32_t> had;
    for (size_t k = 0; k + 2 < m.i.size(); k += 3) {
        const f3 A = m.p[m.i[k]], n2 = cross(m.p[m.i[k + 1]] - A, m.p[m.i[k + 2]] - A);
        const float area = len(n2);
        const uint32_t c[3] = {to[m.i[k]], to[m.i[k + 1]], to[m.i[k + 2]]};
        if (area > 0)
            for (int e = 0; e < 3; e++) {
                Cell &q = cell[c[e]];
                const f3 n = n2 / area, o = q.sum / q.n;
                const double d = dot(n, A - o), w = area;
                q.a[0] += w * n.x * n.x, q.a[1] += w * n.x * n.y, q.a[2] += w * n.x * n.z, q.a[3] += w * n.y * n.y;
                q.a[4] += w * n.y * n.z, q.a[5] += w * n.z * n.z;
                q.b[0] += w * d * n.x, q.b[1] += w * d * n.y, q.b[2] += w * d * n.z;
            }
        if (c[0] == c[1] || c[1] == c[2] || c[0] == c[2]) continue;
        uint32_t o[3] = {c[0], c[1], c[2]};  // the same triangle twice is one, whichever way round
        std::sort(o, o + 3);
        if (!had.try_emplace((uint64_t(o[0]) * 0x9E3779B97F4A7C15ull ^ o[1]) * 0xC2B2AE3D27D4EB4Full ^ o[2], 1).second) continue;
        r.i.insert(r.i.end(), c, c + 3);
    }
    std::vector<uint32_t> name(cell.size(), ~0u);
    for (uint32_t &k : r.i) {
        if (name[k] == ~0u) {
            const Cell &c = cell[k];
            const double t = c.a[0] + c.a[3] + c.a[5], e = t * .02 + 1e-30;  // a little pull to the middle, where the planes do not decide
            const double a = c.a[0] + e, b = c.a[1], d = c.a[2], f = c.a[3] + e, g = c.a[4], h = c.a[5] + e;
            const double A = f * h - g * g, B2 = d * g - b * h, C = b * g - d * f, det = a * A + b * B2 + d * C;
            f3 x = V(0);
            if (std::fabs(det) > 0)
                x = V(float((A * c.b[0] + B2 * c.b[1] + C * c.b[2]) / det), float((B2 * c.b[0] + (a * h - d * d) * c.b[1] + (b * d - a * g) * c.b[2]) / det),
                    float((C * c.b[0] + (b * d - a * g) * c.b[1] + (a * f - b * b) * c.b[2]) / det));
            const float far = len(x), most = c.size * .75f;
            if (!(far <= most)) x = std::isfinite(far) && far > 0 ? x * (most / far) : V(0);
            name[k] = uint32_t(r.p.size());
            r.p.push_back(simd_clamp(c.sum / c.n + x, box.lo, box.hi));
        }
        k = name[k];
    }
    return r;
}

template <class T> NSString *coded(const std::vector<T> &v) {
    return [[NSData dataWithBytes:v.data() length:v.size() * sizeof(T)] base64EncodedStringWithOptions:0];
}
NSNumber *neat(double x) { return @(std::isfinite(x) ? std::round(x * 1e6) / 1e6 : 0); }
NSArray *neat(f3 p) { return @[ neat(p.x), neat(p.y), neat(p.z) ]; }
}  // namespace

int skeleton(Film &film, Scene &s, const std::string &path, int triangles) {
    const double t0 = now();
    std::vector<Box> box(s.mesh.size());
    for (size_t k = 0; k < box.size(); k++)
        for (f3 p : s.mesh[k].p) box[k].lo = simd_min(box[k].lo, p), box[k].hi = simd_max(box[k].hi, p);

    // the whole film once: where the camera goes, where everything goes
    std::vector<Camera> cam;
    std::map<std::pair<uint64_t, uint32_t>, Way> all;
    const int hop = std::max(1, film.frames / 160);  // how fine a shape must be is asked this often
    for (int f = 0; f < film.frames; f++) {
        const float t = f / film.fps;
        film.pose(s, t);
        const Camera c = film.camera(t);
        cam.push_back(c);
        const f3 fw = unit(c.at - c.eye);
        const float px = c.sensor / c.focal / WIDE;
        std::unordered_map<int, uint32_t> nth;
        for (const Inst &q : s.inst) {
            if (!(q.mask & (SOLID | GLASS | SKIN)) || s.mesh[q.mesh].i.empty()) continue;
            const Box &b = box[q.mesh];
            const f3 mid = pt(q.xf, (b.lo + b.hi) * .5f);
            const float r = len(pt(q.xf, b.hi) - mid), d = len(mid - c.eye);
            if (!(r > 0) || !std::isfinite(d)) continue;
            Way &k = all[q.id ? std::pair{uint64_t(q.id) << 32, uint32_t(q.mesh)} : std::pair{uint64_t(q.mesh), nth[q.mesh]++}];
            const bool seen = dot(mid - c.eye, fw) > -r;
            if (seen) k.size = std::max(k.size, 2 * r / (std::max(d - r, r * .05f) * px));
            if ((f % hop == 0 || k.eyes.empty()) && (seen || d < r)) {
                const m4 inv = simd_inverse(q.xf);
                k.eyes.push_back({pt(inv, c.eye), unit(dir(inv, fw)), px});
            }
            // a straight line from the last key to here must pass everything in between
            const float slack = std::max(d - r, r * .1f) * px * .7f;
            if (k.last != f - 1) {
                if (!k.wait.empty()) k.key.push_back(k.wait.back());
                k.wait.clear(), k.slack.clear();
                if (k.last >= 0) k.span.push_back(k.last + 1);
                k.span.push_back(f);
                k.mesh = q.mesh, k.id = q.id, k.glass = q.mask & GLASS && !(q.mask & (SOLID | SKIN));
                k.key.push_back({f, q.xf});
            } else {
                const auto &[f0, a] = k.key.back();
                bool fits = k.wait.size() < 96;
                for (size_t j = 0; fits && j < k.wait.size(); j++)
                    for (int e = 0; fits && e < 8; e++)
                        fits = len(rowed(a, q.xf, float(k.wait[j].first - f0) / (f - f0), b.corner(e)) - pt(k.wait[j].second, b.corner(e))) <= k.slack[j];
                if (!fits) {
                    // one that stands still needs two keys, however long: its first and its last
                    const auto last = k.wait.back();
                    bool still = k.wait.size() >= 96;
                    for (int e = 0; still && e < 8; e++) still = len(pt(a, b.corner(e)) - pt(q.xf, b.corner(e))) <= slack;
                    if (still) k.wait = {last}, k.slack = {k.slack.back()};
                    else k.key.push_back(last), k.wait.clear(), k.slack.clear();
                }
                k.wait.push_back({f, q.xf}), k.slack.push_back(slack);
            }
            k.last = f;
        }
    }
    std::vector<Way> thing;
    for (auto &[_, k] : all) {
        if (!k.wait.empty()) k.key.push_back(k.wait.back());
        k.span.push_back(k.last + 1);
        for (auto &w : k.key)
            for (int e = 0; e < 8 && !k.moves; e++) k.moves = len(pt(w.second, box[k.mesh].corner(e)) - pt(k.key[0].second, box[k.mesh].corner(e))) > 1e-4f * len(box[k.mesh].hi - box[k.mesh].lo) + 1e-6f;
        if (!k.moves && k.span.size() == 2) k.key.resize(1);
        if (k.size >= 2) thing.push_back(std::move(k));  // smaller than two pixels all film long: dust
    }
    std::stable_sort(thing.begin(), thing.end(), [](auto &a, auto &b) { return a.size > b.size; });
    size_t keys = 0, n = 0;
    while (n < thing.size() && n < 6000 && keys + thing[n].key.size() < 120000) keys += thing[n++].key.size();
    const size_t left = thing.size() - n;
    thing.resize(n);

    // The shapes, coarser and coarser until the picture is light enough. Things made alike share one, but not the hero with the crowd behind:
    // whatever gets four times as large in the picture has a finer one.
    std::vector<int> used;
    std::vector<std::vector<Eye>> eyes;
    std::map<std::pair<int, int>, int> number;
    for (auto &k : thing) {
        const auto [it, fresh] = number.try_emplace({k.mesh, int(std::log2(k.size) / 2)}, int(used.size()));
        if (fresh) used.push_back(k.mesh), eyes.emplace_back();
        k.shape = it->second;
        if (auto &e = eyes[k.shape]; e.size() < 2000) e.insert(e.end(), k.eyes.begin(), k.eyes.end());
    }
    std::vector<Lean> shape(used.size());
    std::vector<float> pixels(used.size(), 2);  // how wide a cell may be in the picture
    std::vector<char> stale(used.size(), 1), done(used.size());
    std::vector<int> crowd(used.size());  // how many of it there are at once
    {
        std::vector<std::vector<int>> step(used.size(), std::vector<int>(film.frames + 1));
        for (auto &k : thing)
            for (size_t j = 0; j < k.span.size(); j++) step[k.shape][k.span[j]] += j % 2 ? -1 : 1;
        for (size_t j = 0; j < used.size(); j++)
            for (int z = 0, sum = 0; z <= film.frames; z++) crowd[j] = std::max(crowd[j], sum += step[j][z]);
    }
    size_t drawn = 0;
    for (int go = 0; go < 12; go++) {
        Lean *to = shape.data();  // a block copies what it catches
        const Scene *S = &s;
        const auto *U = used.data();
        const auto *X = box.data();
        const auto *E = eyes.data();
        const float *P = pixels.data();
        const char *old = stale.data();
        char *D = done.data();
        dispatch_apply(used.size(), DISPATCH_APPLY_AUTO, ^(size_t j) {
            if (!old[j]) return;
            Lean q = lean(S->mesh[U[j]], X[U[j]], E[j], P[j]);
            if (q.i.size() < 3 * 60 && q.i.size() < to[j].i.size()) D[j] = 1;  // any coarser, and nobody would know what it is
            else to[j] = std::move(q);
        });
        std::vector<long> step(film.frames + 1);  // what comes and goes, summed up: the fullest picture counts, and the file
        double kept = 0, all = 0;
        for (size_t j = 0; j < used.size(); j++) kept += shape[j].i.size() / 3, all += double(shape[j].i.size() / 3) * crowd[j];
        for (auto &k : thing)
            for (size_t j = 0; j < k.span.size(); j++) step[k.span[j]] += (j % 2 ? -1 : 1) * long(shape[k.shape].i.size() / 3);
        long sum = 0, full = 0;
        for (long z : step) full = std::max(full, sum += z);
        drawn = size_t(full);
        const double a = double(full) / triangles, b = kept / (triangles * .42);
        if (std::max(a, b) <= 1.03) break;
        // everybody may take the same share. Whoever takes more gets coarser, the others stay as they are
        std::vector<double> cost(used.size()), by;
        for (size_t j = 0; j < used.size(); j++) {
            const double n = shape[j].i.size() / 3;
            by.push_back(cost[j] = std::max(a > 1 ? n * crowd[j] / all * a : 0, b > 1 ? n / kept * b : 0));
        }
        std::sort(by.begin(), by.end());
        double rest = 1, share = 0;
        for (size_t j = 0; j < by.size(); j++) {
            share = rest / double(by.size() - j);
            if (by[j] > share) break;
            rest -= by[j];
        }
        for (size_t j = 0; j < used.size(); j++)
            if ((stale[j] = !done[j] && cost[j] > share)) pixels[j] *= std::clamp(float(std::sqrt(cost[j] / share)), 1.1f, 3.f);
    }

    // the cuts: from one picture to the next the lens turns or jumps far more than before and after
    std::vector<int> cuts;
    auto leap = [&](int f) {
        const Camera &a = cam[f - 1], &b = cam[f];
        const float away = std::min(len(a.at - a.eye), len(b.at - b.eye));
        return len(b.eye - a.eye) / away + len(unit(b.at - b.eye) - unit(a.at - a.eye));
    };
    for (int f = 1; f < film.frames; f++) {
        const float now = leap(f), near = std::max(f > 1 ? leap(f - 1) : 0, f + 1 < film.frames ? leap(f + 1) : 0);
        if (now > .12f && now > 5 * near) cuts.push_back(f);
    }

    @autoreleasepool {
        std::vector<float> lens, xf;
        for (const Camera &c : cam)
            for (float x : {c.eye.x, c.eye.y, c.eye.z, c.at.x, c.at.y, c.at.z, c.roll, c.focal, c.sensor, c.focus, c.fstop}) lens.push_back(x);
        std::vector<uint16_t> at;
        NSMutableArray *M = [NSMutableArray array], *T = [NSMutableArray array], *C = [NSMutableArray array];
        for (size_t j = 0; j < used.size(); j++) {
            const Box &b = box[used[j]];
            const f3 z = simd_max(b.hi - b.lo, V(1e-9f));
            std::vector<uint16_t> p;
            for (f3 q : shape[j].p)
                for (int e = 0; e < 3; e++) p.push_back(uint16_t(std::lround(sat((q[e] - b.lo[e]) / z[e]) * 65535)));
            const Mesh &m = s.mesh[used[j]];
            const uint8_t mat = m.m.empty() ? m.mat : m.m[0];
            [M addObject:@{@"name" : @(m.name.c_str()), @"lo" : neat(b.lo), @"size" : neat(z), @"p" : coded(p), @"i" : coded(shape[j].i),
                @"glass" : @(mat < s.mat.size() && s.mat[mat].tex.z & 16 ? 1 : 0)}];
        }
        for (auto &k : thing) {
            NSMutableArray *sp = [NSMutableArray array];
            for (int f : k.span) [sp addObject:@(f)];
            [T addObject:@{@"m" : @(k.shape), @"id" : @(k.id), @"k" : @[ @(at.size()), @(k.key.size()) ], @"s" : sp, @"moves" : @(k.moves ? 1 : 0), @"glass" : @(k.glass ? 1 : 0)}];
            for (auto &[f, x] : k.key) {
                at.push_back(uint16_t(f));
                for (int r = 0; r < 3; r++)
                    for (int c = 0; c < 4; c++) xf.push_back(x.columns[c][r]);
            }
        }
        for (int f : cuts) [C addObject:@(f)];
        NSData *out = [NSJSONSerialization dataWithJSONObject:@{
            @"v" : @1, @"film" : @(film.name.c_str()), @"title" : @(film.title.c_str()), @"frames" : @(film.frames), @"fps" : neat(film.fps),
            @"aspect" : neat(1920. / 1080), @"cuts" : C, @"cam" : coded(lens), @"mesh" : M, @"thing" : T, @"at" : coded(at), @"xf" : coded(xf)
        } options:NSJSONWritingSortedKeys | NSJSONWritingWithoutEscapingSlashes error:nil];
        out = [NSJSONSerialization dataWithJSONObject:@{@"v" : @1, @"z" : [[out compressedDataUsingAlgorithm:NSDataCompressionAlgorithmZlib error:nil] base64EncodedStringWithOptions:0]} options:0 error:nil];
        if (![out writeToFile:@(path.c_str()) options:NSDataWritingAtomic error:nil]) {
            fprintf(stderr, "could not write %s\n", path.c_str());
            return 1;
        }
        size_t tris = 0, moving = 0;
        for (auto &q : shape) tris += q.i.size() / 3;
        for (auto &k : thing) moving += k.moves;
        printf("%s · %.1f MB · %d frames, %zu shots · %zu things, %zu of them move, %zu keys · %zu shapes, %zu triangles, %zu in a picture at most · %zu small ones left out · %.1f s\n",
            path.c_str(), out.length / 1e6, film.frames, cuts.size() + 1, thing.size(), moving, at.size(), used.size(), tris, drawn, left, now() - t0);
    }
    return 0;
}
}  // namespace gab
