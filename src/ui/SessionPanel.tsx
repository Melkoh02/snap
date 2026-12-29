import { useState } from 'react'
import { applySession, cancelSession, newDocument, resizePicture, resizeSpace } from '../editor/commands'
import { changeFilter } from '../editor/filtering'
import { filterOf, startValues } from '../editor/filters'
import { LONGEST } from '../editor/files'
import { useEditor } from '../editor/store'
import { CurveEditor } from './CurveEditor'
import { Choice, NumberField, Slider } from './controls'

/** Settings for something about to be applied. It takes the side's place, so the picture stays in view. */
export function SessionPanel() {
  const current = useEditor((s) => s.session)
  // What was being set, while the panel leaves.
  const [last, setLast] = useState(current)
  if (current && current !== last) setLast(current)
  const session = current ?? last
  const busy = useEditor((s) => !!s.busy)
  if (session?.kind === 'resize') return <ResizePanel />
  if (session?.kind === 'canvas') return <CanvasPanel />
  if (session?.kind === 'new') return <NewPanel />
  if (session?.kind !== 'filter') return null
  const filter = filterOf(session.id)
  return (
    <Panel title={filter.name} action="Apply" onApply={applySession} busy={busy}>
      {session.id === 'curves' ? <CurveEditor values={session.values} /> : filter.params.map(({ key, label, min, max, step, unit }) => {
        const value = session.values[key]
        return (
          <Slider
            key={key} label={label} min={min} max={max} step={step ?? 1} value={value}
            display={`${step ? value.toFixed(2) : value}${unit ?? ''}`} onChange={(next) => changeFilter({ [key]: next })}
          />
        )
      })}
      <button type="button" className="wide" onClick={() => changeFilter(startValues(session.id))}>Reset</button>
    </Panel>
  )
}

type PanelProps = { title: string; action: string; onApply: () => void; busy?: boolean; children: React.ReactNode }

function Panel({ title, action, onApply, busy, children }: PanelProps) {
  return (
    <form className="session" onSubmit={(event) => { event.preventDefault(); onApply() }}>
      <h2>{title}</h2>
      {children}
      <div className="pair">
        <button type="button" className="wide" onClick={cancelSession}>Cancel</button>
        <button type="submit" className="primary wide" disabled={busy}>{action}</button>
      </div>
    </form>
  )
}

const close = () => useEditor.setState({ session: null })

function ResizePanel() {
  const { width, height } = useEditor.getState()
  const [size, setSize] = useState({ width, height })
  const [linked, setLinked] = useState<'yes' | 'no'>('yes')
  const set = (change: Partial<typeof size>) => {
    if (linked === 'no') return setSize({ ...size, ...change })
    const by = change.width ? change.width / width : change.height! / height
    setSize({ width: change.width ?? Math.max(1, Math.round(width * by)), height: change.height ?? Math.max(1, Math.round(height * by)) })
  }
  return (
    <Panel title="Resize picture" action="Resize" onApply={() => { close(); resizePicture(size.width, size.height) }}>
      <div className="pair">
        <NumberField label="Width" value={size.width} max={LONGEST} onChange={(value) => set({ width: value })} />
        <NumberField label="Height" value={size.height} max={LONGEST} onChange={(value) => set({ height: value })} />
      </div>
      <Choice label="Shape" value={linked} onChange={setLinked} options={[{ value: 'yes', label: 'Keep shape' }, { value: 'no', label: 'Stretch' }]} />
      <Choice
        label="Scale" value={null} onChange={(by) => setSize({ width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)) })}
        options={[0.25, 0.5, 0.75, 2].map((value) => ({ value, label: `${value * 100}%` }))}
      />
    </Panel>
  )
}

function CanvasPanel() {
  const { width, height } = useEditor.getState()
  const [size, setSize] = useState({ width, height })
  const [at, setAt] = useState({ x: 0.5, y: 0.5 })
  const names = { x: ['left', 'middle', 'right'], y: ['top', 'middle', 'bottom'] }
  return (
    <Panel title="Canvas size" action="Change" onApply={() => { close(); resizeSpace(size.width, size.height, at) }}>
      <p>Adds or removes space around the picture without scaling it.</p>
      <div className="pair">
        <NumberField label="Width" value={size.width} max={LONGEST} onChange={(value) => setSize({ ...size, width: value })} />
        <NumberField label="Height" value={size.height} max={LONGEST} onChange={(value) => setSize({ ...size, height: value })} />
      </div>
      <div className="anchor">
        <span>Keep the picture at</span>
        <div role="group" aria-label="Keep the picture at">
          {[0, 0.5, 1].flatMap((y) => [0, 0.5, 1].map((x) => (
            <button key={`${x} ${y}`} type="button" aria-label={`${names.y[y * 2]} ${names.x[x * 2]}`} aria-pressed={at.x === x && at.y === y} onClick={() => setAt({ x, y })} />
          )))}
        </div>
      </div>
    </Panel>
  )
}

const SIZES = [
  { name: 'Full HD', width: 1920, height: 1080 },
  { name: 'Square', width: 1080, height: 1080 },
  { name: 'Portrait', width: 1080, height: 1350 },
  { name: 'Story', width: 1080, height: 1920 },
  { name: 'A4', width: 2480, height: 3508 },
  { name: 'Icon', width: 512, height: 512 },
]

function NewPanel() {
  const [size, setSize] = useState({ width: 1920, height: 1080 })
  const [paper, setPaper] = useState<'white' | 'clear' | 'color'>('white')
  const color = useEditor((s) => s.primary)
  return (
    <Panel title="New picture" action="Create" onApply={() => newDocument(size.width, size.height, { white: '#ffffff', clear: null, color }[paper])}>
      <Choice
        label="Size" value={SIZES.find((s) => s.width === size.width && s.height === size.height)?.name ?? null}
        onChange={(name) => {
          const { width, height } = SIZES.find((s) => s.name === name)!
          setSize({ width, height })
        }}
        options={SIZES.map(({ name }) => ({ value: name, label: name }))}
      />
      <div className="pair">
        <NumberField label="Width" value={size.width} max={8000} onChange={(width) => setSize({ ...size, width })} />
        <NumberField label="Height" value={size.height} max={8000} onChange={(height) => setSize({ ...size, height })} />
      </div>
      <Choice label="Background" value={paper} onChange={setPaper} options={[{ value: 'white', label: 'White' }, { value: 'clear', label: 'Clear' }, { value: 'color', label: 'Main colour' }]} />
    </Panel>
  )
}
