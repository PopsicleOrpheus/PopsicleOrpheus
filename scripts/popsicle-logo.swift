import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

// Popsicle's logo, from the drawing on white (src-tauri/icons/
// popsicle-logo-source.webp): the white taken out, and what the app needs.
//
//   swift scripts/popsicle-logo.swift   (from the repo root)
//
// - src-tauri/icons/popsicle-logo.png: the logo at full size, for the app
//   icon (scripts/popsicle-icons.mjs);
// - src/popsicle/brand/assets/logo.png: the logo inside the app;
// - …/mascot-blank-eyes.png: the same with its eyes painted over in the
//   body's grey, and logo.json: where the eyes are, so the app draws them
//   (they blink and look around);
// - …/glyph.png: a white silhouette with the eyes and mouth cut out, for
//   the menu bar (no motion lines).
//
// The seed points of the eyes and mouth below are this drawing's: a new
// drawing needs new ones.
let src = "src-tauri/icons/popsicle-logo-source.webp"
let assets = "src/popsicle/brand/assets"
guard let isrc = CGImageSourceCreateWithURL(URL(fileURLWithPath: src) as CFURL, nil),
      let img = CGImageSourceCreateImageAtIndex(isrc, 0, nil) else { fatalError("load") }
let W = img.width, H = img.height, N = W*H
var px = [UInt8](repeating: 0, count: N*4)
let cs = CGColorSpace(name: CGColorSpace.sRGB)!
px.withUnsafeMutableBytes { buf in
  let ctx = CGContext(data: buf.baseAddress, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W*4, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
  ctx.draw(img, in: CGRect(x: 0, y: 0, width: W, height: H))
}
@inline(__always) func R(_ i: Int) -> Int { Int(px[i*4]) }
@inline(__always) func G(_ i: Int) -> Int { Int(px[i*4+1]) }
@inline(__always) func B(_ i: Int) -> Int { Int(px[i*4+2]) }
func lum(_ i: Int) -> Int { (R(i)*299 + G(i)*587 + B(i)*114)/1000 }
func minc(_ i: Int) -> Int { min(R(i), G(i), B(i)) }
func spread(_ i: Int) -> Int { max(R(i), G(i), B(i)) - min(R(i), G(i), B(i)) }
let dirs = [(1,0),(-1,0),(0,1),(0,-1)]

/// Flood fill from seeds over `pred`.
func flood(_ seeds: [Int], _ pred: (Int) -> Bool) -> [Bool] {
  var m = [Bool](repeating: false, count: N)
  var st = [Int]()
  for s in seeds where pred(s) && !m[s] { m[s] = true; st.append(s) }
  while let p = st.popLast() {
    let x = p % W, y = p / W
    for (dx,dy) in dirs {
      let nx = x+dx, ny = y+dy
      if nx < 0 || ny < 0 || nx >= W || ny >= H { continue }
      let q = ny*W+nx
      if !m[q] && pred(q) { m[q] = true; st.append(q) }
    }
  }
  return m
}
/// Pixels within `d` steps of `m` (4-connected).
func dilate(_ m: [Bool], _ d: Int) -> [Bool] {
  var out = m
  var front = (0..<N).filter { m[$0] }
  for _ in 0..<d {
    var next = [Int]()
    for p in front {
      let x = p % W, y = p / W
      for (dx,dy) in dirs {
        let nx = x+dx, ny = y+dy
        if nx < 0 || ny < 0 || nx >= W || ny >= H { continue }
        let q = ny*W+nx
        if !out[q] { out[q] = true; next.append(q) }
      }
    }
    front = next
  }
  return out
}
func idx(_ x: Int, _ y: Int) -> Int { y*W + x }

// 1. The background: the white connected to the edges.
var border = [Int]()
for x in 0..<W { border.append(idx(x,0)); border.append(idx(x,H-1)) }
for y in 0..<H { border.append(idx(0,y)); border.append(idx(W-1,y)) }
let bg = flood(border) { minc($0) >= 240 }
let near = dilate(bg, 4)

// 2. Alpha: 0 on the background, white taken out of the fringe (it's
// all black outline against white), opaque elsewhere.
let BGV = 254.0, INK = 14.0
var rgba = [UInt8](repeating: 0, count: N*4)
for i in 0..<N {
  var a = 1.0
  if bg[i] { a = 0 }
  else if near[i] { a = min(1, max(0, (BGV - Double(minc(i))) / (BGV - INK))) }
  if a <= 0.004 { continue }
  for c in 0..<3 {
    let v = Double(px[i*4+c])
    let un = a >= 1 ? v : (v - BGV*(1-a)) / a
    rgba[i*4+c] = UInt8(max(0, min(255, un)).rounded())
  }
  rgba[i*4+3] = UInt8((a*255).rounded())
}

// 3. Parts: the eyes (dark discs + their white shine), the mouth, the
// motion lines (pieces not attached to the body).
func region(_ seed: (Int,Int)) -> [Bool] {
  // Everything that isn't the body's grey, from a seed inside the part.
  flood([idx(seed.0, seed.1)]) { i in
    !bg[i] && !(lum(i) >= 26 && lum(i) <= 110 && spread(i) < 16)
  }
}
func stats(_ m: [Bool], _ name: String) -> (cx: Double, cy: Double, x0: Int, y0: Int, x1: Int, y1: Int, n: Int) {
  var n = 0, sx = 0, sy = 0, x0 = W, y0 = H, x1 = 0, y1 = 0
  for i in 0..<N where m[i] { let x = i % W, y = i / W; n += 1; sx += x; sy += y; x0 = min(x0,x); y0 = min(y0,y); x1 = max(x1,x); y1 = max(y1,y) }
  let r = (Double(sx)/Double(max(n,1)), Double(sy)/Double(max(n,1)), x0, y0, x1, y1, n)
  print("\(name): n=\(n) c=(\(String(format: "%.1f", r.0)),\(String(format: "%.1f", r.1))) bbox=(\(x0),\(y0))-(\(x1),\(y1))")
  return r
}
let eyeR = region((690, 525)), eyeL = region((505, 560))
let mouth = region((640, 650))
let shineR = flood([idx(725,495)]) { minc($0) >= 200 }
let shineL = flood([idx(540,528)]) { minc($0) >= 200 }
let sR = stats(eyeR, "eyeR"), sL = stats(eyeL, "eyeL"), _ = stats(mouth, "mouth")
let hR = stats(shineR, "shineR"), hL = stats(shineL, "shineL")
print("eye colour", R(idx(700,530)), G(idx(700,530)), B(idx(700,530)))

// The figure: pieces of alpha; the body is the biggest, the rest are the
// motion lines.
let solid = { (i: Int) -> Bool in rgba[i*4+3] > 20 }
var label = [Int32](repeating: -1, count: N)
var sizes = [Int]()
for s in 0..<N where label[s] < 0 && solid(s) {
  let m = Int32(sizes.count); var cnt = 0
  var st = [s]; label[s] = m
  while let p = st.popLast() {
    cnt += 1; let x = p % W, y = p / W
    for (dx,dy) in dirs {
      let nx = x+dx, ny = y+dy
      if nx < 0 || ny < 0 || nx >= W || ny >= H { continue }
      let q = ny*W+nx
      if label[q] < 0 && solid(q) { label[q] = m; st.append(q) }
    }
  }
  sizes.append(cnt)
}
let body = Int32(sizes.firstIndex(of: sizes.max()!)!)
print("pieces", sizes.filter { $0 > 50 })
let bodyNear = dilate(label.map { $0 == body }, 3)

// Bounding boxes.
func bbox(_ keep: (Int) -> Bool) -> (Int, Int, Int, Int) {
  var x0 = W, y0 = H, x1 = 0, y1 = 0
  for i in 0..<N where keep(i) { let x = i % W, y = i / W; x0 = min(x0,x); y0 = min(y0,y); x1 = max(x1,x); y1 = max(y1,y) }
  return (x0, y0, x1, y1)
}
let all = bbox { rgba[$0*4+3] > 0 }
print("figure bbox", all)

// 4. Writing.
func cgImage(_ data: [UInt8], _ w: Int, _ h: Int) -> CGImage {
  // straight → premultiplied for CG
  var pm = data
  for i in 0..<(w*h) { let a = Int(pm[i*4+3]); for c in 0..<3 { pm[i*4+c] = UInt8((Int(pm[i*4+c]) * a + 127) / 255) } }
  let prov = CGDataProvider(data: Data(pm) as CFData)!
  return CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w*4, space: cs, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue), provider: prov, decode: nil, shouldInterpolate: true, intent: .defaultIntent)!
}
func crop(_ data: [UInt8], _ b: (Int,Int,Int,Int), pad: Int) -> ([UInt8], Int, Int) {
  let x0 = b.0 - pad, y0 = b.1 - pad, w = b.2 - b.0 + 1 + 2*pad, h = b.3 - b.1 + 1 + 2*pad
  var out = [UInt8](repeating: 0, count: w*h*4)
  for y in 0..<h { for x in 0..<w {
    let sx = x + x0, sy = y + y0
    if sx < 0 || sy < 0 || sx >= W || sy >= H { continue }
    for c in 0..<4 { out[(y*w+x)*4+c] = data[(sy*W+sx)*4+c] }
  } }
  return (out, w, h)
}
func save(_ image: CGImage, _ name: String, height: Int? = nil) {
  var im = image
  if let h = height {
    let w = Int((Double(image.width) * Double(h) / Double(image.height)).rounded())
    let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.interpolationQuality = .high
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
    im = ctx.makeImage()!
  }
  let url = URL(fileURLWithPath: name)
  let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)!
  CGImageDestinationAddImage(dest, im, nil)
  CGImageDestinationFinalize(dest)
  print("wrote \(name) \(im.width)x\(im.height)")
}
let PAD = 8
let (logo, lw, lh) = crop(rgba, all, pad: PAD)
let logoImg = cgImage(logo, lw, lh)
save(logoImg, "src-tauri/icons/popsicle-logo.png")
let UI = 400
save(logoImg, "\(assets)/logo.png", height: UI)

// The mascot with its eyes painted over in the body's grey (the app draws
// the eyes, to blink and look around): each column of the eye filled
// from the grey above it to the grey below.
var blank = rgba
let eyes = dilate(zip(zip(eyeR, eyeL), zip(shineR, shineL)).map { ($0.0 || $0.1) || ($1.0 || $1.1) }, 3)
for x in 0..<W {
  var y = 0
  while y < H {
    if !eyes[idx(x,y)] { y += 1; continue }
    var y2 = y
    while y2 < H && eyes[idx(x,y2)] { y2 += 1 }
    let top = idx(x, max(0, y-2)), bot = idx(x, min(H-1, y2+1))
    for yy in y..<y2 {
      let t = Double(yy - y + 1) / Double(y2 - y + 1)
      for c in 0..<3 {
        let v = Double(rgba[top*4+c]) * (1-t) + Double(rgba[bot*4+c]) * t
        blank[idx(x,yy)*4+c] = UInt8(v.rounded())
      }
      blank[idx(x,yy)*4+3] = 255
    }
    y = y2
  }
}
let (bl, bw, bh) = crop(blank, all, pad: PAD)
save(cgImage(bl, bw, bh), "\(assets)/mascot-blank-eyes.png", height: UI)
// Eyes, in the in-app images' pixels.
let k = Double(UI) / Double(lh)
func ell(_ s: (cx: Double, cy: Double, x0: Int, y0: Int, x1: Int, y1: Int, n: Int)) -> [String: NSDecimalNumber] {
  func r(_ v: Double) -> NSDecimalNumber { NSDecimalNumber(string: String(format: "%.1f", v)) }
  return ["cx": r((s.cx - Double(all.0 - PAD)) * k), "cy": r((s.cy - Double(all.1 - PAD)) * k),
          "rx": r(Double(s.x1 - s.x0 + 1) / 2 * k), "ry": r(Double(s.y1 - s.y0 + 1) / 2 * k)]
}
var eyeColor = (0, 0, 0)
do { let i = idx(Int(sR.cx) - 10, Int(sR.cy) + 12); eyeColor = (R(i), G(i), B(i)) }
let uiW = Int((Double(lw) * k).rounded())
// The menu bar's silhouette: the body alone (no motion lines), white,
// with the eyes and the mouth cut out.
let holes = dilate(zip(zip(eyeR, eyeL), zip(mouth, zip(shineR, shineL))).map { ($0.0 || $0.1) || ($1.0 || $1.1.0 || $1.1.1) }, 2)
var glyph = [UInt8](repeating: 0, count: N*4)
for i in 0..<N where bodyNear[i] && label[i] != -1 || (bodyNear[i] && rgba[i*4+3] > 0) {
  if holes[i] { continue }
  glyph[i*4] = 255; glyph[i*4+1] = 255; glyph[i*4+2] = 255
  glyph[i*4+3] = rgba[i*4+3]
}
let gb = bbox { glyph[$0*4+3] > 0 }
let (gl, gw, gh) = crop(glyph, gb, pad: 0)
save(cgImage(gl, gw, gh), "\(assets)/glyph.png", height: 256)
let gk = 256.0 / Double(gh)
let glyphW = Int((Double(gw) * gk).rounded())

// Sizes and eyes, for the app (BrandArt.tsx).
let json: [String: Any] = [
  "width": uiW, "height": UI,
  "eyeColor": String(format: "#%02x%02x%02x", eyeColor.0, eyeColor.1, eyeColor.2),
  "eyes": [["eye": ell(sL), "shine": ell(hL)], ["eye": ell(sR), "shine": ell(hR)]],
  "glyph": ["width": glyphW, "height": 256],
]
let data = try! JSONSerialization.data(withJSONObject: json, options: [.prettyPrinted, .sortedKeys])
try! data.write(to: URL(fileURLWithPath: "\(assets)/logo.json"))
print("wrote logo.json")
