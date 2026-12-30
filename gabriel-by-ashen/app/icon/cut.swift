// Cuts a wide picture to the shape of a Mac icon: 1024 points, the tile 824 of them, with the corner that macOS draws and a soft shadow.
//   swift cut.swift in.png out.png
import AppKit
import SwiftUI
let a = CommandLine.arguments
guard a.count == 3, let d = NSImage(contentsOfFile: a[1])?.cgImage(forProposedRect: nil, context: nil, hints: nil) else { print("cut.swift in.png out.png"); exit(1) }
let side = d.height, S = 1024.0, T = 824.0, m = (S-T)/2
let square = d.cropping(to: CGRect(x: (d.width-side)/2, y: 0, width: side, height: side))!
let c = CGContext(data: nil, width: Int(S), height: Int(S), bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
c.interpolationQuality = .high
let tile = CGRect(x: m, y: m, width: T, height: T), shape = RoundedRectangle(cornerRadius: 185.4, style: .continuous).path(in: tile).cgPath
c.saveGState()
c.setShadow(offset: CGSize(width: 0, height: -10), blur: 24, color: CGColor(gray: 0, alpha: 0.3))
c.addPath(shape); c.setFillColor(CGColor(srgbRed: 0.1, green: 0.1, blue: 0.105, alpha: 1)); c.fillPath()
c.restoreGState()
c.addPath(shape); c.clip()
c.draw(square, in: tile)
let png = NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!
try! png.write(to: URL(fileURLWithPath: a[2]))
