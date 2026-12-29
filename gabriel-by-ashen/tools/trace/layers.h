// GABRIEL · a film in layers.
//
// `back` is the picture without the things in front, and `mask` says for every pixel how much of it they cover. engine/media makes the
// front layer from the whole film and these two. In front is what moves, unless somebody names the things: --front "egg,handle" with
// the names that `gabriel things` prints.
#pragma once
#include "set.h"
#include <set>

namespace gab {
class Layered : public Wrapped {
    bool back;
    std::set<std::string> names;

public:
    Layered(Film *whole, const std::string &layer, const std::string &front) : Wrapped(whole), back(layer == "back") {
        std::stringstream s(front);
        for (std::string n; std::getline(s, n, ',');)
            if (!n.empty()) names.insert(n);
    }
    static bool moves(const Inst &i) { return i.id != 0 || i.mask == DUST; }
    bool front(const Scene &s, const Inst &i) const { return names.empty() ? moves(i) : names.count(s.mesh[i.mesh].name) > 0; }
    void pose(Scene &s, float t) override {
        in->pose(s, t);
        if (back) {
            std::erase_if(s.inst, [&](const Inst &i) { return front(s, i); });
            if (names.empty()) s.air = Veil();  // powder and smoke are always in front
        } else
            for (auto &i : s.inst) i.front = front(s, i);
    }
};

// What there is in a film, by name, and whether it moves. One line of JSON.
inline int things(Film &film, Scene &s) {
    std::map<std::string, std::pair<bool, size_t>> all;
    for (int k = 0; k <= 48; k++) {
        film.pose(s, float(film.frames - 1) * k / 48 / film.fps);
        for (auto &i : s.inst) {
            auto &a = all[s.mesh[i.mesh].name];
            a.first |= Layered::moves(i), a.second++;
        }
    }
    printf("{\"things\":[");
    bool first = true;
    for (auto &[n, a] : all) {
        if (n.empty()) continue;
        std::string safe;
        for (char c : n) if (c != '"' && c != '\\' && uint8_t(c) >= 32) safe += c;
        printf("%s{\"name\":\"%s\",\"moves\":%s}", first ? "" : ",", safe.c_str(), a.first ? "true" : "false");
        first = false;
    }
    printf("],\"frames\":%d,\"fps\":%g,\"title\":\"%s\",\"width\":1920,\"height\":1080}\n", film.frames, film.fps, film.title.c_str());
    return 0;
}
}  // namespace gab
