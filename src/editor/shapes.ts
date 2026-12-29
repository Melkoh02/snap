import { boxBetween } from './geometry'
import type { ShapeKind } from './store'
import type { Point } from './types'

export const isLine = (kind: ShapeKind) => kind === 'line' || kind === 'arrow'

/** The outline of a shape drawn from one point to another. `even` keeps its sides equal, or a line at 45° steps. */
export function shapePath(kind: ShapeKind, from: Point, to: Point, even: boolean, line: number): Path2D {
  const path = new Path2D()
  if (isLine(kind)) {
    let angle = Math.atan2(to.y - from.y, to.x - from.x)
    const length = Math.hypot(to.x - from.x, to.y - from.y)
    if (even) angle = (Math.round(angle / (Math.PI / 4)) * Math.PI) / 4
    const end = { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length }
    path.moveTo(from.x, from.y)
    path.lineTo(end.x, end.y)
    if (kind === 'arrow') {
      const wing = Math.min(length, line * 3.5 + 6)
      for (const side of [-0.5, 0.5]) {
        path.moveTo(end.x - Math.cos(angle + side) * wing, end.y - Math.sin(angle + side) * wing)
        path.lineTo(end.x, end.y)
      }
    }
    return path
  }
  const { x, y, width, height } = boxBetween(from, to, even ? 1 : 0)
  if (kind === 'rectangle') path.rect(x, y, width, height)
  else if (kind === 'rounded') path.roundRect(x, y, width, height, Math.min(width, height) * 0.2)
  else if (kind === 'ellipse') path.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2)
  else {
    const corners = kind === 'triangle' ? [[0.5, 0], [1, 1], [0, 1]] : STAR
    corners.forEach(([cx, cy], i) => (i ? path.lineTo(x + cx * width, y + cy * height) : path.moveTo(x + cx * width, y + cy * height)))
    path.closePath()
  }
  return path
}

/** Five points, stretched to touch every side of the box. */
const STAR = (() => {
  const points = Array.from({ length: 10 }, (_, i) => {
    const reach = i % 2 ? 0.4 : 1
    const angle = (i * Math.PI) / 5 - Math.PI / 2
    return [Math.cos(angle) * reach, Math.sin(angle) * reach]
  })
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const [left, top] = [Math.min(...xs), Math.min(...ys)]
  const [width, height] = [Math.max(...xs) - left, Math.max(...ys) - top]
  return points.map(([x, y]) => [(x - left) / width, (y - top) / height])
})()
