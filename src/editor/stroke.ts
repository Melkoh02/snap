import { context, coverDocument, drawn, fromPixels, intersect, makeCanvas, opaqueBox, pixelsOf, union } from './canvas'
import { flatten } from './draw'
import { FILTERS } from './filters'
import { heal } from './heal'
import { clearLive, live, redraw } from './live'
import { asLayer, maskedLayer, withMask } from './mask'
import { activeLayer, changeLayer, notify, useEditor, whileBusy, type BrushTool } from './store'
import type { Box, Canvas, Point } from './types'

const LABELS = { mark: 'Select', brush: 'Brush', eraser: 'Erase', clone: 'Clone', heal: 'Heal', retouch: 'Retouch' }
const TILE = 256
const MARGIN = 16
/** What the heal tool shows until the pointer lifts. */
const HEALING = '#ff5a4a'

/** How far the clone tool's source is from the brush. Kept between strokes, until a new source is picked. */
let offset: Point | null = null
let last: Point | null = null
export function setCloneSource(p: Point) {
  live.source = p
  offset = null
}

/** One dab: solid in the middle and softer towards its edge. */
function makeTip(size: number, softness: number, color: string): Canvas {
  const side = Math.ceil(size) + 2
  return drawn(side, side, (ctx) => {
    const middle = side / 2
    const radius = Math.max(0.5, size / 2)
    if (softness) {
      const fade = ctx.createRadialGradient(middle, middle, radius * (1 - softness / 100), middle, middle, radius)
      // Eased, so the edge melts away instead of ending at a visible ring.
      for (let i = 0; i <= 8; i++) {
        const t = i / 8
        const alpha = 1 - t * t * (3 - 2 * t)
        fade.addColorStop(t, color + Math.round(alpha * 255).toString(16).padStart(2, '0'))
      }
      ctx.fillStyle = fade
    } else ctx.fillStyle = color
    ctx.arc(middle, middle, radius, 0, Math.PI * 2)
    ctx.fill()
  })
}

/** The layer after the retouch effect, worked out one tile at a time as the brush reaches it. */
function retouched(base: Canvas) {
  const result = makeCanvas(base.width, base.height)
  const ctx = context(result)
  const done = new Set<number>()
  const mode = useEditor.getState().options.retouch
  const run = {
    blur: (image: ImageData) => FILTERS.blur.run(image, { radius: 6 }, 1),
    sharpen: (image: ImageData) => FILTERS.sharpen.run(image, { strength: 100, radius: 2 }, 1),
    lighten: (image: ImageData) => FILTERS.light.run(image, { brightness: 35, contrast: 0 }),
    darken: (image: ImageData) => FILTERS.light.run(image, { brightness: -35, contrast: 0 }),
    smudge: () => {},
  }[mode]
  const prepare = (box: Box) => {
    for (let y = Math.floor(box.y / TILE); y * TILE < box.y + box.height; y++) {
      for (let x = Math.floor(box.x / TILE); x * TILE < box.x + box.width; x++) {
        const key = y * 1e5 + x
        if (done.has(key)) continue
        done.add(key)
        const image = context(base).getImageData(x * TILE - MARGIN, y * TILE - MARGIN, TILE + MARGIN * 2, TILE + MARGIN * 2)
        run(image)
        ctx.drawImage(fromPixels(image), MARGIN, MARGIN, TILE, TILE, x * TILE, y * TILE, TILE, TILE)
      }
    }
  }
  return { canvas: result, prepare }
}

/** The layer with everything under the marks replaced by its surroundings. */
function healed(base: Canvas, marks: Canvas, limit: { mask: Canvas; x: number; y: number } | null): Canvas {
  const area = limit ? drawn(marks.width, marks.height, (ctx) => {
    ctx.drawImage(marks, 0, 0)
    ctx.globalCompositeOperation = 'destination-in'
    ctx.drawImage(limit.mask, limit.x, limit.y)
  }) : marks
  const spot = opaqueBox(pixelsOf(area))
  const result = drawn(base.width, base.height, (ctx) => ctx.drawImage(base, 0, 0))
  if (!spot) return result
  // Look for a replacement up to about one and a half times its size away.
  const reach = Math.round(Math.max(48, spot.width * 1.5, spot.height * 1.5))
  const box = intersect({ x: spot.x - reach, y: spot.y - reach, width: spot.width + reach * 2, height: spot.height + reach * 2 }, { x: 0, y: 0, width: base.width, height: base.height })!
  const image = context(base).getImageData(box.x, box.y, box.width, box.height)
  const { data } = context(area).getImageData(box.x, box.y, box.width, box.height)
  heal(image, Uint8Array.from({ length: box.width * box.height }, (_, i) => data[i * 4 + 3]))
  context(result).putImageData(image, box.x, box.y)
  return result
}

export function startStroke(chosen: BrushTool, start: Point, pressure: number, joined: boolean) {
  const { options, primary, layers, width, height, selection } = useEditor.getState()
  const layer = activeLayer()
  if (!layer) return null
  if (!layer.visible) {
    notify('This layer is hidden. Show it to draw on it.')
    return null
  }
  // On a mask, erasing hides and the brush brings back, which is the other way round for what is kept.
  const masked = maskedLayer()
  const tool = masked && chosen === 'brush' ? 'eraser' : masked && chosen === 'eraser' ? 'brush' : chosen
  if (tool === 'clone' && !live.source) {
    notify('Choose what to copy first: Alt+click it, or press “Pick source”.')
    return null
  }
  if (layer.text && !masked) notify('The text is now a picture. Undo to edit its words again.')
  const { size, softness, opacity } = options.brushes[chosen]
  const square = options.pixelBrush && (tool === 'brush' || tool === 'eraser')

  const color = masked ? '#000000' : primary
  const base = coverDocument(masked ? asLayer(masked) : layer, width, height)
  const finished = (canvas: Canvas) => (masked ? withMask(masked, { ...base, canvas }) : { ...base, canvas })
  const work = drawn(base.canvas.width, base.canvas.height, (ctx) => ctx.drawImage(base.canvas, 0, 0))
  const marks = makeCanvas(work.width, work.height)
  const tip = makeTip(size, softness, tool === 'brush' ? color : tool === 'heal' ? HEALING : '#000000')
  if (tool === 'clone') offset ??= { x: live.source!.x - start.x, y: live.source!.y - start.y }
  const copied = tool === 'clone' ? (options.allLayers ? { canvas: flatten({ width, height, layers }), x: 0, y: 0 } : base) : null
  const smudging = tool === 'retouch' && options.retouch === 'smudge'
  const effect = tool === 'retouch' && !smudging ? retouched(base.canvas) : null
  const everything = { x: 0, y: 0, width: work.width, height: work.height }
  live.layers = layers.map((l) => (l.id === layer.id ? finished(work) : l))

  let at = { x: start.x - base.x, y: start.y - base.y }
  let dirty: Box | null = null

  let smeared: Point | null = null
  /** Pull what is under the brush along with it. Whole pixels only, or it would blur on its own. */
  const smear = ({ x, y }: Point, force: number) => {
    const to = { x: Math.round(x - tip.width / 2), y: Math.round(y - tip.height / 2) }
    const from = smeared
    smeared = to
    if (!from || (from.x === to.x && from.y === to.y)) return
    const carried = drawn(tip.width, tip.height, (ctx) => {
      ctx.drawImage(work, -from.x, -from.y)
      ctx.globalCompositeOperation = 'destination-in'
      ctx.drawImage(tip, 0, 0)
      if (selection) ctx.drawImage(selection.mask, -base.x - to.x, -base.y - to.y)
    })
    const ctx = context(work)
    ctx.globalAlpha = (opacity / 100) * force
    ctx.drawImage(carried, to.x, to.y)
    ctx.globalAlpha = 1
  }

  const dab = ({ x, y }: Point, force: number) => {
    if (smudging) return smear({ x, y }, force)
    const scale = 0.15 + 0.85 * force
    const ctx = context(marks)
    let box: Box
    if (square) {
      const side = Math.max(1, Math.round(size * scale))
      box = { x: Math.floor(x - (side - 1) / 2), y: Math.floor(y - (side - 1) / 2), width: side, height: side }
      ctx.fillStyle = tool === 'brush' ? color : '#000'
      ctx.fillRect(box.x, box.y, side, side)
    } else {
      const side = tip.width * scale
      box = { x: x - side / 2, y: y - side / 2, width: side, height: side }
      ctx.drawImage(tip, box.x, box.y, side, side)
    }
    dirty = dirty ? union(dirty, box) : box
  }

  /** Bring the working copy up to date where the brush has been. */
  const settle = () => {
    if (smudging) return redraw()
    if (!dirty) return
    const left = Math.floor(dirty.x) - 1
    const top = Math.floor(dirty.y) - 1
    const box = intersect({ x: left, y: top, width: Math.ceil(dirty.x + dirty.width) + 1 - left, height: Math.ceil(dirty.y + dirty.height) + 1 - top }, everything)
    dirty = null
    if (!box) return
    const { x, y } = box
    const part = drawn(box.width, box.height, (ctx) => {
      ctx.drawImage(marks, -x, -y)
      ctx.globalCompositeOperation = 'destination-in'
      if (selection) ctx.drawImage(selection.mask, -base.x - x, -base.y - y)
    })
    const ctx = context(work)
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, box.width, box.height)
    ctx.clip()
    ctx.clearRect(x, y, box.width, box.height)
    ctx.drawImage(base.canvas, 0, 0)
    ctx.globalAlpha = tool === 'heal' ? 0.5 : opacity / 100
    if (tool === 'brush' || tool === 'heal') ctx.drawImage(part, x, y)
    else {
      ctx.globalCompositeOperation = 'destination-out'
      if (tool !== 'clone') ctx.drawImage(part, x, y)
      if (tool !== 'eraser') {
        effect?.prepare(box)
        const inked = drawn(box.width, box.height, (ink) => {
          ink.drawImage(part, 0, 0)
          ink.globalCompositeOperation = 'source-in'
          if (effect) ink.drawImage(effect.canvas, -x, -y)
          else ink.drawImage(copied!.canvas, copied!.x - base.x - Math.round(offset!.x) - x, copied!.y - base.y - Math.round(offset!.y) - y)
        })
        ctx.globalCompositeOperation = effect ? 'lighter' : 'source-over'
        ctx.drawImage(inked, x, y)
      }
    }
    ctx.restore()
    redraw()
  }

  const spacing = square ? 1 : smudging ? Math.max(1, size * 0.04) : Math.max(0.5, size * 0.08)
  const lineTo = (p: Point, force: number) => {
    const to = { x: p.x - base.x, y: p.y - base.y }
    const length = Math.hypot(to.x - at.x, to.y - at.y)
    const steps = Math.floor(length / spacing)
    for (let i = 1; i <= steps; i++) {
      const part = (i * spacing) / length
      dab({ x: at.x + (to.x - at.x) * part, y: at.y + (to.y - at.y) * part }, force)
    }
    if (steps) {
      const part = (steps * spacing) / length
      at = { x: at.x + (to.x - at.x) * part, y: at.y + (to.y - at.y) * part }
    }
    last = p
    settle()
  }
  dab(at, pressure)
  if (joined && last) {
    const end = at
    at = { x: last.x - base.x, y: last.y - base.y }
    lineTo({ x: end.x + base.x, y: end.y + base.y }, pressure)
  }
  last = start
  settle()

  return {
    move: lineTo,
    up: () => {
      if (tool === 'heal') whileBusy('Healing…', () => changeLayer({ ...base, canvas: healed(base.canvas, marks, selection && { mask: selection.mask, x: -base.x, y: -base.y }) }, LABELS.heal)).finally(clearLive)
      else {
        changeLayer(finished(work), masked ? (chosen === 'eraser' ? 'Hide' : 'Bring back') : LABELS[tool])
        clearLive()
      }
    },
    cancel: clearLive,
  }
}
