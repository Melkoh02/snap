import { ArrowLeftRight } from 'lucide-react'
import { useState, type PointerEvent } from 'react'
import { hexToHsv, hsvToHex, parseHex, type Hsv } from '../editor/color'
import { swapColors, useEditor } from '../editor/store'

const SWATCHES = {
  Black: '#111111', Grey: '#8a8a8a', White: '#ffffff', Red: '#e5484d', Orange: '#f2813a', Yellow: '#f0c64a',
  Green: '#3fa66a', Teal: '#2fa6a0', Blue: '#3e8fe0', Purple: '#8b62d9', Pink: '#e26ba6', Brown: '#8a5a3c',
}

/** Picks the main colour, or the second one. */
export function ColorPicker() {
  const primary = useEditor((s) => s.primary)
  const secondary = useEditor((s) => s.secondary)
  const [which, setWhich] = useState<'primary' | 'secondary'>('primary')
  const color = which === 'primary' ? primary : secondary
  // Greys have no hue of their own, so remember the one chosen here.
  const [picked, setPicked] = useState<Hsv>(() => hexToHsv(color))
  const hsv = hsvToHex(picked) === color ? picked : hexToHsv(color)
  const [typed, setTyped] = useState<string | null>(null)

  const setColor = (value: string) => useEditor.setState({ [which]: value })
  const pick = (next: Hsv) => {
    setPicked(next)
    setColor(hsvToHex(next))
  }
  const pickAt = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const part = (value: number) => Math.min(1, Math.max(0, value))
    pick({ h: hsv.h, s: part((event.clientX - box.left) / box.width), v: 1 - part((event.clientY - box.top) / box.height) })
  }

  return (
    <div className="color">
      <div
        className="shade" role="slider" tabIndex={0} aria-label="Shade" aria-valuenow={Math.round(hsv.v * 100)} aria-valuetext={color}
        style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          pickAt(event)
        }}
        onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && pickAt(event)}
        onKeyDown={(event) => {
          const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key]
          if (!by) return
          event.preventDefault()
          event.stopPropagation()
          const part = (value: number) => Math.min(1, Math.max(0, value))
          pick({ h: hsv.h, s: part(hsv.s + by[0] * 0.02), v: part(hsv.v + by[1] * 0.02) })
        }}
      >
        <i style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: color }} />
      </div>
      <input
        className="hue" type="range" min={0} max={359} value={Math.round(hsv.h) % 360} aria-label="Hue"
        onChange={(event) => pick({ ...hsv, h: event.target.valueAsNumber })}
      />
      <div className="color-row">
        <button type="button" className="well" aria-label="Main colour" title="Main colour" aria-pressed={which === 'primary'} style={{ background: primary }} onClick={() => setWhich('primary')} />
        <button type="button" className="well" aria-label="Second colour" title="Second colour" aria-pressed={which === 'secondary'} style={{ background: secondary }} onClick={() => setWhich('secondary')} />
        <button type="button" className="tool" title="Swap colours (X)" aria-label="Swap colours" onClick={swapColors}><ArrowLeftRight /></button>
        <input
          className="hex" aria-label="Colour code" spellCheck={false} maxLength={7} value={typed ?? color}
          onChange={(event) => {
            setTyped(event.target.value)
            const hex = parseHex(event.target.value)
            if (hex) setColor(hex)
          }}
          onBlur={() => setTyped(null)}
        />
      </div>
      <div className="swatches" role="group" aria-label="Colours">
        {Object.entries(SWATCHES).map(([name, value]) => (
          <button key={value} type="button" title={name} aria-label={name} aria-pressed={value === color} style={{ background: value }} onClick={() => setColor(value)} />
        ))}
      </div>
    </div>
  )
}
