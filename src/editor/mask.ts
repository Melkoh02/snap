import { boxOf, context, coverDocument, drawn, makeCanvas, union } from './canvas'
import { activeLayer, changeLayer, edit, useEditor } from './store'
import { transformOf } from './transform'
import type { Placement } from './geometry'
import type { Canvas, Layer } from './types'

const { getState: get, setState: set } = useEditor

/** The active layer, if its mask is what the brush, eraser and gradient change right now. */
export function maskedLayer() {
  const layer = activeLayer()
  return layer?.mask && get().maskOn === layer.id ? layer : null
}

/** A mask as a layer of its own, so the drawing tools can work on it. */
export const asLayer = (layer: Layer): Layer => ({
  ...layer, text: undefined, mask: undefined, canvas: layer.mask!.canvas, x: layer.x + layer.mask!.dx, y: layer.y + layer.mask!.dy,
})
/** The layer with a mask that was changed as a layer of its own. */
export const withMask = (layer: Layer, { canvas, x, y }: Pick<Layer, 'canvas' | 'x' | 'y'>): Layer => ({ ...layer, mask: { canvas, dx: x - layer.x, dy: y - layer.y } })

/** The layer with what its mask hides really gone. */
export function baked(layer: Layer): Layer {
  const { mask } = layer
  if (!mask) return layer
  return {
    ...layer, text: undefined, mask: undefined,
    canvas: drawn(layer.canvas.width, layer.canvas.height, (ctx) => {
      ctx.drawImage(layer.canvas, 0, 0)
      ctx.globalCompositeOperation = 'destination-out'
      ctx.drawImage(mask.canvas, mask.dx, mask.dy)
    }),
  }
}

/** From the pixels of a mask to the document, for a layer whose contents are being transformed as `piece`. */
export function maskMatrix(layer: Layer, piece: Canvas, start: Placement, place: Placement) {
  return transformOf(place, piece).translate(layer.x + layer.mask!.dx - (start.x - piece.width / 2), layer.y + layer.mask!.dy - (start.y - piece.height / 2))
}

/** Hide everything outside the selection, or nothing yet. */
export function addMask() {
  const layer = activeLayer()
  const { width, height, selection } = get()
  if (!layer) return
  if (!layer.mask) {
    const box = union(boxOf(layer), { x: 0, y: 0, width, height })
    const canvas = selection ? drawn(box.width, box.height, (ctx) => {
      ctx.fillRect(0, 0, box.width, box.height)
      ctx.globalCompositeOperation = 'destination-out'
      ctx.drawImage(selection.mask, -box.x, -box.y)
    }) : makeCanvas(box.width, box.height)
    edit({ layers: get().layers.map((l) => (l.id === layer.id ? withMask(layer, { canvas, x: box.x, y: box.y }) : l)), selection: null }, 'Add mask')
  }
  set({ maskOn: layer.id })
}

export function removeMask() {
  const layer = activeLayer()
  if (layer?.mask) changeLayer({ ...layer, mask: undefined }, 'Remove mask')
}

export function applyMask() {
  const layer = activeLayer()
  if (layer?.mask) changeLayer(baked(layer), 'Apply mask')
}

export function invertMask() {
  const layer = activeLayer()
  if (!layer?.mask) return
  const { width, height } = get()
  const base = coverDocument(asLayer(layer), width, height)
  const canvas = drawn(base.canvas.width, base.canvas.height, (ctx) => {
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.globalCompositeOperation = 'destination-out'
    ctx.drawImage(base.canvas, 0, 0)
  })
  changeLayer(withMask(layer, { ...base, canvas }), 'Invert mask')
}

/** Hide what is selected, or bring it back. */
export function maskSelected(layer: Layer, hide: boolean) {
  const { width, height, selection } = get()
  const base = coverDocument(asLayer(layer), width, height)
  const ctx = context(base.canvas)
  ctx.globalCompositeOperation = hide ? 'source-over' : 'destination-out'
  if (selection) ctx.drawImage(selection.mask, -base.x, -base.y)
  else ctx.fillRect(0, 0, base.canvas.width, base.canvas.height)
  changeLayer(withMask(layer, base), hide ? 'Hide' : 'Bring back')
}
