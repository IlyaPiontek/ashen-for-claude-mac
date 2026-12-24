// The Stubborn Egg · what the stats card needs to know from the film.
#pragma once
#include "gabriel.h"
using namespace gab;

struct Facts {
    size_t contacts = 0;
    int nicks = 0, scratches = 0, pieces = 0;
    float dent = 0, rate = 0;
};
bool drawCard(const Report &, const Facts &, const std::string &path);
