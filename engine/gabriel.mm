// GABRIEL · the Metal host: uploads geometry, rebuilds the scene for every slice of the shutter, runs the kernels.
#import <Metal/Metal.h>
#import <ImageIO/ImageIO.h>
#import <CoreGraphics/CoreGraphics.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include "gabriel.h"
#include <numeric>
#include <sstream>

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
    id<MTLComputePipelineState> pTrace, pLearn, pResolve, pDenoise, pGather, pDown, pUp, pGrade, pYard, pBake, pShrink, pSurvey, pBlock;
    id<MTLTexture> noise;
    id<MTLBuffer> plan;
    NSMutableArray<id<MTLAccelerationStructure>> *blas;
    id<MTLResidencySet> live;
    id<MTLBuffer> mats;
    id<MTLTexture> dmg[4];
    size_t nMat = 0, tris = 0;
    std::vector<size_t> meshTris, first;  // triangles of each mesh, and where they start in `prims`
    std::vector<f3> box;                  // around each mesh, two corners
    double loadT = 0, lab = 0;
    std::vector<id<MTLAccelerationStructure>> tlas;
    std::vector<id<MTLBuffer>> tScratch, tInst, tData;
    size_t tCap = 0;
    int w = 0, h = 0;
    id<MTLBuffer> acc, sqr, alb, nrm, met, who;
    id<MTLTexture> A, B, V, F1, F2, HDR, OUT;
    std::vector<id<MTLTexture>> pyr, pyu;
    struct Held {  // a frame that can lend its samples: both halves, their spread, two feature maps, a cleaned look
        id<MTLTexture> t[6];
        GView cam;
        std::vector<m4> pose;  // where every numbered thing was
        int at = -1;
    } held[HOLD];
    // Trust in a neighbour: how fast it falls, what counts as noise, what interpolation alone may cost.
    // Then twice radius, strength and share of the raw picture: for the finished frame, and for the quick look.
    float tune[10];
    f4 dmgBox[2];
    id<MTLTexture> bkA[8], bkB[8], none;
    f4 bkBox[8] = {}, bkT[2] = {};
    enum { SLOTS = 1 << 19 };
    id<MTLBuffer> lesson, memory;  // while learning, and afterwards
    id<MTLBuffer> prims;           // surface data of every triangle, kept apart so that rays do not have to carry it along
    float cell = 0;

    id<MTLComputePipelineState> pipe(id<MTLLibrary> l, NSString *n, bool exact = false, bool learn = false) {
        NSError *e = nil;
        MTLComputePipelineDescriptor *d = [MTLComputePipelineDescriptor new];
        MTLFunctionConstantValues *v = [MTLFunctionConstantValues new];
        [v setConstantValue:&exact type:MTLDataTypeBool atIndex:0];
        [v setConstantValue:&learn type:MTLDataTypeBool atIndex:1];
        d.computeFunction = [l newFunctionWithName:n constantValues:v error:&e];
        d.threadGroupSizeIsMultipleOfThreadExecutionWidth = NO;
        auto p = [dev newComputePipelineStateWithDescriptor:d options:0 reflection:nil error:&e];
        if (!p) {
            fprintf(stderr, "pipeline %s: %s\n", n.UTF8String, e.localizedDescription.UTF8String);
            exit(1);
        }
        return p;
    }
    Impl() {
        dev = MTLCreateSystemDefaultDevice();
        q = [dev newCommandQueueWithMaxCommandBufferCount:512];  // the default of 64 is a deadlock when a fast frame needs more moments
        NSError *e = nil;
        MTLCompileOptions *o = [MTLCompileOptions new];
        o.mathMode = MTLMathModeFast;
        NSMutableString *s = [NSMutableString
            stringWithString:@"#include <metal_stdlib>\n#include <metal_raytracing>\nusing namespace metal; using namespace raytracing;\n"];
        for (NSString *k in [@(getenv("GAB_DEFINE") ?: "") componentsSeparatedByString:@","])
            if (k.length) [s appendFormat:@"#define %@%s\n", k, [k containsString:@" "] ? "" : " 1"];  // switches for experiments
        [s appendString:sobolTable()];
        for (const char *f : {"engine/shared.h", "engine/shaders/lib.metal", "engine/shaders/materials.metal",
                 "engine/shaders/memory.metal", "engine/shaders/trace.metal", "engine/shaders/post.metal"}) {
            [s appendString:slurp(f)];
            [s appendString:@"\n"];
        }
        id<MTLLibrary> l = [dev newLibraryWithSource:s options:o error:&e];
        if (!l) {
            fprintf(stderr, "%s\n", e.localizedDescription.UTF8String);
            exit(1);
        }
        pTrace = pipe(l, @"trace");
        pLearn = pipe(l, @"trace", false, true);
        pResolve = pipe(l, @"resolve");
        pDenoise = pipe(l, @"denoise");
        pGather = pipe(l, @"gather");
        pDown = pipe(l, @"down");
        pUp = pipe(l, @"up");
        pGrade = pipe(l, @"grade");
        pYard = pipe(l, @"yardstick");
        pBake = pipe(l, @"bake", true);
        pBlock = pipe(l, @"block");
        pSurvey = pipe(l, @"survey");
        pShrink = pipe(l, @"shrink");
        live = [dev newResidencySetWithDescriptor:[MTLResidencySetDescriptor new] error:&e];
        [q addResidencySet:live];
        MTLTextureDescriptor *t = [MTLTextureDescriptor new];
        t.textureType = MTLTextureType3D;
        t.pixelFormat = MTLPixelFormatRGBA16Float;
        t.width = t.height = t.depth = 64;
        t.usage = MTLTextureUsageShaderRead | MTLTextureUsageShaderWrite;
        t.storageMode = MTLStorageModePrivate;
        noise = [dev newTextureWithDescriptor:t];
        id<MTLCommandBuffer> cb = [q commandBuffer];
        id<MTLComputeCommandEncoder> c = [cb computeCommandEncoder];
        [c setComputePipelineState:pBlock];
        [c setTexture:noise atIndex:0];
        [c dispatchThreads:MTLSizeMake(t.width, t.height, t.depth) threadsPerThreadgroup:MTLSizeMake(4, 4, 4)];
        [c endEncoding];
        [cb commit];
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
        for (int k = 0; k < 5; k++) [e setTexture:t[k] atIndex:k];
        [e setTexture:HDR atIndex:5];
        run(e, pResolve, w, h);
    }
    void clean(id<MTLComputeCommandEncoder> e, id<MTLTexture> const *t, id<MTLTexture> to, const float *k) {
        GPost P = {};
        P.size = simd_make_uint4(w, h, 0, 1);
        const f4 K = simd_make_float4(k[0], k[1], k[2], 0);
        [e setBytes:&P length:sizeof P atIndex:0];
        [e setBytes:&K length:16 atIndex:1];
        for (int c = 0; c < 5; c++) [e setTexture:t[c] atIndex:c];
        [e setTexture:to atIndex:5];
        run(e, pDenoise, w, h);
    }
    void size(int W, int H) {
        if (W == w && H == h) return;
        w = W;
        h = H;
        size_t n = size_t(W) * H * 16;
        auto b = [&](size_t k) { return [dev newBufferWithLength:k options:MTLResourceStorageModeShared]; };
        acc = b(n * 2);
        sqr = b(n);
        alb = b(n);
        nrm = b(n);
        met = [dev newBufferWithLength:n / 4 options:MTLResourceStorageModeShared];  // share of samples that met a surface
        who = [dev newBufferWithLength:n / 8 options:MTLResourceStorageModeShared];  // the number of the thing in each pixel
        const auto hf = MTLPixelFormatRGBA16Float;
        A = tex(W, H, hf);
        B = tex(W, H, hf);
        V = tex(W, H, hf);
        F1 = tex(W, H, hf);
        F2 = tex(W, H, hf);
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
            run(e, pBake, b.w, b.h);
            for (int l = 1; l < lv; l++) {
                [e setTexture:level(A, l - 1) atIndex:0];
                [e setTexture:level(B, l - 1) atIndex:1];
                [e setTexture:level(A, l) atIndex:2];
                [e setTexture:level(B, l) atIndex:3];
                run(e, pShrink, std::max(1, b.w >> l), std::max(1, b.h >> l));
            }
            [e endEncoding];
            bkA[k] = [A newTextureViewWithPixelFormat:MTLPixelFormatRGBA8Unorm_sRGB];
            bkB[k] = B;
            bkBox[k] = simd_make_float4(b.x0, b.y0, 1 / b.sx, 1 / b.sy);
            bkT[k / 4][k % 4] = b.w / b.sx;
            b.p = b.n = {};
        }
        [cb commit];
        [cb waitUntilCompleted];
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
        d->run(e, d->pYard, 1920, 1080);
        [e endEncoding];
        [cb commit];
        [cb waitUntilCompleted];
        return cb.GPUEndTime - cb.GPUStartTime;
    }
}

void Renderer::load(Scene &s) {
    @autoreleasepool {
        double t0 = now();
        d->blas = [NSMutableArray new];
        d->tris = 0;
        d->meshTris.clear();
        d->first.clear();
        size_t all = 0;
        for (auto &m : s.mesh) d->first.push_back(all), all += m.tris();
        d->prims = [d->dev newBufferWithLength:std::max<size_t>(1, all) * sizeof(GPrim) options:MTLResourceStorageModeShared];
        d->box.clear();
        std::vector<id<MTLBuffer>> keep;
        id<MTLCommandBuffer> cb = [d->q commandBuffer];
        id<MTLBuffer> sizes = [d->dev newBufferWithLength:std::max<size_t>(8, s.mesh.size() * 8) options:MTLResourceStorageModeShared];
        std::vector<id<MTLAccelerationStructure>> big;
        for (size_t k = 0; k < s.mesh.size(); k++) {
            Mesh &m = s.mesh[k];
            size_t n = m.tris();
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
            float *v = (float *)vb.contents;
            for (size_t j = 0; j < m.p.size(); j++) {
                v[j * 3] = m.p[j].x;
                v[j * 3 + 1] = m.p[j].y;
                v[j * 3 + 2] = m.p[j].z;
            }
            GPrim *g = (GPrim *)d->prims.contents + d->first[k];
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
        }
        [cb commit];
        [cb waitUntilCompleted];
        if (cb.error) {
            fprintf(stderr, "BLAS build: %s\n", cb.error.localizedDescription.UTF8String);
            exit(1);
        }
        cb = [d->q commandBuffer];
        id<MTLAccelerationStructureCommandEncoder> e = [cb accelerationStructureCommandEncoder];
        for (size_t k = 0; k < big.size(); k++) {
            id<MTLAccelerationStructure> c = [d->dev newAccelerationStructureWithSize:((uint64_t *)sizes.contents)[k]];
            [e copyAndCompactAccelerationStructure:big[k] toAccelerationStructure:c];
            [d->blas addObject:c];
            [d->live addAllocation:c];
        }
        [e endEncoding];
        [cb commit];
        [cb waitUntilCompleted];
        [d->live commit];
        [d->live requestResidency];
        for (auto &m : s.mesh) {
            m.p = {};
            m.n = {};
            m.a = {};
            m.i = {};
            m.m = {};
        }
        d->mats = [d->dev newBufferWithBytes:s.mat.data() length:s.mat.size() * sizeof(GMat) options:MTLResourceStorageModeShared];
        d->nMat = s.mat.size();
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
        d->loadT = now() - t0;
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
    for (size_t i = 0; i < std::min(a.size(), s.inst.size()); i++) {
        const Inst &x = a[i], &y = s.inst[i];
        if (x.mesh != y.mesh || y.mask == DUST || !memcmp(&x.xf, &y.xf, sizeof x.xf)) continue;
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
        const int tw = (o.w + TILE - 1) / TILE, th = (o.h + TILE - 1) / TILE;
        const bool adapt = o.adapt && slices >= 8;
        std::vector<int> order;
        for (int pass = 0; pass < 2; pass++)
            for (int k = 0; k < slices; k++)
                if ((adapt && k % 8 >= 2) == (pass == 1)) order.push_back(k);
        int pilots = adapt ? 0 : slices, seen[2] = {0, 0}, middle = order[0];
        if (adapt)
            for (int k = 0; k < slices; k++) pilots += k % 8 < 2;
        for (int k = 0; k < pilots; k++)
            if (std::abs(2 * order[k] + 1 - slices) < std::abs(2 * middle + 1 - slices)) middle = order[k];
        if (!d->plan || d->plan.length < size_t(tw) * th * 8)
            d->plan = [d->dev newBufferWithLength:size_t(tw) * th * 8 options:MTLResourceStorageModeShared];
        for (int at = 0; at < slices; at++) {
            const int k = order[at];
            float ts = t + open * ((k + .5f) / slices - .5f);
            film.pose(s, ts);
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
            F.plan = simd_make_uint4(at >= pilots, seen[side] - pilots / 2, pilots / 2 * per, tw);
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
            d->run(e, o.learn ? d->pLearn : d->pTrace, o.w, o.h);
            if (at == pilots - 1 && adapt) {
                GPost P = {};
                P.size = simd_make_uint4(o.w, o.h, pilots * per, 0);
                [e setBytes:&P length:sizeof P atIndex:0];
                d->run(e, d->pSurvey, tw, th);
            }
            [e endEncoding];
            if (at < pilots) [cb commit];
            [cbs addObject:cb];
        }
        st.spp = per * slices;
        if (adapt) {  // the rest was prepared meanwhile and waits for its sample counts
            [cbs[pilots - 1] waitUntilCompleted];
            double left = std::max(1., double(o.spp - pilots * per) / (slices - pilots));  // what is left of the samples asked for
            st.noise = d->share((float *)d->plan.contents, tw, th, left, pilots * per, slices - pilots, o.target);
            st.spp = pilots * per + left * (slices - pilots);
            for (int k = pilots; k < slices; k++) [cbs[k] commit];
        }
        st.cpu = now() - c0;
        [cbs.lastObject waitUntilCompleted];
        for (id<MTLCommandBuffer> cb in cbs) {
            if (cb.error) {
                fprintf(stderr, "trace: %s\n", cb.error.localizedDescription.UTF8String);
                exit(1);
            }
        }
        st.trace = cbs.lastObject.GPUEndTime - cbs.firstObject.GPUStartTime;
        const float *r = (const float *)d->sqr.contents;
        for (size_t i = 0, n = size_t(o.w) * o.h; i < n; i++) st.rays += r[i * 4 + 3];
    }
    return st;
}
void Renderer::resolve(const Settings &o, bool denoise) {
    @autoreleasepool {
        id<MTLCommandBuffer> cb = [d->q commandBuffer];
        id<MTLComputeCommandEncoder> e = [cb computeCommandEncoder];
        id<MTLTexture> t[5] = {d->A, d->B, d->V, d->F1, d->F2};
        d->split(e, t, denoise);
        const float single[3] = {7, .55f, .12f};  // a frame without neighbours has more noise to remove
        if (denoise) d->clean(e, t, d->HDR, single);
        [e endEncoding];
        [cb commit];
        [cb waitUntilCompleted];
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
        d->clean(e, h.t, h.t[5], d->tune + 6);  // a quick look, only to judge the neighbours by
        [e endEncoding];
        [cb commit];
        [cb waitUntilCompleted];
        d->lab += cb.GPUEndTime - cb.GPUStartTime;
        h.at = f;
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
            [e setTexture:q.t[5] atIndex:k];
            for (int c = 0; c < 4; c++) [e setTexture:q.t[c] atIndex:HOLD * (c + 1) + k];
        }
        [e setTexture:d->A atIndex:HOLD * 5];
        [e setTexture:d->B atIndex:HOLD * 5 + 1];
        [e setTexture:d->V atIndex:HOLD * 5 + 2];
        [e setTexture:h[0]->t[4] atIndex:HOLD * 5 + 3];
        d->run(e, d->pGather, d->w, d->h);
        id<MTLTexture> t[5] = {d->A, d->B, d->V, h[0]->t[3], h[0]->t[4]};
        d->clean(e, t, d->HDR, d->tune + 3);
        [e endEncoding];
        [cb commit];
        [cb waitUntilCompleted];
        d->lab += cb.GPUEndTime - cb.GPUStartTime;
    }
}
void Renderer::tune(const std::string &s) {
    static const float usual[10] = {1, 2, 1e-3f, 5, .40f, .12f, 4, .55f, .12f, 60};
    std::copy(usual, usual + 10, d->tune);
    std::stringstream q(s);
    int k = 0;
    for (std::string v; k < 10 && std::getline(q, v, ',');) d->tune[k++] = strtof(v.c_str(), 0);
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
            d->run(e, d->pDown, int(D[k].width), int(D[k].height));
        }
        for (int k = n - 2; k >= 0; k--) {
            float g = .62f;
            [e setBytes:&g length:4 atIndex:0];
            [e setTexture:k == n - 2 ? D[n - 1] : U[k + 1] atIndex:0];
            [e setTexture:D[k] atIndex:1];
            [e setTexture:U[k] atIndex:2];
            d->run(e, d->pUp, int(U[k].width), int(U[k].height));
        }
        [e setBytes:&P length:sizeof P atIndex:0];
        [e setTexture:d->HDR atIndex:0];
        [e setTexture:U[0] atIndex:1];
        [e setTexture:D[std::min(2, n - 1)] atIndex:2];
        [e setTexture:d->OUT atIndex:3];
        d->run(e, d->pGrade, d->w, d->h);
        [e endEncoding];
        [cb commit];
        [cb waitUntilCompleted];
    }
}
void Renderer::read(std::vector<uint16_t> &v) {
    v.resize(size_t(d->w) * d->h * 4);
    [d->HDR getBytes:v.data() bytesPerRow:d->w * 8 fromRegion:MTLRegionMake2D(0, 0, d->w, d->h) mipmapLevel:0];
}
void Renderer::half(int k, std::vector<uint16_t> &v) {
    size_t n = size_t(d->w) * d->h;
    v.resize(n * 4);
    const float *a = (const float *)d->acc.contents + n * 4 * k;
    for (size_t i = 0; i < n * 4; i++) {
        __fp16 x = __fp16(a[i] / std::max(1.f, a[i | 3]));
        memcpy(&v[i], &x, 2);
    }
}
void Renderer::write(const std::vector<uint16_t> &v, int w, int h) {
    d->size(w, h);
    [d->HDR replaceRegion:MTLRegionMake2D(0, 0, w, h) mipmapLevel:0 withBytes:v.data() bytesPerRow:w * 8];
}
void Renderer::raw(std::vector<float> &v) {
    size_t n = size_t(d->w) * d->h;
    v.resize(n * 3);
    const float *a = (const float *)d->acc.contents, *b = a + n * 4;
    for (size_t i = 0; i < n; i++) {
        float k = 1 / std::max(1.f, a[i * 4 + 3] + b[i * 4 + 3]);
        for (int c = 0; c < 3; c++) v[i * 3 + c] = (a[i * 4 + c] + b[i * 4 + c]) * k;
    }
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
