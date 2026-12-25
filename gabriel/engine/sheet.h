// GABRIEL · the numbers behind a film, on one sheet. A film brings two pictures and its own words, the sheet does the rest.
#pragma once
#include "gabriel.h"
#include <array>

namespace gab {
struct Words {
    std::string head, story;   // on the large picture: a headline, and what happens
    float hx = .5f, hy = .5f;  // the point of that picture that sits in the middle of its tile
    std::string rays;          // what the rays went through
    std::string mark, marks;   // on the close-up: a line, and what one can count there
    float mx = .5f, my = .5f;
    std::array<std::string, 2> own[8];  // small tiles: a number and what it counts. Empty ones show what every film has
    int pieces = 0;                     // loose ones
    float rate = 0;                     // how often a second they are solved
    uint32_t warm[2] = {0xffd7a3, 0xff8a45}, cool[2] = {0x9cf3e0, 0x2fae9f};  // the two inks with colour
};
std::string count(double v);  // 2225523 → 2,225,523
std::string fix(double v, int digits);
bool drawSheet(const Report &, const Words &, const std::string &path);
bool drawTag(const std::string &words, const std::string &path);  // a small label with nothing around it, to lay over a film
}  // namespace gab
