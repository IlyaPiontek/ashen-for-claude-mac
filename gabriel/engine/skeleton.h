// GABRIEL · the skeleton of a film: plain shapes, how they move, and the way of the camera. Light enough for a phone, and there long before
// the first ray. One JSON file, out/<film>/skeleton.json; app/phone/index.html draws it. It is {v, z}: z is what follows as JSON, squeezed
// (raw deflate, base64).
//
//   film, title, frames, fps, aspect
//   cuts     frames at which the camera is suddenly somewhere else
//   cam      float32 × 11 a frame: eye, at, roll, focal, sensor, focus, fstop        (all binary fields are base64, little endian)
//   mesh[]   name, lo, size (metres), p: uint16 × 3 a corner inside that box, i: uint32 × 3 a triangle, glass
//   thing[]  m: its mesh, id: its number in the film, k: first key and how many, s: from, to, from, to… when it is there, moves
//   at, xf   the keys: frame as uint16, and three rows of four float32. Between two keys the numbers go straight
#pragma once
#include "gabriel.h"

namespace gab {
int skeleton(Film &film, Scene &s, const std::string &path, int triangles);  // roughly so many triangles in one picture
}
