import ExpoModulesCore

/// The message carries no path, text or cause: it can reach a log.
internal final class ReadFailedException: Exception, @unchecked Sendable {
  override var code: String { "ERR_READ_FAILED" }
  override var reason: String { "The photo could not be read" }
}

/// Receipt reading on iOS; the JavaScript side is `src/ai/receipt/vision-ocr-provider.ts`.
public final class ReceiptTextModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReceiptText")

    // Async functions run off the main thread, so the camera stays smooth while a photo is read.
    AsyncFunction("recognize") { (uri: URL) -> [String: Any] in
      guard uri.isFileURL else { throw ReadFailedException() }
      do {
        let page = try autoreleasepool { try ReceiptTextRecognizer.recognize(fileAt: uri) }
        return [
          "width": page.width,
          "height": page.height,
          "lines": page.lines.map { line in
            [
              "text": line.text,
              "left": line.left,
              "top": line.top,
              "width": line.width,
              "height": line.height,
              "angleDeg": line.angleDeg,
            ] as [String: Any]
          },
        ]
      } catch {
        throw ReadFailedException()
      }
    }
  }
}
