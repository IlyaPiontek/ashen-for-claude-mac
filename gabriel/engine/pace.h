// GABRIEL · the chip is not ours alone. It works in bursts of about 0.7 seconds with breaks in between, so that the Mac stays usable
// and cool. The limit is meant for the whole Mac: what other programs use is taken off our share, by what macOS itself reports.
// All Gabriel programs of one person keep one book, so together they stay under the limit too.
// Why not many tiny breaks? macOS counts those as work: half of the time in pieces of 10 ms is reported as 83 %. In a break the
// processor goes on with the next frames as far as it can, so part of it is not lost.
#pragma once
#import <Foundation/Foundation.h>
#import <IOKit/IOKitLib.h>
#import <Metal/Metal.h>
#include <QuartzCore/QuartzCore.h>
#include <atomic>
#include <deque>
#include <fcntl.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>
#include "gabriel.h"

namespace gab {
class Pace {
    static constexpr double BREAK = .3;    // seconds. What was used too much adds up to this, then comes a break
    static constexpr double CREDIT = .15;  // a break that came by itself counts for this many seconds of the next one
    std::atomic<double> own[2] = {0, 0}, *book = own;  // on the clock of this Mac: until when the time used so far is paid for,
                                                       // and until when the chip's work is written down
    std::deque<std::pair<id<MTLCommandBuffer>, double>> sent;  // with the time that was guessed for it
    double guess = .01;
    std::atomic<double> share{1};  // ours at the moment
    dispatch_source_t watch = nil;
    double seen = 0;
    int looks = 0;

    void shift(double by) {
        double was = *book;
        while (!book->compare_exchange_weak(was, was + by)) {}
    }
    // Percent of the chip that the whole Mac uses right now, or -1.
    static int busy() {
        io_iterator_t it;
        int most = -1;
        if (IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("IOAccelerator"), &it)) return -1;
        for (io_object_t o; (o = IOIteratorNext(it)); IOObjectRelease(o)) {
            NSDictionary *d = CFBridgingRelease(IORegistryEntryCreateCFProperty(o, CFSTR("PerformanceStatistics"), kCFAllocatorDefault, 0));
            if (NSNumber *n = d[@"Device Utilization %"]) most = std::max(most, n.intValue);
        }
        IOObjectRelease(it);
        return most;
    }
    void look() {  // twenty times a second, and every three seconds the share is corrected
        @autoreleasepool {
            const int b = busy();
            if (b < 0) return;
            seen += b * .01;
            if (++looks < 60) return;
            // Somebody who takes the whole chip cannot be made up for. Then we give way a little, but a film must go on.
            share = std::clamp(share + .5 * (limit - seen / looks), .6 * limit, limit);
            seen = looks = 0;
        }
    }
    void settle(size_t left) {  // waits until no more than so many are on their way, and puts down how long each really took
        for (; sent.size() > left; sent.pop_front()) {
            auto &[cb, thought] = sent.front();
            [cb waitUntilCompleted];
            // They may overlap, with ours and with those of another Gabriel program. Two at once are one busy chip, so whoever comes
            // first writes the time down, and the other one only what goes beyond it.
            const double from = cb.GPUStartTime, to = cb.GPUEndTime;
            double done = book[1];
            if (done > to + 60) book[1] = done = 0;  // written before the Mac was started again
            while (done < to && !book[1].compare_exchange_weak(done, to)) {}
            const double took = std::max(0., to - std::max(done, from));
            shift((took - thought) / share);
            guess = std::clamp(took, .0005, .05);
        }
    }

public:
    const double limit = std::clamp(double(gpuShare), .05, 1.);
    Pace() {
        static_assert(std::atomic<double>::is_always_lock_free);
        if (limit >= 1) return;
        share = limit;
        const std::string p = "/tmp/gabriel-gpu-" + std::to_string(getuid());
        const int f = open(p.c_str(), O_RDWR | O_CREAT | O_NOFOLLOW | O_CLOEXEC, 0600);
        struct stat st;
        if (f >= 0) {  // without it: for this program alone
            if (!fstat(f, &st) && st.st_uid == getuid() && S_ISREG(st.st_mode) && (st.st_size >= 16 || !ftruncate(f, 16))) {
                void *m = mmap(nullptr, 16, PROT_READ | PROT_WRITE, MAP_SHARED, f, 0);
                if (m != MAP_FAILED) book = (std::atomic<double> *)m;
            }
            close(f);
        }
        watch = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_global_queue(QOS_CLASS_UTILITY, 0));
        dispatch_source_set_timer(watch, dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), NSEC_PER_SEC / 20, NSEC_PER_SEC / 200);
        dispatch_source_set_event_handler(watch, ^{ look(); });
        dispatch_resume(watch);
    }
    ~Pace() {
        if (!watch) return;
        settle();
        dispatch_semaphore_t s = dispatch_semaphore_create(0);
        dispatch_source_set_cancel_handler(watch, ^{ dispatch_semaphore_signal(s); });
        dispatch_source_cancel(watch);
        dispatch_semaphore_wait(s, DISPATCH_TIME_FOREVER);
    }
    void commit(id<MTLCommandBuffer> cb) {
        if (limit >= 1) return [cb commit];
        settle(1);  // one works while the next one waits
        if (*book > CACurrentMediaTime() + 60) *book = 0;  // written before the Mac was started again
        if (*book > CACurrentMediaTime() + BREAK)
            for (double d; (d = *book - CACurrentMediaTime()) > 0;) usleep(useconds_t(std::min(d, .05) * 1e6) + 1);
        const double want = guess / share, t = CACurrentMediaTime();
        double was = *book;
        while (!book->compare_exchange_weak(was, std::max(was, t - CREDIT) + want)) {}
        [cb commit];
        sent.push_back({cb, guess});
    }
    void settle() { settle(0); }
    void run(id<MTLCommandBuffer> cb) {
        commit(cb);
        [cb waitUntilCompleted];
        settle();
    }
};
}  // namespace gab
