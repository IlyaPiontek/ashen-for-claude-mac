import AVFoundation
import AppKit

/// Small pictures of single frames, for the timeline and the library. Asked for while drawing, there a moment later.
@MainActor final class Frames {
    static let shared = Frames()
    static let height = 108                       // pixels, twice the height they have on screen
    private let kept = NSCache<NSString, CGImage>()
    private var asked: Set<String> = [], failed: Set<String> = []
    private var queue: [(key: String, path: String, seconds: Double)] = []
    private var makers: [String: AVAssetImageGenerator] = [:], busy = 0
    private var listeners: [ObjectIdentifier: () -> Void] = [:], told = false

    init() { kept.countLimit = 4000 }
    func listen(_ who: AnyObject, _ what: @escaping () -> Void) { listeners[ObjectIdentifier(who)] = what }

    func still(_ path: String) -> CGImage? {
        let key = path as NSString
        if let k = kept.object(forKey: key) { return k }
        guard !asked.contains(path), !failed.contains(path) else { return nil }
        asked.insert(path)
        Task.detached(priority: .utility) {
            let s = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil)
            let i = s.flatMap { CGImageSourceCreateThumbnailAtIndex($0, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: 480, kCGImageSourceCreateThumbnailWithTransform: true] as CFDictionary) }
            await self.came(path, path, i)
        }
        return nil
    }
    func frame(_ path: String, _ seconds: Double) -> CGImage? {
        let key = "\(path)@\(Int((seconds*1000).rounded()))"
        if let k = kept.object(forKey: key as NSString) { return k }
        guard !asked.contains(key), !failed.contains(key) else { return nil }
        asked.insert(key)
        queue.append((key, path, seconds))
        next()
        return nil
    }
    /// What was asked for last is looked at now, so it comes first. What nobody has looked at for long never comes.
    private func next() {
        if queue.count > 400 { for q in queue.prefix(queue.count-300) { asked.remove(q.key) }; queue.removeFirst(queue.count-300) }
        while busy < 3, let q = queue.popLast() {
            busy += 1
            let maker = makers[q.path] ?? {
                let g = AVAssetImageGenerator(asset: AVURLAsset(url: URL(fileURLWithPath: q.path)))
                g.appliesPreferredTrackTransform = true
                g.maximumSize = CGSize(width: 0, height: Frames.height)
                g.requestedTimeToleranceBefore = CMTime(value: 1, timescale: 240); g.requestedTimeToleranceAfter = CMTime(value: 1, timescale: 240)
                if makers.count > 40 { makers = [:] }
                makers[q.path] = g
                return g
            }()
            maker.generateCGImageAsynchronously(for: CMTime(seconds: q.seconds, preferredTimescale: 60000)) { image, _, _ in
                Task { @MainActor in self.busy -= 1; self.came(q.key, q.path, image); self.next() }
            }
        }
    }
    private func came(_ key: String, _ path: String, _ image: CGImage?) {
        asked.remove(key)
        if let image { kept.setObject(image, forKey: key as NSString) } else { failed.insert(key) }
        guard !told else { return }
        told = true
        DispatchQueue.main.asyncAfter(deadline: .now()+0.05) { self.told = false; self.listeners.values.forEach { $0() } }
    }
    func forget() { failed = [] }
}

/// How loud a sound is, a hundred and twenty times a second.
@MainActor final class Waves {
    static let shared = Waves()
    static let rate = 120.0
    private var kept: [String: [Float]] = [:], asked: Set<String> = []
    var came: (() -> Void)?
    func wave(_ path: String) -> [Float]? {
        if let k = kept[path] { return k }
        guard !asked.contains(path) else { return nil }
        asked.insert(path)
        Task.detached(priority: .utility) {
            let w = Waves.read(path)
            await MainActor.run { self.kept[path] = w; self.came?() }
        }
        return nil
    }
    nonisolated static func read(_ path: String) -> [Float] {
        let a = AVURLAsset(url: URL(fileURLWithPath: path))
        guard let t = a.tracks(withMediaType: .audio).first, let r = try? AVAssetReader(asset: a) else { return [] }
        let o = AVAssetReaderTrackOutput(track: t, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 24000, AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false])
        r.add(o)
        guard r.startReading() else { return [] }
        let each = Int(24000/rate)
        var out: [Float] = [], most: Int32 = 0, n = 0
        while let s = o.copyNextSampleBuffer(), let b = CMSampleBufferGetDataBuffer(s) {
            var length = 0, p: UnsafeMutablePointer<CChar>?
            guard CMBlockBufferGetDataPointer(b, atOffset: 0, lengthAtOffsetOut: nil, totalLengthOut: &length, dataPointerOut: &p) == noErr, let p else { continue }
            p.withMemoryRebound(to: Int16.self, capacity: length/2) { q in
                for i in 0..<length/2 {
                    most = max(most, abs(Int32(q[i]))); n += 1
                    if n == each { out.append(Float(most)/32768); most = 0; n = 0 }
                }
            }
        }
        return out
    }
}
