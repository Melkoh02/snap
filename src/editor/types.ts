export type Canvas = HTMLCanvasElement
export type Point = { x: number; y: number }
export type Box = { x: number; y: number; width: number; height: number }

export const BLENDS = {
  'source-over': 'Normal',
  multiply: 'Multiply',
  screen: 'Screen',
  overlay: 'Overlay',
  darken: 'Darken',
  lighten: 'Lighten',
  'soft-light': 'Soft light',
  'hard-light': 'Hard light',
  'color-dodge': 'Colour dodge',
  'color-burn': 'Colour burn',
  difference: 'Difference',
  hue: 'Hue',
  saturation: 'Saturation',
  color: 'Colour',
  luminosity: 'Brightness',
} as const
export type Blend = keyof typeof BLENDS

export type TextStyle = {
  text: string
  font: string
  size: number
  bold: boolean
  italic: boolean
  align: 'left' | 'center' | 'right'
  color: string
}

/** A picture placed on the document. Its canvas is never drawn on again once it is here, so undo can keep it. */
export type Layer = {
  id: string
  name: string
  visible: boolean
  opacity: number
  blend: Blend
  x: number
  y: number
  canvas: Canvas
  /** What is hidden, as solid pixels. It is placed from the layer's corner; everything outside it shows. */
  mask?: { canvas: Canvas; dx: number; dy: number }
  /** Set while the layer can still be edited as text. */
  text?: TextStyle
}

/** What is selected: a mask as large as the document, and its outline. */
export type Selection = { mask: Canvas; box: Box; outline: Path2D }

export type Doc = {
  width: number
  height: number
  /** Bottom first. */
  layers: Layer[]
  activeId: string | null
  selection: Selection | null
}
