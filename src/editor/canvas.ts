import type { Box, Canvas, Layer } from './types'

export function makeCanvas(width: number, height: number): Canvas {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

export const context = (canvas: Canvas) => canvas.getContext('2d')!

/** A new canvas of the given size, with `draw` applied. */
export function drawn(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void): Canvas {
  const canvas = makeCanvas(width, height)
  draw(context(canvas))
  return canvas
}

export const crop = (canvas: Canvas, box: Box) => drawn(box.width, box.height, (ctx) => ctx.drawImage(canvas, -box.x, -box.y))
export const pixelsOf = (canvas: Canvas) => context(canvas).getImageData(0, 0, canvas.width, canvas.height)

export function fromPixels(image: ImageData): Canvas {
  return drawn(image.width, image.height, (ctx) => ctx.putImageData(image, 0, 0))
}

/** Scale in halves, so a much smaller copy stays smooth. */
export function scaleCanvas(source: Canvas, width: number, height: number): Canvas {
  let current = source
  while (current.width > width * 2 && current.height > height * 2) {
    const from = current
    current = drawn(from.width / 2, from.height / 2, (ctx) => ctx.drawImage(from, 0, 0, ctx.canvas.width, ctx.canvas.height))
  }
  return drawn(width, height, (ctx) => {
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(current, 0, 0, ctx.canvas.width, ctx.canvas.height)
  })
}

export const boxOf = (layer: Layer): Box => ({ x: layer.x, y: layer.y, width: layer.canvas.width, height: layer.canvas.height })

export function union(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y }
}

export function intersect(a: Box, b: Box): Box | null {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const width = Math.min(a.x + a.width, b.x + b.width) - x
  const height = Math.min(a.y + a.height, b.y + b.height) - y
  return width > 0 && height > 0 ? { x, y, width, height } : null
}

/** The smallest box around everything at least `least` opaque. */
export function opaqueBox({ data, width, height }: ImageData, least = 1): Box | null {
  let left = width
  let right = -1
  let top = height
  let bottom = -1
  for (let y = 0; y < height; y++) {
    const row = y * width * 4 + 3
    let first = 0
    while (first < width && data[row + first * 4] < least) first++
    if (first === width) continue
    let last = width - 1
    while (data[row + last * 4] < least) last--
    left = Math.min(left, first)
    right = Math.max(right, last)
    if (top === height) top = y
    bottom = y
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}

const contents = new WeakMap<Canvas, Box | null>()
/** Where a layer has something in it, on the document. */
export function contentBox(layer: Layer): Box | null {
  if (!contents.has(layer.canvas)) contents.set(layer.canvas, opaqueBox(pixelsOf(layer.canvas)))
  const box = contents.get(layer.canvas)
  return box ? { ...box, x: box.x + layer.x, y: box.y + layer.y } : null
}

/** A layer's mask, left where it is while the layer's corner moves to `to`. */
export const shiftMask = ({ mask, x, y }: Layer, to: { x: number; y: number }) => mask && { ...mask, dx: mask.dx + x - to.x, dy: mask.dy + y - to.y }

/** A copy of the layer that reaches every edge of the document, ready to draw on. */
export function coverDocument(layer: Layer, width: number, height: number): Layer {
  const box = union(boxOf(layer), { x: 0, y: 0, width, height })
  return {
    ...layer, text: undefined, x: box.x, y: box.y, mask: shiftMask(layer, box),
    canvas: drawn(box.width, box.height, (ctx) => ctx.drawImage(layer.canvas, layer.x - box.x, layer.y - box.y)),
  }
}

/** `base` where the mask is clear, `result` where it is solid, and a mix between. */
export function mixMasked(base: Canvas, result: Canvas, mask: Canvas, dx: number, dy: number): Canvas {
  const part = drawn(base.width, base.height, (ctx) => {
    ctx.drawImage(result, 0, 0)
    ctx.globalCompositeOperation = 'destination-in'
    ctx.drawImage(mask, dx, dy)
  })
  return drawn(base.width, base.height, (ctx) => {
    ctx.drawImage(base, 0, 0)
    ctx.globalCompositeOperation = 'destination-out'
    ctx.drawImage(mask, dx, dy)
    ctx.globalCompositeOperation = 'lighter'
    ctx.drawImage(part, 0, 0)
  })
}
