import { drawn, makeCanvas, context, contentBox } from './canvas'
import { HANDLES, placeAt, pointOn, type Placement } from './geometry'
import { live, type Drawn } from './live'
import { calm, easeOut, elastic } from './motion'
import { maskMatrix } from './mask'
import { isBrush, useEditor } from './store'
import { transformOf } from './transform'
import type { Box, Canvas, Doc } from './types'
import { viewOf } from './view'

type Ctx = CanvasRenderingContext2D

let scratch: Canvas | null = null

/** One layer without what its mask hides, on a canvas like the one `ctx` draws on. */
function drawMasked(ctx: Ctx, layer: Drawn): Canvas {
  scratch ??= makeCanvas(1, 1)
  const { width, height } = ctx.canvas
  if (scratch.width !== width || scratch.height !== height) Object.assign(scratch, { width, height })
  const own = context(scratch)
  own.setTransform(1, 0, 0, 1, 0, 0)
  own.clearRect(0, 0, width, height)
  own.setTransform(ctx.getTransform())
  own.imageSmoothingEnabled = ctx.imageSmoothingEnabled
  own.imageSmoothingQuality = ctx.imageSmoothingQuality
  drawLayers(own, [{ ...layer, mask: undefined, opacity: 1, blend: 'source-over' }])
  own.globalCompositeOperation = 'destination-out'
  const { canvas, dx, dy } = layer.mask!
  const matrix = layer.maskMatrix ?? new DOMMatrix().translate(layer.x + dx, layer.y + dy)
  own.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f)
  own.drawImage(canvas, 0, 0)
  own.globalCompositeOperation = 'source-over'
  return scratch
}

export function drawLayers(ctx: Ctx, layers: Drawn[]) {
  for (const layer of layers) {
    if (!layer.visible || !layer.opacity) continue
    if (layer.mask) {
      const canvas = drawMasked(ctx, layer)
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalAlpha = layer.opacity
      ctx.globalCompositeOperation = layer.blend
      ctx.drawImage(canvas, 0, 0)
      ctx.restore()
      continue
    }
    const { width, height } = layer.size ?? layer.canvas
    ctx.globalAlpha = layer.opacity
    ctx.globalCompositeOperation = layer.blend
    ctx.drawImage(layer.canvas, layer.x, layer.y, width, height)
    if (layer.piece) {
      const { canvas, matrix } = layer.piece
      ctx.save()
      ctx.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f)
      ctx.drawImage(canvas, 0, 0)
      ctx.restore()
    }
  }
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
}

/** Every visible layer as one picture. */
export const flatten = ({ width, height, layers }: Pick<Doc, 'width' | 'height' | 'layers'>): Canvas =>
  drawn(width, height, (ctx) => drawLayers(ctx, layers))

let checks: Canvas | null = null
function checkerboard() {
  checks ??= drawn(16, 16, (ctx) => {
    ctx.fillStyle = '#d6d6d6'
    ctx.fillRect(0, 0, 16, 16)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, 8, 8)
    ctx.fillRect(8, 8, 8, 8)
  })
  return checks
}

let buffer: Canvas | null = null

/** Which handles are showing, and since when. */
let shown = ''
let since = 0
let moving = false
/** How far along something that just appeared is, from 0 to 1. */
function age(key: string, ms: number) {
  const now = performance.now()
  if (key !== shown) {
    shown = key
    since = now
  }
  const t = calm() ? 1 : Math.min(1, (now - since) / ms)
  if (t < 1) moving = true
  return t
}
const POP = 380

/** Draw the stage: the document where the view puts it, then whatever helps with the current tool. Says whether something is still moving. */
export function drawStage(canvas: Canvas, ratio: number): boolean {
  moving = false
  const state = useEditor.getState()
  const { width, height, selection, session, tool, options } = state
  const { zoom, x, y } = viewOf(state)
  const ctx = context(canvas)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  if (!width || !canvas.width || !canvas.height) return false

  // Layers are put together on their own canvas, so blending never picks up the checkerboard.
  buffer ??= makeCanvas(1, 1)
  if (buffer.width !== canvas.width || buffer.height !== canvas.height) {
    buffer.width = canvas.width
    buffer.height = canvas.height
  }
  const mix = context(buffer)
  mix.setTransform(1, 0, 0, 1, 0, 0)
  mix.clearRect(0, 0, buffer.width, buffer.height)
  mix.save()
  mix.setTransform(zoom * ratio, 0, 0, zoom * ratio, x * ratio, y * ratio)
  mix.beginPath()
  mix.rect(0, 0, width, height)
  mix.clip()
  mix.imageSmoothingEnabled = zoom * ratio < 2
  mix.imageSmoothingQuality = 'medium'
  drawLayers(mix, live.layers ?? layersNow())
  mix.restore()

  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.fillStyle = ctx.createPattern(checkerboard(), 'repeat')!
  ctx.save()
  ctx.translate(x, y)
  // Just inside the edge, where it would show through as a pale line.
  ctx.fillRect(0.5, 0.5, width * zoom - 1, height * zoom - 1)
  ctx.restore()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(buffer, 0, 0)
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)

  /** Trace a path given in document pixels, at the thickness of the screen. */
  const trace = (path: Path2D, ants: boolean) => {
    const placed = new Path2D()
    placed.addPath(path, new DOMMatrix([zoom, 0, 0, zoom, x, y]))
    ctx.lineWidth = 1
    ctx.strokeStyle = '#000'
    ctx.setLineDash([])
    ctx.stroke(placed)
    ctx.strokeStyle = '#fff'
    ctx.setLineDash([4, 4])
    ctx.lineDashOffset = ants && !matchMedia('(prefers-reduced-motion: reduce)').matches ? -(performance.now() / 60) % 8 : 0
    ctx.stroke(placed)
    ctx.setLineDash([])
  }
  if (selection && !live.draft && session?.kind !== 'transform') trace(selection.outline, true)
  if (live.draft) trace(live.draft, false)

  if (live.marked) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(zoom, zoom)
    ctx.lineWidth = live.marked.size
    ctx.lineCap = ctx.lineJoin = 'round'
    ctx.strokeStyle = 'rgb(80 160 255 / .5)'
    ctx.stroke(live.marked.path)
    ctx.restore()
  }
  if (session?.kind === 'corners') {
    const path = new Path2D()
    for (const point of session.points) path.lineTo(point.x, point.y)
    if (live.pointer) path.lineTo((live.pointer.x - x) / zoom, (live.pointer.y - y) / zoom)
    trace(path, false)
    const last = session.points.length - 1
    const pop = elastic(age(`corner ${last}`, POP))
    session.points.forEach((point, i) => knob(ctx, point.x * zoom + x, point.y * zoom + y, i === last ? pop : 1))
  }
  if (session?.kind === 'crop') drawCrop(ctx, cropNow(session.box), { zoom, x, y }, canvas.width / ratio, canvas.height / ratio)
  if (tool === 'move' && !live.layers) {
    const frame = frameNow()
    if (frame) drawFrame(ctx, frame.place, frame.size, { zoom, x, y }, elastic(age(`frame ${state.activeId}`, POP)))
  } else if (tool !== 'move' && !session) shown = ''
  if (isBrush(tool) && live.pointer) {
    const { size } = options.brushes[tool]
    circle(ctx, live.pointer, Math.max(1.5, (size * zoom) / 2))
    if (tool === 'clone' && live.source) circle(ctx, { x: live.source.x * zoom + x, y: live.source.y * zoom + y }, 5)
  }
  return moving
}

/** The crop box, on its way if its shape was just chosen from the list. */
function cropNow(box: Box): Box {
  if (!live.cropFrom || calm()) return box
  const { box: from, at } = live.cropFrom
  const t = (performance.now() - at) / 260
  if (t >= 1) {
    live.cropFrom = null
    return box
  }
  moving = true
  const mix = (a: number, b: number) => a + (b - a) * easeOut(Math.max(0, t))
  return { x: mix(from.x, box.x), y: mix(from.y, box.y), width: mix(from.width, box.width), height: mix(from.height, box.height) }
}

/** The layers, with an unfinished transform in place and the text being typed left out. */
export function layersNow(): Drawn[] {
  const { layers, session, typing } = useEditor.getState()
  if (session?.kind === 'transform') {
    const { layer, piece, rest, start, place } = session
    const carried = !rest && layer.mask ? { maskMatrix: maskMatrix(layer, piece, start, place) } : {}
    const empty = makeCanvas(1, 1)
    return layers.map((l) => (l.id === layer.id ? { ...l, ...(rest ?? { canvas: empty }), ...carried, piece: { canvas: piece, matrix: transformOf(place, piece) } } : l))
  }
  return typing ? layers.map((l) => (l.id === typing ? { ...l, visible: false } : l)) : layers
}

/** The box with handles around what the move tool would move. */
export function frameNow(): { place: Placement; size: { width: number; height: number } } | null {
  const { session, layers, activeId, selection } = useEditor.getState()
  if (session?.kind === 'transform') return { place: session.place, size: session.piece }
  if (session) return null
  const layer = layers.find((l) => l.id === activeId)
  if (!layer?.visible) return null
  const box = selection?.box ?? contentBox(layer)
  return box && { place: placeAt(box), size: box }
}

type At = { zoom: number; x: number; y: number }

function circle(ctx: Ctx, { x, y }: { x: number; y: number }, radius: number) {
  for (const [color, grow] of [['rgb(0 0 0 / .7)', 0.75], ['#fff', -0.25]] as const) {
    ctx.beginPath()
    ctx.arc(x, y, Math.max(1, radius + grow), 0, Math.PI * 2)
    ctx.strokeStyle = color
    ctx.lineWidth = 1
    ctx.stroke()
  }
}

function knob(ctx: Ctx, x: number, y: number, size = 1) {
  ctx.beginPath()
  ctx.arc(x, y, Math.max(0, 5.5 * size), 0, Math.PI * 2)
  ctx.fillStyle = '#fff'
  ctx.strokeStyle = 'rgb(0 0 0 / .45)'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.fill()
}

/** How far the turning handle stands off the frame, on screen. */
export const TURN_REACH = 26

function drawFrame(ctx: Ctx, place: Placement, size: { width: number; height: number }, { zoom, x, y }: At, pop: number) {
  const onStage = (point: { x: number; y: number }) => ({ x: point.x * zoom + x, y: point.y * zoom + y })
  const handles = HANDLES.map((handle) => onStage(pointOn(place, size, handle)))
  ctx.beginPath()
  for (const corner of handles.slice(0, 4)) ctx.lineTo(corner.x, corner.y)
  ctx.closePath()
  ctx.strokeStyle = 'rgb(0 0 0 / .35)'
  ctx.lineWidth = 3.5
  ctx.stroke()
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 1.5
  ctx.stroke()
  const turn = turnHandle(place, size, zoom)
  const end = onStage(turn)
  ctx.beginPath()
  ctx.moveTo(handles[4].x, handles[4].y)
  ctx.lineTo(end.x, end.y)
  ctx.stroke()
  knob(ctx, end.x, end.y, pop)
  for (const handle of handles) knob(ctx, handle.x, handle.y, pop)
}

/** Where the turning handle is, on the document: above the top side. */
export function turnHandle(place: Placement, size: { width: number; height: number }, zoom: number) {
  const top = pointOn(place, size, { x: 0, y: -1 })
  const up = place.scaleY < 0 ? -1 : 1
  return { x: top.x + (Math.sin(place.turn) * TURN_REACH * up) / zoom, y: top.y - (Math.cos(place.turn) * TURN_REACH * up) / zoom }
}

function drawCrop(ctx: Ctx, box: Box, { zoom, x, y }: At, width: number, height: number) {
  const t = age('crop', POP)
  const left = box.x * zoom + x
  const top = box.y * zoom + y
  const w = box.width * zoom
  const h = box.height * zoom
  ctx.beginPath()
  ctx.rect(0, 0, width, height)
  ctx.rect(left, top, w, h)
  ctx.fillStyle = `rgb(18 18 18 / ${0.72 * easeOut(Math.min(1, t * 1.8))})`
  ctx.fill('evenodd')
  ctx.beginPath()
  for (const part of [1 / 3, 2 / 3]) {
    ctx.moveTo(left + w * part, top)
    ctx.lineTo(left + w * part, top + h)
    ctx.moveTo(left, top + h * part)
    ctx.lineTo(left + w, top + h * part)
  }
  ctx.strokeStyle = 'rgb(255 255 255 / .35)'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 1.5
  ctx.strokeRect(left, top, w, h)
  for (const handle of HANDLES) knob(ctx, left + (w * (handle.x + 1)) / 2, top + (h * (handle.y + 1)) / 2, elastic(t))
}
