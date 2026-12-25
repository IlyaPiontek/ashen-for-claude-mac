// The Stubborn Egg · scene one of The Impossible Kitchen. Shared numbers and parts.
#pragma once
#include "kitchen.h"

// ---- the hammer: a porcelain shell that looks like forged steel ----------------------------------
// Head space: origin in the eye, face towards -Y, claws towards +Y, handle leaves along +X.
constexpr float FACE_Y = -64 * MM, WALL = 2.1f * MM;
float headSdf(f3 p);  // outer surface of the head
float handleSdf(f3 p);
Mesh handleMesh(const Mats &);
f3 handlePoint(float x, float turn, f3 &n);  // millimetres along the handle, angle around it
void bakeMaps(Scene &, const Mats &, const Egg &);
