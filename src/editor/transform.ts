import { contentBox, crop, drawn, union, boxOf, shiftMask } from './canvas'
import { boundsOf, placeAt, type Placement } from './geometry'
import { maskMatrix } from './mask'
import { selectionOf } from './selection'
import { activeLayer, changeLayer, docOf, edit, useEditor, type Session } from './store'
import { drawText } from './text'
import type { Box, Canvas, Layer, Selection } from './types'

export function transformOf({ x, y, scaleX, scaleY, turn }: Placement, { width, height }: { width: number; height: number }) {
  return new DOMMatrix().translate(x, y).rotate((turn * 180) / Math.PI).scale(scaleX, scaleY).translate(-width / 2, -height / 2)
}

/** Take what is selected out of a layer. */
export function lift(layer: Layer, { mask, box }: Selection): { piece: Canvas; rest: Layer } {
  const piece = drawn(box.width, box.height, (ctx) => {
    ctx.drawImage(layer.canvas, layer.x - box.x, layer.y - box.y)
    ctx.globalCompositeOperation = 'destination-in'
    ctx.drawImage(mask, -box.x, -box.y)
  })
  const canvas = drawn(layer.canvas.width, layer.canvas.height, (ctx) => {
    ctx.drawImage(layer.canvas, 0, 0)
    ctx.globalCompositeOperation = 'destination-out'
    ctx.drawImage(mask, -layer.x, -layer.y)
  })
  return { piece, rest: { ...layer, canvas, text: undefined } }
}

/** Loosen the active layer, or the selected part of it, so it can be moved, resized and turned. */
export function startTransform(): (Session & { kind: 'transform' }) | null {
  const { selection } = useEditor.getState()
  const layer = activeLayer()
  if (!layer) return null
  const box = selection?.box ?? contentBox(layer)
  if (!box) return null
  const { piece, rest } = selection
    ? lift(layer, selection)
    : { piece: crop(layer.canvas, { ...box, x: box.x - layer.x, y: box.y - layer.y }), rest: null }
  const session = { kind: 'transform' as const, layer, piece, rest, start: placeAt(box), place: placeAt(box) }
  useEditor.setState({ session })
  return session
}

const same = (a: Placement, b: Placement) => a.x === b.x && a.y === b.y && a.scaleX === b.scaleX && a.scaleY === b.scaleY && a.turn === b.turn

export function applyTransform({ layer, piece, rest, start, place }: Session & { kind: 'transform' }) {
  const state = useEditor.getState()
  useEditor.setState({ session: null })
  if (same(start, place)) return
  const moved = start.scaleX === place.scaleX && start.scaleY === place.scaleY && start.turn === place.turn
  const dx = Math.round(place.x - start.x)
  const dy = Math.round(place.y - start.y)
  if (!rest && moved) return changeLayer({ ...layer, x: layer.x + dx, y: layer.y + dy }, 'Move')
  /** The mask after the same change, as large as the layer will be. */
  const carried = (box: Box): Layer['mask'] => layer.mask && {
    dx: 0, dy: 0,
    canvas: drawn(box.width, box.height, (ctx) => {
      const { a, b, c, d, e, f } = maskMatrix(layer, piece, start, place)
      ctx.translate(-box.x, -box.y)
      ctx.transform(a, b, c, d, e, f)
      ctx.drawImage(layer.mask!.canvas, 0, 0)
    }),
  }
  // Text that only grows is written again, so it stays sharp and can still be edited.
  if (!rest && layer.text && !place.turn && place.scaleX > 0 && Math.abs(place.scaleX - place.scaleY) < 0.001) {
    const text = { ...layer.text, size: Math.max(4, Math.round(layer.text.size * place.scaleX)) }
    const canvas = drawText(text)
    const at = { x: Math.round(place.x - canvas.width / 2), y: Math.round(place.y - canvas.height / 2) }
    return changeLayer({ ...layer, ...at, text, canvas, mask: carried({ ...at, width: canvas.width, height: canvas.height }) }, 'Resize text')
  }
  const at = moved ? { ...place, x: start.x + dx, y: start.y + dy } : place
  const matrix = transformOf(at, piece)
  const bounds = boundsOf(at, piece)
  const box = rest ? union(boxOf(rest), bounds) : bounds
  const canvas = drawn(box.width, box.height, (ctx) => {
    if (rest) ctx.drawImage(rest.canvas, rest.x - box.x, rest.y - box.y)
    ctx.imageSmoothingQuality = 'high'
    ctx.translate(-box.x, -box.y)
    ctx.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f)
    ctx.drawImage(piece, 0, 0)
  })
  const { selection, width, height, layers } = docOf(state)
  const movedSelection = selection && rest
    ? selectionOf(drawn(width, height, (ctx) => {
        ctx.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f)
        ctx.drawImage(crop(selection.mask, selection.box), 0, 0)
      }))
    : selection
  edit({
    layers: layers.map((l) => (l.id === layer.id ? { ...layer, text: undefined, canvas, x: box.x, y: box.y, mask: rest ? shiftMask(layer, box) : carried(box) } : l)),
    selection: movedSelection,
  }, moved ? 'Move' : 'Transform')
}
