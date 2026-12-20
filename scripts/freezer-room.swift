// The Freezer's rooms (public/popsicle-assets/rooms/): Paolo's pictures,
// from ChatGPT, made light for the app, and their seats cut out.
//
//   swift scripts/freezer-room.swift room <in.png> <out.avif>
//       the picture as AVIF (about a quarter of a JPEG's weight).
//   swift scripts/freezer-room.swift seat <in.png> <out.avif> <x> <y> <x0> <y0> <x1> <y1>
//       the seat under the point (x, y), looked for in the box x0 y0 x1 y1
//       (in the picture's pixels; in the whole room Vision finds nothing),
//       cut out with macOS Vision and cropped to itself, as AVIF with its
//       transparency. Prints where it goes: "x y width height", for
//       `COZY` in src/popsicle/freezer/house/scenes.ts.
//
// The armchairs are around (760, 860), in the box 380 520 1150 1024.

import CoreImage
import Foundation
import ImageIO
import Vision

/// Light and still sharp: no difference by eye from the PNG (23 Nov).
let QUALITY = 0.65

func fail(_ message: String) -> Never {
  FileHandle.standardError.write("\(message)\n".data(using: .utf8)!)
  exit(1)
}

func read(_ path: String) -> CGImage {
  guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
    let img = CGImageSourceCreateImageAtIndex(src, 0, nil)
  else { fail("can't read \(path)") }
  return img
}

func writeAvif(_ img: CGImage, _ path: String) {
  guard
    let dst = CGImageDestinationCreateWithURL(
      URL(fileURLWithPath: path) as CFURL, "public.avif" as CFString, 1, nil)
  else { fail("can't write \(path)") }
  CGImageDestinationAddImage(
    dst, img, [kCGImageDestinationLossyCompressionQuality: QUALITY] as CFDictionary)
  if !CGImageDestinationFinalize(dst) { fail("can't write \(path)") }
}

func seat(_ img: CGImage, _ out: String, point: CGPoint, look: CGRect) {
  guard let part = img.cropping(to: look) else { fail("the box is outside the picture") }
  let handler = VNImageRequestHandler(cgImage: part)
  let req = VNGenerateForegroundInstanceMaskRequest()
  do { try handler.perform([req]) } catch { fail("Vision: \(error)") }
  guard let obs = req.results?.first else { fail("no subject in the box") }
  // Which subject is under the point.
  let labels = obs.instanceMask
  CVPixelBufferLockBaseAddress(labels, .readOnly)
  let lw = CVPixelBufferGetWidth(labels)
  let lh = CVPixelBufferGetHeight(labels)
  let row = CVPixelBufferGetBytesPerRow(labels)
  let base = CVPixelBufferGetBaseAddress(labels)!.assumingMemoryBound(to: UInt8.self)
  let lx = Int((point.x - look.minX) / look.width * Double(lw))
  let ly = Int((point.y - look.minY) / look.height * Double(lh))
  let label = Int(base[ly * row + lx])
  CVPixelBufferUnlockBaseAddress(labels, .readOnly)
  if label == 0 { fail("nothing under the point") }
  guard
    let masked = try? obs.generateMaskedImage(
      ofInstances: IndexSet(integer: label), from: handler, croppedToInstancesExtent: false)
  else { fail("can't cut it out") }
  let ci = CIImage(cvPixelBuffer: masked)
  guard let full = CIContext().createCGImage(ci, from: ci.extent) else { fail("no image") }
  // Cropped to what isn't transparent.
  let data = CFDataGetBytePtr(full.dataProvider!.data)!
  let bpr = full.bytesPerRow
  let bpp = full.bitsPerPixel / 8
  let alphaFirst = [CGImageAlphaInfo.premultipliedFirst, .first, .noneSkipFirst].contains(
    full.alphaInfo)
  var minX = full.width, minY = full.height, maxX = 0, maxY = 0
  for y in 0..<full.height {
    for x in 0..<full.width {
      let p = data + y * bpr + x * bpp
      if (alphaFirst ? p[0] : p[bpp - 1]) > 8 {
        minX = min(minX, x)
        maxX = max(maxX, x)
        minY = min(minY, y)
        maxY = max(maxY, y)
      }
    }
  }
  let box = CGRect(x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1)
  writeAvif(full.cropping(to: box)!, out)
  print("\(Int(look.minX) + minX) \(Int(look.minY) + minY) \(Int(box.width)) \(Int(box.height))")
}

let a = CommandLine.arguments
switch a.count > 1 ? a[1] : "" {
case "room" where a.count == 4:
  writeAvif(read(a[2]), a[3])
case "seat" where a.count == 10:
  let n = a[4...].map { Double($0) ?? 0 }
  seat(
    read(a[2]), a[3], point: CGPoint(x: n[0], y: n[1]),
    look: CGRect(x: n[2], y: n[3], width: n[4] - n[2], height: n[5] - n[3]))
default:
  fail(
    "usage: freezer-room.swift room <in.png> <out.avif>\n       freezer-room.swift seat <in.png> <out.avif> <x> <y> <x0> <y0> <x1> <y1>"
  )
}
