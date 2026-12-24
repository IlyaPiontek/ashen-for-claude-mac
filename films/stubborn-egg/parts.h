// The Stubborn Egg · broken pieces.
#pragma once
#include "film.h"
#include "fracture.h"
struct Part {
    enum Kind { SHARD, COLLAR, CLAW, RING } kind = SHARD;
    Mesh mesh;
    Mass mass;
    Field field;
    float dist = 0;
    std::vector<f3> pts;
};
std::vector<Part> breakHead(const Mats &, int target, uint32_t seed);
std::vector<f3> shellPoints(const Mesh &, int n);
Part chip(uint32_t seed, const Mats &, bool wood);  // unit-sized flake, scaled per instance
