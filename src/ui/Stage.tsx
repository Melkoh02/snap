import { Plus } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type PointerEvent } from 'react'
import { drawStage } from '../editor/draw'
import { live, onLive, redraw } from '../editor/live'
import { calm, SPRING } from '../editor/motion'
import { isBrush, useEditor } from '../editor/store'
import { setCloneSource } from '../editor/stroke'
import { LINE_HEIGHT, paddingOf } from '../editor/text'
import { finishTyping, restyle, startGesture, type Gesture, type Press } from '../editor/tools'
import type { Point } from '../editor/types'
import { glideBy, land, panBy, toDocument, viewOf, zoomBy } from '../editor/view'
import { pickFiles } from './pickFiles'
import { held } from './useShortcuts'

const CURSORS: Record<string, string> = { move: 'default', hand: 'grab', text: 'text', brush: 'none', eraser: 'none', clone: 'none', mark: 'none', heal: 'none', retouch: 'none' }

function within(element: HTMLElement, { clientX, clientY }: { clientX: number; clientY: number }): Point {
  const { left, top } = element.getBoundingClientRect()
  return { x: clientX - left, y: clientY - top }
}

export function Stage() {
  const box = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const empty = useEditor((s) => !s.width)
  const tool = useEditor((s) => s.tool)
  const typing = useEditor((s) => s.typing)

  useLayoutEffect(() => {
    const element = box.current!
    const observer = new ResizeObserver(() => useEditor.setState({ stage: { width: element.clientWidth, height: element.clientHeight } }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (empty) return
    let frame = 0
    const draw = () => {
      frame = 0
      const target = canvas.current
      if (!target) return
      const { stage, selection, session } = useEditor.getState()
      const ratio = devicePixelRatio
      const width = Math.round(stage.width * ratio)
      const height = Math.round(stage.height * ratio)
      if (target.width !== width || target.height !== height) Object.assign(target, { width, height })
      if (drawStage(target, ratio)) ask()
      // Keep the selection's outline moving.
      if (selection && !session && !matchMedia('(prefers-reduced-motion: reduce)').matches) setTimeout(ask, 90)
    }
    const ask = () => void (frame ||= requestAnimationFrame(draw))
    onLive(ask)
    ask()
    const stop = useEditor.subscribe(ask)
    return () => {
      stop()
      cancelAnimationFrame(frame)
      onLive(() => {})
    }
  }, [empty])

  // A picture that opens or changes size settles into place.
  const project = useEditor((s) => s.projectId)
  const size = useEditor((s) => `${s.width} ${s.height}`)
  const seen = useRef('')
  useEffect(() => {
    const opened = seen.current !== project
    seen.current = project
    if (calm()) return
    canvas.current?.animate([{ opacity: opened ? 0 : 1, transform: `scale(${opened ? 0.96 : 0.985})` }, { opacity: 1, transform: 'none' }], { duration: opened ? 340 : 240, easing: SPRING })
  }, [project, size])

  // Not through React, which can't stop the page from zooming too.
  useEffect(() => {
    const element = box.current!
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      if (!useEditor.getState().width) return
      if (event.ctrlKey || event.metaKey || (event.deltaMode === 0 && Number.isInteger(event.deltaY) && Math.abs(event.deltaY) >= 100 && !event.deltaX && !event.shiftKey)) {
        // A wheel moves in steps, which are smoothed. A pinch is already smooth.
        if (Math.abs(event.deltaY) >= 50) glideBy(Math.exp(-event.deltaY * 0.0018), within(element, event))
        else zoomBy(Math.exp(-event.deltaY * 0.01), within(element, event))
      } else if (event.shiftKey && !event.deltaX) panBy(-event.deltaY, 0)
      else panBy(-event.deltaX, -event.deltaY)
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  const onStage = (event: { clientX: number; clientY: number }) => within(box.current!, event)
  const pressOf = (event: PointerEvent | globalThis.PointerEvent): Press => ({
    p: toDocument(onStage(event)),
    shift: event.shiftKey,
    alt: event.altKey,
    pressure: event.pointerType === 'pen' ? event.pressure : 1,
    touch: event.pointerType === 'touch',
  })

  const pointers = useRef(new Map<number, Point>())
  const gesture = useRef<Gesture | 'pan' | null>(null)

  const onDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button === 2) return
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
    ;(document.activeElement as HTMLElement | null)?.blur()
    pointers.current.set(event.pointerId, onStage(event))
    land()
    live.cropFrom = null
    if (pointers.current.size > 1) {
      // A second finger means zooming, not drawing.
      if (gesture.current !== 'pan') gesture.current?.cancel()
      gesture.current = 'pan'
      return
    }
    const { tool: now, session, busy, pickingSource } = useEditor.getState()
    if (event.button === 1 || held.space || now === 'hand') {
      gesture.current = 'pan'
      return
    }
    if (busy || (session && session.kind !== 'crop' && session.kind !== 'transform' && session.kind !== 'corners')) return
    const press = pressOf(event)
    if (now === 'clone' && pickingSource) {
      setCloneSource(press.p)
      useEditor.setState({ pickingSource: false })
      return
    }
    gesture.current = startGesture(press)
  }
  const onMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const at = onStage(event)
    const before = pointers.current.get(event.pointerId)
    live.pointer = event.pointerType === 'touch' ? null : at
    if (isBrush(tool) || useEditor.getState().session?.kind === 'corners') redraw()
    if (!before) return
    if (gesture.current === 'pan') {
      const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1]
      pointers.current.set(event.pointerId, at)
      if (other) {
        const middle = { x: (at.x + other.x) / 2, y: (at.y + other.y) / 2 }
        panBy((at.x - before.x) / 2, (at.y - before.y) / 2)
        zoomBy(Math.hypot(at.x - other.x, at.y - other.y) / Math.max(1, Math.hypot(before.x - other.x, before.y - other.y)), middle)
      } else panBy(at.x - before.x, at.y - before.y)
      return
    }
    // Fast movements arrive several at a time. Brushes need every one to stay smooth.
    const steps = isBrush(tool) ? event.nativeEvent.getCoalescedEvents?.() ?? [] : []
    for (const step of steps.length ? steps : [event]) gesture.current?.move(pressOf(step))
  }
  const onUp = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!pointers.current.delete(event.pointerId) || pointers.current.size) return
    if (gesture.current !== 'pan') {
      if (event.type === 'pointercancel') gesture.current?.cancel()
      else gesture.current?.up(pressOf(event))
    }
    gesture.current = null
  }

  return (
    <main className="stage" ref={box}>
      {empty ? <Empty /> : (
        <>
          <canvas
            ref={canvas} className="picture" style={{ cursor: CURSORS[tool] ?? 'crosshair' }}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
            onPointerLeave={() => { live.pointer = null; redraw() }}
            onContextMenu={(event) => event.preventDefault()}
          />
          {typing && <Writing key={typing} id={typing} />}
        </>
      )}
    </main>
  )
}

function Empty() {
  return (
    <div className="empty">
      <button type="button" onClick={() => pickFiles(true)}>
        <Plus />
        <strong>Open a picture</strong>
        <span>Or drop one here, or paste it. Everything stays on this device.</span>
      </button>
      <button type="button" className="tool" onClick={() => useEditor.setState({ session: { kind: 'new' } })}>Start from a blank canvas</button>
    </div>
  )
}

/** Text is typed right where it will be, in a field that looks the same as the layer. */
function Writing({ id }: { id: string }) {
  const layer = useEditor((s) => s.layers.find((l) => l.id === id))
  const view = useEditor()
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    // After the press that opened it, or the browser would take the focus away again.
    const timer = setTimeout(() => field.current?.focus())
    return () => clearTimeout(timer)
  }, [])
  if (!layer?.text) return null
  const { zoom, x, y } = viewOf(view)
  const { text, font, size, bold, italic, align, color } = layer.text
  const style: CSSProperties = {
    left: x + layer.x * zoom, top: y + layer.y * zoom, width: layer.canvas.width * zoom, height: layer.canvas.height * zoom,
    padding: paddingOf(layer.text) * zoom, font: `${italic ? 'italic ' : ''}${bold ? 700 : 400} ${size * zoom}px/${LINE_HEIGHT} "${font}", sans-serif`,
    textAlign: align, color, caretColor: color,
  }
  return (
    <textarea
      ref={field} className="writing" aria-label="Text" value={text} style={style} spellCheck={false} wrap="off"
      onChange={(event) => restyle({ text: event.target.value })}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) finishTyping()
      }}
    />
  )
}
