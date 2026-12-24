// GABRIEL · command line. One binary per film; `./gabriel` in the repo root builds and calls it.
#import <Foundation/Foundation.h>
#include "gabriel.h"
#include <chrono>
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
static double now() { return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count(); }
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
    std::vector<uint16_t> pl(v.size());
    size_t n = v.size() / 4;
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
static float tone(float x) {
    x = std::max(0.f, x);
    return x / (1 + x);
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
                   " every frame        [--from A --to B] resumes where it stopped\n  movie               grade, sound, encode\n  bench    "
                   "           the fixed speed test [--note TEXT]\n  check               physics, sound and picture checks\n",
                film->name.c_str());
            return 0;
        }
        double t0 = now();
        Scene s;
        film->build(s);
        double tb = now() - t0;
        if (cmd == "check") return film->check();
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
                Stats st = r.trace(*film, s, T(f), o);
                double p0 = now();
                r.resolve(o, dn);
                GPost L = film->look(T(f));
                L.size.z = uint32_t(f);
                r.develop(L);
                double p1 = now() - p0;
                char b[64];
                snprintf(b, 64, "/still_%04d%s", int(f), a.s("ext", ".png").c_str());
                r.png(out + b);
                printf("frame %g · %.2fs trace, %.3fs lab · %.0f Mrays/s · %.2f rays/sample · %zu triangles, %zu instances → %s\n", f,
                    st.trace, p1, st.rays / st.trace * 1e-6, st.rays / (double(o.w) * o.h * o.spp), st.tris, st.inst, (out + b).c_str());
            }
        } else if (cmd == "render") {
            std::string hd = out + "/light";
            mkdirs(hd);
            int A = int(a.f("from", 0)), B = int(a.f("to", film->frames - 1));
            double w0 = now(), rays = 0;
            int done = 0;
            std::vector<uint16_t> px;
            dispatch_group_t g = dispatch_group_create();
            dispatch_queue_t wq = dispatch_queue_create("gabriel.disk", NULL);
            std::ofstream log(out + "/render.log", std::ios::app);
            size_t peak = 0;
            for (int f = A; f <= B; f++) {
                char b[64];
                snprintf(b, 64, "/%04d.gbl", f);
                std::string p = hd + b;
                if (exists(p)) continue;
                double f0 = now();
                Stats st = r.trace(*film, s, T(f), o);
                r.resolve(o, dn);
                r.read(px);
                auto cp = std::make_shared<std::vector<uint16_t>>(px);
                int W = o.w, H = o.h;
                dispatch_group_async(g, wq, ^{ save(p, *cp, W, H); });
                double ft = now() - f0;
                done++;
                rays += st.rays;
                peak = std::max(peak, st.tris);
                char ln[256];
                snprintf(ln, 256, "%d %.3f %.3f %.0f %zu %zu %d", f, ft, st.trace, st.rays, st.tris, st.inst, o.spp);
                log << ln << std::endl;
                if (done % 5 == 1 || f == B)
                    printf("frame %d/%d · %.2fs · %.0f Mrays/s · %.0fs left\n", f, B, ft, st.rays / st.trace * 1e-6,
                        (now() - w0) / done * (B - f));
            }
            dispatch_group_wait(g, DISPATCH_TIME_FOREVER);
            if (done)
                printf("%d frames in %.1fs · %.2fs each · %.2f billion rays · peak %zu triangles\n", done, now() - w0, (now() - w0) / done,
                    rays * 1e-9, peak);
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
        } else if (cmd == "bench") {
            // One hard frame, three timed runs, and the error against a long exposure: speed that costs quality does not count.
            float f = a.f("frame", 64);
            std::string dir = std::string(GAB_ROOT) + "/bench";
            mkdirs(dir);
            std::string rp = dir + "/reference.gbl";
            Settings b = o;
            b.w = 960;
            b.h = 540;
            std::vector<float> img;
            std::vector<uint16_t> px;
            if (a.has("reference") || !exists(rp)) {
                Settings q = b;
                q.spp = int(a.f("refspp", 4096));
                q.slices = 64;
                q.seed = 99;
                r.trace(*film, s, T(f), q);
                r.resolve(q, false);
                r.read(px);
                save(rp, px, b.w, b.h);
                printf("reference exposure: %d samples per pixel\n", q.spp);
            }
            std::vector<double> t;
            Stats st;
            for (int k = 0; k < int(a.f("runs", 3)); k++) {
                Settings q = b;
                q.seed = k + 1;
                st = r.trace(*film, s, T(f), q);
                t.push_back(st.trace);
            }
            int w, h;
            std::vector<uint16_t> ref;
            load(rp, ref, w, h);
            auto err = [&](bool d2) {
                r.resolve(b, d2);
                r.read(px);
                double e = 0;
                size_t n = 0;
                for (size_t i = 0; i < px.size(); i += 4)
                    for (int c = 0; c < 3; c++) {
                        __fp16 x, y;
                        memcpy(&x, &px[i + c], 2);
                        memcpy(&y, &ref[i + c], 2);
                        double q = tone(float(x) * 1.0f) - tone(float(y) * 1.0f);
                        e += q * q;
                        n++;
                    }
                return -10 * std::log10(e / n);
            };
            double raw = err(false), den = err(true);
            std::sort(t.begin(), t.end());
            double md = t[t.size() / 2];
            char ln[512];
            double mse = std::pow(10, -raw / 10);
            snprintf(ln, 512, "| %s | %s | %d | %.3f | %.0f | %.2f | %.2f | %.2f | %.2f |",
                [[NSDate date] descriptionWithLocale:nil].UTF8String ? [[[NSDate date] description] substringToIndex:16].UTF8String : "",
                a.s("note", "-").c_str(), b.spp, md, st.rays / md * 1e-6, st.rays / (double(b.w) * b.h * b.spp), raw, den,
                1e6 / (mse * md) * 1e-3);
            printf("%s\n", ln);
            if (a.has("log")) {
                std::string lp = dir + "/log.md";
                bool fresh = !exists(lp);
                std::ofstream l(lp, std::ios::app);
                if (fresh)
                    l << "| time (UTC) | change | samples | seconds | Mrays/s | rays per sample | raw PSNR | denoised PSNR | efficiency "
                         "|\n|---|---|---|---|---|---|---|---|---|\n";
                l << ln << "\n";
            }
        } else {
            fprintf(stderr, "unknown command %s\n", cmd.c_str());
            return 1;
        }
    }
    return 0;
}
