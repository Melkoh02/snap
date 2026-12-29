import { drawn, opaqueBox, pixelsOf } from './canvas'
import { traceOutline } from './outline'
import type { Canvas, Selection } from './types'

export type SelectMode = 'replace' | 'add' | 'subtract' | 'intersect'
const HALF = 128

/** Nothing at least half selected counts as no selection. */
export function selectionOf(mask: Canvas): Selection | null {
  const pixels = pixelsOf(mask)
  const box = opaqueBox(pixels, HALF)
  if (!box) return null
  const { data, width } = pixels
  const outline = new Path2D()
  const loops = traceOutline((x, y) => data[(y * width + x) * 4 + 3] >= HALF, box.x, box.y, box.x + box.width, box.y + box.height)
  for (const loop of loops) {
    outline.moveTo(loop[0], loop[1])
    for (let i = 2; i < loop.length; i += 2) outline.lineTo(loop[i], loop[i + 1])
    outline.closePath()
  }
  return { mask, box, outline }
}

export function combine(current: Selection | null, mask: Canvas, mode: SelectMode): Selection | null {
  if (mode === 'replace') return selectionOf(mask)
  if (!current) return mode === 'add' ? selectionOf(mask) : null
  const operations = { add: 'source-over', subtract: 'destination-out', intersect: 'destination-in' } as const
  return selectionOf(drawn(mask.width, mask.height, (ctx) => {
    ctx.drawImage(current.mask, 0, 0)
    ctx.globalCompositeOperation = operations[mode]
    ctx.drawImage(mask, 0, 0)
  }))
}

export const invert = ({ mask }: Selection) =>
  selectionOf(drawn(mask.width, mask.height, (ctx) => {
    ctx.fillRect(0, 0, mask.width, mask.height)
    ctx.globalCompositeOperation = 'destination-out'
    ctx.drawImage(mask, 0, 0)
  }))

/** Turn matches from `flood` into something that can be drawn, in one colour. */
export function maskCanvas(matches: Uint8Array, width: number, height: number, [r, g, b] = [0, 0, 0]): Canvas {
  return drawn(width, height, (ctx) => {
    const image = ctx.createImageData(width, height)
    for (let i = 0; i < matches.length; i++) {
      if (!matches[i]) continue
      image.data[i * 4] = r
      image.data[i * 4 + 1] = g
      image.data[i * 4 + 2] = b
      image.data[i * 4 + 3] = matches[i]
    }
    ctx.putImageData(image, 0, 0)
  })
}
