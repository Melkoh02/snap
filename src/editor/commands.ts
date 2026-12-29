import { boxOf, contentBox, coverDocument, crop, drawn, fromPixels, makeCanvas, scaleCanvas, union } from './canvas'
import { toRgb } from './color'
import { drawLayers, flatten } from './draw'
import { applyFilter, closeFilter, openFilter } from './filtering'
import { FILTERS, type FilterId } from './filters'
import { turnedAt, type Turn } from './geometry'
import { clearLive } from './live'
import { addMask, applyMask, baked, invertMask, maskedLayer, maskSelected, removeMask } from './mask'
import { invert, selectionOf } from './selection'
import { activeLayer, addLayer, changeLayer, edit, newId, newLayer, notify, showDoc, travel, useEditor, whileBusy, type Tool } from './store'
import { drawText } from './text'
import { finishCorners, finishTyping } from './tools'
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
  } else if (session?.kind === 'corners') finishCorners()
}

/** Tools that can't work on a mask, so choosing one goes back to the picture. */
const PICTURE_ONLY = new Set<Tool>(['fill', 'clone', 'heal', 'retouch', 'shape', 'text'])

export function setTool(tool: Tool) {
  settle()
  const { width, height, selection } = get()
  if (PICTURE_ONLY.has(tool)) set({ maskOn: null })
  set({ tool, session: tool === 'crop' && width ? { kind: 'crop', box: selection?.box ?? { x: 0, y: 0, width, height } } : null })
}

export function undo() {
  const { session, typing } = get()
  if (session?.kind === 'corners' && session.points.length > 1) return dropCorner()
  if (session) return cancelSession()
  if (typing) finishTyping()
  travel(-1)
}
/** Take back the last corner of a selection being drawn. */
export function dropCorner() {
  const { session } = get()
  if (session?.kind !== 'corners') return
  if (session.points.length < 2) return cancelSession()
  set({ session: { ...session, points: session.points.slice(0, -1) } })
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
      const mask = layer.mask && { canvas: scaleCanvas(layer.mask.canvas, layer.mask.canvas.width * byX, layer.mask.canvas.height * byY), dx: Math.round(layer.mask.dx * byX), dy: Math.round(layer.mask.dy * byY) }
      if (layer.text && Math.abs(byX / byY - 1) < 0.01) {
        const text = { ...layer.text, size: Math.max(1, layer.text.size * byX) }
        return { x, y, mask, text, canvas: drawText(text) }
      }
      return { x, y, mask, text: undefined, canvas: scaleCanvas(layer.canvas, layer.canvas.width * byX, layer.canvas.height * byY) }
    }, 'Resize picture'))
}

/** Add or remove space around the picture. `at` says where the picture stays: 0 is left or top, 1 is right or bottom. */
export function resizeSpace(width: number, height: number, at: { x: number; y: number }) {
  const doc = get()
  const x = Math.round((width - doc.width) * at.x)
  const y = Math.round((height - doc.height) * at.y)
  changeAll({ width, height }, (l) => ({ x: l.x + x, y: l.y + y }), 'Canvas size')
}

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

/** A layer's picture and mask after turning them around the layer's own frame. */
function turnContents({ canvas, mask }: Layer, turn: Turn): Pick<Layer, 'canvas' | 'mask' | 'text'> {
  const at = mask && turnedAt({ x: mask.dx, y: mask.dy, width: mask.canvas.width, height: mask.canvas.height }, canvas, turn)
  return { text: undefined, canvas: turned(canvas, turn), mask: at && { canvas: turned(mask.canvas, turn), dx: at.x, dy: at.y } }
}

const TURN_NAMES = { right: 'Rotate right', left: 'Rotate left', across: 'Flip across', down: 'Flip down' }

export function turnPicture(turn: Turn) {
  const { width, height } = get()
  const quarter = turn === 'right' || turn === 'left'
  changeAll(quarter ? { width: height, height: width } : { width, height }, (l) => ({ ...turnedAt(boxOf(l), { width, height }, turn), ...turnContents(l, turn) }), TURN_NAMES[turn])
}

export function turnLayer(turn: Turn) {
  const layer = activeLayer()
  if (!layer) return
  const contents = turnContents(layer, turn)
  const { canvas } = contents
  const x = Math.round(layer.x + (layer.canvas.width - canvas.width) / 2)
  const y = Math.round(layer.y + (layer.canvas.height - canvas.height) / 2)
  changeLayer({ ...layer, ...contents, x, y }, TURN_NAMES[turn])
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
  const merged = { ...below, x: box.x, y: box.y, text: undefined, mask: undefined, canvas, opacity: 1, visible: true }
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
  if (layer) edit({ selection: selectionOf(drawn(width, height, (ctx) => ctx.drawImage(baked(layer).canvas, layer.x, layer.y))) }, 'Select contents')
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

const NUDGE = 5
/** Move the selection's edge outwards, or inwards. */
export function growSelection(out: boolean) {
  const { selection, width, height } = get()
  if (!selection) return
  const from = out ? selection : invert(selection)
  if (!from) return
  const wider = selectionOf(drawn(width, height, (ctx) => {
    ctx.drawImage(from.mask, 0, 0)
    for (let i = 0; i < 24; i++) ctx.drawImage(from.mask, Math.round(Math.cos((i * Math.PI) / 12) * NUDGE), Math.round(Math.sin((i * Math.PI) / 12) * NUDGE))
  }))
  edit({ selection: wider && (out ? wider : invert(wider)) }, out ? 'Grow selection' : 'Shrink selection')
}

/** Put a copy of what is selected on its own layer. */
export function selectionToLayer() {
  const { selection } = get()
  const layer = activeLayer()
  if (!layer || !selection) return
  addLayer(newLayer(`${layer.name} part`, lift(baked(layer), selection).piece, selection.box.x, selection.box.y), 'Selection to layer')
  set({ selection: null })
}

let copied: { canvas: Canvas; x: number; y: number } | null = null

export async function copy() {
  const { selection } = get()
  const active = activeLayer()
  if (!active) return
  const layer = baked(active)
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
  const masked = maskedLayer()
  if (selection && masked) maskSelected(masked, true)
  else if (selection && layer) changeLayer(lift(layer, selection).rest, label)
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
  if (maskedLayer()) return maskSelected(layer, false)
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
const hasMask = (doc: Doc) => !!doc.layers.find((l) => l.id === doc.activeId)?.mask
const noMask = (doc: Doc) => !hasMask(doc)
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
        { label: `Grow by ${NUDGE} px`, run: () => growSelection(true), disabled: noSelection },
        { label: `Shrink by ${NUDGE} px`, run: () => growSelection(false), disabled: noSelection },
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
        { label: 'Selection to new layer', run: selectionToLayer, disabled: noSelection },
        { label: 'Merge down', keys: 'Ctrl E', run: mergeDown, disabled: isLowest },
        { label: 'Delete layer', run: () => deleteLayer(), disabled: (doc) => doc.layers.length < 2 },
      ],
      [
        { label: 'Add mask', run: addMask, disabled: hasMask },
        { label: 'Invert mask', run: invertMask, disabled: noMask },
        { label: 'Apply mask', run: applyMask, disabled: noMask },
        { label: 'Remove mask', run: removeMask, disabled: noMask },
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
