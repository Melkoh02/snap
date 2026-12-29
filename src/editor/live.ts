import type { Box, Layer, Point } from './types'

/** A layer as drawn right now: perhaps at another size, or with a loose piece over it. */
export type Drawn = Layer & { size?: { width: number; height: number }; piece?: { canvas: HTMLCanvasElement; matrix: DOMMatrix }; maskMatrix?: DOMMatrix }

/**
 * What is on screen while something is being dragged, before it becomes an edit.
 * It lives outside the store because it changes with every movement.
 */
export const live = {
  layers: null as Drawn[] | null,
  /** The shape being drawn: a new selection, or a gradient's direction. */
  draft: null as Path2D | null,
  /** What the selection brush has gone over. */
  marked: null as { path: Path2D; size: number } | null,
  /** The crop box before its shape was changed, and when that was, so it can ease over. */
  cropFrom: null as { box: Box; at: number } | null,
  pointer: null as Point | null,
  /** Where the clone tool copies from. */
  source: null as Point | null,
}

let listener = () => {}
export const onLive = (draw: () => void) => void (listener = draw)
export const redraw = () => listener()

export function clearLive() {
  live.layers = null
  live.draft = null
  live.marked = null
  redraw()
}
