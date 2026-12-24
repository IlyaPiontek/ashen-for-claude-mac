// GABRIEL · command line. One binary per film; `./gabriel` in the repo root builds and calls it.
#import <Foundation/Foundation.h>
#include "gabriel.h"
#include <fstream>
#include <map>
#include <sstream>
#include <compression.h>
#include <sys/stat.h>
#include <unistd.h>
using namespace gab;
#ifndef GAB_ROOT
#define GAB_ROOT "."
#endif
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
            t.spp = spp;
            t.slices = sl;
        }
    }
    for (auto &[k, t] : tr) {
        R.rays += t.rays;
        R.moments += t.slices;
        R.triangles = std::max(R.triangles, t.tris);
        R.spp = int(std::lround(t.spp));
    }
    for (auto &[k, t] : sec) R.render += t;
    R.frames = int(sec.size());
    R.fps = film.fps;
    R.seconds = R.frames / film.fps;
    std::ifstream(out + "/encode.txt") >> R.encode;
    R.testW = TEST_W;
    R.testH = TEST_H;
    std::ifstream v(std::string(GAB_ROOT) + "/bench/versus.txt");
    for (std::string l; std::getline(v, l);) {
        double s = 0, e = 0;
        if (sscanf(l.c_str(), "plain %lf %lf", &s, &e) == 2) R.before = s;
        if (sscanf(l.c_str(), "gabriel %lf %lf", &s, &e) == 2) R.after = s, R.error = e;
    }
    R.chip = tell("/usr/sbin/sysctl -n machdep.cpu.brand_string");
    R.machine = tell("/usr/sbin/system_profiler SPHardwareDataType | /usr/bin/sed -n 's/.*Model Name: //p'");
    R.lines = atoi(
        tell(("cd '" + std::string(GAB_ROOT) + "' && cat gabriel engine/*.* engine/shaders/* films/*/* tools/* | wc -l").c_str()).c_str());
    printf("%d frames, %.1f s of film · %.0f s render, %.0f s encode · %.1f billion rays · %zu triangles · %zu moments · %d lines\n",
        R.frames, R.seconds, R.render, R.encode, R.rays * 1e-9, R.triangles, R.moments, R.lines);
    return R.frames == film.frames && R.after > 0 && R.before > 0;
}

int main(int argc, char **argv) {
    @autoreleasepool {
        setvbuf(stdout, NULL, _IOLBF, 0);
        Args a = parse(argc, argv);
        std::string cmd = a.pos.empty() ? "help" : a.pos[0];
        std::unique_ptr<Film> film(makeFilm());
        Settings o;
        o.spp = int(a.f("spp", 128));
        o.slices = int(a.f("slices", 32));
        o.bounces = int(a.f("bounces", 9));
        float sc = a.f("scale", 1);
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
        std::string out = a.s("out", std::string(GAB_ROOT) + "/out/" + film->name);
        if (cmd == "help") {
            printf("gabriel %s\n  still <frame ...>   one picture        [--spp N --scale S --denoise 0|1 --out DIR]\n  render             "
                   " every frame        [--from A --to B] resumes where it stopped\n  sound               the sound track alone, as WAV\n  "
                   "movie               grade, sound, encode\n  bench    "
                   "           the fixed speed test [--note TEXT]\n  check               physics, sound and picture checks\n  cast         "
                   "       play the physics many times, rank the takes [--takes N]\n",
                film->name.c_str());
            return 0;
        }
        double t0 = now();
        Scene s;
        film->build(s);
        double tb = now() - t0;
        s.patch = a.f("patch", s.patch);
        if (cmd == "check") return film->check();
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
        Renderer r;
        double tl = now();
        r.load(s);
        fprintf(stderr, "%s · built %.2fs, uploaded %.2fs · %zu triangles, %zu meshes, %zu materials\n", r.gpu().c_str(), tb, now() - tl,
            r.sceneTris(), s.mesh.size(), s.mat.size());
        auto T = [&](float f) { return f / film->fps; };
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
                printf("frame %g · %.2fs trace, %.3fs lab · %.0f Mrays/s · %.0f spp in %d moments · %.2f rays/sample · noise %.4f · %zu "
                       "triangles, %zu instances → %s\n",
                    f, st.trace, p1, st.rays / st.trace * 1e-6, st.spp, st.slices, st.rays / (double(o.w) * o.h * st.spp), st.noise,
                    st.tris, st.inst, (out + b).c_str());
            }
        } else if (cmd == "render") {
            std::string hd = out + "/light";
            mkdirs(hd);
            const int A = int(a.f("from", 0)), B = int(a.f("to", film->frames - 1)), last = film->frames - 1;
            auto file = [&](int f) {
                char b[64];
                snprintf(b, 64, "/%04d.gbl", f);
                return hd + b;
            };
            std::vector<int> todo;
            for (int f = A; f <= B; f++)
                if (!exists(file(f))) todo.push_back(f);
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
                const std::string p = file(f);
                const int W = o.w, H = o.h;
                dispatch_group_async(g, wq, ^{ save(p, *px, W, H); });
                done++;
                log << "= " << f << " " << now() - mark << std::endl;  // everything this frame cost, sleep not counted
                mark = now();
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
            std::vector<float> snd = a.has("silent") ? std::vector<float>() : film->sound(48000);
            double ms = now() - m0;
            std::unique_ptr<Movie> mv;
            std::string mp = out + "/" + film->name + (a.has("hevc") ? "_hevc.mp4" : ".mp4");
            int n = 0;
            bool still = a.has("png");
            if (still) mkdirs(out + "/png");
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
                if (!mv) {
                    mv.reset(new Movie(mp, w, h, film->fps, a.has("hevc"), a.f("mbit", 45)));
                    if (!snd.empty()) mv->audio(snd, 48000);
                }
                mv->frame(r.print());
                if (still) {
                    snprintf(b, 64, "/png/%04d.png", f);
                    r.png(out + b);
                }
                n++;
            }
            bool ok = mv && mv->finish();
            printf("%s · %d frames · sound %.1fs, picture %.1fs\n", mp.c_str(), n, ms, now() - m0 - ms);
            std::ofstream(out + "/encode.txt") << now() - m0 << "\n";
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
            b.spp = int(a.f("spp", 64));
            b.slices = int(a.f("slices", 16));
            std::vector<float> fs;
            std::stringstream ss(a.s("frames", film->benchFrames));
            for (std::string q; std::getline(ss, q, ',');) fs.push_back(strtof(q.c_str(), 0));
            std::vector<uint16_t> px, ref, ref2;
            double total = 0, rays = 0, mr = 0, md = 0, ms = 0, mb1 = 0, mb2 = 0, warm = 0, lab = 0;
            const double YARD = a.f("yard", .0313f);  // what the yardstick takes on this Mac when it is cold
            std::string each;
            for (float f : fs) {
                char nm[64];
                snprintf(nm, 64, "_%04d", int(f));
                std::string rp = dir + "/" + a.s("ref", "reference") + nm;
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
                double blotch = 0;  // the same error for 8 x 8 averages: slow stains, which are what flickers in a moving picture
                auto mse = [&](int d2) {
                    if (d2 < 2) r.resolve(b, d2);
                    r.read(px);
                    const int Q = 8, tw = b.w / Q;
                    std::vector<double> m(size_t(tw + 1) * (b.h / Q + 1) * 6);
                    double e = 0;
                    for (size_t i = 0; i < px.size(); i += 4)
                        for (int c = 0; c < 3; c++) {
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
                    blotch = blotch * Q * Q / (px.size() / 4 * 3);
                    return e / (px.size() / 4 * 3);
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
                        r.tune("");
                    }
                    y = r.yardstick();
                    r.lab();
                    const int again = std::min(film->frames - 1, int(f) + reach);  // its samples are still there: hold it twice, to time it
                    r.hold(again, *film, s, T(again), b);
                    r.steady(int(f), reach);
                    tidy = r.lab() * YARD / y;
                    e2 = mse(2);
                    mb2 += blotch / fs.size();
                    ms += e2 / fs.size();
                    if (a.has("diff")) {
                        GPost L = film->look(T(f));
                        L.size.z = uint32_t(f);
                        r.develop(L);
                        r.png(dir + "/steady_" + std::to_string(int(f)) + ".png");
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
                const std::string vp = dir + "/versus.txt", me = a.s("as", "gabriel");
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
