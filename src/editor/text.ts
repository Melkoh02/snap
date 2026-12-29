import { context, drawn, makeCanvas } from './canvas'
import type { Canvas, TextStyle } from './types'

export const FONTS = ['Hanken Grotesk Variable', 'Arial', 'Verdana', 'Trebuchet MS', 'Georgia', 'Times New Roman', 'Courier New', 'Impact', 'Comic Sans MS']
export const LINE_HEIGHT = 1.2
/** Room around the letters, for the parts that lean out. */
export const paddingOf = (style: TextStyle) => Math.ceil(style.size * 0.25)
export const fontOf = ({ font, size, bold, italic }: TextStyle) => `${italic ? 'italic ' : ''}${bold ? 700 : 400} ${size}px "${font}", sans-serif`

const measuring = makeCanvas(1, 1)

export function drawText(style: TextStyle): Canvas {
  const lines = style.text.split('\n')
  const ruler = context(measuring)
  ruler.font = fontOf(style)
  const widest = Math.max(1, ...lines.map((line) => ruler.measureText(line).width))
  const line = style.size * LINE_HEIGHT
  const padding = paddingOf(style)
  return drawn(Math.ceil(widest) + padding * 2, Math.ceil(line * lines.length) + padding * 2, (ctx) => {
    ctx.font = fontOf(style)
    ctx.fillStyle = style.color
    ctx.textAlign = style.align
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ctx.measureText('x')
    const x = padding + { left: 0, center: widest / 2, right: widest }[style.align]
    lines.forEach((text, i) => ctx.fillText(text, x, padding + line * i + (line - up - down) / 2 + up))
  })
}
