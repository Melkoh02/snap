/**
 * Closed loops around everything inside a mask, as [x, y, x, y, …] corners.
 * `inside` is asked for pixels from (left, top) to just before (right, bottom).
 */
export function traceOutline(inside: (x: number, y: number) => boolean, left: number, top: number, right: number, bottom: number): number[][] {
  const across = right - left + 1
  const keyOf = (x: number, y: number) => (y - top) * across + (x - left)
  // Each edge runs clockwise, with the inside on its right. A corner has at most two leaving it.
  const leaving = new Map<number, number[]>()
  const add = (x1: number, y1: number, x2: number, y2: number) => {
    const key = keyOf(x1, y1)
    const edges = leaving.get(key)
    if (edges) edges.push(keyOf(x2, y2))
    else leaving.set(key, [keyOf(x2, y2)])
  }
  const has = (x: number, y: number) => x >= left && y >= top && x < right && y < bottom && inside(x, y)
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      if (!inside(x, y)) continue
      if (!has(x, y - 1)) add(x, y, x + 1, y)
      if (!has(x + 1, y)) add(x + 1, y, x + 1, y + 1)
      if (!has(x, y + 1)) add(x + 1, y + 1, x, y + 1)
      if (!has(x - 1, y)) add(x, y + 1, x, y)
    }
  }
  const loops: number[][] = []
  for (const [start, edges] of leaving) {
    while (edges.length) {
      const loop: number[] = []
      let at = start
      let step = 0
      do {
        const next = leaving.get(at)!.pop()!
        // Only corners are kept, not every pixel along a straight side.
        if (next - at !== step) loop.push((at % across) + left, Math.floor(at / across) + top)
        step = next - at
        at = next
      } while (at !== start)
      loops.push(loop)
    }
  }
  return loops
}
