/** Colours multiplied by their alpha → the colours themselves, in place (0–255; a clear pixel stays as it is). WebGL2 hands a drawn picture back
 *  as it lies in the frame buffer, multiplied; WebGPU's comes through a canvas, where the browser divides. */
export function straighten(data: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]
    if (a === 0 || a === 255) continue
    const k = 255 / a
    data[i] = data[i] * k; data[i + 1] = data[i + 1] * k; data[i + 2] = data[i + 2] * k       // the array rounds and clamps
  }
}
