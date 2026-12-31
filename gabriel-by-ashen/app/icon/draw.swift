// Draws the icon: the G of Gabriel on a dark tile, 1024 points with the tile 824 of them, as macOS wants it.
//   swiftc -parse-as-library draw.swift ../Sources/Brand.swift colours.swift -o draw && ./draw out.png
import AppKit
import SwiftUI

struct Tile: View {
    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 185.4, style: .continuous)
        ZStack {
            shape.fill(LinearGradient(colors: [Color(red: 0.137, green: 0.165, blue: 0.18), Color(red: 0.047, green: 0.063, blue: 0.075)], startPoint: .top, endPoint: .bottom))
            // A little of its light lies on the ground behind it
            Mark().fill(Color(red: 0.58, green: 0.95, blue: 0.81)).frame(width: 560, height: 470).blur(radius: 60).opacity(0.2).frame(width: 824, height: 824).clipShape(shape)
            Mark().fill(LinearGradient(colors: [Color(red: 0.70, green: 0.98, blue: 0.87), Color(red: 0.45, green: 0.87, blue: 0.70)], startPoint: .top, endPoint: .bottom)).frame(width: 540, height: 451).shadow(color: .black.opacity(0.45), radius: 16, y: 12)
            shape.strokeBorder(LinearGradient(colors: [.white.opacity(0.22), .white.opacity(0.03)], startPoint: .top, endPoint: .bottom), lineWidth: 3)
        }.frame(width: 824, height: 824).compositingGroup().shadow(color: .black.opacity(0.3), radius: 12, y: 10).frame(width: 1024, height: 1024)
    }
}

@main struct Draw {
    @MainActor static func main() {
        let r = ImageRenderer(content: Tile())
        r.scale = 1
        guard CommandLine.arguments.count == 2, let i = r.cgImage, let d = NSBitmapImageRep(cgImage: i).representation(using: .png, properties: [:]) else { print("draw out.png"); exit(1) }
        try! d.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
    }
}
