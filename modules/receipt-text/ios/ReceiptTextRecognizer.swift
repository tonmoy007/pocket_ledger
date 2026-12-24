import CoreGraphics
import Foundation
import ImageIO
import Vision

/// One printed line, in pixels of the upright photo, measured from its top left corner.
struct ReceiptTextLine {
  let text: String
  let left: Double
  let top: Double
  let width: Double
  let height: Double
  /// Baseline angle in degrees, clockwise positive.
  let angleDeg: Double
}

struct ReceiptTextPage {
  let width: Int
  let height: Int
  let lines: [ReceiptTextLine]
}

enum ReceiptTextError: Error {
  case unreadableImage
}

/// Apple Vision text recognition. It runs on the phone and is part of iOS, so the app adds no
/// model and opens no connection. No Expo import here: `scripts/vision-ocr` builds this same
/// file on the Mac.
enum ReceiptTextRecognizer {
  static func recognize(fileAt url: URL) throws -> ReceiptTextPage {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
    else {
      throw ReceiptTextError.unreadableImage
    }
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
    let orientation = (properties?[kCGImagePropertyOrientation] as? UInt32)
      .flatMap(CGImagePropertyOrientation.init(rawValue:)) ?? .up

    let request = VNRecognizeTextRequest()
    // Pinned, so an iOS update does not change what the parser is given without a test run.
    request.revision = VNRecognizeTextRequestRevision3
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["en-US"]
    request.automaticallyDetectsLanguage = false
    // Correction rewrites words and numbers it does not know. A receipt must be read as printed.
    request.usesLanguageCorrection = false
    // The default skips text lower than 1/32 of the photo, which is most of a long receipt.
    request.minimumTextHeight = 0

    try VNImageRequestHandler(cgImage: image, orientation: orientation).perform([request])

    let swapsSides = [.left, .leftMirrored, .right, .rightMirrored].contains(orientation)
    let width = swapsSides ? image.height : image.width
    let height = swapsSides ? image.width : image.height
    let lines = (request.results ?? []).compactMap { observation -> ReceiptTextLine? in
      guard let text = observation.topCandidates(1).first?.string else { return nil }
      return line(text, observation, CGFloat(width), CGFloat(height))
    }
    return ReceiptTextPage(width: width, height: height, lines: lines)
  }

  /// Vision measures from the bottom left corner in shares of the photo's sides.
  private static func line(
    _ text: String, _ observation: VNRectangleObservation, _ width: CGFloat, _ height: CGFloat
  ) -> ReceiptTextLine {
    let box = observation.boundingBox
    let rise = (observation.topLeft.y - observation.topRight.y) * height
    let run = (observation.topRight.x - observation.topLeft.x) * width
    return ReceiptTextLine(
      text: text,
      left: Double(box.minX * width),
      top: Double((1 - box.maxY) * height),
      width: Double(box.width * width),
      height: Double(box.height * height),
      angleDeg: Double(atan2(rise, run) * 180 / .pi)
    )
  }
}
