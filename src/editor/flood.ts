type Pixels = { data: Uint8ClampedArray; width: number; height: number }

/**
 * Mark the pixels close in colour to the one at (x, y): 255 where they match.
 * `tolerance` runs from 0, only that exact colour, to 1, everything.
 */
export function flood({ data, width, height }: Pixels, x: number, y: number, tolerance: number, connected: boolean): Uint8Array {
  const mask = new Uint8Array(width * height)
  if (x < 0 || y < 0 || x >= width || y >= height) return mask
  const start = (y * width + x) * 4
  const [r, g, b, a] = [data[start], data[start + 1], data[start + 2], data[start + 3]]
  const limit = (tolerance * 255) ** 2 * 4
  const matches = (pixel: number) => {
    const i = pixel * 4
    const alpha = data[i + 3]
    // What colour an invisible pixel has doesn't matter.
    if (!alpha && !a) return true
    return (data[i] - r) ** 2 + (data[i + 1] - g) ** 2 + (data[i + 2] - b) ** 2 + (alpha - a) ** 2 <= limit
  }
  if (!connected) {
    for (let i = 0; i < mask.length; i++) if (matches(i)) mask[i] = 255
    return mask
  }
  const open = [y * width + x]
  while (open.length) {
    let i = open.pop()!
    if (mask[i]) continue
    const row = i - (i % width)
    while (i > row && !mask[i - 1] && matches(i - 1)) i--
    let above = false
    let below = false
    for (; i < row + width && !mask[i] && matches(i); i++) {
      mask[i] = 255
      if (i >= width) {
        const free = !mask[i - width] && matches(i - width)
        if (free && !above) open.push(i - width)
        above = free
      }
      if (i + width < mask.length) {
        const free = !mask[i + width] && matches(i + width)
        if (free && !below) open.push(i + width)
        below = free
      }
    }
  }
  return mask
}
