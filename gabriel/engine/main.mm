// GABRIEL · command line. One binary per film; `./gabriel` in the repo root builds and calls it.
#import <Foundation/Foundation.h>
#include "skeleton.h"
#include "gabriel.h"
#include "live.h"
#include "prints.h"
#include "sheet.h"
#include <fstream>
#include <map>
#include <numeric>
#include <sstream>
#include <compression.h>
#include <sys/stat.h>
#include <unistd.h>
using namespace gab;
#ifndef GAB_ROOT
#define GAB_ROOT "."
#endif
constexpr double CLEAN = .0026;  // the noise left in a finished frame of The Stubborn Egg with its 64 samples. Cleaner than that is time wasted
constexpr int TEST_W = 960, TEST_H = 540;  // size of the benchmark frames
static bool exists(const std::string &p) {
    struct stat s;
    return stat(p.c_str(), &s) == 0 && s.st_size > 0;
}
static void mkdirs(const std::string &p) {
    [[NSFileManager defaultManager] createDirectoryAtPath:@(p.c_str()) withIntermediateDirectories:YES attributes:nil error:nil];
}
struct Args {
    std::vector<std::string> pos;
    std::map<std::string, std::string> opt;
    float f(const char *k, float d) { return opt.count(k) ? strtof(opt[k].c_str(), 0) : d; }
    std::string s(const char *k, std::string d) { return opt.count(k) ? opt[k] : d; }
    bool has(const char *k) { return opt.count(k); }
};
static Args parse(int c, char **v) {
    Args a;
    for (int i = 1; i < c; i++) {
        std::string s = v[i];
        if (s.rfind("--", 0) == 0) {
            std::string k = s.substr(2);
            if (i + 1 < c && std::string(v[i + 1]).rfind("--", 0) != 0) a.opt[k] = v[++i];
            else a.opt[k] = "1";
        } else a.pos.push_back(s);
    }
    return a;
}

// Nothing jumps. Everything that has a number is followed through the whole film in steps of a sixteenth of a frame. What is suddenly
// somewhere else, and was not on the way there, has been worked out wrongly: it flickers, and motion blur draws it as a smear.
static int jumps(Film &film, Scene &s) {
    constexpr int PART = 16, W = 9;  // steps in a frame; a move shorter than half of W steps is a jump
    struct Thing {
        int mesh = -1, seen = -1, n = 0;
        m4 at;
        float step[W];
    };
    struct Jump {
        float far, frame;
        uint32_t id;
        int mesh;
    };
    std::vector<std::array<f3, 8>> box(s.mesh.size());
    for (size_t k = 0; k < box.size(); k++) {
        f3 lo = V(1e9f), hi = V(-1e9f);
        for (f3 p : s.mesh[k].p) lo = simd_min(lo, p), hi = simd_max(hi, p);
        for (int c = 0; c < 8; c++) box[k][c] = V(c & 1 ? hi.x : lo.x, c & 2 ? hi.y : lo.y, c & 4 ? hi.z : lo.z);
    }
    std::map<uint32_t, Thing> all;
    std::vector<Jump> found;
    std::vector<float> real;  // seconds of the event, not of the film
    const int last = film.frames * PART;
    for (int i = 0; i < last; i++) {
        film.pose(s, float(i) / PART / film.fps);
        real.push_back(s.simTime);
        for (auto &q : s.inst) {
            if (!q.id) continue;
            Thing &a = all[q.id];
            if (a.seen != i - 1 || a.mesh != q.mesh) a.n = 0;
            else {
                float far = 0;
                for (f3 p : box[q.mesh]) far = std::max(far, len(pt(q.xf, p) - pt(a.at, p)));
                a.step[a.n++ % W] = far;
                if (a.n >= W) {
                    const float mid = a.step[(a.n - 1 - W / 2) % W];
                    float o[W];
                    std::copy(a.step, a.step + W, o);
                    std::nth_element(o, o + W / 2, o + W);
                    const float dt = real[i - W / 2] - real[i - W / 2 - 1];  // a splinter may hop, but it cannot be faster than it is
                    if (mid > .0015f + 4 * o[W / 2] + 3 * dt) found.push_back({mid, float(i - W / 2) / PART, q.id, q.mesh});
                }
            }
            a.mesh = q.mesh, a.seen = i, a.at = q.xf;
        }
    }
    std::sort(found.begin(), found.end(), [](auto &a, auto &b) { return a.far > b.far; });
    std::map<uint32_t, int> who;
    for (auto &j : found) who[j.id]++;
    printf("%s nothing jumps: %zu things followed in steps of 1/%d frame, %zu of them jump, %zu times", found.empty() ? "pass" : "FAIL",
        all.size(), PART, who.size(), found.size());
    if (!found.empty()) printf(", by up to %.1f mm", found[0].far * 1e3f);
    printf("\n");
    static const bool tell = getenv("GAB_TRACK");
    int told = 0;
    std::map<uint32_t, int> once;
    for (auto &j : found)
        if (!once[j.id]++ && told++ < (tell ? 400 : 5))
            printf("  number %u, mesh %d %s: %.1f mm in frame %.2f, %d times in all\n", j.id, j.mesh, s.mesh[j.mesh].name.c_str(),
                j.far * 1e3f, j.frame, who[j.id]);
    return !found.empty();
}

// Finished frames are kept as compressed linear light, so a new grade or a new encode never needs a new render.
static void save(const std::string &p, const std::vector<uint16_t> &v, int w, int h) {
    size_t n = v.size() / 4;
    std::vector<uint16_t> pl(v.size());  // red, green, blue, noise left
    for (size_t c = 0; c < 4; c++)
        for (size_t i = 0; i < n; i++) pl[c * n + i] = v[i * 4 + c];
    std::vector<uint8_t> o(pl.size() * 2 + 4096);
    size_t z = compression_encode_buffer(o.data(), o.size(), (uint8_t *)pl.data(), pl.size() * 2, NULL, COMPRESSION_LZFSE);
    int32_t hd[4] = {0x47424c31, w, h, int32_t(z)};
    std::string t = p + ".part";
    std::ofstream f(t, std::ios::binary);
    f.write((char *)hd, 16);
    f.write((char *)o.data(), z);
    f.close();
    rename(t.c_str(), p.c_str());
}
static bool load(const std::string &p, std::vector<uint16_t> &v, int &w, int &h) {
    std::ifstream f(p, std::ios::binary);
    int32_t hd[4];
    if (!f.read((char *)hd, 16) || hd[0] != 0x47424c31) return false;
    w = hd[1];
    h = hd[2];
    std::vector<uint8_t> b(hd[3]);
    f.read((char *)b.data(), b.size());
    size_t n = size_t(w) * h;
    std::vector<uint16_t> pl(n * 4);
    if (compression_decode_buffer((uint8_t *)pl.data(), n * 8, b.data(), b.size(), NULL, COMPRESSION_LZFSE) != n * 8) return false;
    v.resize(n * 4);
    for (size_t c = 0; c < 4; c++)
        for (size_t i = 0; i < n; i++) v[i * 4 + c] = pl[c * n + i];
    return true;
}
static float tone(float x) {  // scene light to what the viewer sees, so that errors in the shadows count as the eye counts them
    float y = std::pow(std::max(0.f, x) * 1.2f, 1.4f);
    y /= y + .4589f;  // the film curve of the lab, middle grey at .165
    return y < .0031308f ? y * 12.92f : 1.055f * std::pow(y, 1 / 2.4f) - .055f;
}

static std::string tell(const char *cmd) {  // first line a command prints
    char b[256] = {};
    if (FILE *p = popen(cmd, "r")) {
        if (!fgets(b, 256, p)) b[0] = 0;
        pclose(p);
    }
    std::string s = b;
    while (!s.empty() && isspace(uint8_t(s.back()))) s.pop_back();
    while (!s.empty() && isspace(uint8_t(s[0]))) s.erase(0, 1);
    return s;
}
// Everything a finished film knows about itself: the render log, the encoder's stopwatch, the benchmark and this Mac.
static bool gather(const Film &film, const std::string &out, Report &R) {
    std::map<int, Stats> tr;
    std::map<int, double> sec;
    std::ifstream f(out + "/render.log");
    for (std::string l; std::getline(f, l);) {
        int k = 0, sl = 0;
        double a = 0, b = 0, rays = 0, spp = 0;
        size_t tris = 0, inst = 0;
        if (sscanf(l.c_str(), "= %d %lf", &k, &a) == 2) sec[k] = a;
        else if (sscanf(l.c_str(), "%d %lf %lf %lf %zu %zu %lf %d", &k, &a, &b, &rays, &tris, &inst, &spp, &sl) == 8) {
            Stats &t = tr[k];
            t.rays = rays;
            t.tris = tris;
            t.slices = sl;
        }
    }
    for (auto &[k, t] : tr) {
        R.rays += t.rays;
        R.moments += t.slices;
        R.triangles = std::max(R.triangles, t.tris);
    }
    for (auto &[k, t] : sec) R.render += t;
    R.frames = int(sec.size());
    R.fps = film.fps;
    R.seconds = R.frames / film.fps;
    std::ifstream(out + "/encode.txt") >> R.encode;
    R.testW = TEST_W;
    R.testH = TEST_H;
    std::ifstream v(std::string(GAB_ROOT) + "/bench/versus-" + film.name + ".txt");
    double plain = 0;
    for (std::string l; std::getline(v, l);) {
        double s = 0, e = 0;
        if (sscanf(l.c_str(), "plain %lf %lf", &s, &e) == 2) R.before = s, plain = e;
        if (sscanf(l.c_str(), "gabriel %lf %lf", &s, &e) == 2) R.after = s, R.error = e;
    }
    if (std::fabs(plain - R.error) > .5) {  // "to the same error" has to be true
        fprintf(stderr, "plain has %.2f dB and GABRIEL %.2f: measure the plain side again, with other --spp\n", plain, R.error);
        return false;
    }
    R.chip = tell("/usr/sbin/sysctl -n machdep.cpu.brand_string");
    R.machine = tell("/usr/sbin/system_profiler SPHardwareDataType | /usr/bin/sed -n 's/.*Model Name: //p'");
    R.lines = atoi(
        tell(("cd '" + std::string(GAB_ROOT) + "' && cat gabriel engine/*.* engine/shaders/* films/*/* tools/* | wc -l").c_str()).c_str());
    printf("%d frames, %.1f s of film · %.0f s render, %.0f s encode · %.1f billion rays · %zu triangles · %zu moments · %d lines\n",
        R.frames, R.seconds, R.render, R.encode, R.rays * 1e-9, R.triangles, R.moments, R.lines);
    return R.frames == film.frames && R.after > 0 && R.before > 0;
}

// What is left of the noise in a finished frame, tile by tile, and so how much of it one sample a pixel would have left.
static Guide study(const Renderer &r, int f, const std::vector<uint16_t> &px, int w, int h) {
    Guide G;
    G.w = (w + TILE - 1) / TILE, G.h = (h + TILE - 1) / TILE;
    std::vector<float> spent, n(size_t(G.w) * G.h);
    r.spent(f, spent, G.cost);
    G.need.assign(n.size(), 0);
    for (int y = 0; y < h; y++)
        for (int x = 0; x < w; x++) {
            __fp16 c[4];
            memcpy(c, &px[(size_t(y) * w + x) * 4], 8);
            const float l = .2126f * c[0] + .7152f * c[1] + .0722f * c[2], a = c[3], d = .5f * (tone(l + a) - tone(l - a));
            const size_t t = size_t(y / TILE) * G.w + x / TILE;
            G.need[t] += d * d;
            n[t]++;
        }
    for (size_t t = 0; t < n.size(); t++) G.need[t] *= spent[t] / n[t];
    return G;
}
// The guides of a whole film. One rate for all of it: every ray goes where it takes away most noise, in whichever frame that is.
struct Guides {
    std::map<int, Guide> of;
    double rate = 0;
    Guide now;
    Guides(const std::string &dir, int frames) {
        for (int f = 0; f < frames; f++) {
            char b[32];
            snprintf(b, 32, "/%04d.need", f);
            Guide g;
            if (g.load(dir + b) && (of.empty() || g.need.size() == of.begin()->second.need.size())) of[f] = std::move(g);
        }
    }
    const Guide *at(int f) {  // one frame says little about a tile, seven in a row say enough
        if (of.empty()) return nullptr;
        const int near = std::min(3, std::max(0, of.begin()->first - f) + std::max(0, f - of.rbegin()->first) + 3);
        now = {};
        float n = 0;
        for (auto &[k, g] : of) {
            const int d = std::abs(k - f);
            if (d > near) continue;
            if (now.need.empty()) now = g, now.need.assign(g.need.size(), 0), now.cost = now.need;
            const float w = 4 - std::min(d, 3);
            for (size_t i = 0; i < g.need.size(); i++) now.need[i] += w * g.need[i], now.cost[i] += w * g.cost[i];
            n += w;
        }
        if (now.need.empty()) return nullptr;
        // sparks do not stop at the edge of a tile: the neighbours have a say
        std::vector<float> v = now.need;
        for (int y = 0; y < now.h; y++)
            for (int x = 0; x < now.w; x++) {
                float s = 0, m = 0;
                for (int b = std::max(0, y - 1); b <= std::min(now.h - 1, y + 1); b++)
                    for (int a = std::max(0, x - 1); a <= std::min(now.w - 1, x + 1); a++) {
                        const float w = a == x && b == y ? 2 : .5f;
                        s += w * v[b * now.w + a], m += w;
                    }
                const size_t i = size_t(y) * now.w + x;
                now.need[i] = std::max(v[i], s / m) / n + 1e-9f;
                now.cost[i] = std::max(1.f, now.cost[i] / n);
            }
        return &now;
    }
    void share(double spp, const std::vector<int> &frames) {  // the rate at which these frames get spp samples a pixel on average
        std::vector<float> want;
        for (int f : frames)
            if (const Guide *g = at(f))
                for (size_t i = 0; i < g->need.size(); i++) want.push_back(std::sqrt(g->need[i] / g->cost[i]));
        rate = 1;
        for (int it = 0; it < 20 && !want.empty(); it++) {
            double s = 0;
            for (float w : want) s += std::clamp(w * rate, 8., spp * 8);
            rate *= spp / (s / want.size());
        }
    }
    // The noise that is left in these frames with so many samples, as the eye sees it.
    double noise(double spp, const std::vector<int> &frames) {
        share(spp, frames);
        double s = 0, n = 0;
        for (int f : frames)
            if (const Guide *g = at(f))
                for (size_t i = 0; i < g->need.size(); i++, n++)
                    s += g->need[i] / std::clamp(std::sqrt(g->need[i] / g->cost[i]) * rate, 8., spp * 8);
        return std::sqrt(s / std::max(1., n));
    }
    // As few samples as are enough for a picture as clean as CLEAN, and never more than the film asks for.
    int enough(int most, const std::vector<int> &frames, double clean) {
        for (int spp : {16, 20, 24, 28, 32, 40, 48})
            if (spp < most && noise(spp, frames) <= clean) return spp;
        return most;
    }
};

static std::string hex(uint64_t x) {
    char b[24];
    snprintf(b, 24, "%016llx", (unsigned long long)x);
    return b;
}

int main(int argc, char **argv) {
    @autoreleasepool {
        setvbuf(stdout, NULL, _IOLBF, 0);
        Args a = parse(argc, argv);
        std::string cmd = a.pos.empty() ? "help" : a.pos[0];
        const bool quick =
            cmd == "preview";  // the whole film at half size: to look at, and to find out where the final one needs its samples
        if (cmd == "notes") {  // what the person who watches has said
            if (!hear()) printf("nothing new was said\n");
            return 0;
        }
        if (quick) cmd = "render";
        gpuShare = a.f("gpu", getenv("GAB_GPU") ? strtof(getenv("GAB_GPU"), 0) : 70) / 100;
        std::unique_ptr<Film> film(makeFilm());
        Settings o;
        o.spp = int(a.f("spp", quick ? 24 : cmd == "render" ? film->samples : 128));
        o.slices = int(a.f("slices", 32));
        o.bounces = int(a.f("bounces", 9));
        float sc = a.f("scale", quick ? .5f : 1);
        o.w = int(1920 * sc) & ~1;
        o.h = int(1080 * sc) & ~1;
        bool dn = a.f("denoise", 1) > 0;
        const int reach =
            dn ? std::clamp(int(a.f("steady", cmd == "render" ? 6 : 0)), 0, (HOLD - 1) / 2) : 0;  // neighbours lending samples, each side
        o.adapt = a.f("adapt", 1) > 0;
        o.target = a.f("target", 0);
        o.memory = a.f("memory", 1) > 0;
        o.lessons = a.f("lessons", o.lessons);
        o.step = a.f("step", 3);
        if (a.has("eye")) {
            auto v3 = [&](const char *k) {
                float x = 0, y = 0, z = 0;
                sscanf(a.s(k, "0,0,0").c_str(), "%f,%f,%f", &x, &y, &z);
                return V(x, y, z);
            };
            o.look = true;
            o.view.eye = v3("eye");
            o.view.at = v3("at");
            o.view.focal = a.f("focal", 85);
            o.view.fstop = a.f("fstop", 16);
            o.view.focus = len(o.view.at - o.view.eye);
        }  // inspection camera, millimetre-close if needed
        const std::string home = a.s("out", std::string(GAB_ROOT) + "/out/" + film->name), out = home + (quick ? "/preview" : "");
        if (cmd == "tag") return a.pos.size() < 3 || !drawTag(a.pos[1], a.pos[2]);  // words, file: a label for tools/compare.sh
        if (cmd == "help") {
            printf("gabriel %s\n"
                   "  still <frame ...>   one picture                            [--spp N --scale S --steady 6 --out DIR]\n"
                   "  preview             the whole film, small. It also finds out where the final one needs its samples\n"
                   "  render              every frame, resumes where it stopped  [--spp N --from A --to B]\n"
                   "  movie               grade, sound, encode                   [--png]\n"
                   "  sound               the sound track alone, as WAV\n"
                   "  card                the stats sheet                        [--hero PNG --macro PNG]\n"
                   "  check               physics, sound and picture checks; --own: only those of the film\n"
                   "  cast                play the physics many times, rank the takes  [--takes N]\n"
                   "  bench               the fixed speed test                   [--steady 6 --note TEXT --log]\n"
                   "  pick <frame> <x> <y>   what is there in the picture, x and y from 0 to 1\n"
                   "  skeleton            shapes, movement and camera of the whole film in one small file, for the page on the phone\n"
                   "  notes               what the person who watches in the app has said\n"
                   "  film preview|final  the whole way to a film in one command; it goes on where it was stopped\n"
                   "  app                 build and open the Mac app\n"
                   "Each of them takes --gpu N: the share of the graphics chip it may use, in percent. Usually 70\n",
                film->name.c_str());
            return 0;
        }
        static const std::map<std::string, std::string> seen = {{"still", "still"}, {"render", quick ? "preview" : "render"},
            {"movie", "movie"}, {"check", "check"}, {"cast", "cast"}, {"sound", "sound"}};
        struct Ears {  // whatever the command was, its last words are what the person said meanwhile
            bool on;
            ~Ears() { if (on) hear(); }
        } ears{seen.count(cmd) > 0};
        Live live(film->name, "getting ready", ears.on);
        double t0 = now();
        Scene s;
        film->build(s);
        double tb = now() - t0;
        s.patch = a.f("patch", s.patch);
        if (cmd == "pick") {
            if (a.pos.size() < 4) {
                fprintf(stderr, "pick <frame> <x> <y>, x and y from 0 to 1\n");
                return 1;
            }
            return pick(*film, s, strtof(a.pos[1].c_str(), 0), strtof(a.pos[2].c_str(), 0), strtof(a.pos[3].c_str(), 0), o);
        }
        if (cmd == "skeleton") {
            mkdirs(home);
            return skeleton(*film, s, a.s("to", home + "/skeleton.json"), int(a.f("triangles", 600000)));
        }
        if (ears.on) live.now(seen.at(cmd), cmd == "still" ? int(a.pos.size()) - 1 : 0);
        if (cmd == "check") {
            const int bad = (a.has("own") ? 0 : jumps(*film, s)) + film->check();  // --own: only what the film itself looks at
            printf("%d failed\n", bad);
            return bad;
        }
        if (cmd == "card") {  // --hero and --macro: two large stills of this film
            Report R;
            R.hero = a.s("hero", out + "/hero.png");
            R.macro = a.s("macro", out + "/macro.png");
            R.w = o.w;
            R.h = o.h;
            if (!gather(*film, out, R)) {
                fprintf(stderr, "the film or the benchmark is not complete yet\n");
                return 1;
            }
            const std::string p = a.s("to", out + "/" + film->name + "_card");
            const bool ok = film->card(R, p);
            printf(ok ? "%s.png\n" : "could not draw %s\n", p.c_str());
            return !ok;
        }
        if (cmd == "cast") return film->cast(int(a.f("takes", 64)));
        if (cmd == "sound") {  // the sound track on its own, as a WAV file
            mkdirs(out);
            double s0 = now();
            std::vector<float> v = film->sound(48000);
            float peak = 0;
            std::vector<int16_t> q(v.size());
            for (size_t i = 0; i < v.size(); i++) {
                peak = std::max(peak, std::fabs(v[i]));
                q[i] = int16_t(std::lround(std::clamp(v[i], -1.f, 1.f) * 32767));
            }
            uint32_t n = uint32_t(q.size() * 2),
                     h[11] = {0x46464952, 36 + n, 0x45564157, 0x20746d66, 16, 0x00020001, 48000, 192000, 0x00100004, 0x61746164, n};
            std::ofstream f(out + "/sound.wav", std::ios::binary);
            f.write((char *)h, 44);
            f.write((char *)q.data(), n);
            printf("%s/sound.wav · %.2f s of sound in %.1f s · peak %.3f\n", out.c_str(), v.size() / 96000.f, now() - s0, peak);
            return 0;
        }
        const bool frames = cmd == "render";
        std::unique_ptr<Prints> prints;
        if (frames)
            prints.reset(new Prints(*film, s, o, std::to_string(reach) + "/" + a.s("tune", "") + (dn ? "" : "raw") + (o.look ? "look" : "")));
        std::vector<uint64_t> print;
        if (frames && a.has("fits")) {  // how many finished frames still show this scene, without drawing
            const auto had = Prints::read(out + "/light/prints");
            print = prints->of(*film, s, reach);
            int n = 0, fit = 0;
            for (int f = 0; f < film->frames; f++) {
                char b[64];
                snprintf(b, 64, "/light/%04d.gbl", f);
                if (!exists(out + b)) continue;
                n++, fit += had.count(f) && had.at(f) == print[f];
            }
            printf("%d of %d finished frames still fit\n", fit, n);
            return 0;
        }
        Renderer r;
        double tl = now();
        r.load(s);
        fprintf(stderr, "%s · built %.2fs, uploaded %.2fs · %zu triangles, %zu meshes, %zu materials, %zu lights\n", r.gpu().c_str(), tb,
            now() - tl, r.sceneTris(), s.mesh.size(), s.mat.size(), s.light.size());
        auto T = [&](float f) { return f / film->fps; };
        Guides guides(quick || !o.adapt ? "" : a.s("guide", home + "/preview/need"), film->frames);
        if (!guides.of.empty()) printf("samples are shared out by %zu frames of the preview\n", guides.of.size());
        auto led = [&](Settings &z, int f) { z.guide = guides.at(f), z.rate = float(guides.rate); };
        if (cmd == "still") {
            mkdirs(out);
            for (size_t k = 1; k < a.pos.size(); k++) {
                float f = strtof(a.pos[k].c_str(), 0);
                if (reach)
                    for (int g = std::max(0, int(f) - reach); g <= std::min(film->frames - 1, int(f) + reach); g++) {
                        if (g == int(f)) continue;
                        o.seed = uint32_t(g) + 1;
                        r.trace(*film, s, T(g), o);
                        r.hold(g, *film, s, T(g), o);
                    }
                o.seed = uint32_t(f) + 1;
                Stats st = r.trace(*film, s, T(f), o);
                double p0 = now();
                if (reach) {
                    r.hold(int(f), *film, s, T(f), o);
                    r.steady(int(f), reach);
                } else r.resolve(o, dn);
                GPost L = film->look(T(f));
                L.size.z = uint32_t(f);
                r.develop(L);
                double p1 = now() - p0;
                char b[64];
                snprintf(b, 64, "/still_%04d%s", int(f), a.s("ext", ".png").c_str());
                r.png(out + b);
                live.frame(r, int(f), int(k), -1);
                live.keep(r, f, o, film->fps, out + b);
                printf("frame %g · %.2fs trace, %.3fs lab · %.0f Mrays/s · %.0f spp in %d moments · %.2f rays/sample · noise %.4f · %zu "
                       "triangles, %zu instances → %s\n",
                    f, st.trace, p1, st.rays / st.trace * 1e-6, st.spp, st.slices, st.rays / (double(o.w) * o.h * st.spp), st.noise,
                    st.tris, st.inst, (out + b).c_str());
            }
        } else if (cmd == "render") {
            mkdirs(out + "/light");
            mkdirs(out + "/need");
            const int A = int(a.f("from", 0)), B = int(a.f("to", film->frames - 1)), last = film->frames - 1;
            auto file = [&](int f, const char *form = "/light/%04d.gbl") {
                char b[64];
                snprintf(b, 64, form, f);
                return out + b;
            };
            // Finished frames that show something else by now. For a preview they just go; for the final film somebody has to say so.
            const double p0 = now();
            print = prints->of(*film, s, reach);
            if (!a.has("keep")) {
                const auto had = Prints::read(out + "/light/prints");
                std::vector<int> old;
                int fine = 0;
                for (int f = A; f <= B; f++)
                    if (exists(file(f))) had.count(f) && had.at(f) == print[f] ? void(fine++) : old.push_back(f);
                if (!old.empty() && !quick && !a.has("changed")) {
                    fprintf(stderr, "%zu of %zu finished frames show another version of this scene. Say --changed to draw them again, or --keep.\n", old.size(),
                        old.size() + fine);
                    return 3;
                }
                for (int f : old) unlink(file(f).c_str()), unlink(file(f, "/need/%04d.need").c_str());
                if (fine + old.size()) printf("%d finished frames still fit, %zu are drawn again · compared in %.1f s\n", fine, old.size(), now() - p0);
            }
            std::vector<int> todo;
            for (int f = A; f <= B; f++)
                if (!exists(file(f))) todo.push_back(f);
            std::vector<int> all(film->frames);
            std::iota(all.begin(), all.end(), 0);
            if (!guides.of.empty() && !a.has("spp") && a.f("clean", CLEAN) > 0) {
                std::vector<int> some;  // every fourth frame tells enough
                for (int f = 0; f < film->frames; f += 4) some.push_back(f);
                const int asked = o.spp;
                o.spp = guides.enough(asked, some, a.f("clean", CLEAN));
                printf("%d samples a pixel, %d asked for · noise %.5f\n", o.spp, asked, guides.noise(o.spp, some));
            }
            guides.share(o.spp, all);
            live.now(quick ? "preview" : "render", int(todo.size()));
            double w0 = now(), mark = w0, rays = 0;
            int done = 0, traced = 0;
            dispatch_group_t g = dispatch_group_create();
            dispatch_queue_t wq = dispatch_queue_create("gabriel.disk", NULL);
            std::ofstream log(out + "/render.log", std::ios::app);
            size_t peak = 0;
            for (int f : todo) {
                for (int k = std::max(0, f - reach); k <= std::min(last, f + reach); k++) {
                    if (r.holds(k)) continue;
                    o.seed = uint32_t(k) + 1;  // new random numbers every frame, or the neighbours would have nothing to add
                    led(o, k);
                    double t = now();
                    Stats st = r.trace(*film, s, T(k), o);
                    if (reach) r.hold(k, *film, s, T(k), o);
                    traced++;
                    rays += st.rays;
                    peak = std::max(peak, st.tris);
                    char ln[256];  // frame, seconds, seconds on the GPU, rays, triangles, instances, samples, moments, noise
                    snprintf(ln, 256, "%d %.3f %.3f %.0f %zu %zu %.2f %d %.4f", k, now() - t, st.trace, st.rays, st.tris, st.inst, st.spp,
                        st.slices, st.noise);
                    log << ln << std::endl;
                }
                if (reach) r.steady(f, reach);
                else r.resolve(o, dn);
                auto px = std::make_shared<std::vector<uint16_t>>();
                r.read(*px);
                if (reach && !o.guide) study(r, f, *px, o.w, o.h).save(file(f, "/need/%04d.need"));
                const std::string p = file(f);
                const int W = o.w, H = o.h;
                const std::string mark_ = std::to_string(f) + " " + hex(print[f]) + "\n", list = out + "/light/prints";
                dispatch_group_async(g, wq, ^{
                    save(p, *px, W, H);
                    std::ofstream(list, std::ios::app) << mark_;  // after the frame, so that one that was cut off never counts
                });
                done++;
                log << "= " << f << " " << now() - mark << std::endl;  // everything this frame cost, sleep not counted
                mark = now();
                if (live.due()) {  // the picture is on its way to the disk already, so this only shows it
                    GPost L = film->look(T(f));
                    L.size.z = uint32_t(f);
                    r.develop(L);
                    live.frame(r, f, done, (mark - w0) / done * (todo.size() - done));
                    hear();
                }
                if (done % 5 == 1 || f == todo.back())
                    printf("frame %d/%d · %.2fs each · %.0fs left\n", f, B, (mark - w0) / done, (mark - w0) / done * (todo.size() - done));
            }
            dispatch_group_wait(g, DISPATCH_TIME_FOREVER);
            if (done)
                printf("%d frames (%d traced) in %.1fs · %.2fs each · %.2f billion rays · peak %zu triangles\n", done, traced, now() - w0,
                    (now() - w0) / done, rays * 1e-9, peak);
        } else if (cmd == "movie") {
            int A = int(a.f("from", 0)), B = int(a.f("to", film->frames - 1));
            std::vector<uint16_t> px;
            int w, h;
            double m0 = now();
            const bool still = a.has("png");  // single pictures to look at. They leave the film alone
            std::vector<float> snd = still || a.has("silent") ? std::vector<float>() : film->sound(48000);
            if (!snd.empty()) {  // only what belongs to these frames: the encoder does not close a film whose sound goes on
                const size_t from = std::min(snd.size() / 2, size_t(std::lround(A / film->fps * 48000))),
                             to = std::min(snd.size() / 2, size_t(std::lround((B + 1) / film->fps * 48000)));
                snd = std::vector<float>(snd.begin() + from * 2, snd.begin() + std::max(from, to) * 2);
            }
            double ms = now() - m0;
            std::unique_ptr<Movie> mv;
            std::string mp = out + "/" + film->name + (a.has("hevc") ? "_hevc.mp4" : ".mp4");
            int n = 0;
            if (still) mkdirs(out + "/png");
            live.now("movie", B - A + 1);
            for (int f = A; f <= B; f++) {
                char b[64];
                snprintf(b, 64, "/light/%04d.gbl", f);
                if (!load(out + b, px, w, h)) {
                    fprintf(stderr, "frame %d is missing\n", f);
                    return 1;
                }
                r.write(px, w, h);
                GPost L = film->look(T(f));
                L.size.z = f;
                r.develop(L);
                n++;
                if (still) {
                    snprintf(b, 64, "/png/%04d.png", f);
                    r.png(out + b);
                    continue;
                }
                if (!mv) {
                    mv.reset(new Movie(mp, w, h, film->fps, a.has("hevc"), a.f("mbit", 45)));
                    if (!snd.empty()) mv->audio(snd, 48000);
                }
                mv->frame(r.print());
                if (live.due()) live.frame(r, f, n, (now() - m0 - ms) / n * (B - A + 1 - n));
            }
            if (still) {
                printf("%s/png · %d pictures\n", out.c_str(), n);
                return 0;
            }
            bool ok = mv && mv->finish();
            printf("%s · %d frames · sound %.1fs, picture %.1fs\n", mp.c_str(), n, ms, now() - m0 - ms);
            std::ofstream(out + "/encode.txt") << now() - m0 << "\n";
            std::ofstream(mp + ".from") << A << "\n";  // the frame it begins with, for the app
            return !ok;
        } else if (cmd == "yard") {
            for (int k = 0; k < 6; k++) printf("yardstick %.4f s\n", r.yardstick());
        } else if (cmd == "bench") {
            // Three fixed frames (burst, settled table, close-up), each timed several times, and the error against a long
            // exposure of the same frame: speed that costs quality does not count.
            std::string dir = std::string(GAB_ROOT) + "/bench";
            mkdirs(dir);
            Settings b = o;
            b.w = TEST_W;
            b.h = TEST_H;
            b.spp = int(a.f("spp", film->samples));
            b.slices = int(a.f("slices", 16));
            std::vector<float> fs;
            std::stringstream ss(a.s("frames", film->benchFrames));
            for (std::string q; std::getline(ss, q, ',');) fs.push_back(strtof(q.c_str(), 0));
            std::vector<uint16_t> px, ref, ref2;
            double total = 0, rays = 0, mr = 0, md = 0, ms = 0, mb1 = 0, mb2 = 0, warm = 0, lab = 0;
            const double YARD = a.f("yard", .0313f);  // what the yardstick takes on this Mac when it is cold
            std::string each;
            // Two versions in turn, A B B A A B …, so that a chip that slows down slows both: the honest way to compare on a laptop.
            if (a.has("versus")) {
                r.rival(a.s("versus", "1") == "1" ? "" : a.s("versus", ""));
                std::vector<double> all;
                r.trace(*film, s, T(fs[0]), b);  // the light memory is always learned by the first side
                for (float f : fs) {
                    std::vector<double> t[2], q;
                    double rays[2] = {};
                    for (int k = -1; k < int(a.f("runs", 4)); k++)  // the first round only warms the caches
                        for (int j = 0; j < 2; j++) {
                            const int side = (j + k) & 1;
                            r.use(side);
                            Settings z = b;
                            z.seed = std::max(0, k) + 1;
                            const Stats st = r.trace(*film, s, T(f), z);
                            if (k >= 0) t[side].push_back(st.trace), rays[side] = st.rays;
                        }
                    for (size_t k = 0; k < t[0].size(); k++) q.push_back(t[1][k] / t[0][k]), all.push_back(q.back());
                    std::sort(q.begin(), q.end());
                    for (auto &v : t) std::sort(v.begin(), v.end());
                    printf("frame %d · %.3f s against %.3f s, times %.3f (%.3f to %.3f) · %.2f against %.2f rays a sample\n", int(f),
                        t[1][t[1].size() / 2], t[0][t[0].size() / 2], q[q.size() / 2], q[0], q.back(),
                        rays[1] / (double(b.w) * b.h * b.spp), rays[0] / (double(b.w) * b.h * b.spp));
                }
                std::sort(all.begin(), all.end());
                {
                    double lo = 0, n = 0;  // the middle half, averaged
                    for (size_t k = all.size() / 4; k < all.size() - all.size() / 4; k++) lo += all[k], n++;
                    printf("the second side takes %.3f times as long\n", lo / n);
                }
                return 0;
            }
            if (!guides.of.empty()) {
                std::vector<int> all;
                for (float f : fs) all.push_back(int(f));
                guides.share(b.spp, all);
            }
            for (float f : fs) {
                char nm[64];
                snprintf(nm, 64, "_%04d", int(f));
                std::string rp = dir + "/" + a.s("ref", film->name) + nm;  // every film has its own truth
                if (a.has("reference") || !exists(rp + "a.gbl") || !exists(rp + "b.gbl")) {
                    Settings q = b;
                    q.spp = int(a.f("refspp", 2048));
                    q.slices = 64;
                    q.seed = 99;
                    r.trace(*film, s, T(f), q);
                    for (int k = 0; k < 2; k++) {
                        r.half(k, px);
                        save(rp + (k ? "b.gbl" : "a.gbl"), px, b.w, b.h);
                    }
                }
                std::vector<double> t;
                Stats st;
                for (int k = 0; k < int(a.f("runs", 3)); k++) {
                    Settings q = b;
                    q.seed = k + 1;
                    led(q, int(f));
                    double y0 = r.yardstick();
                    st = r.trace(*film, s, T(f), q);
                    double y1 = r.yardstick();
                    t.push_back(st.trace * YARD / (.5 * (y0 + y1)));  // seconds at full clock
                    warm += .5 * (y0 + y1) / YARD / (fs.size() * a.f("runs", 3));
                }
                std::sort(t.begin(), t.end());
                int w, h;
                if (!load(rp + "a.gbl", ref, w, h) || !load(rp + "b.gbl", ref2, w, h) || w != b.w || h != b.h) {
                    fprintf(stderr, "%s does not fit: run bench --reference\n", rp.c_str());
                    return 1;
                }
                // Two independent long exposures: in the product of the two differences their own noise cancels out.
                double seen = 0;    // the noise that the lab itself believes is left: what the error has more than that is blur
                double blotch = 0;  // the same error for 8 x 8 averages: slow stains, which are what flickers in a moving picture
                int crop[4] = {0, 0, b.w, b.h};  // --crop x,y,w,h: only this part of the picture counts
                sscanf(a.s("crop", "").c_str(), "%d,%d,%d,%d", crop, crop + 1, crop + 2, crop + 3);
                auto in = [&](size_t i) {
                    const int x = int(i / 4 % b.w) - crop[0], y = int(i / 4 / b.w) - crop[1];
                    return x >= 0 && y >= 0 && x < crop[2] && y < crop[3];
                };
                const double area = std::max(1, crop[2] * crop[3]);
                auto mse = [&](int d2) {
                    if (d2 < 2) r.resolve(b, d2);
                    r.read(px);
                    const int Q = 8, tw = b.w / Q;
                    std::vector<double> m(size_t(tw + 1) * (b.h / Q + 1) * 6);
                    double e = 0;
                    seen = 0;
                    for (size_t i = 0; i < px.size(); i += 4) {
                        if (!in(i)) continue;
                        __fp16 v[4];
                        memcpy(v, &px[i], 8);
                        const float l = .2126f * v[0] + .7152f * v[1] + .0722f * v[2];
                        seen += sq_(.5f * (tone(l + v[3]) - tone(l - v[3]))) / area;
                    }
                    for (size_t i = 0; i < px.size(); i += 4)
                        for (int c = 0; c < 3 && in(i); c++) {
                            __fp16 x, y, z;
                            memcpy(&x, &px[i + c], 2);
                            memcpy(&y, &ref[i + c], 2);
                            memcpy(&z, &ref2[i + c], 2);
                            const float t = tone(float(x)), p = t - tone(float(y)), q = t - tone(float(z));
                            e += double(p) * q;
                            double *k = &m[((i / 4 / b.w) / Q * size_t(tw + 1) + (i / 4 % b.w) / Q) * 6 + c * 2];
                            k[0] += p / (Q * Q);
                            k[1] += q / (Q * Q);
                        }
                    blotch = 0;
                    for (size_t i = 0; i < m.size(); i += 2) blotch += m[i] * m[i + 1];
                    blotch = blotch * Q * Q / (area * 3);
                    return e / (area * 3);
                };
                const double e0 = mse(0);
                double y = r.yardstick();
                r.lab();
                const double e1 = mse(1), b1 = blotch;
                double tidy = r.lab() * YARD / y;
                double e2 = 0;
                mb1 += b1 / fs.size();
                if (reach) {  // the same frame again, now with the help of its neighbours
                    for (int g = std::max(0, int(f) - reach); g <= std::min(film->frames - 1, int(f) + reach); g++) {
                        Settings q = b;
                        q.seed = 100 + g;
                        led(q, g);
                        r.trace(*film, s, T(g), q);
                        r.hold(g, *film, s, T(g), b);
                    }
                    std::stringstream tries(a.s("try", ""));  // other ways to weigh and to smooth, on the same samples
                    for (std::string q; std::getline(tries, q, ';');) {
                        r.tune(q);
                        for (int n = 2; n <= reach; n += 2) {
                            r.steady(int(f), n);
                            printf("frame %d · %s · reach %d: %.2f dB\n", int(f), q.c_str(), n, -10 * std::log10(mse(2)));
                        }
                    }
                    r.tune(a.s("tune", ""));
                    y = r.yardstick();
                    r.lab();
                    const int again = std::min(film->frames - 1, int(f) + reach);  // its samples are still there: hold it twice, to time it
                    r.hold(again, *film, s, T(again), b);
                    r.steady(int(f), reach);
                    tidy = r.lab() * YARD / y;
                    e2 = mse(2);
                    printf("frame %d · %.2f dB, of which noise %.2f dB, so the rest is %.2f dB\n", int(f), -10 * std::log10(e2),
                        -10 * std::log10(seen), -10 * std::log10(std::max(1e-9, e2 - seen)));
                    mb2 += blotch / fs.size();
                    ms += e2 / fs.size();
                    if (a.has("diff")) {
                        GPost L = film->look(T(f));
                        L.size.z = uint32_t(f);
                        r.develop(L);
                        r.png(dir + "/steady_" + std::to_string(int(f)) + ".png");
                        std::vector<uint16_t> both(ref.size());  // and the long exposure, to look from one to the other
                        for (size_t i = 0; i < ref.size(); i++) {
                            __fp16 u, v;
                            memcpy(&u, &ref[i], 2);
                            memcpy(&v, &ref2[i], 2);
                            u = .5f * (u + v);
                            memcpy(&both[i], &u, 2);
                        }
                        r.write(both, b.w, b.h);
                        r.develop(L);
                        r.png(dir + "/ref_" + std::to_string(int(f)) + ".png");
                    }
                }
                if (a.has("diff")) {  // where the error sits, tile by tile: 0.02 of the display range is white
                    if (a.f("diff", 1) > 2) r.steady(int(f), reach);
                    else r.resolve(b, a.f("diff", 1) > 1);
                    r.read(px);
                    const int Q = 8, tw = b.w / Q, th = b.h / Q;
                    std::vector<double> tile(size_t(tw) * th);
                    double lean[3] = {}, all[3] = {};
                    auto val = [](const std::vector<uint16_t> &v, size_t i) {
                        __fp16 x;
                        memcpy(&x, &v[i], 2);
                        return float(x);
                    };
                    for (int y = 0; y < th * Q; y++)
                        for (int x = 0; x < tw * Q; x++)
                            for (int c = 0; c < 3; c++) {
                                size_t i = (size_t(y) * b.w + x) * 4 + c;
                                float v = val(px, i), p = val(ref, i), q = val(ref2, i);
                                tile[y / Q * tw + x / Q] += double(tone(v) - tone(p)) * (tone(v) - tone(q)) / (3 * Q * Q);
                                lean[c] += v;
                                all[c] += .5 * (p + q);
                            }
                    printf("frame %d · mean light against the reference: r %.4f g %.4f b %.4f\n", int(f), lean[0] / all[0],
                        lean[1] / all[1], lean[2] / all[2]);
                    std::vector<double> rank = tile;
                    std::sort(rank.rbegin(), rank.rend());
                    double sum = 0, part = 0;
                    for (double v : rank) sum += v;
                    for (size_t i = 0; i < rank.size(); i++) {
                        part += rank[i];
                        if (i == rank.size() / 100 || i == rank.size() / 20 || i == rank.size() / 5)
                            printf("  the worst %.0f%% of the tiles hold %.0f%% of the error\n", 100. * i / rank.size(), 100 * part / sum);
                    }
                    for (int y = 0; y < b.h; y++)
                        for (int x = 0; x < b.w; x++) {
                            double e = std::sqrt(std::max(0., tile[std::min(y / Q, th - 1) * tw + std::min(x / Q, tw - 1)])) / .02;
                            for (int c = 0; c < 3; c++) {
                                __fp16 z = __fp16(std::pow(std::clamp(e * 1.6 - c * .5, 0., 1.), 1.5) * 4);
                                memcpy(&px[(size_t(y) * b.w + x) * 4 + c], &z, 2);
                            }
                        }
                    r.write(px, b.w, b.h);
                    GPost L = {};
                    L.expo = simd_make_float4(1, 1, 1, 1);
                    L.look = simd_make_float4(1, 1, 0, 0);
                    L.shadowTint = L.highTint = simd_make_float4(1, 1, 1, 1);
                    r.develop(L);
                    r.png(dir + "/diff_" + std::to_string(int(f)) + ".png");
                }
                mr += e0 / fs.size();
                md += e1 / fs.size();
                total += t[t.size() / 2];
                lab += tidy;
                rays += st.rays;
                char q[96];
                snprintf(q, 96, "%s%d: %.2f s, %.1f dB", each.empty() ? "" : " · ", int(f), t[t.size() / 2], -10 * std::log10(e1));
                if (reach) snprintf(q + strlen(q), 96 - strlen(q), " (%.1f)", -10 * std::log10(e2));
                each += q;
            }
            char ln[640];
            snprintf(ln, 640, "| %s | %.3f | %.0f | %.2f | %.2f | %.2f | %s |", a.s("note", "-").c_str(), total, rays / total * 1e-6,
                rays / (double(b.w) * b.h * b.spp * fs.size()), -10 * std::log10(mr), -10 * std::log10(md), each.c_str());
            printf("%s\n(clock during the test: %.0f%% of full)\n", ln, 100 / warm);
            printf("lab: %.3f s\nstains: %.2f dB\n", lab, -10 * std::log10(mb1));
            if (reach)
                printf("with %d neighbours on each side: %.2f dB, stains %.2f dB\n", reach, -10 * std::log10(ms), -10 * std::log10(mb2));
            if (a.has("as")) {  // one side of the comparison on the stats card: name, seconds a frame, error, samples
                const std::string vp = dir + "/versus-" + film->name + ".txt", me = a.s("as", "gabriel");
                std::string keep;
                std::ifstream v(vp);
                for (std::string q; std::getline(v, q);)
                    if (q.rfind(me + " ", 0) != 0) keep += q + "\n";
                v.close();
                std::ofstream(vp) << keep << me << " " << (total + lab) / fs.size() << " " << -10 * std::log10(reach ? ms : md) << " "
                                  << b.spp << "\n";
            }
            if (a.has("log")) {
                std::string lp = dir + "/log.md";
                bool fresh = !exists(lp);
                std::ofstream l(lp, std::ios::app);
                if (fresh)
                    l << "| change | seconds at full clock | Mrays/s | rays per sample | raw PSNR | denoised PSNR | per frame |\n"
                         "|---|---|---|---|---|---|---|\n";
                l << ln << "\n";
            }
        } else {
            fprintf(stderr, "unknown command %s\n", cmd.c_str());
            return 1;
        }
    }
    return 0;
}
