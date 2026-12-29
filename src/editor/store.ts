import { create } from 'zustand'
import type { FilterId, Values } from './filters'
import type { Placement } from './geometry'
import type { SelectMode } from './selection'
import type { Box, Canvas, Doc, Layer, Point } from './types'

export type Tool =
  | 'move' | 'select' | 'lasso' | 'mark' | 'wand' | 'crop' | 'picker'
  | 'brush' | 'eraser' | 'fill' | 'gradient' | 'clone' | 'heal' | 'retouch'
  | 'shape' | 'text' | 'hand'
export type BrushTool = 'mark' | 'brush' | 'eraser' | 'clone' | 'heal' | 'retouch'
export type Brush = { size: number; softness: number; opacity: number }
export type ShapeKind = 'rectangle' | 'rounded' | 'ellipse' | 'triangle' | 'star' | 'line' | 'arrow'

export type Options = {
  brushes: Record<BrushTool, Brush>
  /** Square, hard-edged marks, for drawing pixel by pixel. */
  pixelBrush: boolean
  retouch: 'blur' | 'sharpen' | 'lighten' | 'darken' | 'smudge'
  selectShape: 'rectangle' | 'ellipse'
  lasso: 'free' | 'corners'
  selectMode: SelectMode
  tolerance: number
  connected: boolean
  allLayers: boolean
  gradient: 'linear' | 'radial'
  gradientTo: 'second' | 'clear'
  shape: ShapeKind
  shapeLine: number
  shapeFilled: boolean
  cropRatio: number
  font: string
  fontSize: number
  bold: boolean
  italic: boolean
  align: 'left' | 'center' | 'right'
}

/** Something started that has to be applied or cancelled. */
export type Session =
  | {
      kind: 'transform'
      layer: Layer
      /** What moves, and what stays behind when only a selection is moved. */
      piece: Canvas
      rest: Layer | null
      start: Placement
      place: Placement
    }
  | { kind: 'crop'; box: Box }
  /** A selection drawn corner by corner. */
  | { kind: 'corners'; points: Point[]; mode: SelectMode }
  | { kind: 'filter'; id: FilterId; values: Values }
  | { kind: 'resize' | 'canvas' | 'new' }

export type View = { zoom: number; x: number; y: number }
type Step = { doc: Doc; label: string }

type State = Doc & {
  /** Empty while nothing is open. */
  projectId: string
  name: string
  tool: Tool
  options: Options
  primary: string
  secondary: string
  session: Session | null
  /** The text layer being typed in. */
  typing: string | null
  /** The layer whose mask is being changed instead of its picture. */
  maskOn: string | null
  /** Where the document sits on the stage, or null to fit it in. */
  view: View | null
  stage: { width: number; height: number }
  past: Step[]
  future: Step[]
  label: string
  /** Consecutive edits with the same key (one slider, one drag) undo as one. */
  editKey: string | null
  /** The next press chooses what the clone tool copies. */
  pickingSource: boolean
  /** On a narrow screen, whether the layers are showing. */
  sideOpen: boolean
  busy: string | null
  notice: string | null
}

const BRUSH: Brush = { size: 24, softness: 20, opacity: 100 }

export const useEditor = create<State>(() => ({
  width: 0,
  height: 0,
  layers: [],
  activeId: null,
  selection: null,
  projectId: '',
  name: 'Untitled',
  tool: 'move',
  options: {
    brushes: {
      mark: { size: 60, softness: 0, opacity: 100 },
      brush: BRUSH,
      eraser: { ...BRUSH, size: 40 },
      clone: { ...BRUSH, size: 60, softness: 50 },
      heal: { size: 40, softness: 0, opacity: 100 },
      retouch: { size: 60, softness: 80, opacity: 50 },
    },
    pixelBrush: false,
    retouch: 'blur',
    selectShape: 'rectangle',
    lasso: 'free',
    selectMode: 'replace',
    tolerance: 15,
    connected: true,
    allLayers: false,
    gradient: 'linear',
    gradientTo: 'second',
    shape: 'rectangle',
    shapeLine: 8,
    shapeFilled: true,
    cropRatio: 0,
    font: 'Hanken Grotesk Variable',
    fontSize: 64,
    bold: true,
    italic: false,
    align: 'left',
  },
  primary: '#111111',
  secondary: '#ffffff',
  session: null,
  typing: null,
  maskOn: null,
  view: null,
  stage: { width: 0, height: 0 },
  past: [],
  future: [],
  label: 'Start',
  editKey: null,
  pickingSource: false,
  sideOpen: false,
  busy: null,
  notice: null,
}))

const { getState: get, setState: set } = useEditor
export const newId = (): string => crypto.randomUUID()
export const docOf = ({ width, height, layers, activeId, selection }: State): Doc => ({ width, height, layers, activeId, selection })

/** Undo keeps whole pictures, so it is limited by the memory they take. */
const MEMORY = matchMedia('(pointer: coarse)').matches ? 300e6 : 1200e6

function withinMemory(past: Step[]): Step[] {
  const seen = new Set<Canvas>()
  let bytes = 0
  for (let i = past.length - 1; i >= 0; i--) {
    const { layers, selection } = past[i].doc
    for (const canvas of [...layers.flatMap((l) => (l.mask ? [l.canvas, l.mask.canvas] : [l.canvas])), ...(selection ? [selection.mask] : [])]) {
      if (seen.has(canvas)) continue
      seen.add(canvas)
      bytes += canvas.width * canvas.height * 4
    }
    if (bytes > MEMORY) return past.slice(Math.min(i + 1, past.length - 1))
  }
  return past.slice(-100)
}

export function edit(change: Partial<Doc>, label: string, key: string | null = null) {
  const state = get()
  const continues = key !== null && key === state.editKey
  set({
    ...change,
    past: continues ? state.past : withinMemory([...state.past, { doc: docOf(state), label: state.label }]),
    future: [],
    label,
    editKey: key,
  })
}
/** The next edit starts a new undo step, whatever its key. */
export const endEdit = () => set({ editKey: null })

export function travel(steps: number) {
  const state = get()
  // Every state in order, with the present in its place.
  const all = [...state.past, { doc: docOf(state), label: state.label }, ...state.future.toReversed()]
  const now = state.past.length
  const to = Math.min(all.length - 1, Math.max(0, now + steps))
  if (to === now) return
  set({ ...all[to].doc, label: all[to].label, past: all.slice(0, to), future: all.slice(to + 1).toReversed(), editKey: null, session: null, typing: null })
}

export const activeLayer = () => {
  const { layers, activeId } = get()
  return layers.find((l) => l.id === activeId)
}

/** Replace one layer. */
export function changeLayer(layer: Layer, label: string, key: string | null = null) {
  edit({ layers: get().layers.map((l) => (l.id === layer.id ? layer : l)) }, label, key)
}

/** Put a new layer just above the active one and make it active. */
export function addLayer(layer: Layer, label: string, key: string | null = null) {
  const { layers, activeId } = get()
  const at = layers.findIndex((l) => l.id === activeId) + 1 || layers.length
  edit({ layers: layers.toSpliced(at, 0, layer), activeId: layer.id }, label, key)
}

export const newLayer = (name: string, canvas: Canvas, x = 0, y = 0): Layer => ({
  id: newId(), name, visible: true, opacity: 1, blend: 'source-over', x, y, canvas,
})

export const setOptions = (options: Partial<Options>) => set((s) => ({ options: { ...s.options, ...options } }))
export function setBrush(tool: BrushTool, brush: Partial<Brush>) {
  const { brushes } = get().options
  setOptions({ brushes: { ...brushes, [tool]: { ...brushes[tool], ...brush } } })
}
export const notify = (notice: string | null) => set({ notice })
export const rename = (name: string) => set({ name })
export const swapColors = () => set((s) => ({ primary: s.secondary, secondary: s.primary }))

/** Show another document, with a fresh undo history. */
export function showDoc(doc: Omit<Doc, 'selection'>, name: string, label: string, projectId = newId()) {
  set({ ...doc, projectId, selection: null, name, label, session: null, typing: null, view: null, past: [], future: [], editKey: null, notice: null })
}

/** Close the document, leaving nothing open. */
export const clearDoc = () => showDoc({ width: 0, height: 0, layers: [], activeId: null }, 'Untitled', 'Start', '')

export const isBrush = (tool: Tool): tool is BrushTool => tool === 'mark' || tool === 'brush' || tool === 'eraser' || tool === 'clone' || tool === 'heal' || tool === 'retouch'

/** Let the interface show `message` before slow work starts. */
export async function whileBusy(message: string, work: () => void | Promise<void>) {
  set({ busy: message })
  await new Promise((done) => requestAnimationFrame(() => setTimeout(done)))
  try {
    await work()
  } catch (error) {
    console.warn(error)
    notify('That didn’t work. The picture may be too large for this device.')
  } finally {
    set({ busy: null })
  }
}
