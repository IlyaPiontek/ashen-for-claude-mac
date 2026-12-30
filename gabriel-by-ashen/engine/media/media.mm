// GABRIEL BY ASHEN · what is done to movies between drawing and cutting.
//
//   gabriel-media layers W H FPS FOLDER layers|one [BACKGROUND]        frames from standard input become front.mov and background.mov
//   gabriel-media split WHOLE BACK MASK FRONT [--quiet 3] [--soft 2]   the front layer out of three movies
//   gabriel-media audio MOVIE OUT.wav                                  its sound, or status 4 when there is none
//   gabriel-media frame MOVIE SECONDS OUT.jpg [WIDTH]                  one picture
//   gabriel-media probe FILE                                           size, frames, sound, as JSON
//
// The front layer: laid over the background it gives the whole picture again. Where the mask says that a thing in front covers a pixel
// it is solid. Everywhere else it holds only what those things do to the background: their shadows make it darker, their light and
// their reflections make it brighter, and for each the thinnest veil that does it is worked out:
//     whole = front + (1 - cover) * back
// --quiet is a difference, in steps of 255, that nobody sees and that therefore does not count; --soft the radius over which it is
// averaged, so that the noise of two separate renders is not taken for a shadow.
//
// Frames are RGB with 16 bits a channel, of which the upper ten are the picture. The six below them hold the mask: 3 in red, 3 in
// green, 2 in blue. Ahead of each frame goes a byte: 1 the whole, 2 the whole and the background, 3 the whole over the last background.
#import <AVFoundation/AVFoundation.h>
#import <VideoToolbox/VideoToolbox.h>
#import <Accelerate/Accelerate.h>
#import <ImageIO/ImageIO.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <algorithm>
#include <cmath>
#include <string>
#include <unistd.h>
#include <vector>

#pragma clang diagnostic ignored "-Wdeprecated-declarations"

typedef std::vector<uint16_t> Pixels;

static int fail(NSString *why, NSError *e = nil) {
    fprintf(stderr, "%s%s%s\n", why.UTF8String, e ? ": " : "", e ? e.localizedDescription.UTF8String : "");
    return 1;
}
static NSURL *url(const char *p) { return [NSURL fileURLWithPath:@(p)]; }
static AVAsset *asset(const char *p) { return [AVURLAsset URLAssetWithURL:url(p) options:@{AVURLAssetPreferPreciseDurationAndTimingKey : @YES}]; }

struct Reel {  // reads the frames of a movie one after another
    AVAssetReader *reader = nil;
    AVAssetReaderTrackOutput *out = nil;
    AVAssetTrack *track = nil;
    bool ok = false;
    Reel(const char *path) {
        AVAsset *a = asset(path);
        track = [a tracksWithMediaType:AVMediaTypeVideo].firstObject;
        NSError *e = nil;
        if (!track || !(reader = [AVAssetReader assetReaderWithAsset:a error:&e])) {
            fail([NSString stringWithFormat:@"Could not read %s", path], e);
            return;
        }
        out = [AVAssetReaderTrackOutput assetReaderTrackOutputWithTrack:track outputSettings:@{(id)kCVPixelBufferPixelFormatTypeKey : @(kCVPixelFormatType_32BGRA)}];
        out.alwaysCopiesSampleData = NO;
        [reader addOutput:out];
        ok = [reader startReading];
    }
    CMSampleBufferRef next() {
        while (CMSampleBufferRef s = [out copyNextSampleBuffer]) {
            if (CMSampleBufferGetImageBuffer(s)) return s;
            CFRelease(s);
        }
        return NULL;
    }
    // The next frame as a picture. With a second reel its green becomes the mask in the spare bits
    bool into(Pixels &p, int W, int H, Reel *mask = nullptr, CMTime *at = nullptr, CMTime *lasts = nullptr) {
        CMSampleBufferRef s = next(), m = mask ? mask->next() : NULL;
        const bool good = s && (!mask || m);
        if (good) {
            CVPixelBufferRef b = CMSampleBufferGetImageBuffer(s), c = m ? CMSampleBufferGetImageBuffer(m) : NULL;
            CVPixelBufferLockBaseAddress(b, kCVPixelBufferLock_ReadOnly);
            if (c) CVPixelBufferLockBaseAddress(c, kCVPixelBufferLock_ReadOnly);
            const uint8_t *B = (const uint8_t *)CVPixelBufferGetBaseAddress(b), *C = c ? (const uint8_t *)CVPixelBufferGetBaseAddress(c) : nullptr;
            const size_t br = CVPixelBufferGetBytesPerRow(b), cr = c ? CVPixelBufferGetBytesPerRow(c) : 0;
            uint16_t *P = p.data();
            dispatch_apply(H, DISPATCH_APPLY_AUTO, ^(size_t y) {
                const uint8_t *f = B + y * br, *g = C ? C + y * cr : nullptr;
                uint16_t *to = P + y * W * 3;
                for (int x = 0; x < W; x++, to += 3) {
                    const unsigned v = g ? g[x * 4 + 1] : 0;
                    to[0] = (f[x * 4 + 2] * 257 & 0xffc0) | v >> 5, to[1] = (f[x * 4 + 1] * 257 & 0xffc0) | (v >> 2 & 7), to[2] = (f[x * 4] * 257 & 0xffc0) | (v & 3);
                }
            });
            CVPixelBufferUnlockBaseAddress(b, kCVPixelBufferLock_ReadOnly);
            if (c) CVPixelBufferUnlockBaseAddress(c, kCVPixelBufferLock_ReadOnly);
            if (at) *at = CMSampleBufferGetPresentationTimeStamp(s);
            if (lasts) {
                *lasts = CMSampleBufferGetDuration(s);
                if (!CMTIME_IS_NUMERIC(*lasts) || lasts->value == 0) *lasts = CMTimeMakeWithSeconds(1 / std::max(1.f, track.nominalFrameRate), 60000);
            }
        }
        if (s) CFRelease(s);
        if (m) CFRelease(m);
        return good;
    }
};

struct Writer {  // a movie that is being written
    AVAssetWriter *w = nil;
    AVAssetWriterInput *in = nil;
    AVAssetWriterInputPixelBufferAdaptor *ad = nil;
    int W, H;
    bool clear;
    CMTime end = kCMTimeZero;
    Writer(NSURL *to, int W, int H, bool clear) : W(W), H(H), clear(clear) {
        [[NSFileManager defaultManager] removeItemAtURL:to error:nil];
        NSError *e = nil;
        w = [AVAssetWriter assetWriterWithURL:to fileType:AVFileTypeQuickTimeMovie error:&e];
        if (!w) {
            fail(@"Could not write a movie", e);
            return;
        }
        in = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeVideo
                                                outputSettings:@{
                                                    AVVideoCodecKey : clear ? AVVideoCodecTypeAppleProRes4444 : AVVideoCodecTypeAppleProRes422,
                                                    AVVideoWidthKey : @(W),
                                                    AVVideoHeightKey : @(H),
                                                    // The ProRes unit of the chip gives up on some frames of a front layer (error -12912, always on the
                                                    // same ones), and all that was drawn before is lost. Apple's software takes them all, and it is still
                                                    // many times quicker than drawing
                                                    AVVideoEncoderSpecificationKey : @{(id)kVTVideoEncoderSpecification_EnableHardwareAcceleratedVideoEncoder : @NO},
                                                    AVVideoColorPropertiesKey : @{
                                                        AVVideoColorPrimariesKey : AVVideoColorPrimaries_ITU_R_709_2,
                                                        AVVideoTransferFunctionKey : AVVideoTransferFunction_ITU_R_709_2,
                                                        AVVideoYCbCrMatrixKey : AVVideoYCbCrMatrix_ITU_R_709_2
                                                    }
                                                }];
        in.expectsMediaDataInRealTime = NO;
        ad = [AVAssetWriterInputPixelBufferAdaptor assetWriterInputPixelBufferAdaptorWithAssetWriterInput:in
                                                                              sourcePixelBufferAttributes:@{
                                                                                  (id)kCVPixelBufferPixelFormatTypeKey : @(kCVPixelFormatType_64RGBALE),
                                                                                  (id)kCVPixelBufferWidthKey : @(W),
                                                                                  (id)kCVPixelBufferHeightKey : @(H)
                                                                              }];
        [w addInput:in];
        if (![w startWriting]) {
            fail(@"Could not write a movie", w.error);
            w = nil;
            return;
        }
        [w startSessionAtSourceTime:kCMTimeZero];
    }
    CVPixelBufferRef room() {  // an empty frame
        while (!in.readyForMoreMediaData && w.status == AVAssetWriterStatusWriting) usleep(300);
        CVPixelBufferRef o = NULL;
        if (w.status != AVAssetWriterStatusWriting || CVPixelBufferPoolCreatePixelBuffer(NULL, ad.pixelBufferPool, &o)) return NULL;
        return o;
    }
    bool give(CVPixelBufferRef o, CMTime at, CMTime lasts) {
        if (clear) CVBufferSetAttachment(o, kCVImageBufferAlphaChannelModeKey, kCVImageBufferAlphaChannelMode_PremultipliedAlpha, kCVAttachmentMode_ShouldPropagate);
        const bool good = [ad appendPixelBuffer:o withPresentationTime:at];
        end = CMTimeAdd(at, lasts);
        CVPixelBufferRelease(o);
        return good;
    }
    bool solid(const Pixels &p, CMTime at, CMTime lasts) {
        CVPixelBufferRef o = room();
        if (!o) return false;
        CVPixelBufferLockBaseAddress(o, 0);
        uint8_t *O = (uint8_t *)CVPixelBufferGetBaseAddress(o);
        const size_t row = CVPixelBufferGetBytesPerRow(o);
        const uint16_t *P = p.data();
        const int W_ = W;
        dispatch_apply(H, DISPATCH_APPLY_AUTO, ^(size_t y) {
            const uint16_t *f = P + y * W_ * 3;
            uint16_t *to = (uint16_t *)(O + y * row);
            for (int x = 0; x < W_; x++, f += 3, to += 4)
                for (int k = 0; k < 4; k++) to[k] = k == 3 ? 65535 : (f[k] & 0xffc0) | f[k] >> 10;
        });
        CVPixelBufferUnlockBaseAddress(o, 0);
        return give(o, at, lasts);
    }
    bool done() {
        [in markAsFinished];
        [w endSessionAtSourceTime:end];
        dispatch_semaphore_t s = dispatch_semaphore_create(0);
        [w finishWritingWithCompletionHandler:^{ dispatch_semaphore_signal(s); }];
        dispatch_semaphore_wait(s, DISPATCH_TIME_FOREVER);
        return w.status == AVAssetWriterStatusCompleted;
    }
};

struct Front {  // works out the front layer of a frame
    const int W, H, R;
    const float quiet;
    std::vector<float> diff, box;
    std::vector<double> rows, wrong;
    double covered = 0, error = 0;
    int frames = 0;
    Front(int W, int H, float quiet, float soft)
        : W(W), H(H), R(std::max(0, int(std::lround(soft * H / 1080.f)))), quiet(quiet / 255), diff(size_t(W) * H * 3), box(diff.size()), rows(H), wrong(H) {}
    void draw(const Pixels &whole, const Pixels &back, CVPixelBufferRef o) {
        const uint16_t *F = whole.data(), *G = back.data();
        float *D = diff.data(), *M = box.data();
        double *Rows = rows.data(), *Wrong = wrong.data();
        const int W = this->W, H = this->H, R = this->R;
        const float quiet = this->quiet, ten = 1 / 1023.f;
        // the difference, and a box over it in x: is there really one, or only noise?
        dispatch_apply(H, DISPATCH_APPLY_AUTO, ^(size_t y) {
            const uint16_t *f = F + y * W * 3, *g = G + y * W * 3;
            float *d = D + y * W * 3, *m = M + y * W * 3;
            for (int i = 0; i < W * 3; i++) d[i] = (int(f[i] >> 6) - int(g[i] >> 6)) * ten;
            for (int k = 0; k < 3; k++) {
                float s = 0;
                for (int x = -R; x <= R; x++) s += d[std::clamp(x, 0, W - 1) * 3 + k];
                for (int x = 0; x < W; x++) {
                    m[x * 3 + k] = s;
                    s += d[std::min(x + R + 1, W - 1) * 3 + k] - d[std::max(x - R, 0) * 3 + k];
                }
            }
        });
        CVPixelBufferLockBaseAddress(o, 0);
        uint8_t *O = (uint8_t *)CVPixelBufferGetBaseAddress(o);
        const size_t orow = CVPixelBufferGetBytesPerRow(o);
        const float share = 1.f / ((2 * R + 1) * (2 * R + 1));
        dispatch_apply(H, DISPATCH_APPLY_AUTO, ^(size_t y) {
            const uint16_t *f = F + y * W * 3, *g = G + y * W * 3;
            uint16_t *to = (uint16_t *)(O + y * orow);
            double sum = 0, off = 0;
            std::vector<float> mean(size_t(W) * 3);
            for (int j = -R; j <= R; j++) vDSP_vadd(mean.data(), 1, M + size_t(std::clamp(int(y) + j, 0, H - 1)) * W * 3, 1, mean.data(), 1, W * 3);
            for (int x = 0; x < W; x++, f += 3, g += 3, to += 4) {
                const unsigned bits = (f[0] & 7) << 5 | (f[1] & 7) << 2 | (f[2] & 3);
                const float most = std::max({std::fabs(mean[x * 3]), std::fabs(mean[x * 3 + 1]), std::fabs(mean[x * 3 + 2])}) * share;
                if (!bits && most <= quiet * .5f) {  // nothing in front, which is most of a picture
                    to[0] = to[1] = to[2] = to[3] = 0;
                    continue;
                }
                const float solid = bits / 255.f;
                float need = 0, P[3], Q[3];
                for (int k = 0; k < 3; k++) {
                    P[k] = (f[k] >> 6) * ten, Q[k] = (g[k] >> 6) * ten;
                    const float d = P[k] - Q[k];
                    need = std::max(need, d < 0 ? -d / std::max(Q[k], 1e-3f) : d / std::max(1 - Q[k], 1e-3f));
                }
                const float t = std::clamp((most - quiet * .5f) / quiet, 0.f, 1.f), sure = solid > .004f ? 1.f : t * t * (3 - 2 * t);
                const float cover = std::clamp(std::max(solid, need * sure), 0.f, 1.f);
                for (int k = 0; k < 3; k++) {
                    const float C = std::clamp(P[k] - (1 - cover) * Q[k], 0.f, cover), r = C + (1 - cover) * Q[k] - P[k];
                    to[k] = uint16_t(std::lround(C * 65535));
                    off += r * r;
                }
                to[3] = uint16_t(std::lround(cover * 65535));
                sum += solid;
            }
            Rows[y] = sum, Wrong[y] = off;
        });
        CVPixelBufferUnlockBaseAddress(o, 0);
        for (int y = 0; y < H; y++) covered += rows[y] / (double(W) * H), error += wrong[y] / (3. * W * H);
        frames++;
    }
    void tell() { printf("{\"frames\":%d,\"covered\":%.5f,\"together_db\":%.1f}\n", frames, covered / std::max(1, frames), -10 * std::log10(std::max(1e-9, error / std::max(1, frames)))); }
};

static bool save(CGImageRef im, NSURL *to, float quality) {
    const bool png = [to.pathExtension.lowercaseString isEqualToString:@"png"];
    CGImageDestinationRef d = CGImageDestinationCreateWithURL((__bridge CFURLRef)to, (__bridge CFStringRef)(png ? UTTypePNG : UTTypeJPEG).identifier, 1, NULL);
    if (!d) return false;
    CGImageDestinationAddImage(d, im, (__bridge CFDictionaryRef) @{(id)kCGImageDestinationLossyCompressionQuality : @(quality)});
    const bool ok = CGImageDestinationFinalize(d);
    CFRelease(d);
    return ok;
}

// What was drawn last, small, for whoever watches
static void live(const Pixels &p, int W, int H, NSURL *folder) {
    const int step = std::max(1, (int)std::ceil(std::max(W, H) / 720.)), w = W / step, h = H / step;
    std::vector<uint8_t> small(size_t(w) * h * 4);
    for (int y = 0; y < h; y++)
        for (int x = 0; x < w; x++)
            for (int k = 0; k < 3; k++) small[(y * w + x) * 4 + k] = p[(size_t(y * step) * W + x * step) * 3 + k] >> 8;
    CGColorSpaceRef space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGContextRef c = CGBitmapContextCreate(small.data(), w, h, 8, w * 4, space, kCGImageAlphaNoneSkipLast);
    CGImageRef im = CGBitmapContextCreateImage(c);
    NSURL *fresh = [folder URLByAppendingPathComponent:@".live.jpg"], *to = [folder URLByAppendingPathComponent:@"live.jpg"];
    if (save(im, fresh, .8) && !rename(fresh.fileSystemRepresentation, to.fileSystemRepresentation)) printf("{\"picture\":\"%s\"}\n", to.fileSystemRepresentation), fflush(stdout);
    CGImageRelease(im);
    CGContextRelease(c);
    CGColorSpaceRelease(space);
}

static bool fill(void *to, size_t n) {
    for (uint8_t *p = (uint8_t *)to; n;) {
        const ssize_t got = read(0, p, std::min(n, size_t(1) << 26));
        if (got <= 0) return false;
        p += got, n -= got;
    }
    return true;
}

static int layers(int n, char **v) {
    const int W = atoi(v[0]), H = atoi(v[1]);
    const double fps = strtod(v[2], 0);
    if (W < 2 || H < 2 || W > 16384 || H > 16384 || !(fps > 0 && fps < 1000)) return fail(@"Give a width, a height and a frame rate");
    NSURL *folder = url(v[3]);
    const bool two = std::string(v[4]) == "layers";
    const char *known = n > 5 ? v[5] : nullptr;
    const CMTime each = CMTimeMakeWithSeconds(1 / fps, 60000);
    NSURL *behind = [folder URLByAppendingPathComponent:@"background.mov"];
    Reel *kept = nullptr;
    if (known) {  // a background from an earlier take, which costs nothing on this disk
        NSError *e = nil;
        if (![[NSFileManager defaultManager] copyItemAtURL:url(known) toURL:behind error:&e]) return fail(@"Could not use the kept background", e);
        kept = new Reel(known);
        if (!kept->ok || !CGSizeEqualToSize(kept->track.naturalSize, CGSizeMake(W, H))) return fail(@"The kept background has another size");
    }
    Writer *back = known ? nullptr : new Writer(behind, W, H, false), *front = two ? new Writer([folder URLByAppendingPathComponent:@"front.mov"], W, H, true) : nullptr;
    if ((back && !back->w) || (front && !front->w)) return 1;
    Front *f = two ? new Front(W, H, known ? 5 : 2.5, known ? 4 : 2) : nullptr;
    const size_t size = size_t(W) * H * 3;
    Pixels whole(size), plate(size);
    double shown = 0;
    uint8_t kind = 0;
    int k = 0;
    dispatch_queue_t other = dispatch_queue_create("back", NULL);
    __block bool good = true;
    for (; fill(&kind, 1); k++) {
        @autoreleasepool {
            if (!fill(whole.data(), size * 2) || (kind == 2 && !fill(plate.data(), size * 2))) return fail(@"The frames stopped");
            const CMTime at = CMTimeMultiply(each, k);
            if (kept && !kept->into(plate, W, H)) return fail(@"The kept background is too short");
            const Pixels *P = two ? &plate : &whole;
            if (back) dispatch_async(other, ^{ good = back->solid(*P, at, each) && good; });
            if (front) {
                CVPixelBufferRef o = front->room();
                if (!o) return fail(@"Could not write the front layer", front->w.error);
                f->draw(whole, plate, o);
                if (!front->give(o, at, each)) return fail(@"Could not write the front layer", front->w.error);
            }
            const double now = CACurrentMediaTime();
            if (now - shown > .7) live(whole, W, H, folder), shown = now;
            dispatch_sync(other, ^{});
            if (!good) return fail(@"Could not write the background", back->w.error);
        }
    }
    if (!k) return fail(@"There are no frames");
    if (back && !back->done()) return fail(@"Could not write the background", back->w.error);
    if (front && !front->done()) return fail(@"Could not write the front layer", front->w.error);
    if (f) f->tell();
    else printf("{\"frames\":%d}\n", k);
    return 0;
}

static int split(int n, char **v) {
    float quiet = 3, soft = 2;
    for (int i = 4; i + 1 < n; i += 2) {
        if (std::string(v[i]) == "--quiet") quiet = strtof(v[i + 1], 0);
        if (std::string(v[i]) == "--soft") soft = strtof(v[i + 1], 0);
    }
    Reel whole(v[0]), back(v[1]), mask(v[2]);
    if (!whole.ok || !back.ok || !mask.ok) return 1;
    const CGSize S = whole.track.naturalSize;
    const int W = int(S.width), H = int(S.height);
    if (!CGSizeEqualToSize(S, back.track.naturalSize) || !CGSizeEqualToSize(S, mask.track.naturalSize)) return fail(@"The three movies have different sizes");
    Writer out(url(v[3]), W, H, true);
    if (!out.w) return 1;
    Front f(W, H, quiet, soft);
    Pixels a(size_t(W) * H * 3), b(a.size());
    CMTime at, lasts;
    for (bool more = true; more;) {
        @autoreleasepool {
            if ((more = whole.into(a, W, H, &mask, &at, &lasts) && back.into(b, W, H))) {
                CVPixelBufferRef o = out.room();
                if (!o) return fail(@"Could not write the front layer", out.w.error);
                f.draw(a, b, o);
                if (!out.give(o, at, lasts)) return fail(@"Could not write the front layer", out.w.error);
                if (f.frames % 10 == 0) printf("{\"done\":%d}\n", f.frames), fflush(stdout);
            }
        }
    }
    if (!f.frames) return fail(@"There are no frames");
    if (!out.done()) return fail(@"Could not write the front layer", out.w.error);
    f.tell();
    return 0;
}

static int audio(const char *from, const char *to) {
    AVAsset *a = asset(from);
    AVAssetTrack *t = [a tracksWithMediaType:AVMediaTypeAudio].firstObject;
    if (!t) return 4;
    NSError *e = nil;
    AVAssetReader *r = [AVAssetReader assetReaderWithAsset:a error:&e];
    NSDictionary *pcm = @{
        AVFormatIDKey : @(kAudioFormatLinearPCM), AVSampleRateKey : @48000, AVNumberOfChannelsKey : @2, AVLinearPCMBitDepthKey : @16,
        AVLinearPCMIsFloatKey : @NO, AVLinearPCMIsBigEndianKey : @NO, AVLinearPCMIsNonInterleaved : @NO
    };
    AVAssetReaderTrackOutput *o = [AVAssetReaderTrackOutput assetReaderTrackOutputWithTrack:t outputSettings:pcm];
    [r addOutput:o];
    if (![r startReading]) return fail(@"Could not read the sound", r.error);
    [[NSFileManager defaultManager] removeItemAtURL:url(to) error:nil];
    AVAssetWriter *w = [AVAssetWriter assetWriterWithURL:url(to) fileType:AVFileTypeWAVE error:&e];
    AVAssetWriterInput *in = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeAudio outputSettings:pcm];
    [w addInput:in];
    [w startWriting];
    [w startSessionAtSourceTime:kCMTimeZero];
    while (CMSampleBufferRef s = [o copyNextSampleBuffer]) {
        while (!in.readyForMoreMediaData) usleep(500);
        [in appendSampleBuffer:s];
        CFRelease(s);
    }
    [in markAsFinished];
    dispatch_semaphore_t s = dispatch_semaphore_create(0);
    [w finishWritingWithCompletionHandler:^{ dispatch_semaphore_signal(s); }];
    dispatch_semaphore_wait(s, DISPATCH_TIME_FOREVER);
    return w.status == AVAssetWriterStatusCompleted ? 0 : fail(@"Could not write the sound", w.error);
}

static int frame(const char *from, double at, const char *to, int width) {
    AVAssetImageGenerator *g = [AVAssetImageGenerator assetImageGeneratorWithAsset:asset(from)];
    g.appliesPreferredTrackTransform = YES;
    g.requestedTimeToleranceBefore = g.requestedTimeToleranceAfter = kCMTimeZero;
    if (width > 0) g.maximumSize = CGSizeMake(width, 0);
    NSError *e = nil;
    CGImageRef im = [g copyCGImageAtTime:CMTimeMakeWithSeconds(at, 60000) actualTime:NULL error:&e];
    if (!im) return fail(@"No picture there", e);
    const bool ok = save(im, url(to), .85);
    CGImageRelease(im);
    return !ok;
}

static int probe(const char *path) {
    AVAsset *a = asset(path);
    AVAssetTrack *v = [a tracksWithMediaType:AVMediaTypeVideo].firstObject, *s = [a tracksWithMediaType:AVMediaTypeAudio].firstObject;
    printf("{\"seconds\":%.6f,\"width\":%.0f,\"height\":%.0f,\"fps\":%.4f,\"sound\":%s}\n", CMTimeGetSeconds(a.duration), v.naturalSize.width,
        v.naturalSize.height, v.nominalFrameRate, s ? "true" : "false");
    return !v && !s;
}

int main(int n, char **v) {
    @autoreleasepool {
        const std::string what = n > 1 ? v[1] : "";
        if (what == "layers" && n >= 7) return layers(n - 2, v + 2);
        if (what == "split" && n >= 6) return split(n - 2, v + 2);
        if (what == "audio" && n == 4) return audio(v[2], v[3]);
        if (what == "frame" && n >= 5) return frame(v[2], strtod(v[3], 0), v[4], n > 5 ? atoi(v[5]) : 0);
        if (what == "probe" && n == 3) return probe(v[2]);
        fprintf(stderr, "gabriel-media layers W H FPS FOLDER layers|one [BACKGROUND] | split WHOLE BACK MASK FRONT | audio MOVIE WAV | frame MOVIE SECONDS JPG [WIDTH] | probe FILE\n");
        return 2;
    }
}
