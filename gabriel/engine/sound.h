// GABRIEL · sound out of the same contact log as the scratches. No recordings: a struck thing is a handful of ringing
// modes, a scrape is shaped noise, and the room is a network of delays.
#pragma once
#include "core.h"
#include <functional>

namespace gab {
struct Sound {
    int rate;
    size_t n;
    std::vector<float> l, r, send;
    Sound(int rate, float seconds) : rate(rate), n(size_t(seconds * rate)), l(n), r(n), send(n) {}
    struct Place {
        float gain, pan, room;  // pan -1..1, room: share that reaches the walls
    };
    void put(size_t i, float x, Place p) {
        if (i >= n) return;
        float a = (p.pan + 1) * PI / 4;
        l[i] += x * p.gain * std::cos(a);
        r[i] += x * p.gain * std::sin(a);
        send[i] += x * p.gain * p.room;
    }
    // One damped sine. `soft` is the length of the contact: a soft touch does not excite what is faster than itself.
    void mode(float t, float hz, float tau, float amp, Place p, float soft = 0) {
        if (hz > rate * .45f || t < 0) return;
        amp /= 1 + sq_(hz * soft * 2.f);
        if (std::fabs(amp * p.gain) < 2e-6f) return;
        size_t s = size_t(t * rate), m = size_t(std::min(7 * tau, 4.f) * rate);
        double w = 2 * M_PI * hz / rate, k = std::exp(-1. / (tau * rate)), c = std::cos(w) * k, q = std::sin(w) * k, x = 1, y = 0;
        for (size_t i = 0; i < m && s + i < n; i++) {
            float up = std::min(1.f, i / (.00018f * rate));
            put(s + i, float(y) * amp * up, p);
            double z = x * c - y * q;
            y = x * q + y * c;
            x = z;
        }
    }
    struct Filter {  // state variable filter: one sample in, band and high out
        float a = 0, b = 0, band = 0, low = 0, high = 0;
        void run(float x, float hz, float q, int rate) {
            float g = std::tan(PI * std::min(hz, rate * .45f) / rate), k = 1 / q;
            high = (x - (g + k) * a - b) / (1 + g * (g + k));
            band = g * high + a;
            a = g * high + band;
            low = g * band + b;
            b = g * band + low;
        }
    };
    void hiss(float t, float hz, float q, float tau, float amp, Place p, uint32_t seed) {  // a short burst of filtered noise
        Rng R(seed);
        Filter f;
        size_t s = size_t(std::max(0.f, t) * rate), m = size_t(7 * tau * rate);
        for (size_t i = 0; i < m && s + i < n; i++) {
            f.run(R.f(-1, 1), hz, q, rate);
            put(s + i, f.band * amp * std::exp(-float(i) / (tau * rate)) * std::min(1.f, i / (.0002f * rate)), p);
        }
    }
    // A hand on the fader: over a tenth of a second never louder than `most`, but the first blow gets through before it reacts.
    void level(const std::function<float(float)> &most, float down = .035f, float up = .28f) {
        const float ke = 1 - std::exp(-1 / (.10f * rate)), kd = 1 - std::exp(-1 / (down * rate)), ku = 1 - std::exp(-1 / (up * rate));
        float e = 0, g = 1;
        for (size_t i = 0; i < n; i++) {
            e += (.5f * (l[i] * l[i] + r[i] * r[i]) - e) * ke;
            const float want = std::min(1.f, most(float(i) / rate) / std::sqrt(e + 1e-14f));
            g += (want - g) * (want < g ? kd : ku);
            l[i] *= g, r[i] *= g, send[i] *= g;
        }
    }
    void add(const Sound &o, const std::function<float(float)> &gain) {
        for (size_t i = 0; i < std::min(n, o.n); i++) {
            const float g = gain(float(i) / rate);
            l[i] += o.l[i] * g, r[i] += o.r[i] * g, send[i] += o.send[i] * g;
        }
    }
    // A room of eight mirrors: each delay feeds all the others, the walls swallow the treble first.
    void room(float seconds, float damp, float level) {
        const int len[8] = {1123, 1361, 1559, 1823, 2089, 2333, 2621, 2927};
        std::vector<float> d[8];
        float z[8] = {}, k[8];
        size_t at[8] = {};
        for (int i = 0; i < 8; i++) {
            int L = int(len[i] * (rate / 48000.f) * .62f);
            d[i].assign(L, 0);
            k[i] = std::pow(.001f, L / (seconds * rate));
        }
        const float tap[5] = {.0061f, .0098f, .0143f, .0191f, .0262f};
        for (size_t i = 0; i < n; i++) {
            float o[8], s = 0, x = send[i];
            for (int j = 0; j < 8; j++) {
                z[j] += (d[j][at[j]] - z[j]) * (1 - damp);
                o[j] = z[j] * k[j];
                s += o[j];
            }
            for (int j = 0; j < 8; j++) {
                d[j][at[j]] = o[j] - s * .25f + x;
                at[j] = (at[j] + 1) % d[j].size();
            }
            float a = o[0] - o[2] + o[4] - o[6], b = o[1] - o[3] + o[5] - o[7];
            for (int j = 0; j < 5; j++) {  // first reflections: table, wall, tiles
                size_t w = size_t(tap[j] * rate);
                if (i >= w) (j & 1 ? a : b) += send[i - w] * (.55f - .08f * j);
            }
            l[i] += a * level;
            r[i] += b * level;
        }
    }
    // Rumble out, peaks caught by a limiter that sees them coming, then up to the ceiling.
    std::vector<float> master(float ceiling, float drive) {
        std::vector<float> o(n * 2);
        Filter a, b;
        const size_t look = size_t(.004f * rate);
        std::vector<float> pk(n);
        for (size_t i = 0; i < n; i++) {
            a.run(l[i], 27, .7f, rate);
            b.run(r[i], 27, .7f, rate);
            l[i] = a.high * drive;
            r[i] = b.high * drive;
            pk[i] = std::max(std::fabs(l[i]), std::fabs(r[i]));
        }
        float g = 1;
        for (size_t i = 0; i < n; i++) {
            float m = 0;
            for (size_t j = i; j < std::min(n, i + look); j += 2) m = std::max(m, pk[j]);
            float want = m > ceiling ? ceiling / m : 1;
            g += (want - g) * (want < g ? .035f : .00035f);
            for (int c = 0; c < 2; c++) {
                float x = (c ? r[i] : l[i]) * g;
                o[i * 2 + c] = ceiling * std::tanh(x / ceiling * .98f);
            }
        }
        return o;
    }
};
}  // namespace gab
