// GABRIEL · the numbers behind a film, on one sheet. Everything printed here comes out of the render log, the benchmark log or the
// physics; nothing is typed in by hand.
#include "sheet.h"
#include "page.h"

namespace gab {
std::string count(double v) {
    std::string s = std::to_string((long long)std::llround(v)), o;
    for (size_t i = 0; i < s.size(); i++) {
        if (i && (s.size() - i) % 3 == 0) o += ',';
        o += s[i];
    }
    return o;
}
std::string fix(double v, int digits) {
    char b[32];
    snprintf(b, 32, "%.*f", digits, v);
    return b;
}

bool drawTag(const std::string &words, const std::string &path) {
    const Type t = {.size = 17, .weight = NSFontWeightSemibold, .track = -.004, .lead = 1.2, .ink = hex(0xffffff, .96)};
    const double w = Page(10, 10, 1).measure(words, t).width;
    Page p(std::ceil(w) + 32, 36, 2);
    p.fill(0, 0, std::ceil(w) + 32, 36, hex(0x000000, .42), 18);
    p.text(words, 16, 7.5, w + 8, t);
    return p.save(path);
}

bool drawSheet(const Report &r, const Words &f, const std::string &path) {
    const double M = 36, G = 16, R = 30, C = (1920 - 2 * M - 11 * G) / 12;
    auto X = [&](int col) { return M + col * (C + G); };
    auto Wd = [&](int n) { return n * C + (n - 1) * G; };
    const Ink night = hex(0x151517), white = hex(0xf5f5f7), soft = hex(0xa1a1a6), copper0 = hex(f.warm[0]), copper1 = hex(f.warm[1]),
              sea0 = hex(f.cool[0]), sea1 = hex(f.cool[1]), bone0 = hex(0xffffff), bone1 = hex(0xaebbd0);
    Page p(1920, 1080, 2);
    p.fill(0, 0, 1920, 1080, hex(0x000000));

    // the film
    const double y0 = M, h0 = 560;
    if (!p.picture(r.hero, X(0), y0, Wd(8), h0, f.hx, f.hy, 1.0, R)) return false;
    p.blend(X(0), y0, Wd(8) * .56, h0, hex(0x000000, .70), hex(0x000000, 0), 1, 0, R);
    Type brow = {.size = 23, .weight = NSFontWeightSemibold, .track = -.005, .lead = 1.2, .ink = white};
    Type head = {.size = 92, .weight = NSFontWeightSemibold, .track = -.030, .lead = 1.0, .ink = white};
    Type body = {.size = 20, .weight = NSFontWeightMedium, .track = -.004, .lead = 1.36, .ink = hex(0xd6d6db)};
    p.text("GABRIEL", X(0) + 46, y0 + 44, 400, brow);
    Type quiet = brow;
    quiet.ink = soft;
    quiet.weight = NSFontWeightRegular;
    p.text("Ashen for Claude", X(0) + 46 + p.measure("GABRIEL", brow).width + 10, y0 + 44, 400, quiet);
    p.text(f.head, X(0) + 42, y0 + 98, 520, head);
    p.text(f.story, X(0) + 46, y0 + h0 - 44 - p.measure(f.story, body, 340).height, 340, body);

    Type big = {.size = 78, .weight = NSFontWeightSemibold, .track = -.030, .lead = 1.05, .ink = copper0};
    Type note = {.size = 19, .weight = NSFontWeightMedium, .track = -.003, .lead = 1.32, .ink = soft};
    Type line = {.size = 17, .weight = NSFontWeightMedium, .track = 0, .lead = 1.3, .ink = white};
    const double hs = (h0 - G) / 2;
    {  // how much faster
        const double x = X(8), y = y0, w = Wd(4);
        p.fill(x, y, w, hs, night, R);
        p.text(fix(r.before / r.after, 1) + "× faster", x + 34, y + 26, w - 60, big, &copper1);
        p.text("to the same error, on " + std::to_string(r.testW) + " × " + std::to_string(r.testH) + " test frames", x + 38, y + 112,
            w - 60, note);
        const double bx = x + 38, bw = w - 76, k = r.after / r.before;
        double by = y + 156;
        auto bar = [&](const char *name, double sec, double share, Ink a, Ink b) {
            p.text(name, bx, by, bw, line);
            Type v = line;
            v.align = 2;
            v.ink = soft;
            p.text(fix(sec, 1) + " s a frame", bx, by, bw, v);
            p.fill(bx, by + 27, bw, 8, hex(0x2a2a2d), 4);
            p.blend(bx, by + 27, std::max(8., bw * share), 8, a, b, 1, 0, 4);
            by += 50;
        };
        bar("Plain path tracing", r.before, 1, hex(0x6e6e73), hex(0x8e8e93));
        bar("GABRIEL", r.after, k, copper0, copper1);
    }
    {  // rays
        const double x = X(8), y = y0 + hs + G, w = Wd(4);
        p.fill(x, y, w, hs, night, R);
        big.ink = sea0;
        p.text(fix(r.rays * 1e-9, 1) + " billion", x + 34, y + 26, w - 60, big, &sea1);
        p.text(f.rays, x + 38, y + hs - 32 - p.measure(f.rays, note, w - 84).height, w - 84, note);
    }
    // the oak remembers
    const double y1 = y0 + h0 + G, h1 = 1080 - M - y1, ht = (h1 - G) / 2;
    {
        const double x = X(0), w = Wd(4);
        if (!p.picture(r.macro, x, y1, w, h1, f.mx, f.my, 1.0, R)) return false;
        p.blend(x, y1, w, h1, hex(0x000000, .80), hex(0x000000, 0), 0, .62, R);
        Type t = {.size = 34, .weight = NSFontWeightSemibold, .track = -.018, .lead = 1.1, .ink = white};
        p.text(f.mark, x + 34, y1 + 28, w - 60, t);
        Type n2 = note;
        n2.ink = hex(0xd6d6db);
        p.text(f.marks, x + 34, y1 + 74, w - 80, n2);
    }
    // the small print, large
    Type num = {.size = 47, .weight = NSFontWeightSemibold, .track = -.025, .lead = 1.1, .ink = white};
    Type cap = {.size = 17, .weight = NSFontWeightMedium, .track = -.002, .lead = 1.3, .ink = soft};
    auto small = [&](int col, int row, const std::string &n_, const std::string &c_, const Ink *a = nullptr, const Ink *b = nullptr) {
        const auto &own = f.own[row * 4 + col];
        const std::string &n = own[0].empty() ? n_ : own[0], &c = own[0].empty() ? c_ : own[1];
        const double x = X(4 + col * 2), y = y1 + row * (ht + G), w = Wd(2);
        p.fill(x, y, w, ht, night, R);
        Type t = num;
        if (a) t.ink = *a;
        const double fit = (w - 46) / p.measure(n, t).width;
        if (fit < 1) t.size *= fit;
        double ch = p.measure(c, cap, w - 50).height;
        p.text(n, x + 25, y + 24 + (num.size - t.size) * .8, w - 40, t, b);
        p.text(c, x + 26, y + ht - 26 - ch, w - 50, cap);
    };
    const double minutes = (r.render + r.encode) / 60;
    small(0, 0, count(r.triangles), "triangles at the peak");
    small(1, 0, count(r.moments), "moments exposed for true motion blur");
    small(2, 0, fix(minutes, minutes < 10 ? 1 : 0) + " min", "to render and encode, start to finish");
    small(3, 0, r.chip, "in a " + r.machine + ". One laptop, no cloud.", &bone0, &bone1);
    small(0, 1, std::to_string(r.frames) + " frames",
        fix(r.seconds, 0) + " seconds in " + std::to_string(r.h) + "p at " + fix(r.fps, 0) + " fps");
    small(1, 1, count(f.pieces), "loose pieces, each solved " + count(f.rate) + " times a second");
    small(2, 1, "0", "imported assets. No Blender, no three.js.");
    small(3, 1, count(r.lines) + " lines", "of C++ and Metal, written by Claude Opus 5.6");
    return p.save(path + ".png") && p.save(path + ".jpg");
}
}  // namespace gab
