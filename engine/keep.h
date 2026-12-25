// GABRIEL · what was worked out once and has not changed is not worked out again. A film writes its physics to disk under a
// name made from the source files that produced it; touch one of them and the name changes.
#pragma once
#include "fracture.h"
#include <mach-o/dyld.h>
#include <sys/stat.h>
#include <unistd.h>

namespace gab {
struct Keep {
    FILE *f = nullptr;
    bool reading = false, ok = true;
    std::string path;
    // Is this program older than its sources? Then what it writes would carry the wrong name.
    static bool stale(const std::vector<std::string> &files) {
        struct stat me, it;
        if (stat(getprogname_path().c_str(), &me)) return false;
        for (auto &s : files)
            if (!stat((std::string(GAB_ROOT) + "/" + s).c_str(), &it) && it.st_mtimespec.tv_sec > me.st_mtimespec.tv_sec) return true;
        return false;
    }
    static std::string getprogname_path() {
        char b[4096];
        uint32_t n = sizeof b;
        return _NSGetExecutablePath(b, &n) ? "" : b;
    }
    static uint64_t name(const std::vector<std::string> &files, const std::string &extra = "") {
        uint64_t h = 1469598103934665603ull;
        if (stale(files)) {
            static bool told = false;
            if (!told) fprintf(stderr, "the sources are newer than this program: nothing is kept, run ./gabriel build\n");
            told = true;
            return 0;
        }
        auto eat = [&](const char *p, size_t n) {
            for (size_t i = 0; i < n; i++) h = (h ^ uint8_t(p[i])) * 1099511628211ull;
        };
        for (auto &s : files) {
            FILE *q = fopen((std::string(GAB_ROOT) + "/" + s).c_str(), "rb");
            if (!q) continue;
            char b[65536];
            size_t n;
            while ((n = fread(b, 1, sizeof b, q)) > 0) eat(b, n);
            fclose(q);
        }
        eat(extra.data(), extra.size());
        return h;
    }
    // Opens what is there, or starts writing. Only the newest version of a thing is kept.
    Keep(const std::string &film, const std::string &what, uint64_t key) {
        const std::string dir = std::string(GAB_ROOT) + "/build/keep";
        mkdir((std::string(GAB_ROOT) + "/build").c_str(), 0755);
        mkdir(dir.c_str(), 0755);
        path = dir + "/" + film + "-" + what + (getenv("GAB_KEEP") ?: "") + ".bin";  // GAB_KEEP: a shelf of its own for an experiment
        if (!key) {
            ok = false;
            return;
        }
        f = fopen(path.c_str(), "rb");
        uint64_t k = 0;
        if (f && fread(&k, 8, 1, f) == 1 && k == key) {
            reading = true;
            return;
        }
        if (f) fclose(f);
        f = fopen((path + ".new").c_str(), "wb");
        if (f) fwrite(&key, 8, 1, f);
        ok = f;
    }
    ~Keep() {
        if (f) fclose(f);
        if (!reading && ok) rename((path + ".new").c_str(), path.c_str());
    }
    void raw(void *p, size_t n) {
        if (!f || !n) return;
        if ((reading ? fread(p, 1, n, f) : fwrite(p, 1, n, f)) != n) ok = false;
    }
    template <class T> Keep &operator&(T &v) {
        if constexpr (std::is_trivially_copyable_v<T>) raw(&v, sizeof v);
        else v.keep(*this);
        return *this;
    }
    template <class T> Keep &operator&(std::vector<T> &v) {
        uint64_t n = v.size();
        raw(&n, 8);
        if (reading) v.resize(n);
        if constexpr (std::is_trivially_copyable_v<T>) raw(v.data(), n * sizeof(T));
        else
            for (auto &x : v) *this &x;
        return *this;
    }
    Keep &operator&(Mesh &m) { return *this & m.p & m.n & m.a & m.i & m.m & m.mat; }
    Keep &operator&(Field &q) { return *this & q.lo & q.h & q.nx & q.ny & q.nz & q.d; }
};
}  // namespace gab
