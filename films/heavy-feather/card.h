// The Heavy Feather · what the stats card needs to know from the film.
#pragma once
#include "gabriel.h"
using namespace gab;

struct Facts {
    int pieces = 0, shards = 0, splinters = 0, scratches = 0;
    size_t torn = 0, bonds = 0, puffs = 0;
    float rate = 0, slow = 1, step = 0;  // solved per second; how many times slower than life at the slowest, and what one frame shows then
};
bool drawCard(const Report &, const Facts &, const std::string &path);
