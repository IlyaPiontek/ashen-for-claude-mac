// GABRIEL · for the person who watches. See live.h.
#import <Foundation/Foundation.h>
#include "live.h"
#include <signal.h>
#include <unistd.h>
#ifndef GAB_ROOT
#define GAB_ROOT "."
#endif

namespace gab {
static NSString *place(NSString *name = @"") { return [@(GAB_ROOT "/out/.live") stringByAppendingPathComponent:name]; }
static NSFileManager *disk() { return NSFileManager.defaultManager; }
static void folder(NSString *p) { [disk() createDirectoryAtPath:p withIntermediateDirectories:YES attributes:nil error:nil]; }
static NSArray<NSString *> *list(NSString *p) {
    return [([disk() contentsOfDirectoryAtPath:p error:nil] ?: @[]) sortedArrayUsingSelector:@selector(compare:)];
}
static bool put(NSString *path, NSDictionary *d) {
    NSData *j = [NSJSONSerialization dataWithJSONObject:d options:NSJSONWritingSortedKeys | NSJSONWritingWithoutEscapingSlashes error:nil];
    return j && [j writeToFile:path options:NSDataWritingAtomic error:nil];
}
static NSNumber *neat(double x) { return @(std::isfinite(x) ? std::round(x * 1e5) / 1e5 : 0); }

Live::Live(const std::string &f, const std::string &what, bool yes) : film(f), doing(what) {
    const char *e = getenv("GAB_LIVE");
    on = yes && !(e && *e == '0');
    if (!on) return;
    @autoreleasepool {
        folder(place());
        for (NSString *n in list(place())) {  // left behind by one that was killed
            const pid_t p = pid_t(n.intValue);
            if (p > 0 && kill(p, 0) && errno == ESRCH) [disk() removeItemAtPath:place(n) error:nil];
        }
        me = place([NSString stringWithFormat:@"%d", getpid()]).UTF8String;
        say();
    }
}
Live::~Live() {
    if (!on) return;
    @autoreleasepool {
        [disk() removeItemAtPath:@((me + ".json").c_str()) error:nil];
        [disk() removeItemAtPath:@((me + ".jpg").c_str()) error:nil];
    }
}
void Live::say() {
    @autoreleasepool {
        put(@((me + ".json").c_str()), @{
            @"film" : @(film.c_str()), @"doing" : @(doing.c_str()), @"frame" : @(at), @"done" : @(done), @"total" : @(total),
            @"left" : neat(left), @"picture" : @(pictured), @"time" : neat(NSDate.date.timeIntervalSince1970)
        });
    }
}
void Live::now(const std::string &what, int n) {
    doing = what, total = n;
    if (on) say();
}
bool Live::due() const { return on && gab::now() - shown >= 1; }
void Live::frame(Renderer &r, int f, int n, double rest) {
    if (!on) return;
    const std::string fresh = me + ".new.jpg";
    if (r.png(fresh) && !rename(fresh.c_str(), (me + ".jpg").c_str())) pictured = true;
    at = f, done = n, left = rest, shown = gab::now();
    say();
}
void Live::keep(Renderer &r, float f, const Settings &o, float fps, const std::string &file) {
    if (!on) return;
    @autoreleasepool {
        NSString *past = place(@"past");
        folder(past);
        NSString *stem = [past stringByAppendingPathComponent:[NSString stringWithFormat:@"%.0f-%s-%04d", NSDate.date.timeIntervalSince1970 * 1e3, film.c_str(), int(f)]];
        NSMutableDictionary *d = [@{
            @"film" : @(film.c_str()), @"frame" : neat(f), @"fps" : neat(fps), @"width" : @(o.w), @"height" : @(o.h), @"samples" : @(o.spp),
            @"file" : @(file.c_str())
        } mutableCopy];
        if (o.look) {  // the inspection camera: without it nobody finds the spot again
            d[@"eye"] = @[ neat(o.view.eye.x), neat(o.view.eye.y), neat(o.view.eye.z) ];
            d[@"at"] = @[ neat(o.view.at.x), neat(o.view.at.y), neat(o.view.at.z) ];
            d[@"focal"] = neat(o.view.focal);
        }
        // the note first: whoever sees the picture finds it
        if (put([stem stringByAppendingString:@".json"], d)) r.png([stem stringByAppendingString:@".jpg"].UTF8String);
        NSArray *all = [list(past) filteredArrayUsingPredicate:[NSPredicate predicateWithFormat:@"self ENDSWITH '.jpg'"]];
        for (NSInteger k = 0; k + 300 < NSInteger(all.count); k++)
            for (NSString *e in @[ @"jpg", @"json" ])
                [disk() removeItemAtPath:[past stringByAppendingPathComponent:[[all[k] stringByDeletingPathExtension] stringByAppendingPathExtension:e]] error:nil];
    }
}

int hear() {
    if (const char *e = getenv("GAB_EARS"); e && *e == '0') return 0;  // nobody reads what this command prints
    int n = 0;
    @autoreleasepool {
        folder(place(@"heard"));
        for (NSString *name in list(place(@"said"))) {
            if (![name hasSuffix:@".json"]) continue;
            NSString *mine = [place(@"heard") stringByAppendingPathComponent:name];
            // two agents at once: the rename decides who gets it
            if (rename([place(@"said") stringByAppendingPathComponent:name].fileSystemRepresentation, mine.fileSystemRepresentation)) continue;
            NSData *raw = [NSData dataWithContentsOfFile:mine];
            NSDictionary *d = raw ? [NSJSONSerialization JSONObjectWithData:raw options:0 error:nil] : nil;
            NSString *about = [d isKindOfClass:NSDictionary.class] ? d[@"about"] : nil, *says = about ? d[@"says"] : nil;
            if (![about isKindOfClass:NSString.class] || ![says isKindOfClass:NSString.class]) continue;
            printf("%s\n  %s: %s\n", n ? "" : "THE PERSON WATCHING SAID SOMETHING. Do this first.", about.UTF8String, says.UTF8String);
            n++;
        }
        fflush(stdout);
    }
    return n;
}

static const char *surface(uint32_t tex) {
    static const char *w[] = {"plain", "oak", "ash wood", "steel", "eggshell", "porcelain", "paint", "tile", "metal", "stripes", "plaster",
        "board", "leaf", "enamel", "floor", "glaze", "clay", "feather vane", "split wood"};
    return tex < sizeof w / sizeof *w ? w[tex] : "";
}
int pick(Film &film, Scene &s, float frame, float x, float y, const Settings &o) {
    const float t = frame / film.fps;
    film.pose(s, t);
    const Camera c = o.look ? o.view : film.camera(t);
    // the same frame of reference as viewOf in gabriel.mm, through the middle of the lens
    const f3 fw = unit(c.at - c.eye), rt = unit(cross(fw, V(0, 1, 0))), up = cross(rt, fw);
    const float tx = c.sensor * .5f / c.focal, sx = (2 * x - 1) * tx, sy = (1 - 2 * y) * tx * o.h / o.w;
    const f3 R = rt * std::cos(c.roll) + up * std::sin(c.roll), U = up * std::cos(c.roll) - rt * std::sin(c.roll);
    const f3 d = unit(fw + R * sx + U * sy);
    struct Hit {
        float t = 1e9f;
        int inst = -1;
        size_t tri = 0;
    } hit[2];  // the first thing, and the first one that is not glass
    std::vector<std::array<f3, 2>> box(s.mesh.size(), {V(1e9f), V(-1e9f)});
    for (size_t k = 0; k < box.size(); k++)
        for (f3 p : s.mesh[k].p) box[k][0] = simd_min(box[k][0], p), box[k][1] = simd_max(box[k][1], p);
    for (size_t j = 0; j < s.inst.size(); j++) {
        const Inst &q = s.inst[j];
        if (!(q.mask & (SOLID | GLASS | SKIN))) continue;
        const Mesh &m = s.mesh[q.mesh];
        const m4 inv = simd_inverse(q.xf);
        const f3 eye = pt(inv, c.eye), ray = dir(inv, d);  // not made a unit again: distances stay those of the world
        const f3 a = (box[q.mesh][0] - 1e-5f - eye) / ray, b = (box[q.mesh][1] + 1e-5f - eye) / ray;
        const f3 lo = simd_min(a, b), hi = simd_max(a, b);
        const float in = std::max({lo.x, lo.y, lo.z, 0.f}), out = std::min({hi.x, hi.y, hi.z});
        const bool glass = q.mask & GLASS;
        if (in > out || in > hit[1].t) continue;
        for (size_t k = 0; k < m.i.size(); k += 3) {
            const f3 A = m.p[m.i[k]], e1 = m.p[m.i[k + 1]] - A, e2 = m.p[m.i[k + 2]] - A, h = cross(ray, e2), g = eye - A;
            const float det = dot(e1, h);
            if (std::fabs(det) < 1e-20f) continue;
            const float u = dot(g, h) / det;
            if (u < 0 || u > 1) continue;
            const f3 w = cross(g, e1);
            const float v = dot(ray, w) / det, z = dot(e2, w) / det;
            if (v < 0 || u + v > 1 || z < 1e-4f) continue;
            for (int n = glass ? 0 : 1; n >= 0; n--)
                if (z < hit[n].t) hit[n] = {z, int(j), k / 3};
        }
    }
    @autoreleasepool {
        auto tell = [&](const Hit &h) -> NSMutableDictionary * {
            if (h.inst < 0) return nil;
            const Mesh &m = s.mesh[s.inst[h.inst].mesh];
            const uint8_t mat = h.tri < m.m.size() ? m.m[h.tri] : m.mat;
            const f3 p = c.eye + d * h.t;
            return [@{
                @"thing" : @(m.name.c_str()), @"surface" : @(mat < s.mat.size() ? s.mat[mat].tex.z & 16 ? "solid glass" : surface(s.mat[mat].tex.x) : ""), @"material" : @(mat),
                @"mesh" : @(s.inst[h.inst].mesh), @"number" : @(s.inst[h.inst].id), @"at" : @[ neat(p.x), neat(p.y), neat(p.z) ], @"away" : neat(h.t)
            } mutableCopy];
        };
        NSMutableDictionary *r = tell(hit[0]) ?: [@{} mutableCopy];
        if (hit[0].inst != hit[1].inst)
            if (NSDictionary *b = tell(hit[1])) r[@"behind"] = b;
        NSData *j = [NSJSONSerialization dataWithJSONObject:r options:NSJSONWritingSortedKeys error:nil];
        printf("%.*s\n", int(j.length), (const char *)j.bytes);
    }
    return 0;
}
}  // namespace gab
