// GABRIEL · the Metal host: uploads geometry, rebuilds the scene for every slice of the shutter, runs the kernels.
#import <Metal/Metal.h>
#import <ImageIO/ImageIO.h>
#import <CoreGraphics/CoreGraphics.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include "gabriel.h"
#include "pace.h"
#include <array>
#include <numeric>
#include <sstream>
#include <unordered_map>

#ifndef GAB_ROOT
#define GAB_ROOT "."
#endif
namespace gab {
static NSString *slurp(const char *p) {
    NSError *e = nil;
    NSString *s = [NSString stringWithContentsOfFile:[NSString stringWithFormat:@"%s/%s", GAB_ROOT, p]
                                            encoding:NSUTF8StringEncoding
                                               error:&e];
    if (!s) {
        fprintf(stderr, "cannot read %s\n", p);
        exit(1);
    }
    return s;
}

static NSString *sobolTable() {  // direction numbers for three more dimensions (Joe and Kuo); the first is a bit reversal
    struct D {
        int s;
        uint32_t a, m[5];
    } dim[3] = {{1, 0, {1}}, {2, 1, {1, 3}}, {3, 1, {1, 3, 1}}};
    uint32_t v[3][32];
    for (int d = 0; d < 3; d++) {
        int s = dim[d].s;
        for (int i = 0; i < 32; i++) {
            if (i < s) v[d][i] = dim[d].m[i] << (31 - i);
            else {
                v[d][i] = v[d][i - s] ^ (v[d][i - s] >> s);
                for (int k = 1; k < s; k++) v[d][i] ^= ((dim[d].a >> (s - 1 - k)) & 1) * v[d][i - k];
            }
        }
    }
    NSMutableString *o = [NSMutableString stringWithString:@"constant uint3 SOBOL[32] = {"];
    for (int i = 0; i < 32; i++) [o appendFormat:@"uint3(%uu,%uu,%uu)%s", v[0][i], v[1][i], v[2][i], i < 31 ? "," : "};\n"];
    [o appendString:@"constant uint3 SOBOL8[512] = {"];  // the same matrices, eight index bits at a time
    for (int k = 0; k < 512; k++) {
        uint32_t x[3] = {0, 0, 0};
        for (int b = 0; b < 8; b++)
            if (k >> b & 1)
                for (int d = 0; d < 3; d++) x[d] ^= v[d][b + (k >> 8) * 8];
        [o appendFormat:@"uint3(%uu,%uu,%uu)%s", x[0], x[1], x[2], k < 511 ? "," : "};\n"];
    }
    return o;
}
static uint32_t oct(f3 n) {
    n /= std::fabs(n.x) + std::fabs(n.y) + std::fabs(n.z);
    float x = n.x, y = n.y;
    if (n.z < 0) {
        float a = (1 - std::fabs(y)) * (x >= 0 ? 1 : -1), b = (1 - std::fabs(x)) * (y >= 0 ? 1 : -1);
        x = a;
        y = b;
    }
    return uint32_t(uint16_t(int16_t(std::lround(std::clamp(x, -1.f, 1.f) * 32767)))) |
           uint32_t(uint16_t(int16_t(std::lround(std::clamp(y, -1.f, 1.f) * 32767)))) << 16;
}
static uint32_t pack10(f3 a) {
    auto q = [](float x) { return uint32_t(std::lround(sat(x) * 1023)); };
    return q(a.x) | q(a.y) << 10 | q(a.z) << 20;
}

struct Renderer::Impl {
    id<MTLDevice> dev;
    id<MTLCommandQueue> q;
    Pace pace;
    enum {
        P_TRACE,
        P_LEARN,
        P_DUSTY,
        P_SHINE,
        P_GLOW,
        P_MIST,
        P_LAYER,
        P_OVER,
        P_RESOLVE,
        P_TINT,
        P_DENOISE,
        P_GATHER,
        P_DOWN,
        P_UP,
        P_GRADE,
        P_YARD,
        P_BAKE,
        P_SHRINK,
        P_SURVEY,
        P_BLOCK,
        P_DOME,
        KERNELS
    };
    typedef std::array<id<MTLComputePipelineState>, KERNELS> Pipes;
    Pipes kern, side[2];  // the kernels in use; and two versions of them, to be timed against each other
    bool glassy = false;  // is anything made of solid glass?
    bool furry = false;   // does anything have hair?
    bool outside = false;  // is there a sky, a sea, or anything that has stood in the weather?
    id<MTLTexture> dome;  // the sky, for all light that comes from dull things
    id<MTLTexture> noise;
    id<MTLBuffer> plan;
    NSMutableArray<id<MTLAccelerationStructure>> *blas;
    id<MTLResidencySet> live;
    id<MTLBuffer> mats;
    id<MTLTexture> dmg[4];
    size_t nMat = 0, tris = 0;
    struct Living { id<MTLBuffer> points, corners, scratch; id<MTLAccelerationStructure> tree; uint64_t round = 0; };
    std::unordered_map<int, Living> living;  // meshes that get a new form for every picture
    uint64_t round = 0;                      // how often forms were made anew. Each time they overwrite those of the time before
    size_t still = 0;                        // triangles that never change; those of the living ones lie behind them
    std::vector<size_t> meshTris, first;  // triangles of each mesh, and where they start in `prims`
    std::vector<f3> box;                  // around each mesh, two corners
    double loadT = 0, lab = 0;
    std::vector<id<MTLAccelerationStructure>> tlas;
    std::vector<id<MTLBuffer>> tScratch, tInst, tData;
    size_t tCap = 0;
    int w = 0, h = 0;
    id<MTLBuffer> acc, sqr, alb, nrm, met, who;
    id<MTLBuffer> veil;  // what the powder in the air adds and lets through, both halves
    // the powder itself, the light that reaches it, what it sends to the lens, and how the lens sees all of it
    id<MTLTexture> air, lit, glow, mist;
    id<MTLTexture> soft;  // its layer of the picture
    uint64_t airOf = 0;   // the moment `air` shows
    bool dusty = false;   // was there any in the last frame that was traced?
    id<MTLTexture> A, B, V, F1, F2, F3, C1, C3, HDR, OUT;
    std::vector<id<MTLTexture>> pyr, pyu;
    struct Held {  // a frame that can lend its samples: both halves, their spread, two feature maps, a cleaned look
        // two halves of the light, its noise, colour and depth, normal and name, how the halves differ in colour; all of it cleaned
        id<MTLTexture> t[7], soft;
        bool dusty = false;
        GView cam;
        std::vector<m4> pose;  // where every numbered thing was
        std::vector<float> spent, price;
        int at = -1;
    } held[HOLD];
    // Trust in a neighbour: how fast it falls, what counts as noise, what interpolation alone may cost.
    // Then twice radius, strength and share of the raw picture: for the finished frame, and for the quick look.
    // Last, how far and how strongly the colour of the surface is cleaned.
    float tune[12];
    std::vector<float> spent, price;  // samples a pixel in every tile of the last frame, and the rays one of them took
    f4 dmgBox[2];
    id<MTLTexture> bkA[8], bkB[8], none;
    f4 bkBox[8] = {}, bkT[2] = {};
    enum { SLOTS = 1 << 19 };
    id<MTLBuffer> lesson, memory;  // while learning, and afterwards
    id<MTLBuffer> prims;           // surface data of every triangle, kept apart so that rays do not have to carry it along
    float cell = 0;

    id<MTLComputePipelineState> pipe(id<MTLLibrary> l, NSString *n, bool exact = false, bool learn = false, bool dusty = false) {
        NSError *e = nil;
        MTLComputePipelineDescriptor *d = [MTLComputePipelineDescriptor new];
        MTLFunctionConstantValues *v = [MTLFunctionConstantValues new];
        [v setConstantValue:&exact type:MTLDataTypeBool atIndex:0];
        [v setConstantValue:&learn type:MTLDataTypeBool atIndex:1];
        [v setConstantValue:&dusty type:MTLDataTypeBool atIndex:2];
        d.computeFunction = [l newFunctionWithName:n constantValues:v error:&e];
        d.threadGroupSizeIsMultipleOfThreadExecutionWidth = NO;
        auto p = [dev newComputePipelineStateWithDescriptor:d options:0 reflection:nil error:&e];
        if (!p) {
            fprintf(stderr, "pipeline %s: %s\n", n.UTF8String, e.localizedDescription.UTF8String);
            exit(1);
        }
        return p;
    }
    Pipes compile(const std::string &define) {
        NSError *e = nil;
        MTLCompileOptions *o = [MTLCompileOptions new];
        o.mathMode = MTLMathModeFast;
        NSMutableString *s = [NSMutableString
            stringWithString:@"#include <metal_stdlib>\n#include <metal_raytracing>\nusing namespace metal; using namespace raytracing;\n"];
        for (NSString *k in [@(define.c_str()) componentsSeparatedByString:@","])
            if (k.length) [s appendFormat:@"#define %@%s\n", k, [k containsString:@" "] ? "" : " 1"];  // switches for experiments
        if (glassy) [s appendString:@"#define BENDS 1\n"];
        if (furry) [s appendString:@"#define FURRY 1\n"];
        if (outside) [s appendString:@"#define OUTDOORS 1\n"];
        [s appendString:sobolTable()];
        for (const char *f : {"engine/shared.h", "engine/shaders/lib.metal", "engine/shaders/materials.metal",
                 "engine/shaders/memory.metal", "engine/shaders/hair.metal", "engine/shaders/trace.metal", "engine/shaders/post.metal"}) {
            [s appendString:slurp(f)];
            [s appendString:@"\n"];
        }
        id<MTLLibrary> l = [dev newLibraryWithSource:s options:o error:&e];
        if (!l) {
            fprintf(stderr, "%s\n", e.localizedDescription.UTF8String);
            exit(1);
        }
        static const char *name[KERNELS] = {"trace", "trace", "trace", "shine", "glow", "mist", "layer", "over", "resolve", "tint",
            "denoise", "gather", "down", "up", "grade", "yardstick", "bake", "shrink", "survey", "block", "dome"};
        __block Pipes r;
        Pipes *out = &r;
        dispatch_apply(
            KERNELS, DISPATCH_APPLY_AUTO, ^(size_t k) { (*out)[k] = pipe(l, @(name[k]), k == P_BAKE, k == P_LEARN, k == P_DUSTY); });
        return r;
    }
    Impl() {
        dev = MTLCreateSystemDefaultDevice();
        q = [dev newCommandQueueWithMaxCommandBufferCount:512];  // the default of 64 is a deadlock when a fast frame needs more moments
        kern = side[0] = compile(getenv("GAB_DEFINE") ?: "");
        NSError *e = nil;
        live = [dev newResidencySetWithDescriptor:[MTLResidencySetDescriptor new] error:&e];
        [q addResidencySet:live];
        noise = block(64, 64, 64);
        id<MTLCommandBuffer> cb = [q commandBuffer];
        id<MTLComputeCommandEncoder> c = [cb computeCommandEncoder];
        [c setComputePipelineState:kern[P_BLOCK]];
        [c setTexture:noise atIndex:0];
        [c dispatchThreads:MTLSizeMake(64, 64, 64) threadsPerThreadgroup:MTLSizeMake(4, 4, 4)];
        [c endEncoding];
        pace.commit(cb);
    }
    id<MTLTexture> block(int W, int H, int D) {
        MTLTextureDescriptor *t = [MTLTextureDescriptor new];
        t.textureType = MTLTextureType3D;
        t.pixelFormat = MTLPixelFormatRGBA16Float;
        t.width = W, t.height = H, t.depth = D;
        t.usage = MTLTextureUsageShaderRead | MTLTextureUsageShaderWrite;
        t.storageMode = MTLStorageModePrivate;
        return [dev newTextureWithDescriptor:t];
    }
    id<MTLTexture> tex(int W, int H, MTLPixelFormat f, bool shared = false) {
        MTLTextureDescriptor *d = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:f width:W height:H mipmapped:NO];
        d.usage = MTLTextureUsageShaderRead | MTLTextureUsageShaderWrite;
        d.storageMode = shared ? MTLStorageModeShared : MTLStorageModePrivate;
        return [dev newTextureWithDescriptor:d];
    }
    void split(id<MTLComputeCommandEncoder> e, id<MTLTexture> const *t, bool denoise) {  // samples into two halves and features
        GPost P = {};
        P.size = simd_make_uint4(w, h, 0, denoise ? 1 : 0);
        [e setBytes:&P length:sizeof P atIndex:0];
        [e setBuffer:acc offset:0 atIndex:5];
        [e setBuffer:sqr offset:0 atIndex:6];
        [e setBuffer:alb offset:0 atIndex:7];
        [e setBuffer:nrm offset:0 atIndex:8];
        [e setBuffer:met offset:0 atIndex:9];
        [e setBuffer:who offset:0 atIndex:10];
        for (int k = 0; k < 6; k++) [e setTexture:t[k] atIndex:k];
        [e setTexture:HDR atIndex:6];
        run(e, kern[P_RESOLVE], w, h);
    }
    void clean(id<MTLComputeCommandEncoder> e, id<MTLTexture> const *t, id<MTLTexture> to, const float *k, bool quick = false) {
        GPost P = {};
        P.size = simd_make_uint4(w, h, 0, 1);
        id<MTLTexture> f1 = t[3], f3 = t[5];
        if (!quick && tune[10] > 0) {  // the colours first
            const f4 T = simd_make_float4(tune[10], tune[11], 0, 0);
            [e setBytes:&P length:sizeof P atIndex:0];
            [e setBytes:&T length:16 atIndex:1];
            id<MTLTexture> io[4] = {f1, f3, C1, C3};
            for (int c = 0; c < 4; c++) [e setTexture:io[c] atIndex:c];
            run(e, kern[P_TINT], w, h);
            f1 = C1, f3 = C3;
        }
        const f4 K = simd_make_float4(k[0], k[1], k[2], 0);
        [e setBytes:&P length:sizeof P atIndex:0];
        [e setBytes:&K length:16 atIndex:1];
        for (int c = 0; c < 6; c++) [e setTexture:c == 3 ? f1 : c == 5 ? f3 : t[c] atIndex:c];
        [e setTexture:to atIndex:6];
        run(e, kern[P_DENOISE], w, h);
    }
    void layer(id<MTLComputeCommandEncoder> e, id<MTLTexture> to) {  // of the powder, from the samples of this frame
        GPost P = {};
        P.size = simd_make_uint4(w, h, 0, 0);
        [e setBytes:&P length:sizeof P atIndex:0];
        [e setBuffer:acc offset:0 atIndex:5];
        [e setBuffer:veil offset:0 atIndex:6];
        [e setTexture:to atIndex:0];
        run(e, kern[P_LAYER], w, h);
    }
    void over(id<MTLComputeCommandEncoder> e, id<MTLTexture> layer) {
        [e setTexture:layer atIndex:0];
        [e setTexture:HDR atIndex:1];
        run(e, kern[P_OVER], w, h);
    }
    // The powder of this moment goes to the chip, if it is not there already.
    void breathe(Veil &v) {
        if (v.nx <= 0 || (air && airOf == v.version)) return;
        if (!air || int(air.width) != v.nx || int(air.height) != v.ny || int(air.depth) != v.nz) {
            MTLTextureDescriptor *t = [MTLTextureDescriptor new];
            t.textureType = MTLTextureType3D;
            t.pixelFormat = MTLPixelFormatRGBA16Float;
            t.width = v.nx, t.height = v.ny, t.depth = v.nz;
            t.usage = MTLTextureUsageShaderRead;
            t.storageMode = MTLStorageModeShared;
            air = [dev newTextureWithDescriptor:t];
            lit = block(v.nx, v.ny, v.nz);
            glow = block(v.nx, v.ny, v.nz);
        }
        [air replaceRegion:MTLRegionMake3D(0, 0, 0, v.nx, v.ny, v.nz)
               mipmapLevel:0
                     slice:0
                 withBytes:v.d.data()
               bytesPerRow:size_t(v.nx) * 8
             bytesPerImage:size_t(v.nx) * v.ny * 8];
        airOf = v.version;
    }
    void size(int W, int H) {
        if (W == w && H == h) return;
        w = W;
        h = H;
        veil = nil;
        soft = nil;
        size_t n = size_t(W) * H * 16;
        auto b = [&](size_t k) { return [dev newBufferWithLength:k options:MTLResourceStorageModeShared]; };
        acc = b(n * 2);
        sqr = b(n);
        alb = b(n * 2);
        nrm = b(n);
        met = [dev newBufferWithLength:n / 2 options:MTLResourceStorageModeShared];  // share of samples that met a surface, in halves
        who = [dev newBufferWithLength:n / 8 options:MTLResourceStorageModeShared];  // the number of the thing in each pixel
        const auto hf = MTLPixelFormatRGBA16Float;
        A = tex(W, H, hf);
        B = tex(W, H, hf);
        V = tex(W, H, hf);
        F1 = tex(W, H, hf);
        F2 = tex(W, H, hf);
        F3 = tex(W, H, hf);
        C1 = tex(W, H, hf);
        C3 = tex(W, H, hf);
        HDR = tex(W, H, hf, true);
        OUT = tex(W, H, MTLPixelFormatBGRA8Unorm, true);
        pyr.clear();
        pyu.clear();
        for (int k = 1; k <= 8 && (H >> k) >= 4; k++) {
            pyr.push_back(tex(W >> k, H >> k, hf));
            pyu.push_back(tex(W >> k, H >> k, hf));
        }
    }
    void bake(Scene &s) {
        none = tex(1, 1, MTLPixelFormatRGBA16Float);
        id<MTLCommandBuffer> cb = [q commandBuffer];
        for (size_t k = 0; k < 8; k++) {
            bkA[k] = bkB[k] = none;
            if (k >= s.bake.size()) continue;
            Bake &b = s.bake[k];
            int lv = 1;
            while ((std::min(b.w, b.h) >> lv) >= 4) lv++;
            auto make = [&](MTLPixelFormat f) {
                MTLTextureDescriptor *d = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:f width:b.w height:b.h mipmapped:YES];
                d.mipmapLevelCount = lv;
                d.usage = MTLTextureUsageShaderRead | MTLTextureUsageShaderWrite | MTLTextureUsagePixelFormatView;
                d.storageMode = MTLStorageModePrivate;
                return [dev newTextureWithDescriptor:d];
            };
            id<MTLTexture> A = make(MTLPixelFormatRGBA8Unorm), B = make(MTLPixelFormatRGBA16Float);
            auto level = [&](id<MTLTexture> t, int l) {
                return [t newTextureViewWithPixelFormat:t.pixelFormat
                                            textureType:MTLTextureType2D
                                                 levels:NSMakeRange(l, 1)
                                                 slices:NSMakeRange(0, 1)];
            };
            id<MTLBuffer> gp = [dev newBufferWithBytes:b.p.data() length:b.p.size() * sizeof(f3) options:MTLResourceStorageModeShared],
                          gn = [dev newBufferWithBytes:b.n.data() length:b.n.size() * sizeof(f3) options:MTLResourceStorageModeShared];
            GPatch P = {};
            P.size = simd_make_uint4(b.w, b.h, b.gw, b.gh);
            P.what.x = b.mat;
            id<MTLComputeCommandEncoder> e = [cb computeCommandEncoder];
            [e setBytes:&P length:sizeof P atIndex:0];
            [e setBuffer:mats offset:0 atIndex:1];
            [e setBuffer:gp offset:0 atIndex:2];
            [e setBuffer:gn offset:0 atIndex:3];
            [e setTexture:level(A, 0) atIndex:0];
            [e setTexture:level(B, 0) atIndex:1];
            [e setTexture:noise atIndex:2];
            run(e, kern[P_BAKE], b.w, b.h);
            for (int l = 1; l < lv; l++) {
                [e setTexture:level(A, l - 1) atIndex:0];
                [e setTexture:level(B, l - 1) atIndex:1];
                [e setTexture:level(A, l) atIndex:2];
                [e setTexture:level(B, l) atIndex:3];
                run(e, kern[P_SHRINK], std::max(1, b.w >> l), std::max(1, b.h >> l));
            }
            [e endEncoding];
            bkA[k] = [A newTextureViewWithPixelFormat:MTLPixelFormatRGBA8Unorm_sRGB];
            bkB[k] = B;
            bkBox[k] = simd_make_float4(b.x0, b.y0, 1 / b.sx, 1 / b.sy);
            bkT[k / 4][k % 4] = b.w / b.sx;
            b.p = b.n = {};
        }
        pace.run(cb);
        if (cb.error) {
            fprintf(stderr, "bake: %s\n", cb.error.localizedDescription.UTF8String);
            exit(1);
        }
    }
    // Samples are worth most where spread is high and rays are cheap: n ∝ σ / √cost minimises the error of the whole frame.
    // In: spread and cost per tile. Out: samples per slice for each tile. Returns the noise to expect.
    double share(float *p, int W, int H, double &per, double before, int slices, float target) {
        std::vector<double> want(size_t(W) * H), var(want.size());
        for (int y = 0; y < H; y++)
            for (int x = 0; x < W; x++) {
                double v = 0, s = 0;  // a tile listens to its neighbours, so that a spark on the border is not missed
                for (int b = std::max(0, y - 1); b <= std::min(H - 1, y + 1); b++)
                    for (int a = std::max(0, x - 1); a <= std::min(W - 1, x + 1); a++) {
                        double w = a == x && b == y ? 4 : 1;
                        v += w * p[(b * W + a) * 2];
                        s += w;
                    }
                size_t i = y * W + x;
                var[i] = std::max<double>(p[i * 2], v / s);
                want[i] = std::sqrt(var[i] / std::max(1.f, p[i * 2 + 1])) + 1e-6;
            }
        auto fill = [&](double budget, std::vector<double> &n) {  // scale until the mean is right, limits included
            double k = budget / (std::accumulate(want.begin(), want.end(), 0.) / want.size());
            for (int it = 0; it < 12; it++) {
                double s = 0;
                for (size_t i = 0; i < n.size(); i++) s += n[i] = std::clamp(want[i] * k, 1., budget * 8);
                k *= budget / (s / n.size());
            }
        };
        auto noise = [&](const std::vector<double> &n) {
            double e = 0;
            for (size_t i = 0; i < n.size(); i++) e += var[i] / (before + n[i] * slices);
            return std::sqrt(e / n.size());
        };
        std::vector<double> n(want.size());
        double base = per;
        fill(per, n);
        if (target > 0) {
            double lo = std::max(1., base * .35), hi = base * 3;
            for (int it = 0; it < 14; it++) {
                per = std::sqrt(lo * hi);
                fill(per, n);
                (noise(n) > target ? lo : hi) = per;
            }
        }
        if (getenv("GAB_PLAN")) {
            std::vector<double> u(n.size(), per), srt = var;
            std::sort(srt.begin(), srt.end());
            double tot = std::accumulate(srt.begin(), srt.end(), 0.), c = 0;
            fprintf(stderr, "plan: even %.5f, planned %.5f (%.2f dB) · share of the variance in the top", noise(u), noise(n),
                20 * std::log10(noise(u) / noise(n)));
            size_t j = srt.size();
            for (double q : {.01, .05, .1, .25, .5}) {
                while (j > size_t(srt.size() * (1 - q))) c += srt[--j];
                fprintf(stderr, " %.0f%%: %.0f%%", q * 100, 100 * c / tot);
            }
            fprintf(stderr, " · samples %.1f to %.1f\n", *std::min_element(n.begin(), n.end()), *std::max_element(n.begin(), n.end()));
        }
        for (size_t i = 0; i < n.size(); i++) p[i] = float(n[i]);
        return noise(n);
    }
    // The same with foresight. How much noise is left after the lab is known from a quick run of the film, so there is no need for a
    // pilot, and samples go where the finished picture is short of them: n = rate · (need / cost)^½.
    double deal(const Guide &G, float *p, int W, int H, double &per, double rate) {
        const size_t N = size_t(W) * H;
        std::vector<double> need(N), want(N);
        price.resize(N), spent.resize(N);
        auto at = [&](const std::vector<float> &v, float x, float y) {
            x = std::clamp(x * G.w - .5f, 0.f, G.w - 1.f), y = std::clamp(y * G.h - .5f, 0.f, G.h - 1.f);
            const int i = std::min(int(x), G.w - 2), j = std::min(int(y), G.h - 2), k = j * G.w + i;
            return mix(mix(v[k], v[k + 1], x - i), mix(v[k + G.w], v[k + G.w + 1], x - i), y - j);
        };
        for (int y = 0; y < H; y++)
            for (int x = 0; x < W; x++) {
                const size_t i = size_t(y) * W + x;
                need[i] = at(G.need, (x + .5f) / W, (y + .5f) / H);
                price[i] = at(G.cost, (x + .5f) / W, (y + .5f) / H);
                want[i] = std::sqrt(need[i] / price[i]);
            }
        const double least = 8, most = per * 8;  // with fewer the lab cannot tell noise from detail
        double k = rate > 0 ? rate : per / (std::accumulate(want.begin(), want.end(), 0.) / N), s = 0;
        for (int it = 0; it < 12; it++) {
            s = 0;
            for (size_t i = 0; i < N; i++) s += spent[i] = float(std::clamp(want[i] * k, least, most));
            if (rate > 0) break;
            k *= per / (s / N);
        }
        per = s / N;
        double e = 0;
        for (size_t i = 0; i < N; i++) e += need[i] / spent[i], p[i] = spent[i];
        return std::sqrt(e / N);
    }
    void run(id<MTLComputeCommandEncoder> e, id<MTLComputePipelineState> p, int W, int H) {
        [e setComputePipelineState:p];
        [e dispatchThreads:MTLSizeMake(W, H, 1) threadsPerThreadgroup:MTLSizeMake(8, 8, 1)];
    }
};
Renderer::Renderer() : d(new Impl) { tune(""); }
Renderer::~Renderer() {}
size_t Renderer::sceneTris() const { return d->tris; }
std::string Renderer::gpu() const { return d->dev.name.UTF8String; }
double Renderer::loadSeconds() const { return d->loadT; }
double Renderer::lab() {
    const double t = d->lab;
    d->lab = 0;
    return t;
}
double Renderer::yardstick() {
    @autoreleasepool {
        id<MTLBuffer> o = [d->dev newBufferWithLength:16 options:MTLResourceStorageModeShared];
        id<MTLCommandBuffer> cb = [d->q commandBuffer];
        id<MTLComputeCommandEncoder> e = [cb computeCommandEncoder];
        [e setBuffer:o offset:0 atIndex:0];
        d->run(e, d->kern[Impl::P_YARD], 1920, 1080);
        [e endEncoding];
        d->pace.run(cb);
        return cb.GPUEndTime - cb.GPUStartTime;
    }
}

// A mesh as the chip wants it: bare corners for the tree, everything else for the shader.
static void lay(const Mesh &m, void *points, GPrim *g) {
    const size_t n = m.tris();
    float *v = (float *)points;
    for (size_t j = 0; j < m.p.size(); j++) {
        v[j * 3] = m.p[j].x;
        v[j * 3 + 1] = m.p[j].y;
        v[j * 3 + 2] = m.p[j].z;
    }
    const Mesh *mp = &m;
    parallel((n + 16383) / 16384, [=](size_t b) {
        for (size_t j = b * 16384; j < std::min(n, (b + 1) * 16384); j++) {
            uint32_t a = mp->i[j * 3], c = mp->i[j * 3 + 1], e = mp->i[j * 3 + 2];
            f3 ng = unit(cross(mp->p[c] - mp->p[a], mp->p[e] - mp->p[a]));
            if (dot(ng, mp->n[a] + mp->n[c] + mp->n[e]) < 0) ng = -ng;
            g[j].ng = oct(ng);
            g[j].n[0] = oct(mp->n[a]);
            g[j].n[1] = oct(mp->n[c]);
            g[j].n[2] = oct(mp->n[e]);
            g[j].mat = mp->m[j];
            g[j].a[0] = pack10(mp->a[a]);
            g[j].a[1] = pack10(mp->a[c]);
            g[j].a[2] = pack10(mp->a[e]);
        }
    });
}
void Renderer::load(Scene &s) {
    if (s.light.size() > LIGHTS) {
        fprintf(stderr, "%zu lights, but the shader has room for %d\n", s.light.size(), LIGHTS);
        exit(1);
    }
    @autoreleasepool {
        double t0 = now();
        d->blas = [NSMutableArray new];
        d->tris = 0;
        d->meshTris.clear();
        d->first.clear();
        size_t all = 0;
        for (auto &m : s.mesh) d->first.push_back(all), all += m.tris();
        d->still = all;
        d->living.clear();
        d->prims = [d->dev newBufferWithLength:std::max<size_t>(1, all) * sizeof(GPrim) options:MTLResourceStorageModeShared];
        d->box.clear();
        std::vector<id<MTLBuffer>> keep;
        id<MTLCommandBuffer> cb = [d->q commandBuffer];
        id<MTLBuffer> sizes = [d->dev newBufferWithLength:std::max<size_t>(8, s.mesh.size() * 8) options:MTLResourceStorageModeShared];
        std::vector<id<MTLAccelerationStructure>> big;
        // In portions: what is built, what it needs meanwhile and its small copy never lie in memory for the whole scene at once
        size_t from = 0, load = 0;
        auto pack = [&](size_t to) {
            d->pace.run(cb);
            if (cb.error) {
                fprintf(stderr, "BLAS build: %s\n", cb.error.localizedDescription.UTF8String);
                exit(1);
            }
            keep.clear();
            cb = [d->q commandBuffer];
            id<MTLAccelerationStructureCommandEncoder> e = [cb accelerationStructureCommandEncoder];
            for (size_t k = from; k < to; k++) {
                id<MTLAccelerationStructure> c = [d->dev newAccelerationStructureWithSize:((uint64_t *)sizes.contents)[k]];
                [e copyAndCompactAccelerationStructure:big[k - from] toAccelerationStructure:c];
                [d->blas addObject:c];
                [d->live addAllocation:c];
            }
            [e endEncoding];
            d->pace.run(cb);
            big.clear();
            for (size_t k = from; k < to; k++) {
                Mesh &m = s.mesh[k];
                m.p = {}, m.n = {}, m.a = {}, m.i = {}, m.m = {};
            }
            from = to, load = 0;
            cb = [d->q commandBuffer];
        };
        for (size_t k = 0; k < s.mesh.size(); k++) @autoreleasepool {
            Mesh &m = s.mesh[k];
            size_t n = m.tris();
            if (!n) {
                fprintf(stderr, "mesh %zu (%s) has no triangles\n", k, m.name.c_str());
                exit(1);
            }
            d->meshTris.push_back(n);
            {
                f3 lo = V(1e9f), hi = V(-1e9f);
                for (auto &q : m.p) lo = simd_min(lo, q), hi = simd_max(hi, q);
                d->box.push_back(lo);
                d->box.push_back(hi);
            }
            d->tris += n;
            id<MTLBuffer> vb = [d->dev newBufferWithLength:m.p.size() * 12 options:MTLResourceStorageModeShared],
                          ib = [d->dev newBufferWithBytes:m.i.data() length:m.i.size() * 4 options:MTLResourceStorageModeShared];
            lay(m, vb.contents, (GPrim *)d->prims.contents + d->first[k]);
            MTLAccelerationStructureTriangleGeometryDescriptor *t = [MTLAccelerationStructureTriangleGeometryDescriptor descriptor];
            t.vertexBuffer = vb;
            t.vertexStride = 12;
            t.indexBuffer = ib;
            t.indexType = MTLIndexTypeUInt32;
            t.triangleCount = n;
            t.opaque = YES;
            MTLPrimitiveAccelerationStructureDescriptor *p = [MTLPrimitiveAccelerationStructureDescriptor descriptor];
            p.geometryDescriptors = @[ t ];
            p.usage = MTLAccelerationStructureUsagePreferFastIntersection;
            MTLAccelerationStructureSizes z = [d->dev accelerationStructureSizesWithDescriptor:p];
            id<MTLAccelerationStructure> a = [d->dev newAccelerationStructureWithSize:z.accelerationStructureSize];
            id<MTLBuffer> sc = [d->dev newBufferWithLength:z.buildScratchBufferSize options:MTLResourceStorageModePrivate];
            id<MTLAccelerationStructureCommandEncoder> e = [cb accelerationStructureCommandEncoder];
            [e buildAccelerationStructure:a descriptor:p scratchBuffer:sc scratchBufferOffset:0];
            [e writeCompactedAccelerationStructureSize:a toBuffer:sizes offset:k * 8 sizeDataType:MTLDataTypeULong];
            [e endEncoding];
            big.push_back(a);
            keep.push_back(vb);
            keep.push_back(ib);
            keep.push_back(sc);
            load += n;
            if (load > 5000000 || k + 1 == s.mesh.size()) pack(k + 1);
        }
        [d->live commit];
        [d->live requestResidency];
        d->mats = [d->dev newBufferWithBytes:s.mat.data() length:s.mat.size() * sizeof(GMat) options:MTLResourceStorageModeShared];
        d->nMat = s.mat.size();
        // Solid glass, hair and the weather need other kernels. Whoever has none pays nothing for them.
        bool glass = d->glassy, fur = d->furry, out = d->outside;
        for (auto &m : s.mat) glass |= (m.tex.z & 16) != 0, fur |= (m.tex.z & 64) != 0, out |= m.tex.x >= TEX_SKY;
        if (glass != d->glassy || fur != d->furry || out != d->outside) {
            d->glassy = glass, d->furry = fur, d->outside = out;
            d->kern = d->side[0] = d->compile(getenv("GAB_DEFINE") ?: "");
        }
        for (int k = 0; k < 2; k++) {
            Damage &g = s.damage[k];
            int W = std::max(1, g.w), H = std::max(1, g.h);
            uint16_t z[4] = {0, 0, 0, 0x7bff};
            auto up = [&](MTLPixelFormat f, const void *p, size_t row) {
                MTLTextureDescriptor *td = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:f width:W height:H mipmapped:NO];
                td.storageMode = MTLStorageModeShared;
                id<MTLTexture> t = [d->dev newTextureWithDescriptor:td];
                [t replaceRegion:MTLRegionMake2D(0, 0, W, H) mipmapLevel:0 withBytes:p bytesPerRow:row];
                return t;
            };
            d->dmg[k] = up(MTLPixelFormatRGBA16Float, g.w ? (void *)g.shape.data() : z, size_t(W) * 8);
            d->dmg[k + 2] = up(MTLPixelFormatRG8Unorm, g.w ? (void *)g.tint.data() : z, size_t(W) * 2);
            d->dmgBox[k] = g.w ? simd_make_float4(g.x0, g.z0, 1 / g.sx, 1 / g.sz) : simd_make_float4(1e6f, 1e6f, 1, 1);
            g.shape = {};
            g.tint = {};
        }
        d->bake(s);
        d->dome = d->tex(1, 1, MTLPixelFormatRGBA16Float);
        for (auto &m : s.mat)
            if (m.tex.x == TEX_SKY) {
                d->dome = d->tex(4096, 1024, MTLPixelFormatRGBA16Float);
                id<MTLCommandBuffer> c = [d->q commandBuffer];
                id<MTLComputeCommandEncoder> e = [c computeCommandEncoder];
                [e setBytes:&m length:sizeof m atIndex:0];
                [e setTexture:d->dome atIndex:0];
                [e setTexture:d->noise atIndex:2];
                d->run(e, d->kern[Impl::P_DOME], 4096, 1024);
                [e endEncoding];
                d->pace.run(c);
                break;
            }
        d->loadT = now() - t0;
    }
}

// New forms for a few meshes, between two pictures. Their triangles lie behind all the others in the list, their trees are built into
// the room of the last ones, and only when that is too small there is a new one.
void Renderer::renew(Scene &s) {
    if (s.fresh.empty()) return;
    @autoreleasepool {
        size_t end = d->still;
        for (int k : s.fresh) end += s.mesh[size_t(k)].tris();
        if (d->prims.length < end * sizeof(GPrim)) {
            id<MTLBuffer> more = [d->dev newBufferWithLength:(end + (end - d->still) / 3) * sizeof(GPrim) options:MTLResourceStorageModeShared];
            memcpy(more.contents, d->prims.contents, d->still * sizeof(GPrim));
            d->prims = more;
        }
        id<MTLCommandBuffer> cb = [d->q commandBuffer];
        size_t at = d->still;
        d->round++;
        bool moved = false;
        for (int k : s.fresh) {
            Mesh &m = s.mesh[size_t(k)];
            const size_t n = m.tris();
            if (!n) {
                fprintf(stderr, "mesh %d (%s) was made anew without triangles\n", k, m.name.c_str());
                exit(1);
            }
            Impl::Living &l = d->living[k];
            l.round = d->round;
            auto room = [&](id<MTLBuffer> __strong &b, size_t bytes, MTLResourceOptions o) {
                if (!b || b.length < bytes) b = [d->dev newBufferWithLength:bytes + bytes / 4 options:o];
            };
            room(l.points, m.p.size() * 12, MTLResourceStorageModeShared), room(l.corners, m.i.size() * 4, MTLResourceStorageModeShared);
            memcpy(l.corners.contents, m.i.data(), m.i.size() * 4);
            lay(m, l.points.contents, (GPrim *)d->prims.contents + at);
            f3 lo = V(1e9f), hi = V(-1e9f);
            for (auto &q : m.p) lo = simd_min(lo, q), hi = simd_max(hi, q);
            d->box[size_t(k) * 2] = lo, d->box[size_t(k) * 2 + 1] = hi;
            d->first[size_t(k)] = at, d->meshTris[size_t(k)] = n, at += n;
            MTLAccelerationStructureTriangleGeometryDescriptor *t = [MTLAccelerationStructureTriangleGeometryDescriptor descriptor];
            t.vertexBuffer = l.points, t.vertexStride = 12, t.indexBuffer = l.corners, t.indexType = MTLIndexTypeUInt32;
            t.triangleCount = n, t.opaque = YES;
            MTLPrimitiveAccelerationStructureDescriptor *p = [MTLPrimitiveAccelerationStructureDescriptor descriptor];
            p.geometryDescriptors = @[ t ];
            p.usage = MTLAccelerationStructureUsagePreferFastIntersection;
            const MTLAccelerationStructureSizes z = [d->dev accelerationStructureSizesWithDescriptor:p];
            if (!l.tree || l.tree.size < z.accelerationStructureSize) {
                [d->live removeAllocation:d->blas[NSUInteger(k)]];
                l.tree = [d->dev newAccelerationStructureWithSize:z.accelerationStructureSize * 5 / 4];
                d->blas[NSUInteger(k)] = l.tree;
                [d->live addAllocation:l.tree];
                moved = true;
            }
            room(l.scratch, std::max<size_t>(16, z.buildScratchBufferSize), MTLResourceStorageModePrivate);
            id<MTLAccelerationStructureCommandEncoder> e = [cb accelerationStructureCommandEncoder];
            [e buildAccelerationStructure:l.tree descriptor:p scratchBuffer:l.scratch scratchBufferOffset:0];
            [e endEncoding];
            m.p = {}, m.n = {}, m.a = {}, m.i = {}, m.m = {};
        }
        if (moved) [d->live commit], [d->live requestResidency];
        d->pace.run(cb);
        if (cb.error) {
            fprintf(stderr, "new forms: %s\n", cb.error.localizedDescription.UTF8String);
            exit(1);
        }
        s.fresh.clear();
    }
}
static GView viewOf(const Camera &c, int w, int h) {
    GView v;
    f3 fw = unit(c.at - c.eye), rt = unit(cross(fw, V(0, 1, 0))), up = cross(rt, fw);
    float tx = c.sensor * .5f / c.focal;
    v.eye = simd_make_float4(c.eye, 0);
    v.right = simd_make_float4(rt * std::cos(c.roll) + up * std::sin(c.roll), tx);
    v.up = simd_make_float4(up * std::cos(c.roll) - rt * std::sin(c.roll), tx * h / w);
    v.fwd = simd_make_float4(fw, 0);
    return v;
}
// How far does the fastest thing move across the picture while the shutter is open? That decides how many moments it needs.
static float travel(Film &film, Scene &s, float t, float open, const Settings &o, const std::vector<f3> &box) {
    film.pose(s, t - open * .5f);
    const std::vector<Inst> a = s.inst;
    const GView va = viewOf(o.look ? o.view : film.camera(t - open * .5f), o.w, o.h);
    film.pose(s, t + open * .5f);
    const GView vb = viewOf(o.look ? o.view : film.camera(t + open * .5f), o.w, o.h);
    auto see = [&](const GView &v, f3 p) {
        f3 q = p - v.eye.xyz;
        float z = dot(q, v.fwd.xyz);
        if (z < .02f) return V(1e6f, 1e6f, 0);
        return V((dot(q, v.right.xyz) / (z * v.right.w) * .5f + .5f) * o.w, (.5f - dot(q, v.up.xyz) / (z * v.up.w) * .5f) * o.h, 1);
    };
    auto in = [&](f3 r) { return r.z && r.x > -.05f * o.w && r.x < 1.05f * o.w && r.y > -.05f * o.h && r.y < 1.05f * o.h; };
    float best = 0;
    std::unordered_map<uint32_t, size_t> was;  // the list grows while things break: the same place in it is not the same thing
    for (size_t i = 0; i < a.size(); i++)
        if (a[i].id) was[a[i].id] = i;
    for (size_t i = 0; i < s.inst.size(); i++) {
        const Inst &y = s.inst[i];
        const auto it = was.find(y.id);
        if (y.id ? it == was.end() : i >= a.size()) continue;
        const Inst &x = a[y.id ? it->second : i];
        if (x.mesh != y.mesh || x.id != y.id || y.mask == DUST || !memcmp(&x.xf, &y.xf, sizeof x.xf)) continue;
        const f3 lo = box[x.mesh * 2], hi = box[x.mesh * 2 + 1], e = hi - lo;
        if (len(e) * len(y.xf.columns[0].xyz) < .006f) continue;  // crumbs may skip
        const int ax = e.x > e.y && e.x > e.z ? 0 : e.y > e.z ? 1 : 2;
        for (int k = 0; k <= 8; k++)  // along the longest side too: the visible half of a handle counts, its far end does not
            for (int c = 0; c < 4; c++) {
                f3 q = lo;
                q[ax] += e[ax] * k / 8;
                if (c & 1) q[(ax + 1) % 3] = hi[(ax + 1) % 3];
                if (c & 2) q[(ax + 2) % 3] = hi[(ax + 2) % 3];
                const f3 u = see(va, pt(x.xf, q)), v = see(vb, pt(y.xf, q));
                if (u.z && v.z && (in(u) || in(v))) best = std::max(best, std::min(len(u - v), float(o.w)));
            }
    }
    return best;
}
// Paths from eight moments of the film, with everything that moves taken away. What they find out is kept as an average per
// patch; a patch that few paths have seen stays unknown, and light that arrives there is traced as before.
void Renderer::learn(Film &film, Scene &s, const Settings &o) {
    @autoreleasepool {
        const double t0 = now();
        const uint32_t N = Impl::SLOTS;
        d->cell = s.patch;
        d->lesson = [d->dev newBufferWithLength:size_t(N) * 32 options:MTLResourceStorageModeShared];
        memset(d->lesson.contents, 0, d->lesson.length);
        Settings q = o;
        q.learn = true;
        q.adapt = q.look = false;
        q.step = 0;
        q.slices = 2;
        q.spp = 2 * std::max(1, int(std::lround(o.lessons * 1e6 / 16 / (double(o.w) * o.h))));
        double gpu = 0;
        for (int k = 0; k < 8; k++) {
            q.seed = 0x5eed + k;
            gpu += trace(film, s, (k + .5f) / 8 * film.frames / film.fps, q).trace;
        }
        d->memory = [d->dev newBufferWithLength:size_t(N) * 8 options:MTLResourceStorageModeShared];
        const uint32_t *in = (const uint32_t *)d->lesson.contents;
        auto *out = (simd_uint2 *)d->memory.contents;
        size_t known = 0, seen = 0;
        double told = 0;
        for (size_t i = 0; i < N; i++, in += 8) {
            out[i] = simd_make_uint2(in[0], ~0u);
            if (!in[0]) continue;
            seen++;
            told += in[1];
            if (in[1] < 32) continue;
            known++;
            double c[3], m = 1e-9;
            for (int k = 0; k < 3; k++) m = std::max(m, c[k] = (in[2 + k * 2] + 4294967296. * in[3 + k * 2]) / 65536 / in[1]);
            int e = std::clamp(int(std::floor(std::log2(m))) + 1, -15, 15);  // nine bits per colour, one exponent for all three
            if (std::lround(m * std::exp2(9 - e)) > 511) e++;
            uint32_t v = uint32_t(e + 15) << 27;
            for (int k = 0; k < 3; k++) v |= uint32_t(std::clamp<long>(std::lround(c[k] * std::exp2(9 - e)), 0, 511)) << 9 * k;
            out[i].y = v;
        }
        d->lesson = nil;
        fprintf(stderr,
            "light memory: %zu patches of %.0f mm known, %zu too rarely seen · %.1f million paths · %.2f s, %.2f s on the GPU\n", known,
            s.patch * 1e3f, seen - known, told * 1e-6, now() - t0, gpu);
    }
}
Stats Renderer::trace(Film &film, Scene &s, float t, const Settings &o) {
    Stats st;
    const bool recall = o.memory && s.patch > 0 && !o.learn;
    if (recall && (!d->memory || d->cell != s.patch)) learn(film, s, o);
    if (!o.learn) film.shape(s, t), renew(s);
    @autoreleasepool {
        d->size(o.w, o.h);
        double c0 = now();
        memset(d->acc.contents, 0, d->acc.length);
        memset(d->sqr.contents, 0, d->sqr.length);
        memset(d->alb.contents, 0, d->alb.length);
        memset(d->nrm.contents, 0, d->nrm.length);
        memset(d->met.contents, 0, d->met.length);
        const float open = film.shutter / film.fps;
        int slices = std::max(2, std::min(o.slices, o.spp)) & ~1;
        const float far = travel(film, s, t, open, o, d->box);
        const int tw = (o.w + TILE - 1) / TILE, th = (o.h + TILE - 1) / TILE;
        if (!d->plan || d->plan.length < size_t(tw) * th * 8)
            d->plan = [d->dev newBufferWithLength:size_t(tw) * th * 8 options:MTLResourceStorageModeShared];
        const bool led = o.adapt && o.guide && o.guide->w > 1 && !o.learn;  // the samples are shared out beforehand
        double each = o.spp;
        if (led) {
            st.noise = d->deal(*o.guide, (float *)d->plan.contents, tw, th, each, o.rate);
            slices = std::clamp(int(each) & ~1, 16, slices);
        }
        if (o.step > 0 && slices >= 8) slices = std::max(slices, std::min(224, (int(far / o.step) + 7) & ~7));
        const int per = std::max(1, int(std::lround(double(o.spp) / slices)));
        st.slices = slices;
        NSMutableArray<id<MTLCommandBuffer>> *cbs = [NSMutableArray new];
        while (int(d->tInst.size()) < slices) {
            d->tInst.push_back(nil);
            d->tData.push_back(nil);
            d->tlas.push_back(nil);
            d->tScratch.push_back(nil);
        }
        // A quarter of the slices go first, spread over the shutter, and find out where the noise is.
        const bool adapt = o.adapt && slices >= 8 && !led;
        if (led)
            for (size_t i = 0; i < size_t(tw) * th; i++) ((float *)d->plan.contents)[i] /= slices;
        std::vector<int> order;
        for (int pass = 0; pass < 2; pass++)
            for (int k = 0; k < slices; k++)
                if ((adapt && k % 8 >= 2) == (pass == 1)) order.push_back(k);
        int pilots = adapt ? 0 : slices, seen[2] = {0, 0}, middle = order[0];
        if (adapt)
            for (int k = 0; k < slices; k++) pilots += k % 8 < 2;
        for (int k = 0; k < pilots; k++)
            if (std::abs(2 * order[k] + 1 - slices) < std::abs(2 * middle + 1 - slices)) middle = order[k];
        int lit = 0;  // rays that every cell of the powder has sent to the lights so far
        for (int at = 0; at < slices; at++) {
            const int k = order[at];
            float ts = t + open * ((k + .5f) / slices - .5f);
            film.pose(s, ts);
            if (!d->living.empty())
                for (auto &i : s.inst) {
                    auto l = d->living.find(int(i.mesh));
                    if (l == d->living.end() || l->second.round == d->round) continue;
                    fprintf(stderr, "mesh %d (%s) is in the picture, but `shape` made others anew and not this one\n", int(i.mesh), s.mesh[i.mesh].name.c_str());
                    exit(1);
                }
            if (!at && (d->dusty = s.air.nx > 0 && !o.learn)) {
                d->breathe(s.air);
                const size_t n = size_t(o.w) * o.h * 32;
                if (!d->veil) {
                    d->veil = [d->dev newBufferWithLength:n options:MTLResourceStorageModeShared];
                    d->soft = d->tex(o.w, o.h, MTLPixelFormatRGBA16Float);
                    d->mist = d->block((o.w + 3) / 4, (o.h + 3) / 4, SHEETS);
                } else memset(d->veil.contents, 0, n);
            }
            Camera c = o.look ? o.view : film.camera(ts);
            size_t n = s.inst.size();
            if (!at) {
                st.inst = n;
                for (auto &i : s.inst) st.tris += d->meshTris[i.mesh];
            }
            if (!d->tInst[k] || d->tInst[k].length < n * sizeof(MTLAccelerationStructureUserIDInstanceDescriptor)) {
                size_t cap = n + n / 4 + 16;
                d->tInst[k] = [d->dev newBufferWithLength:cap * sizeof(MTLAccelerationStructureUserIDInstanceDescriptor)
                                                  options:MTLResourceStorageModeShared];
                d->tData[k] = [d->dev newBufferWithLength:cap * sizeof(GInst) options:MTLResourceStorageModeShared];
                d->tlas[k] = nil;
            }
            auto *di = (MTLAccelerationStructureUserIDInstanceDescriptor *)d->tInst[k].contents;
            auto *gi = (GInst *)d->tData[k].contents;
            for (size_t j = 0; j < n; j++) {
                const Inst &i = s.inst[j];
                auto &x = di[j];
                for (int c2 = 0; c2 < 4; c2++)
                    x.transformationMatrix.columns[c2] = MTLPackedFloat3Make(i.xf.columns[c2].x, i.xf.columns[c2].y, i.xf.columns[c2].z);
                x.options = MTLAccelerationStructureInstanceOptionOpaque | MTLAccelerationStructureInstanceOptionDisableTriangleCulling;
                const bool still = !i.id && i.mask != DUST;
                x.mask = o.learn && !still ? 0 : i.mask;
                x.intersectionFunctionTableOffset = 0;
                x.accelerationStructureIndex = i.mesh;
                x.userID = uint32_t(j);
                m4 r = simd_transpose(i.xf), v = simd_transpose(simd_inverse(i.xf));
                for (int a = 0; a < 3; a++) {
                    gi[j].o2w[a] = r.columns[a];
                    gi[j].w2o[a] = v.columns[a];
                }
                gi[j].param = i.param;
                gi[j].org = i.org;
                gi[j].info = simd_make_uint4(i.seed, i.id, still, uint32_t(d->first[i.mesh]));
            }
            MTLInstanceAccelerationStructureDescriptor *id_ = [MTLInstanceAccelerationStructureDescriptor descriptor];
            id_.instancedAccelerationStructures = d->blas;
            id_.instanceCount = n;
            id_.instanceDescriptorBuffer = d->tInst[k];
            id_.instanceDescriptorType = MTLAccelerationStructureInstanceDescriptorTypeUserID;
            id_.instanceDescriptorStride = sizeof(MTLAccelerationStructureUserIDInstanceDescriptor);
            MTLAccelerationStructureSizes z = [d->dev accelerationStructureSizesWithDescriptor:id_];
            if (!d->tlas[k] || d->tlas[k].size < z.accelerationStructureSize || d->tScratch[k].length < z.buildScratchBufferSize) {
                d->tlas[k] = [d->dev newAccelerationStructureWithSize:z.accelerationStructureSize * 5 / 4];
                d->tScratch[k] = [d->dev newBufferWithLength:std::max<size_t>(16, z.buildScratchBufferSize * 5 / 4)
                                                     options:MTLResourceStorageModePrivate];
            }
            GFrame F = {};
            const GView view = viewOf(c, o.w, o.h);
            const f3 fw = view.fwd.xyz;
            F.eye = simd_make_float4(c.eye, c.focal * .0005f / c.fstop);
            F.right = view.right;
            F.up = view.up;
            F.fwd = simd_make_float4(fw, c.focus);
            F.lens = simd_make_float4(c.blades, c.poly, c.cat, c.rim);
            f3 pn = unit(mix(fw, V(0, -1, 0), c.tilt));  // tilting the lens swings the plane of focus down onto the table
            F.sharp = simd_make_float4(pn, dot(pn, fw) * c.focus);
            F.fog = s.fog;
            F.fogTint = s.fogTint;
            for (int a = 0; a < 3; a++) F.env[a] = s.env[a];
            F.time = simd_make_float4(ts, s.simTime, 0, 0);
            const int side = k & 1;
            F.size = simd_make_uint4(o.w, o.h, per, seen[side] * per);
            F.plan =
                led ? simd_make_uint4(2, seen[side], 0, tw) : simd_make_uint4(at >= pilots, seen[side] - pilots / 2, pilots / 2 * per, tw);
            seen[side]++;
            F.ctl = simd_make_uint4(o.bounces, uint32_t(s.light.size()), o.seed, uint32_t(k & 1) | (k == middle ? 2 : 0));
            F.clampv = simd_make_float4(8, .3f, 0, 0);
            F.dmg[0] = d->dmgBox[0];
            F.dmg[1] = d->dmgBox[1];
            for (int a = 0; a < 8; a++) F.bake[a] = d->bkBox[a];
            F.bakeT[0] = d->bkT[0];
            F.bakeT[1] = d->bkT[1];
            F.live[0] = simd_make_float4(s.live[0], recall || o.learn ? s.patch : 0);
            F.live[1] = simd_make_float4(s.live[1], Impl::SLOTS);
            for (size_t j = 0, b = 0; j < n; j++) {
                const Inst &i = s.inst[j];
                const Mesh &m = s.mesh[i.mesh];
                if (m.ball <= 0 || !di[j].mask) continue;
                if (b == BALLS) {
                    fprintf(stderr, "more than %d balls of glass, and the shader has no room for them\n", BALLS);
                    exit(1);
                }
                const GMat &g = s.mat[m.mat];
                auto eat = [&](float left) { return -std::log(std::max(left, 1e-4f)) / g.tp.x; };
                F.ball[b * 2] = simd_make_float4(i.xf.columns[3].xyz, m.ball * len(i.xf.columns[0].xyz));
                F.ball[b++ * 2 + 1] = simd_make_float4(eat(g.base.x), eat(g.base.y), eat(g.base.z), g.spec.x);
            }
            if (d->dusty) {
                F.air[0] = simd_make_float4(s.air.lo, 1);
                F.air[1] = simd_make_float4(1 / s.air.size, s.air.sky);
                for (int a = 0; a < 2; a++) {
                    float bits;
                    memcpy(&bits, &s.air.lights[a], 4);
                    F.air[2 + a] = simd_make_float4(s.air.tint[a], bits);
                }
            }
            id<MTLCommandBuffer> cb = [d->q commandBuffer];
            id<MTLAccelerationStructureCommandEncoder> ae = [cb accelerationStructureCommandEncoder];
            [ae buildAccelerationStructure:d->tlas[k] descriptor:id_ scratchBuffer:d->tScratch[k] scratchBufferOffset:0];
            [ae endEncoding];
            id<MTLComputeCommandEncoder> e = [cb computeCommandEncoder];
            [e setBytes:&F length:sizeof F atIndex:0];
            [e setAccelerationStructure:d->tlas[k] atBufferIndex:1];
            [e setBuffer:d->tData[k] offset:0 atIndex:2];
            [e setBuffer:d->mats offset:0 atIndex:3];
            [e setBytes:s.light.data() length:s.light.size() * sizeof(GLight) atIndex:4];
            [e setBuffer:d->acc offset:0 atIndex:5];
            [e setBuffer:d->sqr offset:0 atIndex:6];
            [e setBuffer:d->alb offset:0 atIndex:7];
            [e setBuffer:d->nrm offset:0 atIndex:8];
            [e setBuffer:d->met offset:0 atIndex:10];
            [e setBuffer:d->who offset:0 atIndex:11];
            [e setBuffer:d->plan offset:0 atIndex:9];
            if (o.learn) [e setBuffer:d->lesson offset:0 atIndex:12];
            [e setBuffer:d->memory offset:0 atIndex:13];
            [e setBuffer:d->prims offset:0 atIndex:14];
            [e setTextures:d->dmg withRange:NSMakeRange(0, 4)];
            [e setTextures:d->bkA withRange:NSMakeRange(4, 8)];
            [e setTextures:d->bkB withRange:NSMakeRange(12, 8)];
            [e setTexture:d->noise atIndex:20];
            [e setTexture:d->dome atIndex:24];
            if (d->dusty) {
                [e setTexture:d->air atIndex:21];
                [e setBuffer:d->veil offset:0 atIndex:15];
                if (at % std::max(4, slices / 6) == 0) {  // light the cloud, a little better each time
                    const simd_uint2 G = simd_make_uint2(uint32_t(lit), 8);
                    const MTLSize grid = MTLSizeMake(d->air.width, d->air.height, d->air.depth), group = MTLSizeMake(8, 4, 4);
                    [e setBytes:&G length:sizeof G atIndex:9];
                    [e setTexture:d->lit atIndex:22];
                    [e setTexture:d->glow atIndex:23];
                    [e setComputePipelineState:d->kern[Impl::P_SHINE]];
                    [e dispatchThreads:grid threadsPerThreadgroup:group];
                    [e setComputePipelineState:d->kern[Impl::P_GLOW]];
                    [e dispatchThreads:grid threadsPerThreadgroup:group];
                    [e setTexture:d->glow atIndex:22];
                    [e setTexture:d->mist atIndex:23];
                    d->run(e, d->kern[Impl::P_MIST], int(d->mist.width), int(d->mist.height));
                    [e setBuffer:d->plan offset:0 atIndex:9];
                    lit += 8;
                }
                [e setTexture:d->mist atIndex:22];
            }
            d->run(e, o.learn ? d->kern[Impl::P_LEARN] : d->dusty ? d->kern[Impl::P_DUSTY] : d->kern[Impl::P_TRACE], o.w, o.h);
            if (at == pilots - 1 && adapt) {
                GPost P = {};
                P.size = simd_make_uint4(o.w, o.h, pilots * per, 0);
                [e setBytes:&P length:sizeof P atIndex:0];
                d->run(e, d->kern[Impl::P_SURVEY], tw, th);
            }
            [e endEncoding];
            if (at < pilots) d->pace.commit(cb);
            [cbs addObject:cb];
        }
        st.spp = led ? each : per * slices;
        if (!led) d->spent.assign(size_t(tw) * th, per * slices), d->price.assign(size_t(tw) * th, 1);
        if (adapt) {  // the rest was prepared meanwhile and waits for its sample counts
            [cbs[pilots - 1] waitUntilCompleted];
            double left = std::max(1., double(o.spp - pilots * per) / (slices - pilots));  // what is left of the samples asked for
            const float *q = (const float *)d->plan.contents;
            for (size_t i = 0; i < d->price.size(); i++) d->price[i] = std::max(1.f, q[i * 2 + 1]);
            st.noise = d->share((float *)d->plan.contents, tw, th, left, pilots * per, slices - pilots, o.target);
            st.spp = pilots * per + left * (slices - pilots);
            for (size_t i = 0; i < d->spent.size(); i++) d->spent[i] = pilots * per + q[i] * (slices - pilots);
            for (int k = pilots; k < slices; k++) d->pace.commit(cbs[k]);
        }
        st.cpu = now() - c0;
        [cbs.lastObject waitUntilCompleted];
        d->pace.settle();
        double until = 0;
        for (id<MTLCommandBuffer> cb in cbs) {
            st.trace += std::max(0., cb.GPUEndTime - std::max(until, cb.GPUStartTime));  // they may overlap
            until = std::max(until, cb.GPUEndTime);
            if (cb.error) {
                fprintf(stderr, "trace: %s\n", cb.error.localizedDescription.UTF8String);
                exit(1);
            }
        }
        const float *r = (const float *)d->sqr.contents;
        for (size_t i = 0, n = size_t(o.w) * o.h; i < n; i++) st.rays += r[i * 4 + 3];
    }
    return st;
}
void Renderer::resolve(const Settings &o, bool denoise) {
    @autoreleasepool {
        id<MTLCommandBuffer> cb = [d->q commandBuffer];
        id<MTLComputeCommandEncoder> e = [cb computeCommandEncoder];
        id<MTLTexture> t[6] = {d->A, d->B, d->V, d->F1, d->F2, d->F3};
        d->split(e, t, denoise);
        const float single[3] = {7, .55f, .12f};  // a frame without neighbours has more noise to remove
        if (denoise) d->clean(e, t, d->HDR, single);
        if (d->dusty) {
            d->layer(e, d->soft);
            d->over(e, d->soft);
        }
        [e endEncoding];
        d->pace.run(cb);
        d->lab += cb.GPUEndTime - cb.GPUStartTime;
    }
}
void Renderer::hold(int f, Film &film, Scene &s, float t, const Settings &o) {
    @autoreleasepool {
        auto &h = d->held[f % HOLD];
        if (!h.t[0] || int(h.t[0].width) != d->w || int(h.t[0].height) != d->h)
            for (auto &t : h.t) t = d->tex(d->w, d->h, MTLPixelFormatRGBA16Float);
        id<MTLCommandBuffer> cb = [d->q commandBuffer];
        id<MTLComputeCommandEncoder> e = [cb computeCommandEncoder];
        d->split(e, h.t, true);
        d->clean(e, h.t, h.t[6], d->tune + 6, true);  // a quick look, only to judge the neighbours by
        h.dusty = d->dusty;
        if (h.dusty) {  // powder moves with nothing else, so it is not pooled: every frame keeps its own
            if (!h.soft || int(h.soft.width) != d->w || int(h.soft.height) != d->h) h.soft = d->tex(d->w, d->h, MTLPixelFormatRGBA16Float);
            d->layer(e, h.soft);
        }
        [e endEncoding];
        d->pace.run(cb);
        d->lab += cb.GPUEndTime - cb.GPUStartTime;
        h.at = f;
        h.spent = d->spent, h.price = d->price;
        h.cam = viewOf(o.look ? o.view : film.camera(t), d->w, d->h);
        h.pose.clear();
        film.pose(s, t);
        for (auto &i : s.inst) {
            if (!i.id) continue;
            if (h.pose.size() <= i.id) h.pose.resize(i.id + 1, m4{});
            h.pose[i.id] = i.xf;
        }
    }
}
bool Renderer::holds(int f) const { return d->held[f % HOLD].at == f; }
void Renderer::spent(int f, std::vector<float> &n, std::vector<float> &rays) const {
    const auto &h = d->held[f % HOLD];
    n = h.spent, rays = h.price;
}
bool Guide::load(const std::string &path) {
    int32_t k[4] = {};
    FILE *f = fopen(path.c_str(), "rb");
    if (!f) return false;
    bool ok = fread(k, 4, 4, f) == 4 && k[0] == 0x47554944 && k[1] > 1 && k[2] > 1 && k[1] < 4096 && k[2] < 4096;
    if (ok) {
        w = k[1], h = k[2];
        need.resize(size_t(w) * h), cost.resize(need.size());
        ok = fread(need.data(), 4, need.size(), f) == need.size() && fread(cost.data(), 4, cost.size(), f) == cost.size();
    }
    fclose(f);
    if (!ok) w = h = 0;
    return ok;
}
void Guide::save(const std::string &path) const {
    const int32_t k[4] = {0x47554944, w, h, 0};
    if (FILE *f = fopen((path + ".part").c_str(), "wb")) {
        fwrite(k, 4, 4, f);
        fwrite(need.data(), 4, need.size(), f);
        fwrite(cost.data(), 4, cost.size(), f);
        fclose(f);
        rename((path + ".part").c_str(), path.c_str());
    }
}
void Renderer::steady(int f, int reach) {
    @autoreleasepool {
        GView v[HOLD];
        const Impl::Held *h[HOLD];
        uint32_t n = 0;
        for (int j = 0; j <= 2 * std::min(reach, (HOLD - 1) / 2); j++) {  // this frame first, then outwards
            const int g = f + (j & 1 ? (j + 1) / 2 : -j / 2);
            if (g < 0 || !holds(g)) continue;
            h[n] = &d->held[g % HOLD];
            v[n++] = h[n]->cam;
        }
        if (!n) return;
        // How every numbered thing got from this frame to the others: three rows each. What was not there yet is sent far away.
        const std::vector<m4> &me = h[0]->pose;
        const uint32_t N = std::max<uint32_t>(1, uint32_t(me.size()));
        id<MTLBuffer> path = [d->dev newBufferWithLength:size_t(n) * N * 48 options:MTLResourceStorageModeShared];
        f4 *row = (f4 *)path.contents;
        for (uint32_t k = 0; k < n; k++)
            for (uint32_t i = 0; i < N; i++) {
                m4 m = ident();
                if (i) {
                    const bool both = i < h[k]->pose.size() && h[k]->pose[i].columns[3].w > 0 && me[i].columns[3].w > 0;
                    m = both ? h[k]->pose[i] * simd_inverse(me[i]) : move(V(1e6f));
                }
                m = simd_transpose(m);
                for (int c = 0; c < 3; c++) *row++ = m.columns[c];
            }
        GPost P = {};
        P.size = simd_make_uint4(d->w, d->h, N, n);
        const f4 K = simd_make_float4(d->tune[0], d->tune[1], d->tune[2], d->tune[9]);
        id<MTLCommandBuffer> cb = [d->q commandBuffer];
        id<MTLComputeCommandEncoder> e = [cb computeCommandEncoder];
        [e setBytes:&P length:sizeof P atIndex:0];
        [e setBytes:v length:sizeof v atIndex:1];
        [e setBytes:&K length:16 atIndex:2];
        [e setBuffer:path offset:0 atIndex:3];
        for (int k = 0; k < HOLD; k++) {
            const Impl::Held &q = *h[k < int(n) ? k : 0];
            [e setTexture:q.t[6] atIndex:k];
            for (int c = 0; c < 4; c++) [e setTexture:q.t[c] atIndex:HOLD * (c + 1) + k];
            [e setTexture:q.t[5] atIndex:HOLD * 5 + k];
        }
        id<MTLTexture> to[6] = {d->A, d->B, d->V, h[0]->t[4], d->F1, d->F3};
        for (int c = 0; c < 6; c++) [e setTexture:to[c] atIndex:HOLD * 6 + c];
        d->run(e, d->kern[Impl::P_GATHER], d->w, d->h);
        id<MTLTexture> t[6] = {d->A, d->B, d->V, d->F1, h[0]->t[4], d->F3};
        d->clean(e, t, d->HDR, d->tune + 3);
        if (h[0]->dusty) d->over(e, h[0]->soft);
        [e endEncoding];
        d->pace.run(cb);
        d->lab += cb.GPUEndTime - cb.GPUStartTime;
    }
}
void Renderer::rival(const std::string &define) { d->side[1] = d->compile(define); }
void Renderer::use(int k) { d->kern = d->side[k], trial = k; }
void Renderer::tune(const std::string &s) {
    static const float usual[12] = {1, 2, 1e-3f, 5, .40f, .12f, 4, .55f, .12f, 60, 2, .5f};
    std::copy(usual, usual + 12, d->tune);
    std::stringstream q(s);
    int k = 0;
    for (std::string v; k < 12 && std::getline(q, v, ',');) d->tune[k++] = strtof(v.c_str(), 0);
}
void Renderer::develop(const GPost &look) {
    @autoreleasepool {
        GPost P = look;
        P.size.x = d->w;
        P.size.y = d->h;
        id<MTLCommandBuffer> cb = [d->q commandBuffer];
        id<MTLComputeCommandEncoder> e = [cb computeCommandEncoder];
        auto &D = d->pyr;
        auto &U = d->pyu;
        int n = int(D.size());
        for (int k = 0; k < n; k++) {
            [e setTexture:k ? D[k - 1] : d->HDR atIndex:0];
            [e setTexture:D[k] atIndex:1];
            d->run(e, d->kern[Impl::P_DOWN], int(D[k].width), int(D[k].height));
        }
        for (int k = n - 2; k >= 0; k--) {
            float g = .62f;
            [e setBytes:&g length:4 atIndex:0];
            [e setTexture:k == n - 2 ? D[n - 1] : U[k + 1] atIndex:0];
            [e setTexture:D[k] atIndex:1];
            [e setTexture:U[k] atIndex:2];
            d->run(e, d->kern[Impl::P_UP], int(U[k].width), int(U[k].height));
        }
        [e setBytes:&P length:sizeof P atIndex:0];
        [e setTexture:d->HDR atIndex:0];
        [e setTexture:U[0] atIndex:1];
        [e setTexture:D[std::min(2, n - 1)] atIndex:2];
        [e setTexture:d->OUT atIndex:3];
        d->run(e, d->kern[Impl::P_GRADE], d->w, d->h);
        [e endEncoding];
        d->pace.run(cb);
    }
}
void Renderer::read(std::vector<uint16_t> &v) {
    v.resize(size_t(d->w) * d->h * 4);
    [d->HDR getBytes:v.data() bytesPerRow:d->w * 8 fromRegion:MTLRegionMake2D(0, 0, d->w, d->h) mipmapLevel:0];
}
void Renderer::half(int k, std::vector<uint16_t> &v) {
    size_t n = size_t(d->w) * d->h;
    v.resize(n * 4);
    const float *a = (const float *)d->acc.contents + n * 4 * k, *q = d->dusty ? (const float *)d->veil.contents + n * 4 * k : nullptr;
    for (size_t i = 0; i < n * 4; i++) {
        const float c = 1 / std::max(1.f, a[i | 3]);
        __fp16 x = __fp16(a[i] * c);
        if (q && (i & 3) < 3) {
            const float *b = a + (i & ~size_t(3)), l = .2126f * b[0] + .7152f * b[1] + .0722f * b[2];
            x = __fp16((a[i] * (l > 1e-7f ? sat(q[i | 3] / l) : 1) + q[i]) * c);
        }
        memcpy(&v[i], &x, 2);
    }
}
void Renderer::write(const std::vector<uint16_t> &v, int w, int h) {
    d->size(w, h);
    [d->HDR replaceRegion:MTLRegionMake2D(0, 0, w, h) mipmapLevel:0 withBytes:v.data() bytesPerRow:w * 8];
}
void *Renderer::print() { return (__bridge void *)d->OUT; }
bool Renderer::png(const std::string &path) {
    @autoreleasepool {
        std::vector<uint8_t> px(size_t(d->w) * d->h * 4);
        [d->OUT getBytes:px.data() bytesPerRow:d->w * 4 fromRegion:MTLRegionMake2D(0, 0, d->w, d->h) mipmapLevel:0];
        CGColorSpaceRef cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        CGContextRef c = CGBitmapContextCreate(
            px.data(), d->w, d->h, 8, d->w * 4, cs, uint32_t(kCGImageAlphaNoneSkipFirst) | uint32_t(kCGBitmapByteOrder32Little));
        CGImageRef im = CGBitmapContextCreateImage(c);
        bool jpg = path.size() > 4 && path.substr(path.size() - 4) == ".jpg";
        CGImageDestinationRef de = CGImageDestinationCreateWithURL((__bridge CFURLRef)[NSURL fileURLWithPath:@(path.c_str())],
            (__bridge CFStringRef)(jpg ? UTTypeJPEG : UTTypePNG).identifier, 1, NULL);
        bool ok = false;
        if (de) {
            CGImageDestinationAddImage(de, im, (__bridge CFDictionaryRef) @{(id)kCGImageDestinationLossyCompressionQuality : @.92});
            ok = CGImageDestinationFinalize(de);
            CFRelease(de);
        }
        CGImageRelease(im);
        CGContextRelease(c);
        CGColorSpaceRelease(cs);
        return ok;
    }
}
}  // namespace gab
