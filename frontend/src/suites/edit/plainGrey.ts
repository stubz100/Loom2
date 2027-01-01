// 3f (D300), D311: what is plain grey in a picture. Clay no picture lies on, and the ground behind it, are one grey, the same over a whole patch; in
// a photograph the grey where two colours blend changes from pixel to pixel, and a grey wall has its grain.

const R = 2   // a patch is five pixels wide and high

/** The plain grey as a selection (0 or 255 for each pixel); null when there is none. */
export function greyMask(px: ArrayLike<number>, w: number, h: number): Uint8Array | null {
  const out = new Uint8Array(w * h)
  let any = false
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2]
    if (r < 100 || r > 235 || Math.max(r, g, b) - Math.min(r, g, b) > 2) continue
    const x0 = Math.max(0, x - R), x1 = Math.min(w - 1, x + R), y0 = Math.max(0, y - R), y1 = Math.min(h - 1, y + R)
    let one = true
    for (let v = y0; one && v <= y1; v++) for (let u = x0; u <= x1; u++) {
      const j = (v * w + u) * 4
      if (Math.abs(px[j] - r) > 1 || Math.abs(px[j + 1] - g) > 1 || Math.abs(px[j + 2] - b) > 1) { one = false; break }
    }
    if (one) { any = true; for (let v = y0; v <= y1; v++) out.fill(255, v * w + x0, v * w + x1 + 1) }                     // the whole patch, so its edges are as they stand
  }
  return any ? out : null
}
/** The share of a picture that is plain grey. */
export function plainGrey(px: ArrayLike<number>, w: number, h: number): number {
  const m = greyMask(px, w, h)
  return m ? m.reduce((n, v) => n + (v ? 1 : 0), 0) / m.length : 0
}
