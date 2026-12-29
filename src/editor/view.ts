import { useEditor, type View } from './store'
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

/** Zoom while the point under `at`, measured on the stage, stays where it is. */
export function zoomTo(zoom: number, at?: Point) {
  const { stage } = get()
  const { x, y } = at ?? { x: stage.width / 2, y: stage.height / 2 }
  const view = currentView()
  const next = Math.min(MAX, Math.max(MIN, zoom))
  set({ view: { zoom: next, x: x - ((x - view.x) * next) / view.zoom, y: y - ((y - view.y) * next) / view.zoom } })
}
export const zoomBy = (by: number, at?: Point) => zoomTo(currentView().zoom * by, at)
export const fit = () => set({ view: null })

export function panBy(dx: number, dy: number) {
  const view = currentView()
  set({ view: { ...view, x: view.x + dx, y: view.y + dy } })
}

export function toDocument(p: Point): Point {
  const { zoom, x, y } = currentView()
  return { x: (p.x - x) / zoom, y: (p.y - y) / zoom }
}
