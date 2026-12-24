import Foundation

// Prints what the iOS recognizer reads in each photo, as JSON (docs/dependencies.md).
let pages = try CommandLine.arguments.dropFirst().map { path -> [String: Any] in
  let page = try ReceiptTextRecognizer.recognize(fileAt: URL(fileURLWithPath: path))
  return [
    "width": page.width,
    "height": page.height,
    "lines": page.lines.map { line in
      [
        "text": line.text,
        "left": line.left.rounded(),
        "top": line.top.rounded(),
        "width": line.width.rounded(),
        "height": line.height.rounded(),
        "angleDeg": (line.angleDeg * 100).rounded() / 100,
      ] as [String: Any]
    },
  ]
}
let json = try JSONSerialization.data(withJSONObject: pages, options: [.sortedKeys, .prettyPrinted])
FileHandle.standardOutput.write(json)
