import AppKit
import CoreLocation
import Foundation
import MapKit
import QuartzCore

// MARK: - Data Models

private struct MapRingLabelPayload: Decodable {
    let label: String
    let colorHex: String
}

private struct MapNotePayload: Decodable {
    let id: String
    let title: String
    let locationText: String?
    let lat: Double?
    let lng: Double?
    let previewImage: String?
    let previewText: String?
    let accentHex: String?
    let ringColors: [String]?
    let ringLabels: [MapRingLabelPayload]?
}

private final class NoteCircleAnnotation: NSObject, MKAnnotation {
    let noteId: String
    let noteTitle: String
    let locationText: String?
    let previewImage: String?
    let previewText: String?
    let accentColor: NSColor
    let ringColors: [NSColor]
    let ringColorHexes: [String]
    let ringLabels: [(label: String, color: NSColor)]
    @objc dynamic var coordinate: CLLocationCoordinate2D

    var title: String? { noteTitle }
    var subtitle: String? { locationText }

    init(
        noteId: String,
        title: String,
        locationText: String?,
        coordinate: CLLocationCoordinate2D,
        previewImage: String?,
        previewText: String?,
        accentColor: NSColor,
        ringColors: [NSColor],
        ringColorHexes: [String],
        ringLabels: [(label: String, color: NSColor)]
    ) {
        self.noteId = noteId
        self.noteTitle = title
        self.locationText = locationText
        self.coordinate = coordinate
        self.previewImage = previewImage
        self.previewText = previewText
        self.accentColor = accentColor
        self.ringColors = ringColors
        self.ringColorHexes = ringColorHexes
        self.ringLabels = ringLabels
        super.init()
    }
}

// MARK: - Helpers

private func colorFromHex(_ hex: String?) -> NSColor {
    guard let raw = hex?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else {
        return NSColor.systemBlue
    }
    let cleaned = raw.hasPrefix("#") ? String(raw.dropFirst()) : raw
    guard cleaned.count == 6, let value = UInt64(cleaned, radix: 16) else {
        return NSColor.systemBlue
    }
    let r = CGFloat((value >> 16) & 0xFF) / 255.0
    let g = CGFloat((value >> 8) & 0xFF) / 255.0
    let b = CGFloat(value & 0xFF) / 255.0
    return NSColor(srgbRed: r, green: g, blue: b, alpha: 1.0)
}

private func deterministicColor(for key: String) -> NSColor {
    let palette: [NSColor] = [
        NSColor(srgbRed: 0.24, green: 0.52, blue: 0.96, alpha: 1),
        NSColor(srgbRed: 0.93, green: 0.36, blue: 0.45, alpha: 1),
        NSColor(srgbRed: 0.16, green: 0.69, blue: 0.56, alpha: 1),
        NSColor(srgbRed: 0.95, green: 0.58, blue: 0.18, alpha: 1),
        NSColor(srgbRed: 0.58, green: 0.38, blue: 0.92, alpha: 1),
        NSColor(srgbRed: 0.14, green: 0.63, blue: 0.85, alpha: 1),
    ]
    var hash: UInt64 = 5381
    for byte in key.utf8 {
        hash = ((hash << 5) &+ hash) &+ UInt64(byte)
    }
    return palette[Int(hash % UInt64(palette.count))]
}

private final class ImageLoader {
    static let shared = ImageLoader()
    private let cache = NSCache<NSString, NSImage>()
    private var inFlight: [String: [(NSImage?) -> Void]] = [:]
    private let lock = NSLock()

    private init() {
        cache.countLimit = 250
    }

    func load(_ source: String, completion: @escaping (NSImage?) -> Void) {
        let trimmed = source.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            completion(nil)
            return
        }

        if let cached = cache.object(forKey: trimmed as NSString) {
            completion(cached)
            return
        }

        // Handle data:image/... URLs directly
        if trimmed.hasPrefix("data:image/"), let comma = trimmed.firstIndex(of: ",") {
            let meta = String(trimmed[..<comma])
            let payload = String(trimmed[trimmed.index(after: comma)...])
            if meta.contains(";base64"), let data = Data(base64Encoded: payload, options: .ignoreUnknownCharacters),
               let img = NSImage(data: data) {
                cache.setObject(img, forKey: trimmed as NSString)
                completion(img)
                return
            }
            completion(nil)
            return
        }

        // Handle local file paths or file:// URLs
        if trimmed.hasPrefix("/") || trimmed.hasPrefix("file://") {
            let path = trimmed.hasPrefix("file://") ? (URL(string: trimmed)?.path ?? trimmed) : trimmed
            DispatchQueue.global(qos: .userInitiated).async {
                let img = NSImage(contentsOfFile: path)
                if let img = img {
                    self.cache.setObject(img, forKey: trimmed as NSString)
                }
                DispatchQueue.main.async {
                    completion(img)
                }
            }
            return
        }

        guard let url = URL(string: trimmed),
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https" else {
            completion(nil)
            return
        }

        lock.lock()
        if inFlight[trimmed] != nil {
            inFlight[trimmed]?.append(completion)
            lock.unlock()
            return
        }
        inFlight[trimmed] = [completion]
        lock.unlock()

        var request = URLRequest(url: url)
        request.timeoutInterval = 12
        request.setValue("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", forHTTPHeaderField: "User-Agent")

        URLSession.shared.dataTask(with: request) { [weak self] data, _, _ in
            guard let self = self else { return }
            let image = data.flatMap { NSImage(data: $0) }
            if let image = image {
                self.cache.setObject(image, forKey: trimmed as NSString)
            }
            self.lock.lock()
            let callbacks = self.inFlight.removeValue(forKey: trimmed) ?? []
            self.lock.unlock()
            DispatchQueue.main.async {
                for cb in callbacks {
                    cb(image)
                }
            }
        }.resume()
    }
}

private func applySegmentedRing(
    to container: CALayer,
    colors: [NSColor],
    diameter: CGFloat,
    lineWidth: CGFloat,
    fallbackColor: NSColor = .white
) {
    container.sublayers?.forEach { $0.removeFromSuperlayer() }
    container.frame = CGRect(x: 0, y: 0, width: diameter, height: diameter)

    let displayColors = Array(colors.prefix(6))
    let center = CGPoint(x: diameter / 2, y: diameter / 2)
    let radius = (diameter - lineWidth) / 2

    if displayColors.count <= 1 {
        let shape = CAShapeLayer()
        shape.frame = container.bounds
        let path = CGMutablePath()
        path.addArc(center: center, radius: radius, startAngle: 0, endAngle: .pi * 2, clockwise: false)
        shape.path = path
        shape.fillColor = nil
        shape.strokeColor = (displayColors.first ?? fallbackColor).cgColor
        shape.lineWidth = lineWidth
        container.addSublayer(shape)
        return
    }

    let count = displayColors.count
    let fullCircle = CGFloat.pi * 2
    let step = fullCircle / CGFloat(count)
    let gap: CGFloat = min(0.08, step * 0.14)
    let startBase = CGFloat.pi / 2

    for (index, color) in displayColors.enumerated() {
        let segStart = startBase - CGFloat(index) * step - gap / 2
        let segEnd = startBase - CGFloat(index + 1) * step + gap / 2
        let shape = CAShapeLayer()
        shape.frame = container.bounds
        let path = CGMutablePath()
        path.addArc(center: center, radius: radius, startAngle: segStart, endAngle: segEnd, clockwise: true)
        shape.path = path
        shape.fillColor = nil
        shape.strokeColor = color.cgColor
        shape.lineWidth = lineWidth
        shape.lineCap = .butt
        container.addSublayer(shape)
    }
}

// MARK: - Circle Annotation View

private final class NoteCircleAnnotationView: MKAnnotationView {
    static let reuseId = "NoxNoteCircleAnnotation"
    private let circleSize: CGFloat = 44
    private let circleLayer = CALayer()
    private let imageLayer = CALayer()
    private let ringLayer = CALayer()
    private let glyphLabel = NSTextField(labelWithString: "")
    private let titlePill = NSView()
    private let titleLabel = NSTextField(labelWithString: "")
    private var currentImageSource: String?
    private var currentRingColors: [NSColor] = []
    var onDoubleClick: ((NoteCircleAnnotation) -> Void)?

    override init(annotation: MKAnnotation?, reuseIdentifier: String?) {
        super.init(annotation: annotation, reuseIdentifier: reuseIdentifier)
        setupView()
        configure(with: annotation as? NoteCircleAnnotation)
    }

    required init?(coder aDecoder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    private func setupView() {
        wantsLayer = true
        canShowCallout = false
        clusteringIdentifier = "nox-note-cluster"
        collisionMode = .circle

        frame = NSRect(x: 0, y: 0, width: circleSize, height: circleSize)
        centerOffset = NSPoint(x: 0, y: 0)

        // Outer circle with shadow
        circleLayer.frame = CGRect(x: 0, y: 0, width: circleSize, height: circleSize)
        circleLayer.cornerRadius = circleSize / 2
        circleLayer.borderWidth = 0
        circleLayer.shadowColor = NSColor.black.cgColor
        circleLayer.shadowOpacity = 0.34
        circleLayer.shadowRadius = 6
        circleLayer.shadowOffset = CGSize(width: 0, height: -2)
        layer?.addSublayer(circleLayer)

        // Inner circular image layer inset inside the ring
        let inset: CGFloat = 3.2
        let innerSize = circleSize - inset * 2
        imageLayer.frame = CGRect(x: inset, y: inset, width: innerSize, height: innerSize)
        imageLayer.cornerRadius = innerSize / 2
        imageLayer.masksToBounds = true
        imageLayer.contentsGravity = .resizeAspectFill
        circleLayer.addSublayer(imageLayer)

        // Property-controlled ring layer around the preview circle
        ringLayer.frame = circleLayer.bounds
        circleLayer.addSublayer(ringLayer)

        // Fallback monogram glyph inside circle
        glyphLabel.alignment = .center
        glyphLabel.font = NSFont.systemFont(ofSize: 16, weight: .semibold)
        glyphLabel.textColor = .white
        glyphLabel.isEditable = false
        glyphLabel.isBordered = false
        glyphLabel.drawsBackground = false
        glyphLabel.frame = NSRect(x: 0, y: (circleSize - 20) / 2 - 1, width: circleSize, height: 22)
        addSubview(glyphLabel)

        // Compact floating title label below circle
        titlePill.wantsLayer = true
        titlePill.layer?.cornerRadius = 7
        titlePill.layer?.backgroundColor = NSColor(white: 0.08, alpha: 0.78).cgColor
        titlePill.layer?.borderWidth = 0.5
        titlePill.layer?.borderColor = NSColor(white: 1.0, alpha: 0.16).cgColor

        titleLabel.font = NSFont.systemFont(ofSize: 10.5, weight: .medium)
        titleLabel.textColor = .white
        titleLabel.lineBreakMode = .byTruncatingTail
        titleLabel.maximumNumberOfLines = 1
        titleLabel.isEditable = false
        titleLabel.isBordered = false
        titleLabel.drawsBackground = false
        titlePill.addSubview(titleLabel)
        addSubview(titlePill)
    }

    func configure(with note: NoteCircleAnnotation?) {
        guard let note = note else { return }
        circleLayer.backgroundColor = note.accentColor.cgColor
        currentRingColors = note.ringColors

        let initial = note.noteTitle.trimmingCharacters(in: .whitespacesAndNewlines).first.map { String($0).uppercased() } ?? "•"
        glyphLabel.stringValue = initial
        glyphLabel.isHidden = false
        imageLayer.contents = nil
        currentImageSource = note.previewImage

        if let imageSource = note.previewImage, !imageSource.isEmpty {
            ImageLoader.shared.load(imageSource) { [weak self] image in
                guard let self = self, self.currentImageSource == imageSource else { return }
                if let image = image {
                    self.imageLayer.contents = image
                    self.glyphLabel.isHidden = true
                }
            }
        }

        // Update title pill below the circle
        titleLabel.stringValue = note.noteTitle
        titleLabel.sizeToFit()
        let textW = min(titleLabel.frame.width, 124)
        let pillW = textW + 12
        let pillH: CGFloat = 17
        titlePill.frame = NSRect(x: (circleSize - pillW) / 2, y: -pillH - 4, width: pillW, height: pillH)
        titleLabel.frame = NSRect(x: 6, y: 2, width: textW, height: 14)

        updateSelectionAppearance(selected: isSelected, animated: false)
    }

    override func setSelected(_ selected: Bool, animated: Bool) {
        super.setSelected(selected, animated: animated)
        updateSelectionAppearance(selected: selected, animated: animated)
    }

    private func updateSelectionAppearance(selected: Bool, animated: Bool) {
        let scale: CGFloat = selected ? 1.18 : 1.0
        let ringWidth: CGFloat = selected ? 3.8 : 3.2
        let fallbackRing: NSColor = selected ? .controlAccentColor : .white

        let apply = {
            self.circleLayer.transform = CATransform3DMakeScale(scale, scale, 1.0)
            applySegmentedRing(
                to: self.ringLayer,
                colors: self.currentRingColors,
                diameter: self.circleSize,
                lineWidth: ringWidth,
                fallbackColor: fallbackRing
            )
            self.circleLayer.shadowOpacity = selected ? 0.52 : 0.34
            self.circleLayer.shadowRadius = selected ? 10 : 6
        }

        if animated {
            CATransaction.begin()
            CATransaction.setAnimationDuration(0.18)
            CATransaction.setAnimationTimingFunction(CAMediaTimingFunction(name: .easeOut))
            apply()
            CATransaction.commit()
        } else {
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            apply()
            CATransaction.commit()
        }
    }

    override func mouseDown(with event: NSEvent) {
        super.mouseDown(with: event)
        if event.clickCount == 2, let note = annotation as? NoteCircleAnnotation {
            onDoubleClick?(note)
        }
    }
}

// MARK: - Cluster Circle View

private final class NoteClusterAnnotationView: MKAnnotationView {
    static let reuseId = "NoxNoteClusterAnnotation"
    private let circleSize: CGFloat = 44
    private let ringLayer = CALayer()
    private let countLabel = NSTextField(labelWithString: "")

    override init(annotation: MKAnnotation?, reuseIdentifier: String?) {
        super.init(annotation: annotation, reuseIdentifier: reuseIdentifier)
        wantsLayer = true
        canShowCallout = false
        collisionMode = .circle
        frame = NSRect(x: 0, y: 0, width: circleSize, height: circleSize)

        layer?.cornerRadius = circleSize / 2
        layer?.backgroundColor = NSColor(white: 0.14, alpha: 0.92).cgColor
        layer?.borderWidth = 0
        layer?.shadowColor = NSColor.black.cgColor
        layer?.shadowOpacity = 0.35
        layer?.shadowRadius = 7
        layer?.shadowOffset = CGSize(width: 0, height: -2)
        layer?.addSublayer(ringLayer)

        countLabel.alignment = .center
        countLabel.font = NSFont.systemFont(ofSize: 15, weight: .bold)
        countLabel.textColor = .white
        countLabel.isEditable = false
        countLabel.isBordered = false
        countLabel.drawsBackground = false
        countLabel.frame = NSRect(x: 0, y: (circleSize - 20) / 2 - 1, width: circleSize, height: 22)
        addSubview(countLabel)

        configure(with: annotation as? MKClusterAnnotation)
    }

    required init?(coder aDecoder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func configure(with cluster: MKClusterAnnotation?) {
        guard let cluster = cluster else { return }
        countLabel.stringValue = "\(cluster.memberAnnotations.count)"

        var seenHex = Set<String>()
        var colors: [NSColor] = []
        for member in cluster.memberAnnotations {
            guard let note = member as? NoteCircleAnnotation else { continue }
            for (idx, hex) in note.ringColorHexes.enumerated() {
                let key = hex.lowercased()
                if !seenHex.contains(key), idx < note.ringColors.count {
                    seenHex.insert(key)
                    colors.append(note.ringColors[idx])
                }
                if colors.count >= 6 { break }
            }
            if colors.count >= 6 { break }
        }

        layer?.backgroundColor = (colors.isEmpty ? NSColor.controlAccentColor : NSColor(white: 0.14, alpha: 0.92)).cgColor
        applySegmentedRing(to: ringLayer, colors: colors, diameter: circleSize, lineWidth: 3.0, fallbackColor: .white)
    }
}

// MARK: - Native Preview Popover

private final class NotePreviewViewController: NSViewController {
    private let note: NoteCircleAnnotation
    private let onOpen: (String) -> Void
    private var previewImageView: NSImageView?

    init(note: NoteCircleAnnotation, onOpen: @escaping (String) -> Void) {
        self.note = note
        self.onOpen = onOpen
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func loadView() {
        let width: CGFloat = 276
        let hasImage = !(note.previewImage?.isEmpty ?? true)
        let hasPreviewText = !(note.previewText?.isEmpty ?? true)

        let stack = NSStackView()
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 8
        stack.edgeInsets = NSEdgeInsets(top: 12, left: 12, bottom: 12, right: 12)
        stack.translatesAutoresizingMaskIntoConstraints = false

        if hasImage, let src = note.previewImage {
            let imgView = NSImageView()
            imgView.imageScaling = .scaleProportionallyUpOrDown
            imgView.wantsLayer = true
            imgView.layer?.cornerRadius = 8
            imgView.layer?.masksToBounds = true
            imgView.layer?.backgroundColor = NSColor.quaternaryLabelColor.cgColor
            imgView.translatesAutoresizingMaskIntoConstraints = false
            NSLayoutConstraint.activate([
                imgView.widthAnchor.constraint(equalToConstant: width - 24),
                imgView.heightAnchor.constraint(equalToConstant: 136),
            ])
            self.previewImageView = imgView
            stack.addArrangedSubview(imgView)

            ImageLoader.shared.load(src) { [weak imgView] image in
                if let image = image {
                    imgView?.image = image
                }
            }
        }

        let titleField = NSTextField(wrappingLabelWithString: note.noteTitle)
        titleField.font = NSFont.systemFont(ofSize: 14, weight: .semibold)
        titleField.textColor = .labelColor
        titleField.maximumNumberOfLines = 2
        titleField.preferredMaxLayoutWidth = width - 24
        stack.addArrangedSubview(titleField)

        if let loc = note.locationText, !loc.isEmpty {
            let locField = NSTextField(wrappingLabelWithString: loc)
            locField.font = NSFont.systemFont(ofSize: 11.5, weight: .regular)
            locField.textColor = .secondaryLabelColor
            locField.maximumNumberOfLines = 2
            locField.preferredMaxLayoutWidth = width - 24
            stack.addArrangedSubview(locField)
        }

        if !note.ringLabels.isEmpty {
            let badgesRow = NSStackView()
            badgesRow.orientation = .horizontal
            badgesRow.alignment = .centerY
            badgesRow.spacing = 5
            for item in note.ringLabels.prefix(4) {
                let pill = NSView()
                pill.wantsLayer = true
                pill.layer?.cornerRadius = 9
                pill.layer?.backgroundColor = item.color.withAlphaComponent(0.18).cgColor
                pill.layer?.borderWidth = 1
                pill.layer?.borderColor = item.color.withAlphaComponent(0.6).cgColor
                pill.translatesAutoresizingMaskIntoConstraints = false

                let dot = NSView()
                dot.wantsLayer = true
                dot.layer?.cornerRadius = 3
                dot.layer?.backgroundColor = item.color.cgColor
                dot.translatesAutoresizingMaskIntoConstraints = false

                let label = NSTextField(labelWithString: item.label)
                label.font = NSFont.systemFont(ofSize: 10.5, weight: .medium)
                label.textColor = .labelColor
                label.lineBreakMode = .byTruncatingTail
                label.maximumNumberOfLines = 1
                label.translatesAutoresizingMaskIntoConstraints = false

                pill.addSubview(dot)
                pill.addSubview(label)
                NSLayoutConstraint.activate([
                    dot.widthAnchor.constraint(equalToConstant: 6),
                    dot.heightAnchor.constraint(equalToConstant: 6),
                    dot.leadingAnchor.constraint(equalTo: pill.leadingAnchor, constant: 6),
                    dot.centerYAnchor.constraint(equalTo: pill.centerYAnchor),
                    label.leadingAnchor.constraint(equalTo: dot.trailingAnchor, constant: 4),
                    label.trailingAnchor.constraint(equalTo: pill.trailingAnchor, constant: -7),
                    label.topAnchor.constraint(equalTo: pill.topAnchor, constant: 2),
                    label.bottomAnchor.constraint(equalTo: pill.bottomAnchor, constant: -2),
                ])
                badgesRow.addArrangedSubview(pill)
            }
            if note.ringLabels.count > 4 {
                let more = NSTextField(labelWithString: "+\(note.ringLabels.count - 4)")
                more.font = NSFont.systemFont(ofSize: 10.5, weight: .medium)
                more.textColor = .secondaryLabelColor
                badgesRow.addArrangedSubview(more)
            }
            stack.addArrangedSubview(badgesRow)
        }

        if hasPreviewText, let text = note.previewText {
            let previewField = NSTextField(wrappingLabelWithString: text)
            previewField.font = NSFont.systemFont(ofSize: 12, weight: .regular)
            previewField.textColor = .labelColor.withAlphaComponent(0.88)
            previewField.maximumNumberOfLines = 4
            previewField.preferredMaxLayoutWidth = width - 24
            stack.addArrangedSubview(previewField)
        }

        let openButton = NSButton(title: "Open Note", target: self, action: #selector(handleOpen))
        openButton.bezelStyle = .rounded
        openButton.controlSize = .regular
        openButton.keyEquivalent = "\r"
        stack.addArrangedSubview(openButton)

        let container = NSView()
        container.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            stack.topAnchor.constraint(equalTo: container.topAnchor),
            stack.bottomAnchor.constraint(equalTo: container.bottomAnchor),
            container.widthAnchor.constraint(equalToConstant: width),
        ])

        self.view = container
    }

    @objc private func handleOpen() {
        onOpen(note.noteId)
    }
}

// MARK: - Map Controller

public typealias NoxMapEventCallback = @convention(c) (UnsafePointer<CChar>?, UnsafeRawPointer?) -> Void

private final class NoxMapController: NSObject, MKMapViewDelegate {
    private weak var parentView: NSView?
    private let containerView = NSView()
    private let mapView = MKMapView()
    private let popover = NSPopover()
    private let geocoder = CLGeocoder()
    private var geocodeCache: [String: CLLocationCoordinate2D] = [:]
    private var geocodeQueue: [MapNotePayload] = []
    private var isGeocoding = false
    private var currentPayloads: [MapNotePayload] = []
    private var annotationsById: [String: NoteCircleAnnotation] = [:]
    private var hasFittedInitially = false
    private var currentFrame: (x: Double, y: Double, w: Double, h: Double, r: Double) = (0, 0, 0, 0, 0)

    private var eventCallback: NoxMapEventCallback?
    private var eventUserData: UnsafeRawPointer?

    init(parentView: NSView, callback: NoxMapEventCallback?, userData: UnsafeRawPointer?) {
        self.parentView = parentView
        self.eventCallback = callback
        self.eventUserData = userData
        super.init()

        containerView.wantsLayer = true
        containerView.layer?.masksToBounds = true
        containerView.isHidden = true

        mapView.delegate = self
        mapView.showsCompass = true
        mapView.showsScale = true
        mapView.showsZoomControls = true
        mapView.showsPitchControl = true
        mapView.isRotateEnabled = true
        mapView.isPitchEnabled = true
        mapView.autoresizingMask = [.width, .height]
        mapView.frame = containerView.bounds

        mapView.register(NoteCircleAnnotationView.self, forAnnotationViewWithReuseIdentifier: NoteCircleAnnotationView.reuseId)
        mapView.register(NoteClusterAnnotationView.self, forAnnotationViewWithReuseIdentifier: NoteClusterAnnotationView.reuseId)

        containerView.addSubview(mapView)
        parentView.addSubview(containerView, positioned: .above, relativeTo: nil)

        popover.behavior = .transient
        popover.animates = true
    }

    func setFrame(x: Double, y: Double, width: Double, height: Double, cornerRadius: Double) {
        currentFrame = (x, y, width, height, cornerRadius)
        guard let parent = parentView else { return }
        let clampedW = max(0, width)
        let clampedH = max(0, height)
        let originY: Double
        if parent.isFlipped {
            originY = y
        } else {
            originY = Double(parent.bounds.height) - y - clampedH
        }
        containerView.frame = NSRect(x: x, y: originY, width: clampedW, height: clampedH)
        containerView.layer?.cornerRadius = CGFloat(max(0, cornerRadius))
        mapView.frame = containerView.bounds
    }

    func setVisible(_ visible: Bool) {
        if !visible {
            popover.performClose(nil)
        }
        containerView.isHidden = !visible
        if visible {
            // Re-apply frame in case parent bounds changed while hidden.
            setFrame(x: currentFrame.x, y: currentFrame.y, width: currentFrame.w, height: currentFrame.h, cornerRadius: currentFrame.r)
        }
    }

    func setAppearance(_ mode: String) {
        switch mode {
        case "dark":
            containerView.appearance = NSAppearance(named: .darkAqua)
        case "light":
            containerView.appearance = NSAppearance(named: .aqua)
        default:
            containerView.appearance = nil
        }
    }

    func setMapType(_ mode: String) {
        if #available(macOS 13.0, *) {
            switch mode {
            case "hybrid":
                mapView.preferredConfiguration = MKHybridMapConfiguration(elevationStyle: .realistic)
            case "imagery":
                mapView.preferredConfiguration = MKImageryMapConfiguration(elevationStyle: .realistic)
            default:
                mapView.preferredConfiguration = MKStandardMapConfiguration(elevationStyle: .realistic)
            }
        } else {
            switch mode {
            case "hybrid":
                mapView.mapType = .hybrid
            case "imagery":
                mapView.mapType = .satellite
            default:
                mapView.mapType = .standard
            }
        }
    }

    func setNotes(json: String) {
        guard let data = json.data(using: .utf8),
              let payloads = try? JSONDecoder().decode([MapNotePayload].self, from: data) else {
            return
        }

        currentPayloads = payloads
        popover.performClose(nil)
        geocoder.cancelGeocode()
        geocodeQueue.removeAll()
        isGeocoding = false

        let oldAnnotations = Array(annotationsById.values)
        mapView.removeAnnotations(oldAnnotations)
        annotationsById.removeAll()

        var added: [NoteCircleAnnotation] = []
        for item in payloads {
            if let lat = item.lat, let lng = item.lng,
               lat.isFinite, lng.isFinite,
               lat >= -90, lat <= 90, lng >= -180, lng <= 180 {
                let ann = makeAnnotation(for: item, coordinate: CLLocationCoordinate2D(latitude: lat, longitude: lng))
                annotationsById[item.id] = ann
                added.append(ann)
            } else if let query = item.locationText?.trimmingCharacters(in: .whitespacesAndNewlines), !query.isEmpty {
                let cacheKey = query.lowercased()
                if let cached = geocodeCache[cacheKey] {
                    let ann = makeAnnotation(for: item, coordinate: cached)
                    annotationsById[item.id] = ann
                    added.append(ann)
                } else {
                    geocodeQueue.append(item)
                }
            }
        }

        if !added.isEmpty {
            mapView.addAnnotations(added)
            if !hasFittedInitially {
                hasFittedInitially = true
                fitAll(animated: false)
            }
        }

        if !geocodeQueue.isEmpty {
            processNextGeocode()
        }
    }

    private func makeAnnotation(for item: MapNotePayload, coordinate: CLLocationCoordinate2D) -> NoteCircleAnnotation {
        let color = item.accentHex != nil ? colorFromHex(item.accentHex) : deterministicColor(for: item.id)
        let ringHexes = (item.ringColors ?? []).filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        let ringColors = ringHexes.map { colorFromHex($0) }
        let ringLabels = (item.ringLabels ?? []).map { (label: $0.label, color: colorFromHex($0.colorHex)) }
        return NoteCircleAnnotation(
            noteId: item.id,
            title: item.title,
            locationText: item.locationText,
            coordinate: coordinate,
            previewImage: item.previewImage,
            previewText: item.previewText,
            accentColor: color,
            ringColors: ringColors,
            ringColorHexes: ringHexes,
            ringLabels: ringLabels
        )
    }

    private func processNextGeocode() {
        guard !isGeocoding, !geocodeQueue.isEmpty else { return }
        isGeocoding = true
        let next = geocodeQueue.removeFirst()
        guard let query = next.locationText?.trimmingCharacters(in: .whitespacesAndNewlines), !query.isEmpty else {
            isGeocoding = false
            processNextGeocode()
            return
        }

        let cacheKey = query.lowercased()
        if let cached = geocodeCache[cacheKey] {
            addGeocoded(item: next, coordinate: cached)
            isGeocoding = false
            processNextGeocode()
            return
        }

        geocoder.geocodeAddressString(query) { [weak self] placemarks, _ in
            DispatchQueue.main.async {
                guard let self = self else { return }
                if let coord = placemarks?.first?.location?.coordinate {
                    self.geocodeCache[cacheKey] = coord
                    self.addGeocoded(item: next, coordinate: coord)
                }
                self.isGeocoding = false
                if !self.geocodeQueue.isEmpty {
                    // Gentle spacing to stay well within Apple's CLGeocoder rate limits
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
                        self?.processNextGeocode()
                    }
                }
            }
        }
    }

    private func addGeocoded(item: MapNotePayload, coordinate: CLLocationCoordinate2D) {
        // Ensure note is still in the latest payload list
        guard currentPayloads.contains(where: { $0.id == item.id }) else { return }
        if annotationsById[item.id] != nil { return }
        let ann = makeAnnotation(for: item, coordinate: coordinate)
        annotationsById[item.id] = ann
        mapView.addAnnotation(ann)
        emitEvent(["type": "geocoded", "noteId": item.id, "lat": coordinate.latitude, "lng": coordinate.longitude])
        if !hasFittedInitially {
            hasFittedInitially = true
            fitAll(animated: true)
        }
    }

    func fitAll(animated: Bool = true) {
        let all = Array(annotationsById.values)
        guard !all.isEmpty else { return }
        if all.count == 1, let only = all.first {
            let region = MKCoordinateRegion(
                center: only.coordinate,
                latitudinalMeters: 3500,
                longitudinalMeters: 3500
            )
            mapView.setRegion(region, animated: animated)
            return
        }

        var rect = MKMapRect.null
        for ann in all {
            let pt = MKMapPoint(ann.coordinate)
            let box = MKMapRect(x: pt.x, y: pt.y, width: 1, height: 1)
            rect = rect.isNull ? box : rect.union(box)
        }
        let padding = NSEdgeInsets(top: 72, left: 72, bottom: 72, right: 72)
        mapView.setVisibleMapRect(rect, edgePadding: padding, animated: animated)
    }

    func focusNote(noteId: String) {
        guard let ann = annotationsById[noteId] else { return }
        let region = MKCoordinateRegion(
            center: ann.coordinate,
            latitudinalMeters: 2500,
            longitudinalMeters: 2500
        )
        mapView.setRegion(region, animated: true)
        mapView.selectAnnotation(ann, animated: true)
    }

    func destroy() {
        popover.performClose(nil)
        geocoder.cancelGeocode()
        geocodeQueue.removeAll()
        mapView.delegate = nil
        containerView.removeFromSuperview()
        eventCallback = nil
        eventUserData = nil
    }

    private func emitEvent(_ payload: [String: Any]) {
        guard let cb = eventCallback,
              let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else {
            return
        }
        json.withCString { cStr in
            cb(cStr, eventUserData)
        }
    }

    // MARK: - MKMapViewDelegate

    func mapView(_ mapView: MKMapView, viewFor annotation: MKAnnotation) -> MKAnnotationView? {
        if let cluster = annotation as? MKClusterAnnotation {
            let view = (mapView.dequeueReusableAnnotationView(withIdentifier: NoteClusterAnnotationView.reuseId, for: annotation) as? NoteClusterAnnotationView)
                ?? NoteClusterAnnotationView(annotation: cluster, reuseIdentifier: NoteClusterAnnotationView.reuseId)
            view.configure(with: cluster)
            return view
        }

        if let note = annotation as? NoteCircleAnnotation {
            let view = (mapView.dequeueReusableAnnotationView(withIdentifier: NoteCircleAnnotationView.reuseId, for: annotation) as? NoteCircleAnnotationView)
                ?? NoteCircleAnnotationView(annotation: note, reuseIdentifier: NoteCircleAnnotationView.reuseId)
            view.configure(with: note)
            view.onDoubleClick = { [weak self] clicked in
                self?.popover.performClose(nil)
                self?.emitEvent(["type": "open", "noteId": clicked.noteId])
            }
            return view
        }

        return nil
    }

    func mapView(_ mapView: MKMapView, didSelect view: MKAnnotationView) {
        if let cluster = view.annotation as? MKClusterAnnotation {
            mapView.deselectAnnotation(cluster, animated: false)
            var rect = MKMapRect.null
            for member in cluster.memberAnnotations {
                let pt = MKMapPoint(member.coordinate)
                let box = MKMapRect(x: pt.x, y: pt.y, width: 1, height: 1)
                rect = rect.isNull ? box : rect.union(box)
            }
            let padding = NSEdgeInsets(top: 80, left: 80, bottom: 80, right: 80)
            mapView.setVisibleMapRect(rect, edgePadding: padding, animated: true)
            return
        }

        guard let note = view.annotation as? NoteCircleAnnotation else { return }
        emitEvent(["type": "select", "noteId": note.noteId])

        let vc = NotePreviewViewController(note: note) { [weak self] noteId in
            self?.popover.performClose(nil)
            self?.emitEvent(["type": "open", "noteId": noteId])
        }
        popover.contentViewController = vc
        popover.show(relativeTo: view.bounds, of: view, preferredEdge: .maxY)
    }

    func mapView(_ mapView: MKMapView, didDeselect view: MKAnnotationView) {
        if popover.isShown {
            popover.performClose(nil)
        }
    }
}

// MARK: - C ABI Exports (called by bridge.mm)

private func runOnMainSync<T>(_ block: () -> T) -> T {
    if Thread.isMainThread {
        return block()
    }
    return DispatchQueue.main.sync(execute: block)
}

@_cdecl("nox_map_create")
public func nox_map_create(
    _ parentViewPtr: UnsafeMutableRawPointer?,
    _ callback: NoxMapEventCallback?,
    _ userData: UnsafeRawPointer?
) -> UnsafeMutableRawPointer? {
    guard let parentViewPtr = parentViewPtr else { return nil }
    return runOnMainSync {
        let parentView = Unmanaged<NSView>.fromOpaque(parentViewPtr).takeUnretainedValue()
        let controller = NoxMapController(parentView: parentView, callback: callback, userData: userData)
        return Unmanaged.passRetained(controller).toOpaque()
    }
}

@_cdecl("nox_map_set_frame")
public func nox_map_set_frame(
    _ handle: UnsafeMutableRawPointer?,
    _ x: Double,
    _ y: Double,
    _ width: Double,
    _ height: Double,
    _ cornerRadius: Double
) {
    guard let handle = handle else { return }
    let controller = Unmanaged<NoxMapController>.fromOpaque(handle).takeUnretainedValue()
    runOnMainSync {
        controller.setFrame(x: x, y: y, width: width, height: height, cornerRadius: cornerRadius)
    }
}

@_cdecl("nox_map_set_visible")
public func nox_map_set_visible(_ handle: UnsafeMutableRawPointer?, _ visible: Bool) {
    guard let handle = handle else { return }
    let controller = Unmanaged<NoxMapController>.fromOpaque(handle).takeUnretainedValue()
    runOnMainSync {
        controller.setVisible(visible)
    }
}

@_cdecl("nox_map_set_notes")
public func nox_map_set_notes(_ handle: UnsafeMutableRawPointer?, _ jsonPtr: UnsafePointer<CChar>?) {
    guard let handle = handle, let jsonPtr = jsonPtr else { return }
    let json = String(cString: jsonPtr)
    let controller = Unmanaged<NoxMapController>.fromOpaque(handle).takeUnretainedValue()
    runOnMainSync {
        controller.setNotes(json: json)
    }
}

@_cdecl("nox_map_set_appearance")
public func nox_map_set_appearance(_ handle: UnsafeMutableRawPointer?, _ modePtr: UnsafePointer<CChar>?) {
    guard let handle = handle, let modePtr = modePtr else { return }
    let mode = String(cString: modePtr)
    let controller = Unmanaged<NoxMapController>.fromOpaque(handle).takeUnretainedValue()
    runOnMainSync {
        controller.setAppearance(mode)
    }
}

@_cdecl("nox_map_set_map_type")
public func nox_map_set_map_type(_ handle: UnsafeMutableRawPointer?, _ modePtr: UnsafePointer<CChar>?) {
    guard let handle = handle, let modePtr = modePtr else { return }
    let mode = String(cString: modePtr)
    let controller = Unmanaged<NoxMapController>.fromOpaque(handle).takeUnretainedValue()
    runOnMainSync {
        controller.setMapType(mode)
    }
}

@_cdecl("nox_map_fit_all")
public func nox_map_fit_all(_ handle: UnsafeMutableRawPointer?) {
    guard let handle = handle else { return }
    let controller = Unmanaged<NoxMapController>.fromOpaque(handle).takeUnretainedValue()
    runOnMainSync {
        controller.fitAll(animated: true)
    }
}

@_cdecl("nox_map_focus_note")
public func nox_map_focus_note(_ handle: UnsafeMutableRawPointer?, _ noteIdPtr: UnsafePointer<CChar>?) {
    guard let handle = handle, let noteIdPtr = noteIdPtr else { return }
    let noteId = String(cString: noteIdPtr)
    let controller = Unmanaged<NoxMapController>.fromOpaque(handle).takeUnretainedValue()
    runOnMainSync {
        controller.focusNote(noteId: noteId)
    }
}

@_cdecl("nox_map_destroy")
public func nox_map_destroy(_ handle: UnsafeMutableRawPointer?) {
    guard let handle = handle else { return }
    runOnMainSync {
        let controller = Unmanaged<NoxMapController>.fromOpaque(handle).takeRetainedValue()
        controller.destroy()
    }
}
