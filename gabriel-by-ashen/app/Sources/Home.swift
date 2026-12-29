import AppKit
import SwiftUI

/// Where everything is.
enum Home {
    static let name = "Gabriel by Ashen"
    private static func place(_ key: String, _ usual: String) -> String { ProcessInfo.processInfo.environment[key] ?? NSHomeDirectory()+usual }
    static let support = place("GABRIEL_STATE", "/Library/Application Support/"+name)
    static let caches = place("GABRIEL_CACHE", "/Library/Caches/"+name)
    static let work = place("GABRIEL_WORK", "/Movies/"+name)
    static let scenes = work+"/Scenes", takes = work+"/Takes", films = work+"/Films", files = work+"/Files"
    /// The engine that came with the app. It is only read. The one that works is a copy, because it can be renewed.
    static let packed: String? = Bundle.main.resourcePath.map { $0+"/engine" }.flatMap { FileManager.default.fileExists(atPath: $0+"/core/gabriel.py") ? $0 : nil }
    static let engine = ProcessInfo.processInfo.environment["GABRIEL_ENGINE"] ?? support+"/engine"
    static func makeFolders() {
        for f in [support, caches, scenes, takes, films, files] { try? FileManager.default.createDirectory(atPath: f, withIntermediateDirectories: true) }
    }
    /// A path as it is written into a film: from the work folder on, so that a film does not name anybody's home.
    static func short(_ path: String) -> String { path.hasPrefix(work+"/") ? String(path.dropFirst(work.count+1)) : path }
    static func long(_ path: String) -> String { path.hasPrefix("/") ? path : work+"/"+path }
}

extension Color {
    init(_ hex: UInt32) { self.init(.sRGB, red: Double(hex >> 16 & 255)/255, green: Double(hex >> 8 & 255)/255, blue: Double(hex & 255)/255) }
    // Taken from the icon: petrol night, eggshell, and the gold of the halo
    static let ink = Color(0x0B1518), panel = Color(0x112024), raised = Color(0x1A2E33), line = Color(0x27424A)
    static let egg = Color(0xEEF1EA), dim = Color(0x8DA5A8), faint = Color(0x5B7377), gold = Color(0xF0BD4E), alarm = Color(0xF08A6A)
}
extension NSColor {
    convenience init(_ hex: UInt32) { self.init(srgbRed: CGFloat(hex >> 16 & 255)/255, green: CGFloat(hex >> 8 & 255)/255, blue: CGFloat(hex & 255)/255, alpha: 1) }
    static let ink = NSColor(0x0B1518), panel = NSColor(0x112024), raised = NSColor(0x1A2E33), line = NSColor(0x27424A)
    static let egg = NSColor(0xEEF1EA), dim = NSColor(0x8DA5A8), faint = NSColor(0x5B7377), gold = NSColor(0xF0BD4E)
}
extension Role {
    /// Every channel has a colour of its own, the same everywhere.
    var hue: UInt32 {
        switch self { case .titles: 0xD8C7A0; case .front: 0xE8875F; case .picture: 0x7FA9D6; case .background: 0x3E9AA0; case .voice: 0xC58BB8; case .sound: 0x7FB56B; case .music: 0x9C8AD8 }
    }
    var color: Color { Color(hue) }
    var ns: NSColor { NSColor(hue) }
}

struct Soft: ButtonStyle {
    var strong = false, small = false
    @Environment(\.isEnabled) private var on
    func makeBody(configuration c: Configuration) -> some View {
        c.label.font(.system(size: small ? 11 : 12, weight: .medium)).lineLimit(1)
            .padding(.horizontal, small ? 8 : 12).frame(height: small ? 22 : 28)
            .foregroundStyle(strong ? Color.ink : .egg)
            .background(strong ? Color.gold : .raised, in: RoundedRectangle(cornerRadius: 7))
            .opacity(on ? (c.isPressed ? 0.7 : 1) : 0.4)
            .contentShape(Rectangle())
    }
}
struct Icon: ButtonStyle {
    var active = false, tint = Color.gold, size = 26.0
    @Environment(\.isEnabled) private var on
    func makeBody(configuration c: Configuration) -> some View {
        c.label.font(.system(size: size*0.5, weight: .medium)).frame(width: size, height: size)
            .foregroundStyle(active ? tint : .egg).background(active ? tint.opacity(0.16) : c.isPressed ? Color.raised : .clear, in: RoundedRectangle(cornerRadius: 6))
            .opacity(on ? 1 : 0.35).contentShape(Rectangle())
    }
}

/// A row of a few choices of which one holds.
struct Choice<T: Hashable>: View {
    let items: [(T, String)]
    @Binding var now: T
    var body: some View {
        HStack(spacing: 2) {
            ForEach(items, id: \.0) { value, name in
                Button { now = value } label: {
                    Text(name).font(.system(size: 11, weight: now == value ? .semibold : .regular)).lineLimit(1).fixedSize().padding(.horizontal, 9).frame(height: 22).frame(maxWidth: .infinity)
                        .foregroundStyle(now == value ? Color.ink : .egg).background(now == value ? Color.gold : .clear, in: RoundedRectangle(cornerRadius: 5)).contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityAddTraits(now == value ? .isSelected : [])
            }
        }.padding(2).background(Color.ink, in: RoundedRectangle(cornerRadius: 7))
    }
}

/// A slider with its name and its number. Two clicks on the name put it back.
struct Dial: View {
    let name: String
    @Binding var value: Double
    let range: ClosedRange<Double>, usual: Double
    var words: (Double) -> String = { "\(Int(($0*100).rounded())) %" }
    var changing: (Bool) -> Void = { _ in }
    var body: some View {
        HStack(spacing: 8) {
            Text(name).font(.system(size: 11)).foregroundStyle(Color.dim).frame(width: 74, alignment: .leading).contentShape(Rectangle()).onTapGesture(count: 2) { changing(true); value = usual; changing(false) }.help("Two clicks put it back")
            Slider(value: $value, in: range, onEditingChanged: changing).controlSize(.mini).tint(.gold).accessibilityLabel(name)
            Text(words(value)).font(.system(size: 11).monospacedDigit()).foregroundStyle(value == usual ? Color.faint : .egg).frame(width: 46, alignment: .trailing)
        }.frame(height: 22)
    }
}

func panel(_ title: String) -> some View { Text(title).font(.system(size: 11, weight: .semibold)).foregroundStyle(Color.dim).frame(maxWidth: .infinity, alignment: .leading) }
