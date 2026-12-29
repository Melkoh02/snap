import { boxOf, contentBox, coverDocument, crop, drawn, fromPixels, makeCanvas, scaleCanvas, union } from './canvas'
import { toRgb } from './color'
import { drawLayers, flatten } from './draw'
import { applyFilter, closeFilter, openFilter } from './filtering'
import { FILTERS, type FilterId } from './filters'
import { clearLive } from './live'
import { invert, selectionOf } from './selection'
import { activeLayer, addLayer, changeLayer, edit, newId, newLayer, notify, showDoc, travel, useEditor, whileBusy, type Tool } from './store'
import { drawText } from './text'
import { finishTyping } from './tools'
import { applyTransform, lift } from './transform'
import type { Box, Canvas, Doc, Layer } from './types'

const { getState: get, setState: set } = useEditor

/** Finish whatever is half done: keep a transform or typed text, and drop the rest. */
export function settle() {
  finishTyping()
  const { session } = get()
  if (session?.kind === 'transform') applyTransform(session)
  else if (session) cancelSession()
}

export function cancelSession() {
  const { session, tool } = get()
  if (session?.kind === 'filter') return closeFilter()
  set({ session: null, tool: tool === 'crop' ? 'move' : tool })
  clearLive()
}

export function applySession() {
  const { session } = get()
  if (session?.kind === 'transform') applyTransform(session)
  else if (session?.kind === 'filter') return applyFilter(session.id, session.values)
  else if (session?.kind === 'crop') {
    set({ session: null, tool: 'move' })
    cropTo(session.box)
  }
}

export function setTool(tool: Tool) {
  settle()
  const { width, height, selection } = get()
  set({ tool, session: tool === 'crop' && width ? { kind: 'crop', box: selection?.box ?? { x: 0, y: 0, width, height } } : null })
}

export function undo() {
  const { session, typing } = get()
  if (session) return cancelSession()
  if (typing) finishTyping()
  travel(-1)
}
export function redo() {
  if (!get().session) travel(1)
}

/* Documents */

export function newDocument(width: number, height: number, color: string | null) {
  const canvas = drawn(width, height, (ctx) => {
    if (!color) return
    ctx.fillStyle = color
    ctx.fillRect(0, 0, width, height)
  })
  const layer = newLayer('Background', canvas)
  showDoc({ width, height, layers: [layer], activeId: layer.id }, 'Untitled', 'New picture')
}

/** Change every layer, and the document around them, at once. */
function changeAll(size: { width: number; height: number }, change: (layer: Layer) => Partial<Layer>, label: string) {
  edit({ ...size, layers: get().layers.map((l) => ({ ...l, ...change(l) })), selection: null }, label)
  set({ view: null })
}

export function cropTo(box: Box) {
  const { width, height } = get()
  if (box.x === 0 && box.y === 0 && box.width === width && box.height === height) return
  changeAll({ width: box.width, height: box.height }, (l) => ({ x: l.x - box.x, y: l.y - box.y }), 'Crop')
}

export function resizePicture(width: number, height: number) {
  const doc = get()
  const byX = width / doc.width
  const byY = height / doc.height
  return whileBusy('Resizing…', () =>
    changeAll({ width, height }, (layer) => {
      const x = Math.round(layer.x * byX)
      const y = Math.round(layer.y * byY)
      if (layer.text && Math.abs(byX / byY - 1) < 0.01) {
        const text = { ...layer.text, size: Math.max(1, layer.text.size * byX) }
        return { x, y, text, canvas: drawText(text) }
      }
      return { x, y, text: undefined, canvas: scaleCanvas(layer.canvas, layer.canvas.width * byX, layer.canvas.height * byY) }
    }, 'Resize picture'))
}

/** Add or remove space around the picture. `at` says where the picture stays: 0 is left or top, 1 is right or bottom. */
export function resizeSpace(width: number, height: number, at: { x: number; y: number }) {
  const doc = get()
  const x = Math.round((width - doc.width) * at.x)
  const y = Math.round((height - doc.height) * at.y)
  changeAll({ width, height }, (l) => ({ x: l.x + x, y: l.y + y }), 'Canvas size')
}

type Turn = 'right' | 'left' | 'across' | 'down'

function turned(source: Canvas, turn: Turn): Canvas {
  const { width, height } = source
  const quarter = turn === 'right' || turn === 'left'
  return drawn(quarter ? height : width, quarter ? width : height, (ctx) => {
    if (turn === 'right') ctx.setTransform(0, 1, -1, 0, height, 0)
    if (turn === 'left') ctx.setTransform(0, -1, 1, 0, 0, width)
    if (turn === 'across') ctx.setTransform(-1, 0, 0, 1, width, 0)
    if (turn === 'down') ctx.setTransform(1, 0, 0, -1, 0, height)
    ctx.drawImage(source, 0, 0)
  })
}

const TURN_NAMES = { right: 'Rotate right', left: 'Rotate left', across: 'Flip across', down: 'Flip down' }

export function turnPicture(turn: Turn) {
  const { width, height } = get()
  const quarter = turn === 'right' || turn === 'left'
  changeAll(quarter ? { width: height, height: width } : { width, height }, (l) => {
    const box = boxOf(l)
    const right = width - box.x - box.width
    const below = height - box.y - box.height
    const at = { right: { x: below, y: box.x }, left: { x: box.y, y: right }, across: { x: right, y: box.y }, down: { x: box.x, y: below } }[turn]
    return { ...at, text: undefined, canvas: turned(l.canvas, turn) }
  }, TURN_NAMES[turn])
}

export function turnLayer(turn: Turn) {
  const layer = activeLayer()
  if (!layer) return
  const canvas = turned(layer.canvas, turn)
  const x = Math.round(layer.x + (layer.canvas.width - canvas.width) / 2)
  const y = Math.round(layer.y + (layer.canvas.height - canvas.height) / 2)
  changeLayer({ ...layer, x, y, canvas, text: undefined }, TURN_NAMES[turn])
}

/* Layers */

const freeName = () => {
  const names = new Set(get().layers.map((l) => l.name))
  let n = get().layers.length
  while (names.has(`Layer ${n}`)) n++
  return `Layer ${n}`
}

export const addEmptyLayer = () => addLayer(newLayer(freeName(), makeCanvas(get().width, get().height)), 'New layer')

export function duplicateLayer() {
  const layer = activeLayer()
  if (layer) addLayer({ ...layer, id: newId(), name: `${layer.name} copy` }, 'Duplicate layer')
}

export function deleteLayer(id = get().activeId) {
  const { layers } = get()
  const at = layers.findIndex((l) => l.id === id)
  if (at < 0) return
  if (layers.length === 1) return notify('A picture needs at least one layer.')
  const left = layers.toSpliced(at, 1)
  edit({ layers: left, activeId: left[Math.max(0, at - 1)].id }, 'Delete layer')
}

export function moveLayer(id: string, to: number, key: string | null = null) {
  const { layers } = get()
  const from = layers.findIndex((l) => l.id === id)
  if (from < 0 || to < 0 || to >= layers.length || to === from) return
  edit({ layers: layers.toSpliced(from, 1).toSpliced(to, 0, layers[from]) }, 'Reorder layers', key)
}

export function mergeDown() {
  const { layers, activeId } = get()
  const at = layers.findIndex((l) => l.id === activeId)
  if (at < 1) return
  const below = layers[at - 1]
  const box = union(boxOf(below), boxOf(layers[at]))
  const canvas = drawn(box.width, box.height, (ctx) => {
    ctx.translate(-box.x, -box.y)
    drawLayers(ctx, [{ ...below, blend: 'source-over', visible: true }, layers[at]])
  })
  const merged = { ...below, x: box.x, y: box.y, text: undefined, canvas, opacity: 1, visible: true }
  edit({ layers: layers.toSpliced(at - 1, 2, merged), activeId: below.id }, 'Merge down')
}

export function flattenPicture() {
  const layer = newLayer('Background', flatten(get()))
  edit({ layers: [layer], activeId: layer.id }, 'Flatten')
}

export function centreLayer() {
  const layer = activeLayer()
  const box = layer && contentBox(layer)
  if (!box) return
  const { width, height } = get()
  changeLayer({ ...layer, x: layer.x + Math.round((width - box.width) / 2 - box.x), y: layer.y + Math.round((height - box.height) / 2 - box.y) }, 'Centre')
}

export function nudge(dx: number, dy: number) {
  const layer = activeLayer()
  const { session } = get()
  if (session?.kind === 'transform') return set({ session: { ...session, place: { ...session.place, x: session.place.x + dx, y: session.place.y + dy } } })
  if (layer) changeLayer({ ...layer, x: layer.x + dx, y: layer.y + dy }, 'Move', `nudge:${layer.id}`)
}

/* Selection and clipboard */

const everything = () => {
  const { width, height } = get()
  return drawn(width, height, (ctx) => ctx.fillRect(0, 0, width, height))
}
export const selectAll = () => edit({ selection: selectionOf(everything()) }, 'Select all')
export const deselect = () => get().selection && edit({ selection: null }, 'Deselect')
export function invertSelection() {
  const { selection } = get()
  if (selection) edit({ selection: invert(selection) }, 'Invert selection')
  else selectAll()
}
export function selectContents() {
  const layer = activeLayer()
  const { width, height } = get()
  if (layer) edit({ selection: selectionOf(drawn(width, height, (ctx) => ctx.drawImage(layer.canvas, layer.x, layer.y))) }, 'Select contents')
}

/** Soften a selection's edge. */
export function feather(radius: number) {
  const { selection } = get()
  if (!selection) return
  const { width, height } = selection.mask
  const image = selection.mask.getContext('2d')!.getImageData(0, 0, width, height)
  FILTERS.blur.run(image, { radius }, 1)
  edit({ selection: selectionOf(fromPixels(image)) }, 'Soften edge')
}

let copied: { canvas: Canvas; x: number; y: number } | null = null

export async function copy() {
  const { selection } = get()
  const layer = activeLayer()
  if (!layer) return
  const box = selection?.box ?? contentBox(layer)
  if (!box) return notify('There is nothing here to copy.')
  copied = { canvas: selection ? lift(layer, selection).piece : crop(layer.canvas, { ...box, x: box.x - layer.x, y: box.y - layer.y }), x: box.x, y: box.y }
  const { canvas } = copied
  // Other programs can have it too, where the browser allows that.
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Promise((done) => canvas.toBlob((blob) => done(blob!))) })])
  } catch {
    // It can still be pasted here.
  }
}

export function clearSelected(label = 'Delete') {
  const { selection } = get()
  const layer = activeLayer()
  if (selection && layer) changeLayer(lift(layer, selection).rest, label)
  else if (!selection) deleteLayer()
}

export function cut() {
  if (!get().selection) selectContents()
  copy()
  clearSelected('Cut')
}

/** Paste what was copied here. Pictures from elsewhere arrive through the browser's paste event. */
export function pasteCopied(size?: { width: number; height: number }): boolean {
  if (!copied || (size && (size.width !== copied.canvas.width || size.height !== copied.canvas.height))) return false
  settle()
  addLayer(newLayer('Pasted', copied.canvas, copied.x, copied.y), 'Paste')
  set({ selection: null })
  return true
}

export function fillSelection() {
  const { selection, primary, width, height } = get()
  const layer = activeLayer()
  if (!layer) return
  const base = coverDocument(layer, width, height)
  const paint = drawn(width, height, (ctx) => {
    const [r, g, b] = toRgb(primary)
    ctx.fillStyle = `rgb(${r} ${g} ${b})`
    ctx.fillRect(0, 0, width, height)
    ctx.globalCompositeOperation = 'destination-in'
    if (selection) ctx.drawImage(selection.mask, 0, 0)
  })
  base.canvas.getContext('2d')!.drawImage(paint, -base.x, -base.y)
  changeLayer(base, 'Fill')
}

/* Menus */

export type Command = { label: string; keys?: string; run: () => void; disabled?: (doc: Doc) => boolean }
const noSelection = (doc: Doc) => !doc.selection
const isLowest = (doc: Doc) => doc.layers[0]?.id === doc.activeId
const open = (kind: 'resize' | 'canvas') => () => set({ session: { kind } })
const filters = (group: 'adjust' | 'effect') =>
  Object.entries(FILTERS).filter(([, f]) => f.group === group).map(([id, f]): Command => ({
    label: f.params.length ? `${f.name}…` : f.name, run: () => openFilter(id as FilterId),
  }))

/** Each menu is a list of groups. */
export const MENUS: { name: string; groups: Command[][] }[] = [
  {
    name: 'Edit',
    groups: [
      [
        { label: 'Cut', keys: 'Ctrl X', run: cut },
        { label: 'Copy', keys: 'Ctrl C', run: copy },
        { label: 'Paste', keys: 'Ctrl V', run: () => pasteCopied() || notify('Copy something first. For a picture from elsewhere, press Ctrl+V.') },
        { label: 'Delete', keys: 'Del', run: () => clearSelected() },
        { label: 'Fill with colour', keys: 'Shift F', run: fillSelection },
      ],
      [
        { label: 'Select all', keys: 'Ctrl A', run: selectAll },
        { label: 'Select layer contents', run: selectContents },
        { label: 'Invert selection', keys: 'Ctrl I', run: invertSelection },
        { label: 'Soften selection edge', run: () => feather(8), disabled: noSelection },
        { label: 'Deselect', keys: 'Ctrl D', run: () => void deselect(), disabled: noSelection },
      ],
    ],
  },
  {
    name: 'Image',
    groups: [
      [
        { label: 'Resize picture…', run: open('resize') },
        { label: 'Canvas size…', run: open('canvas') },
        { label: 'Crop to selection', run: () => cropTo(get().selection!.box), disabled: noSelection },
      ],
      (['right', 'left', 'across', 'down'] as const).map((turn) => ({ label: TURN_NAMES[turn], run: () => turnPicture(turn) })),
      [{ label: 'Flatten layers', run: flattenPicture, disabled: (doc) => doc.layers.length < 2 }],
    ],
  },
  {
    name: 'Layer',
    groups: [
      [
        { label: 'New layer', keys: 'Ctrl Shift N', run: addEmptyLayer },
        { label: 'Duplicate', keys: 'Ctrl J', run: duplicateLayer },
        { label: 'Merge down', keys: 'Ctrl E', run: mergeDown, disabled: isLowest },
        { label: 'Delete layer', run: () => deleteLayer(), disabled: (doc) => doc.layers.length < 2 },
      ],
      [
        { label: 'Centre on canvas', run: centreLayer },
        ...(['right', 'left', 'across', 'down'] as const).map((turn) => ({ label: TURN_NAMES[turn], run: () => turnLayer(turn) })),
      ],
    ],
  },
  { name: 'Adjust', groups: [filters('adjust')] },
  { name: 'Effects', groups: [filters('effect')] },
]
