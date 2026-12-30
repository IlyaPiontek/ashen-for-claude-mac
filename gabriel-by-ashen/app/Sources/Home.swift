import AppKit
import SwiftUI

/// Where everything is.
enum Home {
    static let name = "Gabriel by Ashen"
    private static func place(_ key: String, _ usual: String) -> String { ProcessInfo.processInfo.environment[key] ?? NSHomeDirectory()+usual }
    static let support = place("GABRIEL_STATE", "/Library/Application Support/"+name)
    static let caches = place("GABRIEL_CACHE", "/Library/Caches/"+name)
    /// The folder of everything. Each project is a folder of its own in it.
    static let base = place("GABRIEL_WORK", "/Movies/"+name)
    /// Where things are made: in the project that is open, or in the folder of everything.
    nonisolated(unsafe) static var work = base
    static var projects: String { base+"/Projects" }
    static var scenes: String { work+"/Scenes" }
    static var takes: String { work+"/Takes" }
    static var films: String { work+"/Films" }
    static var files: String { work+"/Files" }
    /// The engine that came with the app. It is only read. The one that works is a copy, because it can be renewed.
    static let packed: String? = Bundle.main.resourcePath.map { $0+"/engine" }.flatMap { FileManager.default.fileExists(atPath: $0+"/core/gabriel.py") ? $0 : nil }
    static let engine = ProcessInfo.processInfo.environment["GABRIEL_ENGINE"] ?? support+"/engine"
    static func makeFolders() {
        for f in [support, caches, projects, scenes, takes, films, files] { try? FileManager.default.createDirectory(atPath: f, withIntermediateDirectories: true) }
    }
    /// A path as it is written into a film: from the folder of everything on, so that a film does not name anybody's home.
    static func short(_ path: String) -> String { path.hasPrefix(base+"/") ? String(path.dropFirst(base.count+1)) : path }
    static func long(_ path: String) -> String { path.hasPrefix("/") ? path : base+"/"+path }
}

extension Color {
    init(_ hex: UInt32) { self.init(.sRGB, red: Double(hex >> 16 & 255)/255, green: Double(hex >> 8 & 255)/255, blue: Double(hex & 255)/255) }
    // Black, greys and one orange. Each has a value for the dark and one for the light, see NSColor below
    static let ink = Color(nsColor: .ink), panel = Color(nsColor: .panel), raised = Color(nsColor: .raised), line = Color(nsColor: .line)
    static let egg = Color(nsColor: .egg), dim = Color(nsColor: .dim), faint = Color(nsColor: .faint), gold = Color(nsColor: .gold), alarm = Color(nsColor: .alarm)
    /// Words on something orange.
    static let on = Color(nsColor: .on)
    /// What lies around the picture.
    static let hall = Color(nsColor: .hall)
}
extension NSColor {
    convenience init(_ hex: UInt32) { self.init(srgbRed: CGFloat(hex >> 16 & 255)/255, green: CGFloat(hex >> 8 & 255)/255, blue: CGFloat(hex & 255)/255, alpha: 1) }
    private static func both(_ dark: UInt32, _ light: UInt32) -> NSColor { NSColor(name: nil) { $0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(dark) : NSColor(light) } }
    static let ink = both(0x0B0B0C, 0xE9E9EB), panel = both(0x171718, 0xF8F8F9), raised = both(0x29292B, 0xE1E1E4), line = both(0x343437, 0xCDCDD1)
    static let egg = both(0xF1F1F2, 0x1B1B1D), dim = both(0xA0A0A5, 0x5A5A60), faint = both(0x6B6B70, 0x8E8E94), gold = both(0xFF8B21, 0xE06500), alarm = both(0xFF6A5C, 0xC4291C)
    static let on = NSColor(0x17110B), hall = both(0x0B0B0C, 0xD3D3D6)
}

/// Light, dark, or as the Mac has it.
enum Shade: String, CaseIterable { case auto, light, dark
    var name: String { switch self { case .auto: "Automatic"; case .light: "Light"; case .dark: "Dark" } }
    static var now: Shade { Shade(rawValue: UserDefaults.standard.string(forKey: "shade") ?? "") ?? .auto }
    @MainActor static func hold() { NSApp.appearance = switch now { case .auto: nil; case .light: NSAppearance(named: .aqua); case .dark: NSAppearance(named: .darkAqua) } }
    @MainActor static func set(_ s: Shade) { UserDefaults.standard.set(s.rawValue, forKey: "shade"); hold() }
}
extension Role {
    /// Every channel has a colour of its own, the same everywhere.
    var hue: UInt32 {
        switch self { case .titles: 0xB4B4BA; case .front: 0xDB7480; case .picture: 0x7FA3CF; case .background: 0x5E9EA2; case .voice: 0xC58BB8; case .sound: 0x82B076; case .music: 0x9C8FD0 }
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
            .foregroundStyle(strong ? Color.on : .egg)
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
                        .foregroundStyle(now == value ? Color.on : .egg).background(now == value ? Color.gold : .clear, in: RoundedRectangle(cornerRadius: 5)).contentShape(Rectangle())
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
