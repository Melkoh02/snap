import { useRef, useState } from 'react'
import { CHANNELS, pointKey, smooth, STOPS, type Channel } from '../editor/curve'
import { changeFilter } from '../editor/filtering'
import type { Values } from '../editor/filters'
import { Choice } from './controls'

const COLORS = { all: '#f2f2f2', red: '#ff7a70', green: '#6fd08c', blue: '#79b4ff' }

export function CurveEditor({ values }: { values: Values }) {
  const [channel, setChannel] = useState<Channel>('all')
  const plot = useRef<SVGSVGElement>(null)
  const held = useRef<number | null>(null)
  const heights = STOPS.map((_, i) => values[pointKey(channel, i)])
  const level = smooth(heights)
  const line = Array.from({ length: 65 }, (_, i) => {
    const x = Math.min(255, i * 4)
    return `${x},${255 - Math.min(255, Math.max(0, level(x)))}`
  }).join(' ')
  const set = (i: number, height: number) => changeFilter({ [pointKey(channel, i)]: Math.round(Math.min(255, Math.max(0, height))) })
  const at = (event: React.PointerEvent) => {
    const box = plot.current!.getBoundingClientRect()
    return { x: ((event.clientX - box.left) / box.width) * 275 - 10, y: 265 - ((event.clientY - box.top) / box.height) * 275 }
  }
  return (
    <>
      <Choice label="Channel" value={channel} onChange={setChannel} options={(Object.keys(CHANNELS) as Channel[]).map((value) => ({ value, label: CHANNELS[value] }))} />
      <svg
        ref={plot} className="curve" viewBox="-10 -10 275 275"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          const { x, y } = at(event)
          // The point nearest to the press, so nobody has to hit a small dot.
          held.current = STOPS.reduce((near, stop, i) => (Math.abs(stop - x) < Math.abs(STOPS[near] - x) ? i : near), 0)
          set(held.current, y)
        }}
        onPointerMove={(event) => held.current !== null && set(held.current, at(event).y)}
        onPointerUp={() => (held.current = null)}
        onPointerCancel={() => (held.current = null)}
      >
        <rect width="255" height="255" rx="6" />
        <path d="M64 0V255M128 0V255M192 0V255M0 64H255M0 128H255M0 192H255M0 255L255 0" />
        <polyline points={line} stroke={COLORS[channel]} />
        {STOPS.map((stop, i) => (
          <circle
            key={stop} cx={stop} cy={255 - heights[i]} r="7" fill={COLORS[channel]} tabIndex={0} role="slider"
            aria-label={['Black', 'Shadows', 'Middle', 'Highlights', 'White'][i]} aria-valuemin={0} aria-valuemax={255} aria-valuenow={heights[i]}
            onKeyDown={(event) => {
              const by = { ArrowUp: 4, ArrowDown: -4 }[event.key]
              if (!by) return
              event.preventDefault()
              event.stopPropagation()
              set(i, heights[i] + by)
            }}
          />
        ))}
      </svg>
      <p>Drag a point up to lighten those tones, or down to darken them.</p>
    </>
  )
}
