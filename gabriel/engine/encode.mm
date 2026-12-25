// GABRIEL · hands finished frames to the Mac's own video encoder, with sound, in one file.
#import <AVFoundation/AVFoundation.h>
#import <Metal/Metal.h>
#include "gabriel.h"

namespace gab {
struct Movie::Impl {
    AVAssetWriter *w;
    AVAssetWriterInput *v, *a;
    AVAssetWriterInputPixelBufferAdaptor *ad;
    int n = 0, W, H;
    float fps;
    bool started = false;
    CMAudioFormatDescriptionRef af = NULL;
    std::vector<float> pcm;
    int rate = 48000;
};
Movie::Movie(const std::string &path, int w, int h, float fps, bool hevc, double mbit) : d(new Impl) {
    NSURL *u = [NSURL fileURLWithPath:@(path.c_str())];
    [[NSFileManager defaultManager] removeItemAtURL:u error:nil];
    NSError *e = nil;
    d->W = w;
    d->H = h;
    d->fps = fps;
    d->w = [AVAssetWriter assetWriterWithURL:u fileType:AVFileTypeMPEG4 error:&e];
    if (!d->w) {
        fprintf(stderr, "movie: %s\n", e.localizedDescription.UTF8String);
        exit(1);
    }
    NSMutableDictionary *c = [@{
        AVVideoAverageBitRateKey : @(mbit * 1e6),
        AVVideoMaxKeyFrameIntervalKey : @(int(fps)),
        AVVideoExpectedSourceFrameRateKey : @(fps),
        AVVideoAllowFrameReorderingKey : @YES
    } mutableCopy];
    if (!hevc) {
        c[AVVideoProfileLevelKey] = AVVideoProfileLevelH264HighAutoLevel;
        c[AVVideoH264EntropyModeKey] = AVVideoH264EntropyModeCABAC;
    }
    d->v = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeVideo
                                              outputSettings:@{
                                                  AVVideoCodecKey : hevc ? AVVideoCodecTypeHEVC : AVVideoCodecTypeH264,
                                                  AVVideoWidthKey : @(w),
                                                  AVVideoHeightKey : @(h),
                                                  AVVideoCompressionPropertiesKey : c,
                                                  AVVideoColorPropertiesKey : @{
                                                      AVVideoColorPrimariesKey : AVVideoColorPrimaries_ITU_R_709_2,
                                                      AVVideoTransferFunctionKey : AVVideoTransferFunction_ITU_R_709_2,
                                                      AVVideoYCbCrMatrixKey : AVVideoYCbCrMatrix_ITU_R_709_2
                                                  }
                                              }];
    d->v.expectsMediaDataInRealTime = NO;
    d->ad = [AVAssetWriterInputPixelBufferAdaptor
        assetWriterInputPixelBufferAdaptorWithAssetWriterInput:d->v
                                   sourcePixelBufferAttributes:@{
                                       (id)kCVPixelBufferPixelFormatTypeKey : @(kCVPixelFormatType_32BGRA),
                                       (id)kCVPixelBufferWidthKey : @(w),
                                       (id)kCVPixelBufferHeightKey : @(h)
                                   }];
    [d->w addInput:d->v];
    d->a = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeAudio
                                              outputSettings:@{
                                                  AVFormatIDKey : @(kAudioFormatMPEG4AAC),
                                                  AVSampleRateKey : @48000,
                                                  AVNumberOfChannelsKey : @2,
                                                  AVEncoderBitRateKey : @256000
                                              }];
    d->a.expectsMediaDataInRealTime = NO;
    d->w.shouldOptimizeForNetworkUse = YES;
}
Movie::~Movie() {}
void Movie::audio(const std::vector<float> &s, int rate) {
    d->pcm = s;
    d->rate = rate;
    if (!s.empty()) [d->w addInput:d->a];
}
void Movie::frame(void *tex) {
    @autoreleasepool {
        if (!d->started) {
            d->started = true;
            [d->w startWriting];
            [d->w startSessionAtSourceTime:kCMTimeZero];
            if (!d->pcm.empty()) {  // sound first: it is small and lets the muxer interleave
                AudioStreamBasicDescription b = {};
                b.mSampleRate = d->rate;
                b.mFormatID = kAudioFormatLinearPCM;
                b.mFormatFlags = kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked;
                b.mChannelsPerFrame = 2;
                b.mBitsPerChannel = 32;
                b.mFramesPerPacket = 1;
                b.mBytesPerFrame = b.mBytesPerPacket = 8;
                CMAudioFormatDescriptionCreate(NULL, &b, 0, NULL, 0, NULL, NULL, &d->af);
                auto *pcm = &d->pcm;
                auto af = d->af;
                auto in = d->a;
                int rate = d->rate;
                __block size_t at = 0;
                [in requestMediaDataWhenReadyOnQueue:dispatch_queue_create("gabriel.audio", NULL)
                                          usingBlock:^{
                                            while (in.readyForMoreMediaData) {
                                                size_t n = std::min<size_t>(4096, pcm->size() / 2 - at);
                                                if (!n) {
                                                    [in markAsFinished];
                                                    return;
                                                }
                                                CMBlockBufferRef bb = NULL;
                                                CMBlockBufferCreateWithMemoryBlock(
                                                    NULL, NULL, n * 8, NULL, NULL, 0, n * 8, kCMBlockBufferAssureMemoryNowFlag, &bb);
                                                CMBlockBufferReplaceDataBytes(pcm->data() + at * 2, bb, 0, n * 8);
                                                CMSampleBufferRef sb = NULL;
                                                CMAudioSampleBufferCreateReadyWithPacketDescriptions(
                                                    NULL, bb, af, CMItemCount(n), CMTimeMake(int64_t(at), rate), NULL, &sb);
                                                [in appendSampleBuffer:sb];
                                                CFRelease(sb);
                                                CFRelease(bb);
                                                at += n;
                                            }
                                          }];
            }
        }
        id<MTLTexture> t = (__bridge id<MTLTexture>)tex;
        while (!d->v.readyForMoreMediaData) usleep(500);
        CVPixelBufferRef pb = NULL;
        CVPixelBufferPoolCreatePixelBuffer(NULL, d->ad.pixelBufferPool, &pb);
        CVPixelBufferLockBaseAddress(pb, 0);
        [t getBytes:CVPixelBufferGetBaseAddress(pb)
            bytesPerRow:CVPixelBufferGetBytesPerRow(pb)
             fromRegion:MTLRegionMake2D(0, 0, d->W, d->H)
            mipmapLevel:0];
        CVPixelBufferUnlockBaseAddress(pb, 0);
        [d->ad appendPixelBuffer:pb withPresentationTime:CMTimeMake(int64_t(d->n++) * 1000, int32_t(d->fps * 1000))];
        CVPixelBufferRelease(pb);
    }
}
bool Movie::finish() {
    [d->v markAsFinished];
    [d->w endSessionAtSourceTime:CMTimeMake(int64_t(d->n) * 1000, int32_t(d->fps * 1000))];
    dispatch_semaphore_t s = dispatch_semaphore_create(0);
    [d->w finishWritingWithCompletionHandler:^{ dispatch_semaphore_signal(s); }];
    dispatch_semaphore_wait(s, DISPATCH_TIME_FOREVER);
    if (d->w.status != AVAssetWriterStatusCompleted) fprintf(stderr, "movie: %s\n", d->w.error.localizedDescription.UTF8String);
    return d->w.status == AVAssetWriterStatusCompleted;
}
}  // namespace gab
