import type { Box, Point } from './types'

/** Where a piece `width` × `height` large sits: its middle, scale and turn. */
export type Placement = { x: number; y: number; scaleX: number; scaleY: number; turn: number }
type Size = { width: number; height: number }
/** Which corner or side is held: -1, 0 or 1 along each axis. */
export type Handle = { x: -1 | 0 | 1; y: -1 | 0 | 1 }

export type Turn = 'right' | 'left' | 'across' | 'down'

/** Where a box inside a frame ends up once the frame is turned or flipped. */
export function turnedAt(box: Box, frame: { width: number; height: number }, turn: Turn): Point {
  const right = frame.width - box.x - box.width
  const below = frame.height - box.y - box.height
  return { right: { x: below, y: box.x }, left: { x: box.y, y: right }, across: { x: right, y: box.y }, down: { x: box.x, y: below } }[turn]
}

export const HANDLES: Handle[] = [
  { x: -1, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 1 }, { x: -1, y: 1 },
  { x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 },
]

export const placeAt = (box: Box): Placement => ({ x: box.x + box.width / 2, y: box.y + box.height / 2, scaleX: 1, scaleY: 1, turn: 0 })

const rotate = ({ x, y }: Point, turn: number): Point => ({
  x: x * Math.cos(turn) - y * Math.sin(turn),
  y: x * Math.sin(turn) + y * Math.cos(turn),
})

/** From a point on the piece, measured from its middle in halves, to the document. */
export function pointOn(place: Placement, { width, height }: Size, at: Point): Point {
  const p = rotate({ x: (at.x * width * place.scaleX) / 2, y: (at.y * height * place.scaleY) / 2 }, place.turn)
  return { x: place.x + p.x, y: place.y + p.y }
}

export function isOn(place: Placement, { width, height }: Size, p: Point) {
  const local = rotate({ x: p.x - place.x, y: p.y - place.y }, -place.turn)
  return Math.abs(local.x) <= Math.abs(width * place.scaleX) / 2 && Math.abs(local.y) <= Math.abs(height * place.scaleY) / 2
}

/** Pull a handle to `p` while the opposite side stays put. */
export function resize(place: Placement, size: Size, handle: Handle, p: Point, keepShape: boolean): Placement {
  const anchor = pointOn(place, size, { x: -handle.x, y: -handle.y })
  const pull = rotate({ x: p.x - anchor.x, y: p.y - anchor.y }, -place.turn)
  const before = { x: handle.x * size.width * place.scaleX, y: handle.y * size.height * place.scaleY }
  let byX = before.x ? pull.x / before.x : 1
  let byY = before.y ? pull.y / before.y : 1
  if (keepShape && before.x && before.y) byX = byY = (pull.x * before.x + pull.y * before.y) / (before.x ** 2 + before.y ** 2)
  // Never thinner than a pixel, on whichever side of the anchor it is.
  const atLeast = (by: number, length: number) => (Math.abs(by * length) < 1 ? (by < 0 ? -1 : 1) / Math.abs(length) : by)
  byX = atLeast(byX, size.width * place.scaleX)
  byY = atLeast(byY, size.height * place.scaleY)
  const middle = rotate({ x: (before.x * byX) / 2, y: (before.y * byY) / 2 }, place.turn)
  return { ...place, x: anchor.x + middle.x, y: anchor.y + middle.y, scaleX: place.scaleX * byX, scaleY: place.scaleY * byY }
}

/** Whole pixels that contain the piece where it now sits. */
export function boundsOf(place: Placement, size: Size): Box {
  const corners = HANDLES.slice(0, 4).map((corner) => pointOn(place, size, corner))
  // Rounding noise mustn't add an empty row or column.
  const low = (values: number[]) => Math.floor(Math.min(...values) + 1e-6)
  const high = (values: number[]) => Math.ceil(Math.max(...values) - 1e-6)
  const xs = corners.map((c) => c.x)
  const ys = corners.map((c) => c.y)
  return { x: low(xs), y: low(ys), width: high(xs) - low(xs), height: high(ys) - low(ys) }
}

/** The box between two corners, whichever way it was drawn. A ratio of 0 leaves it free. */
export function boxBetween(from: Point, to: Point, ratio = 0): Box {
  let width = Math.abs(to.x - from.x)
  let height = Math.abs(to.y - from.y)
  if (ratio) {
    if (width / ratio > height) height = width / ratio
    else width = height * ratio
  }
  return { x: to.x < from.x ? from.x - width : from.x, y: to.y < from.y ? from.y - height : from.y, width, height }
}

/** Pull one handle of an upright box. With a ratio, its sides also keep the shape. */
export function resizeBox(box: Box, handle: Handle, p: Point, ratio: number): Box {
  const anchor = { x: handle.x > 0 ? box.x : box.x + box.width, y: handle.y > 0 ? box.y : box.y + box.height }
  if (handle.x && handle.y) return boxBetween(anchor, p, ratio)
  if (handle.x) {
    const width = Math.max(1, (p.x - anchor.x) * handle.x)
    const height = ratio ? width / ratio : box.height
    return { x: handle.x > 0 ? anchor.x : anchor.x - width, y: box.y + (box.height - height) / 2, width, height }
  }
  const height = Math.max(1, (p.y - anchor.y) * handle.y)
  const width = ratio ? height * ratio : box.width
  return { x: box.x + (box.width - width) / 2, y: handle.y > 0 ? anchor.y : anchor.y - height, width, height }
}
