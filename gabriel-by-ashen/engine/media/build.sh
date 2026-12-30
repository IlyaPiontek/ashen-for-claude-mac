#!/bin/zsh
# Builds gabriel-media beside its source.
cd ${0:A:h} && exec xcrun clang++ -std=c++20 -O3 -fobjc-arc -mcpu=apple-m1 -mmacosx-version-min=26.0 media.mm -o gabriel-media -framework AVFoundation -framework CoreMedia -framework CoreVideo -framework VideoToolbox -framework CoreGraphics -framework ImageIO -framework UniformTypeIdentifiers -framework Foundation -framework Accelerate -framework QuartzCore
