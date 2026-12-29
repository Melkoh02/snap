/** Where a curve's points sit, from black to white. Each is moved up or down. */
export const STOPS = [0, 64, 128, 192, 255]

/** A smooth line through the points that never overshoots them, as a function of the level. */
export function smooth(heights: number[]): (level: number) => number {
  const slopes = heights.slice(1).map((h, i) => (h - heights[i]) / (STOPS[i + 1] - STOPS[i]))
  const tangents = heights.map((_, i) => {
    if (i === 0) return slopes[0]
    if (i === slopes.length) return slopes[i - 1]
    const [a, b] = [slopes[i - 1], slopes[i]]
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
  })
  return (level) => {
    let i = 0
    while (i < STOPS.length - 2 && level > STOPS[i + 1]) i++
    const span = STOPS[i + 1] - STOPS[i]
    const t = (level - STOPS[i]) / span
    const t2 = t * t
    const t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * heights[i] + (t3 - 2 * t2 + t) * span * tangents[i] + (3 * t2 - 2 * t3) * heights[i + 1] + (t3 - t2) * span * tangents[i + 1]
  }
}

export const CHANNELS = { all: 'All', red: 'Red', green: 'Green', blue: 'Blue' } as const
export type Channel = keyof typeof CHANNELS
export const pointKey = (channel: Channel, i: number) => `${channel}${i}`
