import { coverDocument, fromPixels, mixMasked, pixelsOf, scaleCanvas } from './canvas'
import { filterOf, startValues, type FilterId, type Values } from './filters'
import { clearLive, live, redraw } from './live'
import { activeLayer, changeLayer, notify, useEditor, whileBusy } from './store'
import type { Canvas, Layer } from './types'

/** Previews are worked out on about this many pixels, so sliders keep up. */
const PREVIEW = 700_000

let small: { of: Layer; base: Layer; id: FilterId; canvas: Canvas; mask: Canvas | null; scale: number } | null = null
let asked = 0

/** Effects may reach past the layer's edges, so they get the whole document to work on. */
function roomFor(layer: Layer, id: FilterId) {
  const { width, height } = useEditor.getState()
  return filterOf(id).group === 'effect' ? coverDocument(layer, width, height) : { ...layer, text: undefined }
}

function run(canvas: Canvas, id: FilterId, values: Values, scale: number): Canvas {
  const image = pixelsOf(canvas)
  filterOf(id).run(image, values, scale)
  return fromPixels(image)
}

export function openFilter(id: FilterId) {
  const layer = activeLayer()
  if (!layer?.visible) return notify(layer ? 'This layer is hidden. Show it to change it.' : 'Choose a layer first.')
  if (!filterOf(id).params.length) return applyFilter(id, {})
  useEditor.setState({ maskOn: null, session: { kind: 'filter', id, values: startValues(id) } })
  previewFilter()
}

export function changeFilter(values: Values) {
  const { session } = useEditor.getState()
  if (session?.kind !== 'filter') return
  useEditor.setState({ session: { ...session, values: { ...session.values, ...values } } })
  previewFilter()
}

function previewFilter() {
  cancelAnimationFrame(asked)
  asked = requestAnimationFrame(() => {
    const { session, layers, selection } = useEditor.getState()
    const layer = activeLayer()
    if (session?.kind !== 'filter' || !layer) return
    if (small?.of !== layer || small.id !== session.id) {
      const base = roomFor(layer, session.id)
      const scale = Math.min(1, Math.sqrt(PREVIEW / (base.canvas.width * base.canvas.height)))
      const shrink = (canvas: Canvas) => (scale < 1 ? scaleCanvas(canvas, canvas.width * scale, canvas.height * scale) : canvas)
      small = { of: layer, base, id: session.id, canvas: shrink(base.canvas), mask: selection && shrink(selection.mask), scale }
    }
    const { base, canvas, mask, scale } = small
    let result = run(canvas, session.id, session.values, scale)
    if (mask) result = mixMasked(canvas, result, mask, -base.x * scale, -base.y * scale)
    const size = { width: base.canvas.width, height: base.canvas.height }
    live.layers = layers.map((l) => (l.id === layer.id ? { ...base, canvas: result, size } : l))
    redraw()
  })
}

export function closeFilter() {
  cancelAnimationFrame(asked)
  small = null
  useEditor.setState({ session: null })
  clearLive()
}

export function applyFilter(id: FilterId, values: Values) {
  return whileBusy('Applying…', () => {
    const { selection } = useEditor.getState()
    const layer = activeLayer()
    if (!layer) return
    const base = roomFor(layer, id)
    let canvas = run(base.canvas, id, values, 1)
    if (selection) canvas = mixMasked(base.canvas, canvas, selection.mask, -base.x, -base.y)
    changeLayer({ ...base, canvas }, filterOf(id).name)
  }).finally(closeFilter)
}
