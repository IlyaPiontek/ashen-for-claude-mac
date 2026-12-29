"""What Gabriel by Ashen changes in the path tracer, as one list. Run once on a fresh copy of Gabriel's engine:
   python3 tools/patch_trace.py engine/trace"""
import sys
from pathlib import Path

root = Path(sys.argv[1])


def change(file, *pairs):
    path = root/file
    text = path.read_text()
    for old, new in pairs:
        if text.count(old) != 1:
            raise SystemExit(f"{file}: expected this once, found it {text.count(old)} times:\n{old}")
        text = text.replace(old, new)
    path.write_text(text)


# The engine finds its folder when it runs, so a program that is already built works wherever the app puts it.
change("engine/core.h", ("""#include <vector>

namespace gab {
""", """#include <vector>
#include <cstdlib>
#include <mach-o/dyld.h>

namespace gab {
// The folder of the engine: GABRIEL_ROOT, or the one above build/, where this program lies.
inline const std::string &root() {
    static const std::string r = [] {
        if (const char *e = getenv("GABRIEL_ROOT"); e && *e) return std::string(e);
        char b[4096], real[4096];
        uint32_t n = sizeof b;
        std::string p = _NSGetExecutablePath(b, &n) ? "." : realpath(b, real) ? real : b;
        for (int k = 0; k < 2; k++) p = p.substr(0, p.find_last_of('/'));
        return p;
    }();
    return r;
}
#undef GAB_ROOT
#define GAB_ROOT gab::root().c_str()
"""))
change("engine/live.mm", ("""#ifndef GAB_ROOT
#define GAB_ROOT "."
#endif
""", ""), ("""[@(GAB_ROOT "/out/.live") stringByAppendingPathComponent:name]""", """[@((root() + "/out/.live").c_str()) stringByAppendingPathComponent:name]"""))
change("engine/main.mm", ("""#ifndef GAB_ROOT
#define GAB_ROOT "."
#endif
""", ""))
change("engine/gabriel.mm", ("""#ifndef GAB_ROOT
#define GAB_ROOT "."
#endif
""", ""))
change("gabriel", (""" -DGAB_ROOT="\\"$ROOT\\"" """, " "), ("-march=native", "-mcpu=apple-m1 -mmacosx-version-min=26.0"),
       ("""clang++ $objs -o $BIN""", """clang++ -mmacosx-version-min=26.0 $objs -o $BIN"""))

# Layers: which things are in front, and a mask of them.
change("engine/gabriel.h",
       ("""    uint32_t id = 0;  // the same number""", """    bool front = false;  // in the front layer, see layers.h
    uint32_t id = 0;  // the same number"""),
       ("""    bool look = false, adapt = true, memory = true, learn = false;""", """    bool mask = false;  // how much of a pixel the front layer covers, instead of the picture
    bool look = false, adapt = true, memory = true, learn = false;"""),
       ("""    Movie(const std::string &path, int w, int h, float fps, bool hevc, double mbit);""",
        """    Movie(const std::string &path, int w, int h, float fps, bool hevc, double mbit, bool prores = false);
    void raw(const uint8_t *bgra);  // a frame that is not on the chip"""))
change("engine/gabriel.mm", ("""gi[j].info = simd_make_uint4(i.seed, i.id, still, uint32_t(d->first[i.mesh]));""",
                             """gi[j].info = simd_make_uint4(i.seed, i.id, o.mask ? (i.front ? 2 : 1) : still, uint32_t(d->first[i.mesh]));"""))
change("engine/shaders/trace.metal", ("""            float tm = h.type == intersection_type::none ? 1e6f : h.distance;
""", """            float tm = h.type == intersection_type::none ? 1e6f : h.distance;
#ifdef MASK  // whose is the first thing that is not a pane of glass?
            if (h.type == intersection_type::none) break;
            {
                const device GInst &I = insts[h.instance_id];
                if (I.info.z != 2u && (mats[prims[I.info.w + h.primitive_id].mat].tex.z & 1u)) {
                    ro += rd * (h.distance + 2e-5f);
                    continue;
                }
                L = I.info.z == 2u ? 1.f : 0.f;
                break;
            }
#endif
"""))
change("engine/encode.mm",
       ("""Movie::Movie(const std::string &path, int w, int h, float fps, bool hevc, double mbit) : d(new Impl) {""",
        """Movie::Movie(const std::string &path, int w, int h, float fps, bool hevc, double mbit, bool prores) : d(new Impl) {"""),
       ("""fileType:AVFileTypeMPEG4 error:&e];""", """fileType:prores ? AVFileTypeQuickTimeMovie : AVFileTypeMPEG4 error:&e];"""),
       ("""    d->v = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeVideo
                                              outputSettings:@{""", """    NSDictionary *settings = @{"""),
       ("""                                                      AVVideoYCbCrMatrixKey : AVVideoYCbCrMatrix_ITU_R_709_2
                                                  }
                                              }];""", """                                                      AVVideoYCbCrMatrixKey : AVVideoYCbCrMatrix_ITU_R_709_2
                                                  }
                                              };
    if (prores) {  // every frame on its own: made for cutting
        NSMutableDictionary *s = [settings mutableCopy];
        s[AVVideoCodecKey] = AVVideoCodecTypeAppleProRes422;
        [s removeObjectForKey:AVVideoCompressionPropertiesKey];
        settings = s;
    }
    d->v = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeVideo outputSettings:settings];"""),
       ("""bool Movie::finish() {
""", """void Movie::raw(const uint8_t *px) {
    @autoreleasepool {
        if (!d->started) {
            d->started = true;
            [d->w startWriting];
            [d->w startSessionAtSourceTime:kCMTimeZero];
        }
        while (!d->v.readyForMoreMediaData) usleep(500);
        CVPixelBufferRef pb = NULL;
        CVPixelBufferPoolCreatePixelBuffer(NULL, d->ad.pixelBufferPool, &pb);
        CVPixelBufferLockBaseAddress(pb, 0);
        uint8_t *to = (uint8_t *)CVPixelBufferGetBaseAddress(pb);
        for (int y = 0; y < d->H; y++) memcpy(to + y * CVPixelBufferGetBytesPerRow(pb), px + size_t(y) * d->W * 4, size_t(d->W) * 4);
        CVPixelBufferUnlockBaseAddress(pb, 0);
        [d->ad appendPixelBuffer:pb withPresentationTime:CMTimeMake(int64_t(d->n++) * 1000, int32_t(d->fps * 1000))];
        CVPixelBufferRelease(pb);
    }
}
bool Movie::finish() {
"""))
change("engine/main.mm",
       ("""#include "live.h"
""", """#include "live.h"
#include "layers.h"
"""),
       ("""        std::unique_ptr<Film> film(makeFilm());
""", """        const std::string layer = a.s("layer", cmd == "mask" ? "mask" : "all");  // back, mask or all, see layers.h
        if (layer != "all" && layer != "back" && layer != "mask") {
            fprintf(stderr, "--layer back, or nothing for all of it\\n");
            return 1;
        }
        if (cmd == "mask") setenv("GAB_DEFINE", "MASK", 1);
        std::unique_ptr<Film> film(makeFilm());
        if (layer != "all") film.reset(new Layered(film.release(), layer, a.s("front", "")));
"""),
       ("""        if (cmd == "skeleton") {
""", """        if (cmd == "things") return things(*film, s);
        if (cmd == "skeleton") {
"""),
       ("""        } else if (cmd == "movie") {
""", """        } else if (cmd == "mask") {  // how much of every pixel the front layer covers, as a grey movie
            mkdirs(out);
            const int A = int(a.f("from", 0)), B = std::min(film->frames - 1, int(a.f("to", film->frames - 1)));
            o.mask = true;
            o.adapt = o.memory = false;
            o.spp = int(a.f("spp", 32));
            Movie mv(out + "/mask.mov", o.w, o.h, film->fps, false, 0, true);
            std::vector<uint16_t> px;
            std::vector<uint8_t> grey(size_t(o.w) * o.h * 4, 255);
            const double w0 = now();
            for (int f = A; f <= B; f++) {
                o.seed = uint32_t(f) + 1;
                r.trace(*film, s, T(f), o);
                r.resolve(o, false);
                r.read(px);
                for (size_t i = 0; i < px.size(); i += 4) {
                    __fp16 v;
                    memcpy(&v, &px[i], 2);
                    grey[i] = grey[i + 1] = grey[i + 2] = uint8_t(std::lround(sat(float(v)) * 255));
                }
                mv.raw(grey.data());
                const int done = f - A + 1;
                if (done % 5 == 1 || f == B) printf("frame %d/%d · %.2fs each · %.0fs left\\n", f, B, (now() - w0) / done, (now() - w0) / done * (B - f));
            }
            const bool ok = mv.finish();
            printf("%s/mask.mov · %d frames\\n", out.c_str(), B - A + 1);
            return !ok;
        } else if (cmd == "movie") {
"""),
       ("""(a.has("hevc") ? "_hevc.mp4" : ".mp4");""", """(a.has("prores") ? ".mov" : a.has("hevc") ? "_hevc.mp4" : ".mp4");"""),
       ("""a.has("hevc"), a.f("mbit", 45)));""", """a.has("hevc"), a.f("mbit", 45), a.has("prores")));"""))
change("films/portrait/film.cpp", ("""K.load(GAB_ROOT "/given/people/head.bin")""", """K.load((gab::root() + "/given/people/head.bin").c_str())"""))
print("the path tracer knows layers now")
