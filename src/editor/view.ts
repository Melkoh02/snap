import { useEditor, type View } from './store'
import { calm, easeOut, settleIn, tween } from './motion'
import type { Point } from './types'

const { getState: get, setState: set } = useEditor
const MIN = 0.02
const MAX = 64

type Placed = { view: View | null; width: number; height: number; stage: { width: number; height: number } }

export function viewOf({ view, width, height, stage }: Placed): View {
  if (view) return view
  const margin = stage.width < 700 ? 24 : 64
  const zoom = Math.max(MIN, Math.min(1, (stage.width - margin) / (width || 1), (stage.height - margin) / (height || 1)))
  return { zoom, x: (stage.width - width * zoom) / 2, y: (stage.height - height * zoom) / 2 }
}
export const currentView = () => viewOf(get())

/** The view on its way somewhere else. */
let flight: { to: View; fits: boolean; stop: () => void } | null = null

/** Be where the view was going, now. */
export function land() {
  if (!flight) return
  const { to, fits, stop } = flight
  stop()
  flight = null
  set({ view: fits ? null : to })
}

function fly(to: View, ms: number, ease: (t: number) => number, fits = false) {
  flight?.stop()
  flight = null
  if (calm()) return set({ view: fits ? null : to })
  const from = currentView()
  let shown = get().view
  const stop = tween(ms, (t) => {
    // Something else changed the view, such as opening another picture.
    if (get().view !== shown) {
      stop()
      flight = null
      return
    }
    shown = between(from, to, ease(t))
    set({ view: shown })
  }, land)
  flight = { to, fits, stop }
}

/** Part of the way between two views. The point both zoom around stays still. */
export function between(from: View, to: View, part: number): View {
  const zoom = from.zoom * (to.zoom / from.zoom) ** part
  const change = to.zoom - from.zoom
  const along = Math.abs(change) < from.zoom * 0.001 ? part : (zoom - from.zoom) / change
  return { zoom, x: from.x + (to.x - from.x) * along, y: from.y + (to.y - from.y) * along }
}

/** `view` at another zoom, with the point under `at` where it is. Measured on the stage; its middle if left out. */
function zoomed(view: View, zoom: number, at?: Point): View {
  const { stage } = get()
  const { x, y } = at ?? { x: stage.width / 2, y: stage.height / 2 }
  const next = Math.min(MAX, Math.max(MIN, zoom))
  return { zoom: next, x: x - ((x - view.x) * next) / view.zoom, y: y - ((y - view.y) * next) / view.zoom }
}

/** Zoom at once, for fingers that are doing it themselves. */
export function zoomBy(by: number, at?: Point) {
  land()
  const view = currentView()
  set({ view: zoomed(view, view.zoom * by, at) })
}
/** Zoom smoothly. Several in a row add up. */
export function glideBy(by: number, at?: Point) {
  const view = flight?.to ?? currentView()
  fly(zoomed(view, view.zoom * by, at), at ? 160 : 260, at ? easeOut : settleIn)
}
export const glideTo = (zoom: number) => fly(zoomed(flight?.to ?? currentView(), zoom), 300, settleIn)
export const fit = () => fly(viewOf({ ...get(), view: null }), 320, settleIn, true)

export function panBy(dx: number, dy: number) {
  land()
  const view = currentView()
  set({ view: { ...view, x: view.x + dx, y: view.y + dy } })
}

export function toDocument(p: Point): Point {
  const { zoom, x, y } = currentView()
  return { x: (p.x - x) / zoom, y: (p.y - y) / zoom }
}
