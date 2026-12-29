import { boxOf, contentBox, context, coverDocument, drawn, mixMasked, pixelsOf, shiftMask } from './canvas'
import { toHex, toRgb } from './color'
import { flatten, frameNow, turnHandle } from './draw'
import { flood } from './flood'
import { boxBetween, HANDLES, isOn, pointOn, resize, resizeBox, type Handle } from './geometry'
import { clearLive, live, redraw } from './live'
import { asLayer, maskedLayer, withMask } from './mask'
import { combine, maskCanvas, selectionOf, type SelectMode } from './selection'
import { isLine, shapePath } from './shapes'
import { activeLayer, addLayer, changeLayer, edit, isBrush, newLayer, notify, setOptions, useEditor, type Options, type Session } from './store'
import { startStroke, setCloneSource } from './stroke'
import { LINE_HEIGHT, drawText, paddingOf } from './text'
import { startTransform } from './transform'
import type { Box, Canvas, Doc, Point, TextStyle } from './types'
import { currentView } from './view'

export type Press = { p: Point; shift: boolean; alt: boolean; pressure: number; touch: boolean }
/** What follows a press until the pointer lifts. */
export type Gesture = { move: (press: Press) => void; up: (press: Press) => void; cancel: () => void }

const { getState: get, setState: set } = useEditor
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
/** A few screen pixels, as a distance on the document. */
const reach = (press: Press, pixels: number) => (press.touch ? pixels * 1.8 : pixels) / currentView().zoom
const whole = (box: Box): Box => {
  const x = Math.round(box.x)
  const y = Math.round(box.y)
  return { x, y, width: Math.round(box.x + box.width) - x, height: Math.round(box.y + box.height) - y }
}
const handleAt = (press: Press, handles: Point[]): Handle | null => {
  const near = handles.map((h, i) => ({ i, away: distance(h, press.p) })).sort((a, b) => a.away - b.away)[0]
  return near.away <= reach(press, 11) ? HANDLES[near.i] : null
}

export function startGesture(press: Press): Gesture | null {
  const { tool } = get()
  if (tool === 'mark') return markSelection(press)
  if (isBrush(tool)) {
    if (tool === 'clone' && press.alt) {
      setCloneSource(press.p)
      redraw()
      return null
    }
    if (tool === 'brush' && press.alt) return pick(press)
    const stroke = startStroke(tool, press.p, press.pressure, press.shift)
    return stroke && { ...stroke, move: ({ p, pressure }) => stroke.move(p, pressure) }
  }
  const tools = { move, select, lasso: select, wand, crop: cropping, picker: pick, fill, gradient, shape, text, hand: () => null }
  return tools[tool](press)
}

function move(press: Press): Gesture | null {
  const frame = frameNow()
  const zoom = currentView().zoom
  const from = press.p
  if (frame) {
    const handle = handleAt(press, HANDLES.map((h) => pointOn(frame.place, frame.size, h)))
    const turning = distance(turnHandle(frame.place, frame.size, zoom), from) <= reach(press, 12)
    if (handle || turning) {
      const session = currentTransform()
      if (!session) return null
      const { place, piece } = session
      const startAngle = Math.atan2(from.y - place.y, from.x - place.x)
      return {
        move: ({ p, shift }) => {
          if (handle) return set({ session: { ...session, place: resize(place, piece, handle, p, !shift) } })
          let turn = place.turn + Math.atan2(p.y - place.y, p.x - place.x) - startAngle
          if (shift) turn = (Math.round(turn / (Math.PI / 12)) * Math.PI) / 12
          set({ session: { ...session, place: { ...place, turn } } })
        },
        up: () => {},
        cancel: () => set({ session }),
      }
    }
  }
  const { session, selection } = get()
  const layer = activeLayer()
  if (session?.kind === 'transform' || (selection && layer?.visible)) {
    let current: (Session & { kind: 'transform' }) | null = null
    return {
      move: ({ p }) => {
        current ??= currentTransform()
        if (current) set({ session: { ...current, place: { ...current.place, x: current.place.x + p.x - from.x, y: current.place.y + p.y - from.y } } })
      },
      up: () => {},
      cancel: () => current && set({ session: current }),
    }
  }
  let started = false
  return {
    move: ({ p }) => {
      started ||= distance(p, from) * zoom > 3
      if (!started || !layer) return
      live.layers = get().layers.map((l) => (l.id === layer.id ? { ...l, x: Math.round(l.x + p.x - from.x), y: Math.round(l.y + p.y - from.y) } : l))
      redraw()
    },
    up: () => {
      const moved = live.layers?.find((l) => l.id === layer?.id)
      if (moved) changeLayer(moved, 'Move')
      else if (!started) pickLayer(from)
      clearLive()
    },
    cancel: clearLive,
  }
}

const currentTransform = () => {
  const { session } = get()
  return session?.kind === 'transform' ? session : startTransform()
}

/** Make the topmost layer with something at this point the active one. */
function pickLayer({ x, y }: Point) {
  const solid = (canvas: Canvas, left: number, top: number) => context(canvas).getImageData(Math.floor(x - left), Math.floor(y - top), 1, 1).data[3]
  const hit = get().layers.findLast((l) => l.visible && solid(l.canvas, l.x, l.y) > 20 && !(l.mask && solid(l.mask.canvas, l.x + l.mask.dx, l.y + l.mask.dy) > 235))
  if (hit) set({ activeId: hit.id })
}

const modeOf = ({ shift, alt }: Press): SelectMode => (shift && alt ? 'intersect' : shift ? 'add' : alt ? 'subtract' : get().options.selectMode)

function select(press: Press): Gesture {
  const { width, height, selection, tool, options } = get()
  if (tool === 'lasso' && options.lasso === 'corners') return corner(press)
  const mode = modeOf(press)
  const from = press.p
  const zoom = currentView().zoom
  const inside = mode === 'replace' && selection && context(selection.mask).getImageData(Math.floor(from.x), Math.floor(from.y), 1, 1).data[3] > 127
  if (inside) return moveSelection(from)

  const points = [from]
  let far = false
  const pathTo = ({ p, shift }: Press) => {
    const path = new Path2D()
    if (tool === 'lasso') {
      if (distance(points.at(-1)!, p) * zoom >= 2) points.push(p)
      for (const point of points) path.lineTo(point.x, point.y)
      path.closePath()
      return path
    }
    // Shift adds to a selection when it is held first, and keeps the sides equal when pressed later.
    const box = whole(boxBetween(from, p, shift && !press.shift ? 1 : 0))
    if (options.selectShape === 'ellipse') path.ellipse(box.x + box.width / 2, box.y + box.height / 2, box.width / 2, box.height / 2, 0, 0, Math.PI * 2)
    else path.rect(box.x, box.y, box.width, box.height)
    return path
  }
  return {
    move: (now) => {
      far ||= distance(now.p, from) * zoom > 3
      if (far) live.draft = pathTo(now)
      redraw()
    },
    up: () => {
      const path = live.draft
      if (path) {
        const mask = drawn(width, height, (ctx) => ctx.fill(path))
        edit({ selection: combine(selection, mask, mode) }, 'Select')
      } else if (selection && mode === 'replace') edit({ selection: null }, 'Deselect')
      clearLive()
    },
    cancel: clearLive,
  }
}

/** Place one more corner, or finish at the first one or with a double click. */
function corner(press: Press): Gesture {
  const { session } = get()
  const before = session?.kind === 'corners' ? session : null
  const points = before?.points ?? []
  const mode = before?.mode ?? modeOf(press)
  const show = (p: Point) => set({ session: { kind: 'corners', mode, points: [...points, p] } })
  const near = (p: Point | undefined) => !!p && distance(p, press.p) <= reach(press, 8)
  const done = points.length > 2 && (near(points[0]) || near(points.at(-1)))
  if (!done && !near(points.at(-1))) show(press.p)
  return {
    move: ({ p }) => !done && show(p),
    up: () => done && finishCorners(),
    cancel: () => set({ session: before }),
  }
}

export function finishCorners() {
  const { session, width, height, selection } = get()
  if (session?.kind !== 'corners') return
  const { points, mode } = session
  set({ session: null })
  if (points.length < 3) return
  const mask = drawn(width, height, (ctx) => {
    for (const point of points) ctx.lineTo(point.x, point.y)
    ctx.fill()
  })
  edit({ selection: combine(selection, mask, mode) }, 'Select')
}

/** Paint over what should be selected. */
function markSelection(press: Press): Gesture {
  const { width, height, selection, options } = get()
  const { size } = options.brushes.mark
  const mode = press.alt || (!press.shift && options.selectMode === 'subtract') ? 'subtract' : 'add'
  const path = new Path2D()
  path.moveTo(press.p.x, press.p.y)
  // A line to the same place still leaves a round dot.
  path.lineTo(press.p.x, press.p.y)
  live.marked = { path, size }
  redraw()
  return {
    move: ({ p }) => {
      path.lineTo(p.x, p.y)
      redraw()
    },
    up: () => {
      const mask = drawn(width, height, (ctx) => {
        ctx.lineWidth = size
        ctx.lineCap = ctx.lineJoin = 'round'
        ctx.stroke(path)
      })
      edit({ selection: combine(selection, mask, mode) }, 'Select')
      clearLive()
    },
    cancel: clearLive,
  }
}

/** Drag the outline somewhere else, without what is in it. */
function moveSelection(from: Point): Gesture {
  const { selection, width, height } = get()
  const { outline, mask } = selection!
  let by = { x: 0, y: 0 }
  return {
    move: ({ p }) => {
      by = { x: Math.round(p.x - from.x), y: Math.round(p.y - from.y) }
      live.draft = new Path2D()
      live.draft.addPath(outline, new DOMMatrix().translate(by.x, by.y))
      redraw()
    },
    up: () => {
      if (by.x || by.y) edit({ selection: selectionOf(drawn(width, height, (ctx) => ctx.drawImage(mask, by.x, by.y))) }, 'Move selection')
      else edit({ selection: null }, 'Deselect')
      clearLive()
    },
    cancel: clearLive,
  }
}

/** The picture a tool looks at for colours: this layer, or all of them. */
function seen(): Canvas | null {
  const { options, width, height, layers } = get()
  if (options.allLayers) return flatten({ width, height, layers })
  const layer = activeLayer()
  return layer ? drawn(width, height, (ctx) => ctx.drawImage(layer.canvas, layer.x, layer.y)) : null
}

function matching({ x, y }: Point): Uint8Array | null {
  const { options, width, height } = get()
  const picture = seen()
  if (!picture || x < 0 || y < 0 || x >= width || y >= height) return null
  return flood(pixelsOf(picture), Math.floor(x), Math.floor(y), options.tolerance / 100, options.connected)
}

function wand(press: Press): null {
  const { width, height, selection } = get()
  const matches = matching(press.p)
  if (matches) edit({ selection: combine(selection, maskCanvas(matches, width, height), modeOf(press)) }, 'Select by colour')
  return null
}

/** The active layer, if it can be drawn on right now. */
function paintable() {
  const layer = activeLayer()
  if (layer && !layer.visible) notify('This layer is hidden. Show it to draw on it.')
  return layer?.visible ? layer : null
}

function fill({ p }: Press): null {
  const { width, height, selection, primary } = get()
  const layer = paintable()
  const matches = layer && matching(p)
  if (!layer || !matches) return null
  const paint = drawn(width, height, (ctx) => {
    ctx.drawImage(maskCanvas(matches, width, height, toRgb(primary)), 0, 0)
    ctx.globalCompositeOperation = 'destination-in'
    if (selection) ctx.drawImage(selection.mask, 0, 0)
  })
  const base = coverDocument(layer, width, height)
  context(base.canvas).drawImage(paint, -base.x, -base.y)
  changeLayer(base, 'Fill')
  return null
}

function gradient({ p: from }: Press): Gesture | null {
  const { width, height, selection, primary, secondary, options, layers } = get()
  const layer = paintable()
  if (!layer) return null
  const masked = maskedLayer()
  const base = coverDocument(masked ? asLayer(masked) : layer, width, height)
  const finished = (canvas: Canvas) => (masked ? withMask(masked, { ...base, canvas }) : { ...base, canvas })
  const paint = (to: Point) => {
    const over = drawn(base.canvas.width, base.canvas.height, (ctx) => {
      if (!masked) ctx.drawImage(base.canvas, 0, 0)
      ctx.translate(-base.x, -base.y)
      const colours = options.gradient === 'linear'
        ? ctx.createLinearGradient(from.x, from.y, to.x, to.y)
        : ctx.createRadialGradient(from.x, from.y, 0, from.x, from.y, Math.max(1, distance(from, to)))
      colours.addColorStop(0, masked ? '#00000000' : primary)
      colours.addColorStop(1, masked ? '#000000' : options.gradientTo === 'clear' ? primary + '00' : secondary)
      ctx.fillStyle = colours
      ctx.fillRect(0, 0, width, height)
    })
    return selection ? mixMasked(base.canvas, over, selection.mask, -base.x, -base.y) : over
  }
  let result: Canvas | null = null
  return {
    move: ({ p }) => {
      if (distance(p, from) < 1) return
      result = paint(p)
      live.layers = layers.map((l) => (l.id === layer.id ? finished(result!) : l))
      live.draft = new Path2D()
      live.draft.moveTo(from.x, from.y)
      live.draft.lineTo(p.x, p.y)
      redraw()
    },
    up: () => {
      if (result) changeLayer(finished(result), masked ? 'Fade' : 'Gradient')
      clearLive()
    },
    cancel: clearLive,
  }
}

const SHAPE_NAMES = { rectangle: 'Rectangle', rounded: 'Rounded rectangle', ellipse: 'Ellipse', triangle: 'Triangle', star: 'Star', line: 'Line', arrow: 'Arrow' }

/** Each shape gets its own layer, so it can still be moved and resized. */
function shape({ p: from }: Press): Gesture {
  const { options, primary, layers, activeId, width, height } = get()
  const { shape: kind, shapeLine, shapeFilled } = options
  const lined = isLine(kind) || !shapeFilled
  const draw = (to: Point, even: boolean) => {
    const path = shapePath(kind, from, to, even, shapeLine)
    return drawn(width, height, (ctx) => {
      ctx.fillStyle = ctx.strokeStyle = primary
      ctx.lineWidth = shapeLine
      ctx.lineCap = 'round'
      ctx.lineJoin = kind === 'rounded' || isLine(kind) ? 'round' : 'miter'
      if (lined) ctx.stroke(path)
      else ctx.fill(path)
    })
  }
  let result: Canvas | null = null
  return {
    move: ({ p, shift }) => {
      if (distance(p, from) < 1) return
      result = draw(p, shift)
      const at = layers.findIndex((l) => l.id === activeId) + 1 || layers.length
      live.layers = layers.toSpliced(at, 0, newLayer('', result))
      redraw()
    },
    up: () => {
      const full = result && newLayer(SHAPE_NAMES[kind], result)
      const box = full && contentBox(full)
      if (box) addLayer({ ...full, x: box.x, y: box.y, canvas: drawn(box.width, box.height, (ctx) => ctx.drawImage(full.canvas, -box.x, -box.y)) }, 'Shape')
      clearLive()
    },
    cancel: clearLive,
  }
}

function pick(press: Press): Gesture {
  const picture = flatten(get() as Doc)
  const read = ({ p, alt }: Press) => {
    const [r, g, b, a] = context(picture).getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data
    if (!a) return
    const color = toHex(r, g, b)
    // Alt is what turns the brush into a picker, so there it still means the main colour.
    set(alt && get().tool === 'picker' ? { secondary: color } : { primary: color })
  }
  read(press)
  return { move: read, up: () => {}, cancel: () => {} }
}

function cropping(press: Press): Gesture | null {
  const { session, options } = get()
  if (session?.kind !== 'crop') return null
  const { box } = session
  const from = press.p
  const handle = handleAt(press, HANDLES.map((h) => ({ x: box.x + (box.width * (h.x + 1)) / 2, y: box.y + (box.height * (h.y + 1)) / 2 })))
  const inside = isOn({ x: box.x + box.width / 2, y: box.y + box.height / 2, scaleX: 1, scaleY: 1, turn: 0 }, box, from)
  const show = (next: Box) => {
    const rounded = whole(next)
    set({ session: { kind: 'crop', box: { ...rounded, width: Math.max(1, rounded.width), height: Math.max(1, rounded.height) } } })
  }
  return {
    move: ({ p }) => {
      if (handle) show(resizeBox(box, handle, p, options.cropRatio))
      else if (inside) show({ ...box, x: box.x + p.x - from.x, y: box.y + p.y - from.y })
      else if (distance(p, from) > reach(press, 4)) show(boxBetween(from, p, options.cropRatio))
    },
    up: () => {},
    cancel: () => set({ session }),
  }
}

/** Click some text to edit it, or anywhere else to write there. */
function text({ p }: Press): null {
  const { layers, options, primary, typing } = get()
  if (typing) {
    finishTyping()
    return null
  }
  const hit = layers.findLast((l) => {
    const box = boxOf(l)
    return l.text && l.visible && p.x >= box.x && p.y >= box.y && p.x < box.x + box.width && p.y < box.y + box.height
  })
  if (hit) {
    const { font, size, bold, italic, align, color } = hit.text!
    setOptions({ font, fontSize: size, bold, italic, align })
    set({ activeId: hit.id, typing: hit.id, primary: color })
    return null
  }
  const style = { text: '', font: options.font, size: options.fontSize, bold: options.bold, italic: options.italic, align: options.align, color: primary }
  const canvas = drawText(style)
  const across = { left: paddingOf(style), center: canvas.width / 2, right: canvas.width - paddingOf(style) }[style.align]
  const layer = { ...newLayer('Text', canvas, Math.round(p.x - across), Math.round(p.y - paddingOf(style) - (style.size * LINE_HEIGHT) / 2)), text: style }
  addLayer(layer, 'Text', `text:${layer.id}`)
  set({ typing: layer.id })
  return null
}

export function finishTyping() {
  const { typing, layers } = get()
  if (!typing) return
  set({ typing: null })
  const layer = layers.find((l) => l.id === typing)
  if (!layer?.text?.text.trim()) edit({ layers: layers.filter((l) => l.id !== typing), activeId: layers.at(-2)?.id ?? null }, 'Text', `text:${typing}`)
  set({ editKey: null })
}

/** Change how text looks, both the active text layer and what is written next. */
export function restyle(style: Partial<TextStyle>) {
  const { layers, activeId } = get()
  const { text: _, color: __, size, ...rest } = style as TextStyle
  const options: Partial<Options> = { ...rest, ...(size && { fontSize: size }) }
  setOptions(options)
  const layer = layers.find((l) => l.id === activeId)
  if (!layer?.text) return
  const text = { ...layer.text, ...style }
  const canvas = drawText(text)
  // Text grows away from the side it is aligned to.
  const part = { left: 0, center: 0.5, right: 1 }[text.align]
  const inner = (width: number, of: TextStyle) => width - paddingOf(of) * 2
  const x = layer.x + paddingOf(layer.text) - paddingOf(text) + part * (inner(layer.canvas.width, layer.text) - inner(canvas.width, text))
  const to = { x: Math.round(x), y: layer.y }
  changeLayer({ ...layer, ...to, mask: shiftMask(layer, to), text, canvas, name: text.text.trim().split('\n')[0].slice(0, 40) || 'Text' }, 'Text', `text:${layer.id}`)
}
