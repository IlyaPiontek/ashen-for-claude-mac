// GABRIEL · the Metal host: uploads geometry, rebuilds the scene for every slice of the shutter, runs the kernels.
#import <Metal/Metal.h>
#import <ImageIO/ImageIO.h>
#import <CoreGraphics/CoreGraphics.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include "gabriel.h"
#include <numeric>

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
    id<MTLComputePipelineState> pTrace, pResolve, pDenoise, pDown, pUp, pGrade, pYard, pBake, pShrink, pSurvey, pBlock;
    id<MTLTexture> noise;
    id<MTLBuffer> plan;
    NSMutableArray<id<MTLAccelerationStructure>> *blas;
    id<MTLResidencySet> live;
    id<MTLBuffer> mats;
    id<MTLTexture> dmg[4];
    size_t nMat = 0, tris = 0;
    std::vector<size_t> meshTris;
    std::vector<f4> ball;  // around each mesh: centre, radius
    double loadT = 0;
    std::vector<id<MTLAccelerationStructure>> tlas;
    std::vector<id<MTLBuffer>> tScratch, tInst, tData;
    size_t tCap = 0;
    int w = 0, h = 0;
    id<MTLBuffer> acc, sqr, alb, nrm;
    id<MTLTexture> A, B, V, F1, F2, M, HDR, OUT;
    std::vector<id<MTLTexture>> pyr, pyu;
    f4 dmgBox[2];
    id<MTLTexture> bkA[8], bkB[8], none;
    f4 bkBox[8] = {}, bkT[2] = {};

    id<MTLComputePipelineState> pipe(id<MTLLibrary> l, NSString *n, bool exact = false) {
        NSError *e = nil;
        MTLComputePipelineDescriptor *d = [MTLComputePipelineDescriptor new];
        MTLFunctionConstantValues *v = [MTLFunctionConstantValues new];
        [v setConstantValue:&exact type:MTLDataTypeBool atIndex:0];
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
        for (const char *f : {"engine/shared.h", "engine/shaders/lib.metal", "engine/shaders/materials.metal", "engine/shaders/trace.metal",
                 "engine/shaders/post.metal"}) {
            [s appendString:slurp(f)];
            [s appendString:@"\n"];
        }
        id<MTLLibrary> l = [dev newLibraryWithSource:s options:o error:&e];
        if (!l) {
            fprintf(stderr, "%s\n", e.localizedDescription.UTF8String);
            exit(1);
        }
        pTrace = pipe(l, @"trace");
        pResolve = pipe(l, @"resolve");
        pDenoise = pipe(l, @"denoise");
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
        t.width = t.height = t.depth = getenv("GAB_NOISE") ? atoi(getenv("GAB_NOISE")) : 64;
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
        const auto hf = MTLPixelFormatRGBA16Float;
        A = tex(W, H, hf);
        B = tex(W, H, hf);
        V = tex(W, H, hf);
        F1 = tex(W, H, hf);
        F2 = tex(W, H, hf);
        M = tex(W, H, hf, true);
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
Renderer::Renderer() : d(new Impl) {}
Renderer::~Renderer() {}
size_t Renderer::sceneTris() const { return d->tris; }
std::string Renderer::gpu() const { return d->dev.name.UTF8String; }
double Renderer::loadSeconds() const { return d->loadT; }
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
        d->ball.clear();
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
                d->ball.push_back(simd_make_float4((lo + hi) * .5f, len(hi - lo) * .5f));
            }
            d->tris += n;
            id<MTLBuffer> vb = [d->dev newBufferWithLength:m.p.size() * 12 options:MTLResourceStorageModeShared],
                          ib = [d->dev newBufferWithBytes:m.i.data() length:m.i.size() * 4 options:MTLResourceStorageModeShared],
                          pb = [d->dev newBufferWithLength:n * sizeof(GPrim) options:MTLResourceStorageModeShared];
            float *v = (float *)vb.contents;
            for (size_t j = 0; j < m.p.size(); j++) {
                v[j * 3] = m.p[j].x;
                v[j * 3 + 1] = m.p[j].y;
                v[j * 3 + 2] = m.p[j].z;
            }
            GPrim *g = (GPrim *)pb.contents;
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
            t.primitiveDataBuffer = pb;
            t.primitiveDataStride = sizeof(GPrim);
            t.primitiveDataElementSize = sizeof(GPrim);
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
            keep.push_back(pb);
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

// How far the fastest solid thing crosses the picture while the shutter is open, in pixels.
static float travel(Film &film, Scene &s, float t, float open, const Settings &o, const std::vector<f4> &ball) {
    std::vector<Inst> a;
    Camera ca, cb;
    film.pose(s, t - open * .5f);
    a = s.inst;
    ca = o.look ? o.view : film.camera(t - open * .5f);
    film.pose(s, t + open * .5f);
    cb = o.look ? o.view : film.camera(t + open * .5f);
    auto see = [&](const Camera &c, f3 p) {
        f3 f = unit(c.at - c.eye), r = unit(cross(f, V(0, 1, 0))), u = cross(r, f), q = p - c.eye;
        float z = dot(q, f), k = o.w * c.focal / c.sensor;
        return z < .02f ? V(1e6f, 1e6f, 0) : V(dot(q, r) / z * k, dot(q, u) / z * k, 1);
    };
    float best = 0;
    for (size_t i = 0; i < std::min(a.size(), s.inst.size()); i++) {
        const Inst &x = a[i], &y = s.inst[i];
        const f4 b = ball[x.mesh];
        if (x.mesh != y.mesh || b.w * len(x.xf.columns[0].xyz) < .003f || !memcmp(&x.xf, &y.xf, sizeof x.xf)) continue;
        for (int k = 0; k < 7; k++) {
            f3 o3 = b.xyz;
            if (k) o3[(k - 1) / 2] += (k & 1 ? 1 : -1) * b.w * .8f;
            f3 p = see(ca, pt(x.xf, o3)), q = see(cb, pt(y.xf, o3));
            auto in = [&](f3 v) { return std::fabs(v.x) < o.w * .55f && std::fabs(v.y) < o.h * .55f; };
            if (in(p) || in(q)) best = std::max(best, std::min(len(V(p.x - q.x, p.y - q.y, 0)), float(o.w)));
        }
    }
    return best;
}
Stats Renderer::trace(Film &film, Scene &s, float t, const Settings &o) {
    Stats st;
    @autoreleasepool {
        d->size(o.w, o.h);
        double c0 = now();
        memset(d->acc.contents, 0, d->acc.length);
        memset(d->sqr.contents, 0, d->sqr.length);
        memset(d->alb.contents, 0, d->alb.length);
        memset(d->nrm.contents, 0, d->nrm.length);
        const float open = film.shutter / film.fps;
        int slices = std::max(2, std::min(o.slices, o.spp)) & ~1;
        if (o.step > 0 && slices >= 8)
            slices = std::max(slices, std::min(224, (int(travel(film, s, t, open, o, d->ball) / o.step) + 7) & ~7));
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
        int pilots = adapt ? 0 : slices, seen[2] = {0, 0};
        if (adapt)
            for (int k = 0; k < slices; k++) pilots += k % 8 < 2;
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
                x.mask = i.mask;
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
                gi[j].info = simd_make_uint4(i.seed, 0, 0, 0);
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
            f3 fw = unit(c.at - c.eye), rt = unit(cross(fw, V(0, 1, 0))), up = cross(rt, fw);
            f3 r2 = rt * std::cos(c.roll) + up * std::sin(c.roll), u2 = up * std::cos(c.roll) - rt * std::sin(c.roll);
            float tx = c.sensor * .5f / c.focal;
            F.eye = simd_make_float4(c.eye, c.focal * .0005f / c.fstop);
            F.right = simd_make_float4(r2, tx);
            F.up = simd_make_float4(u2, tx * o.h / o.w);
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
            F.ctl = simd_make_uint4(o.bounces, uint32_t(s.light.size()), o.seed, uint32_t(k & 1));
            F.clampv = simd_make_float4(8, .3f, 0, 0);
            F.dmg[0] = d->dmgBox[0];
            F.dmg[1] = d->dmgBox[1];
            for (int a = 0; a < 8; a++) F.bake[a] = d->bkBox[a];
            F.bakeT[0] = d->bkT[0];
            F.bakeT[1] = d->bkT[1];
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
            [e setBuffer:d->plan offset:0 atIndex:9];
            [e setTextures:d->dmg withRange:NSMakeRange(0, 4)];
            [e setTextures:d->bkA withRange:NSMakeRange(4, 8)];
            [e setTextures:d->bkB withRange:NSMakeRange(12, 8)];
            [e setTexture:d->noise atIndex:20];
            d->run(e, d->pTrace, o.w, o.h);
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
            double left = per;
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
        GPost P = {};
        P.size = simd_make_uint4(o.w, o.h, 0, denoise ? 1 : 0);
        id<MTLCommandBuffer> cb = [d->q commandBuffer];
        id<MTLComputeCommandEncoder> e = [cb computeCommandEncoder];
        [e setBytes:&P length:sizeof P atIndex:0];
        [e setBuffer:d->acc offset:0 atIndex:5];
        [e setBuffer:d->sqr offset:0 atIndex:6];
        [e setBuffer:d->alb offset:0 atIndex:7];
        [e setBuffer:d->nrm offset:0 atIndex:8];
        id<MTLTexture> t[] = {d->A, d->B, d->V, d->F1, d->F2, denoise ? d->M : d->HDR};
        for (int k = 0; k < 6; k++) [e setTexture:t[k] atIndex:k];
        d->run(e, d->pResolve, o.w, o.h);
        if (denoise) {
            f4 K = simd_make_float4(7, .55f, .12f, 0);
            [e setBytes:&K length:16 atIndex:1];
            [e setTexture:d->HDR atIndex:6];
            d->run(e, d->pDenoise, o.w, o.h);
        }
        [e endEncoding];
        [cb commit];
        [cb waitUntilCompleted];
    }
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
