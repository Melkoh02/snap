import type { Pixels } from './filters'

const RING = 3

/**
 * Cover the marked pixels with something from nearby that fits: the piece whose
 * surroundings look most alike, shaded so its edges meet the picture exactly.
 */
export function heal({ data, width, height }: Pixels, marks: Uint8Array) {
  const damaged: number[] = []
  let [left, right, top, bottom] = [width, 0, height, 0]
  for (let i = 0; i < marks.length; i++) {
    if (!marks[i]) continue
    damaged.push(i)
    const x = i % width
    const y = (i - x) / width
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  if (!damaged.length || damaged.length === marks.length) return

  const ring: number[] = []
  for (let y = Math.max(0, top - RING); y <= Math.min(height - 1, bottom + RING); y++) {
    for (let x = Math.max(0, left - RING); x <= Math.min(width - 1, right + RING); x++) {
      if (!marks[y * width + x] && touches(x, y, RING)) ring.push(y * width + x)
    }
  }
  function touches(x: number, y: number, reach: number) {
    for (let v = Math.max(0, y - reach); v <= Math.min(height - 1, y + reach); v++) {
      for (let u = Math.max(0, x - reach); u <= Math.min(width - 1, x + reach); u++) if (marks[v * width + u]) return true
    }
    return false
  }

  const some = (list: number[], most: number) => {
    const step = Math.max(1, Math.floor(list.length / most))
    return list.filter((_, i) => i % step === 0)
  }
  const checked = [...some(damaged, 150), ...some(ring, 250)]
  const compared = some(ring, 250)
  const fits = (dx: number, dy: number) => checked.every((i) => {
    const x = (i % width) + dx
    const y = Math.floor(i / width) + dy
    return x >= 0 && y >= 0 && x < width && y < height && !marks[y * width + x]
  })
  const step = Math.max(2, Math.round(Math.max(right - left, bottom - top) / 8))
  let best: number | null = null
  let least = Infinity
  const tryAt = (dx: number, dy: number) => {
    if (!fits(dx, dy)) return
    const by = dy * width + dx
    // Nearer pieces win when they fit equally well: their light and focus are more alike.
    let cost = Math.hypot(dx, dy) * 0.02 * compared.length
    for (const i of compared) {
      for (let c = 0; c < 4; c++) cost += (data[i * 4 + c] - data[(i + by) * 4 + c]) ** 2
      if (cost >= least) return
    }
    least = cost
    best = by
  }
  for (let dy = -bottom; dy < height - top; dy += step) for (let dx = -right; dx < width - left; dx += step) tryAt(dx, dy)
  if (best !== null && step > 2) {
    const dy = Math.round(best / width)
    const dx = best - dy * width
    for (let v = -step; v <= step; v += 2) for (let u = -step; u <= step; u += 2) tryAt(dx + u, dy + v)
  }
  const by: number | null = best
  const source = (i: number, c: number) => (by === null || i + by < 0 || i + by >= marks.length ? 0 : data[(i + by) * 4 + c])

  // The difference at the edge, spread smoothly over the inside.
  const offset = new Float32Array(width * height)
  const rounds = Math.min(300, 30 + Math.max(right - left, bottom - top) * 2)
  const spread = 2 / (1 + Math.sin(Math.PI / Math.max(3, Math.min(right - left, bottom - top) + 2)))
  const filled = new Uint8ClampedArray(damaged.length * 4)
  for (let c = 0; c < 4; c++) {
    let sum = 0
    for (const i of ring) sum += offset[i] = data[i * 4 + c] - source(i, c)
    for (const i of damaged) offset[i] = sum / Math.max(1, ring.length)
    for (let round = 0; round < rounds; round++) {
      for (const i of damaged) {
        const x = i % width
        const now = offset[i]
        const around = (x > 0 ? offset[i - 1] : now) + (x < width - 1 ? offset[i + 1] : now) + (i >= width ? offset[i - width] : now) + (i + width < marks.length ? offset[i + width] : now)
        offset[i] = now + spread * (around / 4 - now)
      }
    }
    damaged.forEach((i, n) => (filled[n * 4 + c] = source(i, c) + offset[i]))
  }
  damaged.forEach((i, n) => {
    for (let c = 0; c < 4; c++) data[i * 4 + c] = filled[n * 4 + c]
  })
}
