import AVFoundation
import CoreImage
import CoreText
import AppKit

/// What the picture is made of right now. The player draws on threads of its own, so it reads this under a lock. That way a slider
/// changes the picture at once, without building the whole film again.
final class Stage: @unchecked Sendable {
    static let shared = Stage()
    private let lock = NSLock()
    private var film = Film()
    private var wanted = false
    private var shown: [UUID: CGImage] = [:]
    private var shownAt = -1
    func set(_ f: Film) { lock.withLock { film = f } }
    func read() -> Film { lock.withLock { film } }
    /// Whether somebody looks at the channels one by one.
    var watched: Bool { get { lock.withLock { wanted } } set { lock.withLock { wanted = newValue; if !newValue { shown = [:] } } } }
    func show(_ parts: [UUID: CGImage], at frame: Int) { lock.withLock { shown = parts; shownAt = frame } }
    func parts() -> (at: Int, [UUID: CGImage]) { lock.withLock { (shownAt, shown) } }
}

/// One stretch of the film in which the same clips are there.
final class Stretch: NSObject, AVVideoCompositionInstructionProtocol, @unchecked Sendable {
    struct Layer { var clip: UUID, channel: UUID, track: CMPersistentTrackID?, turn: CGAffineTransform }
    let timeRange: CMTimeRange
    let enablePostProcessing = false, containsTweening = true
    let requiredSourceTrackIDs: [NSValue]?
    let passthroughTrackID = kCMPersistentTrackID_Invalid
    let layers: [Layer]                           // from below up
    let clear: Bool                               // nothing behind the film, for an export with transparency
    let fixed: Film?                              // an export draws the film as it was when it began
    init(_ range: CMTimeRange, _ layers: [Layer], base: CMPersistentTrackID, clear: Bool, fixed: Film?) {
        timeRange = range
        self.layers = layers
        self.clear = clear
        self.fixed = fixed
        requiredSourceTrackIDs = ([base]+layers.compactMap(\.track)).map { NSNumber(value: $0) }
    }
}

final class Compositor: NSObject, AVVideoCompositing, @unchecked Sendable {
    let sourcePixelBufferAttributes: [String: any Sendable]? = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferMetalCompatibilityKey as String: true]
    let requiredPixelBufferAttributesForRenderContext: [String: any Sendable] = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferMetalCompatibilityKey as String: true]
    private let queue = DispatchQueue(label: "gabriel.picture", qos: .userInteractive)
    private var dropped = 0, drop = NSLock()
    /// No colour management: the layers were made to add up in the numbers of the film itself.
    static let context: CIContext = {
        let how: [CIContextOption: Any] = [.workingColorSpace: NSNull(), .outputColorSpace: NSNull(), .cacheIntermediates: false, .name: "gabriel"]
        return MTLCreateSystemDefaultDevice().map { CIContext(mtlDevice: $0, options: how) } ?? CIContext(options: how)
    }()
    static let space = CGColorSpace(name: CGColorSpace.itur_709) ?? CGColorSpaceCreateDeviceRGB()

    func renderContextChanged(_ new: AVVideoCompositionRenderContext) {}
    func cancelAllPendingVideoCompositionRequests() { drop.withLock { dropped += 1 } }

    func startRequest(_ request: AVAsynchronousVideoCompositionRequest) {
        let round = drop.withLock { dropped }
        queue.async { [self] in
            if drop.withLock({ dropped }) != round { return request.finishCancelledRequest() }
            autoreleasepool {
                guard let part = request.videoCompositionInstruction as? Stretch, let to = request.renderContext.newPixelBuffer() else {
                    return request.finish(with: NSError(domain: "Gabriel", code: 1))
                }
                let size = request.renderContext.size, live = part.fixed == nil
                let film = part.fixed ?? Stage.shared.read()
                let frame = (request.compositionTime.seconds*Double(film.fps)+1e-4)
                let watched = live && Stage.shared.watched
                var parts: [UUID: CGImage] = [:]
                let picture = Compositor.draw(film, part, frame, size) { track in request.sourceFrame(byTrackID: track) } each: { channel, image in
                    guard watched else { return }
                    let k = min(1, 720/size.width)
                    let small = image.transformed(by: CGAffineTransform(scaleX: k, y: k))
                    parts[channel] = Compositor.context.createCGImage(small, from: CGRect(x: 0, y: 0, width: (size.width*k).rounded(), height: (size.height*k).rounded()), format: .BGRA8, colorSpace: Compositor.space)
                }
                Compositor.context.render(picture, to: to, bounds: CGRect(origin: .zero, size: size), colorSpace: nil)
                CVBufferSetAttachment(to, kCVImageBufferColorPrimariesKey, kCVImageBufferColorPrimaries_ITU_R_709_2, .shouldPropagate)
                CVBufferSetAttachment(to, kCVImageBufferTransferFunctionKey, kCVImageBufferTransferFunction_ITU_R_709_2, .shouldPropagate)
                CVBufferSetAttachment(to, kCVImageBufferYCbCrMatrixKey, kCVImageBufferYCbCrMatrix_ITU_R_709_2, .shouldPropagate)
                if watched { Stage.shared.show(parts, at: Int(frame)) }
                request.finish(withComposedVideoFrame: to)
            }
        }
    }

    /// The layers of a moment, one over the other.
    static func draw(_ film: Film, _ part: Stretch, _ frame: Double, _ size: CGSize, source: (CMPersistentTrackID) -> CVPixelBuffer?, each: (UUID, CIImage) -> Void) -> CIImage {
        let whole = CGRect(origin: .zero, size: size), now = Int(frame+1e-3)
        var held: [UUID: CIImage] = [:]                                      // what a clip takes over from, until that clip comes
        var out = part.clear ? CIImage(color: .clear).cropped(to: whole) : CIImage(color: .black).cropped(to: whole)
        for layer in part.layers {
            guard let at = film.find(layer.clip) else { continue }
            let channel = film.channels[at.channel], clip = channel.clips[at.clip]
            var image: CIImage
            if let track = layer.track {
                guard let buffer = source(track) else { continue }
                image = CIImage(cvPixelBuffer: buffer, options: [.colorSpace: NSNull()])
                if !layer.turn.isIdentity {
                    image = image.transformed(by: CGAffineTransform(scaleX: 1, y: -1)).transformed(by: layer.turn).transformed(by: CGAffineTransform(scaleX: 1, y: -1))
                    image = image.transformed(by: CGAffineTransform(translationX: -image.extent.minX, y: -image.extent.minY))
                }
            } else if let words = clip.words { image = Drawn.title(words, size) }
            else if let file = clip.file, let still = Drawn.still(file) { image = still }
            else { continue }
            image = placed(image, clip, size)
            let there = clip.look.opacity*clip.fade(at: frame.rounded(.down))*channel.level
            if there < 0.999 { image = image.applyingFilter("CIColorMatrix", parameters: ["inputAVector": CIVector(x: 0, y: 0, z: 0, w: there)]) }   // it works on colours that alpha is not yet in
            image = image.cropped(to: whole)
            if let next = channel.clips.first(where: { $0.start == clip.end }), let t = film.turning(next, at.channel), t.from != nil, t.range.contains(now), part.layers.contains(where: { $0.clip == next.id }) { held[channel.id] = image; continue }
            if let t = film.turning(clip, at.channel), t.range.contains(now), let how = clip.turn {
                let clear = CIImage(color: .clear).cropped(to: whole)
                image = Turned.over(held[channel.id].map { $0.composited(over: clear) } ?? clear, image.composited(over: clear), how.kind, (frame-Double(t.range.lowerBound)+0.5)/Double(t.range.count), size)
            }
            each(channel.id, image)
            if let blend = clip.look.blend.filter { out = image.applyingFilter(blend, parameters: [kCIInputBackgroundImageKey: out]).cropped(to: whole) }
            else { out = image.composited(over: out) }
        }
        return out
    }

    /// A picture where its clip puts it, in the colours its clip gives it.
    static func placed(_ picture: CIImage, _ clip: Clip, _ size: CGSize) -> CIImage {
        let look = clip.look
        var image = picture
        let e = image.extent
        if clip.words == nil, e.width > 0, e.height > 0 {
            let fit = min(size.width/e.width, size.height/e.height)
            if abs(fit-1) > 1e-6 { image = image.transformed(by: CGAffineTransform(scaleX: fit, y: fit), highQualityDownsample: true) }
            image = image.transformed(by: CGAffineTransform(translationX: ((size.width-e.width*fit)/2).rounded()-image.extent.minX, y: ((size.height-e.height*fit)/2).rounded()-image.extent.minY))
        }
        if look.scale != 1 || look.rotation != 0 || look.x != 0 || look.y != 0 {
            let cx = size.width/2, cy = size.height/2
            image = image.transformed(by: CGAffineTransform(translationX: -cx, y: -cy).concatenating(CGAffineTransform(scaleX: look.scale, y: look.scale))
                .concatenating(CGAffineTransform(rotationAngle: -look.rotation * .pi/180)).concatenating(CGAffineTransform(translationX: cx+look.x*size.width, y: cy-look.y*size.height)))
        }
        if look.blur > 0 {
            let edge = image.extent
            image = image.clampedToExtent().applyingGaussianBlur(sigma: look.blur*size.height/1080).cropped(to: edge)
        }
        return coloured(image, look)
    }
    /// The colours of a look, without its place.
    static func coloured(_ picture: CIImage, _ look: Look) -> CIImage {
        var image = picture
        if let l = look.light, l != 0 { image = image.applyingFilter("CIGammaAdjust", parameters: ["inputPower": pow(2, -l*1.1)]) }
        if look.brightness != 0 || look.contrast != 1 || look.saturation != 1 {
            image = image.applyingFilter("CIColorControls", parameters: [kCIInputBrightnessKey: look.brightness, kCIInputContrastKey: look.contrast, kCIInputSaturationKey: look.saturation])
        }
        if look.warmth != 0 {
            let w = look.warmth*0.25
            image = image.applyingFilter("CIColorMatrix", parameters: ["inputRVector": CIVector(x: 1+w, y: 0, z: 0, w: 0), "inputGVector": CIVector(x: 0, y: 1+w*0.15, z: 0, w: 0), "inputBVector": CIVector(x: 0, y: 0, z: 1-w, w: 0)])
        }
        return image
    }
}

/// From one picture to the next. `p` goes from 0 to 1.
enum Turned {
    static func over(_ a: CIImage, _ b: CIImage, _ kind: Turn.Kind, _ p: Double, _ size: CGSize) -> CIImage {
        let p = min(1, max(0, p)), s = p*p*(3-2*p), whole = CGRect(origin: .zero, size: size), w = size.width, h = size.height
        func mixed(_ x: CIImage, _ y: CIImage, _ t: Double) -> CIImage { t <= 0 ? x : t >= 1 ? y : x.applyingFilter("CIDissolveTransition", parameters: [kCIInputTargetImageKey: y, kCIInputTimeKey: t]).cropped(to: whole) }
        func moved(_ x: CIImage, _ dx: Double, _ dy: Double) -> CIImage { x.transformed(by: CGAffineTransform(translationX: dx.rounded(), y: dy.rounded())) }
        func grown(_ x: CIImage, _ k: Double) -> CIImage { x.transformed(by: CGAffineTransform(translationX: -w/2, y: -h/2).concatenating(CGAffineTransform(scaleX: k, y: k)).concatenating(CGAffineTransform(translationX: w/2, y: h/2))).cropped(to: whole) }
        func soft(_ x: CIImage, _ r: Double) -> CIImage { x.clampedToExtent().applyingGaussianBlur(sigma: r).cropped(to: whole) }
        func through(_ c: CIColor, late: Double) -> CIImage { let t = p < 0.5 ? max(0, (p*2-late)/(1-late)) : (1-p)*2; return mixed(p < 0.5 ? a : b, CIImage(color: c).cropped(to: whole), t) }
        switch kind {
        case .dissolve: return mixed(a, b, p)
        case .black: return through(.black, late: 0)
        case .white: return through(.white, late: 0)
        case .flash: return through(.white, late: 0.75)
        case .push: return moved(a, -w*s, 0).composited(over: moved(b, w*(1-s), 0)).cropped(to: whole)
        case .rise: return moved(a, 0, h*s).composited(over: moved(b, 0, -h*(1-s))).cropped(to: whole)
        case .wipe: let x = (w*(1-s)).rounded(); return a.cropped(to: CGRect(x: 0, y: 0, width: x, height: h)).composited(over: b.cropped(to: CGRect(x: x, y: 0, width: w-x, height: h))).cropped(to: whole)
        case .zoom: return mixed(grown(a, 1+1.4*s), grown(b, 1.35-0.35*s), s)
        case .blur: let r = sin(p * .pi)*34*h/1080; return mixed(soft(a, r), soft(b, r), s)
        case .iris:
            let far = hypot(w, h)/2, r = far*1.03*s
            guard let mask = CIFilter(name: "CIRadialGradient", parameters: ["inputCenter": CIVector(x: w/2, y: h/2), "inputRadius0": max(0, r-far*0.012), "inputRadius1": r+0.01, "inputColor0": CIColor.white, "inputColor1": CIColor.black])?.outputImage?.cropped(to: whole) else { return mixed(a, b, s) }
            return b.applyingFilter("CIBlendWithMask", parameters: [kCIInputBackgroundImageKey: a, kCIInputMaskImageKey: mask]).cropped(to: whole)
        }
    }
}

/// Titles and stills, kept once drawn.
enum Drawn {
    private static let lock = NSLock()
    nonisolated(unsafe) private static var titles: [String: CIImage] = [:], stills: [String: CIImage] = [:]

    static func still(_ path: String) -> CIImage? {
        if let k = lock.withLock({ stills[path] }) { return k }
        guard let image = CIImage(contentsOf: URL(fileURLWithPath: path), options: [.colorSpace: NSNull(), .applyOrientationProperty: true]) else { return nil }
        let e = image.extent, most = max(e.width, e.height)
        let small = most > 4096 ? image.transformed(by: CGAffineTransform(scaleX: 4096/most, y: 4096/most)) : image
        lock.withLock { if stills.count > 24 { stills = [:] }; stills[path] = small }
        return small
    }

    static func title(_ w: Words, _ size: CGSize) -> CIImage {
        let key = "\(w)|\(size)"
        if let k = lock.withLock({ titles[key] }) { return k }
        let W = Int(size.width), H = Int(size.height)
        guard let c = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: Compositor.space, bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) else { return CIImage.empty() }
        let points = max(4, w.size*size.height)
        let font = NSFont(name: "\(w.font) \(w.weight)", size: points) ?? NSFontManager.shared.font(withFamily: w.font, traits: [], weight: 8, size: points) ?? .systemFont(ofSize: points, weight: .semibold)
        let middle = NSMutableParagraphStyle()
        middle.alignment = .center
        middle.lineHeightMultiple = 0.98
        let text = NSAttributedString(string: w.text, attributes: [.font: font, .foregroundColor: NSColor(hex: w.color), .kern: w.spacing*points, .paragraphStyle: middle])
        let setter = CTFramesetterCreateWithAttributedString(text)
        let room = CGSize(width: size.width*0.92, height: size.height*3)
        let need = CTFramesetterSuggestFrameSizeWithConstraints(setter, CFRange(), nil, room, nil)
        let box = CGRect(x: (size.width-room.width)/2, y: (size.height-need.height)/2, width: room.width, height: ceil(need.height)+2)
        if w.shadow { c.setShadow(offset: CGSize(width: 0, height: -points*0.03), blur: points*0.18, color: CGColor(gray: 0, alpha: 0.55)) }
        c.textMatrix = .identity
        CTFrameDraw(CTFramesetterCreateFrame(setter, CFRange(), CGPath(rect: box, transform: nil), nil), c)
        guard let made = c.makeImage() else { return CIImage.empty() }
        let image = CIImage(cgImage: made, options: [.colorSpace: NSNull()])
        lock.withLock { if titles.count > 60 { titles = [:] }; titles[key] = image }
        return image
    }
}

extension NSColor {
    convenience init(hex: String) {
        let v = UInt32(hex.trimmingCharacters(in: CharacterSet(charactersIn: "# ")), radix: 16) ?? 0xFFFFFF
        self.init(srgbRed: CGFloat(v >> 16 & 255)/255, green: CGFloat(v >> 8 & 255)/255, blue: CGFloat(v & 255)/255, alpha: 1)
    }
    var hex: String {
        guard let c = usingColorSpace(.sRGB) else { return "#FFFFFF" }
        return String(format: "#%02X%02X%02X", Int((c.redComponent*255).rounded()), Int((c.greenComponent*255).rounded()), Int((c.blueComponent*255).rounded()))
    }
}
