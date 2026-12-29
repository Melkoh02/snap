import { ArrowDownToLine, Copy, Eye, EyeOff, Plus, Trash2, Type, VenetianMask, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { addEmptyLayer, deleteLayer, duplicateLayer, mergeDown, moveLayer, settle } from '../editor/commands'
import { addMask } from '../editor/mask'
import { calm, SPRING } from '../editor/motion'
import { changeLayer, endEdit, travel, useEditor } from '../editor/store'
import { BLENDS, type Layer } from '../editor/types'
import { ColorPicker } from './Color'
import { Choice, Select, Slider } from './controls'
import { SessionPanel } from './SessionPanel'
import { useNarrow } from './useNarrow'
import { usePresence } from './usePresence'

const ROW = 52

/** Colour and layers, or the settings of whatever is being applied. */
export function Side() {
  const open = useEditor((s) => s.sideOpen)
  const kind = useEditor((s) => s.session?.kind)
  const empty = useEditor((s) => !s.width)
  const [tab, setTab] = useState<'layers' | 'history'>('layers')
  const panel = kind && kind !== 'transform' && kind !== 'crop' && kind !== 'corners'
  const narrow = useNarrow()
  const visible = open || !!panel
  const presence = usePresence(visible, 200)
  const closing = narrow && presence.closing
  const [hadPanel, setHadPanel] = useState(false)
  if (visible && hadPanel !== !!panel) setHadPanel(!!panel)
  const showPanel = visible ? !!panel : closing && hadPanel
  return (
    <aside className="side" data-open={visible || closing} data-closing={closing} data-session={showPanel} inert={closing}>
      {showPanel ? <SessionPanel /> : (
        <>
          <ColorPicker />
          <div className="side-tabs">
            <Choice label="Show" value={tab} onChange={setTab} options={[{ value: 'layers', label: 'Layers' }, { value: 'history', label: 'History' }]} />
            <button type="button" className="tool small-only" aria-label="Close" onClick={() => useEditor.setState({ sideOpen: false })}><X /></button>
          </div>
          {!empty && (tab === 'layers' ? <Layers /> : <History />)}
        </>
      )}
    </aside>
  )
}

function Layers() {
  const layers = useEditor((s) => s.layers)
  const activeId = useEditor((s) => s.activeId)
  const at = layers.findIndex((l) => l.id === activeId)
  const active = layers[at]
  const after = (run: () => void) => () => {
    settle()
    run()
  }
  // Rows slide to their new places instead of jumping there.
  const list = useRef<HTMLUListElement>(null)
  const before = useRef<string[]>([])
  useLayoutEffect(() => {
    const ids = layers.map((l) => l.id).toReversed()
    const old = before.current
    before.current = ids
    if (calm() || !ids.some((id) => old.includes(id))) return
    ids.forEach((id, i) => {
      const row = list.current!.children[i]
      const was = old.indexOf(id)
      if (was < 0) row.animate([{ opacity: 0, transform: 'scale(.92)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: SPRING })
      // Added to a slide that is still going, so quick changes stay smooth.
      else if (was !== i) row.animate([{ transform: `translateY(${(was - i) * ROW}px)` }, { transform: 'none' }], { duration: 260, easing: SPRING, composite: 'add' })
    })
  }, [layers])
  return (
    <>
      <ul className="layers" ref={list}>
        {layers.toReversed().map((layer) => <Row key={layer.id} layer={layer} active={layer.id === activeId} />)}
      </ul>
      <div className="layer-settings">
        {active && (
          <>
            <Slider
              label="Opacity" min={0} max={100} value={Math.round(active.opacity * 100)} display={`${Math.round(active.opacity * 100)}%`}
              onChange={(value) => changeLayer({ ...active, opacity: value / 100 }, 'Opacity', `opacity:${active.id}`)} onDone={endEdit}
            />
            <Select label="Blend mode" value={active.blend} options={BLENDS} onChange={(blend) => changeLayer({ ...active, blend }, 'Blend mode')} />
          </>
        )}
        <div className="layer-actions">
          <button type="button" className="tool" title="New layer (Ctrl+Shift+N)" aria-label="New layer" onClick={after(addEmptyLayer)}><Plus /></button>
          <button type="button" className="tool" title="Duplicate (Ctrl+J)" aria-label="Duplicate" disabled={!active} onClick={after(duplicateLayer)}><Copy /></button>
          <button type="button" className="tool" title={active?.mask ? 'Change the mask' : 'Add a mask, to hide parts without erasing them'} aria-label={active?.mask ? 'Change the mask' : 'Add mask'} disabled={!active} onClick={after(addMask)}><VenetianMask /></button>
          <button type="button" className="tool" title="Merge down (Ctrl+E)" aria-label="Merge down" disabled={at < 1} onClick={after(mergeDown)}><ArrowDownToLine /></button>
          <button type="button" className="tool" title="Delete layer" aria-label="Delete layer" disabled={layers.length < 2} onClick={after(() => deleteLayer())}><Trash2 /></button>
        </div>
      </div>
    </>
  )
}

function Row({ layer, active }: { layer: Layer; active: boolean }) {
  const [naming, setNaming] = useState(false)
  const masking = useEditor((s) => active && s.maskOn === layer.id)
  const [lifted, setLifted] = useState(false)

  const startDrag = (down: PointerEvent<HTMLButtonElement>) => {
    if (down.button) return
    const button = down.currentTarget
    const index = () => useEditor.getState().layers.findIndex((l) => l.id === layer.id)
    const start = index()
    let moving = false
    const move = (event: globalThis.PointerEvent) => {
      const rows = Math.round((down.clientY - event.clientY) / ROW)
      if (!moving && Math.abs(down.clientY - event.clientY) < 8) return
      if (!moving) {
        moving = true
        settle()
        setLifted(true)
        button.setPointerCapture(event.pointerId)
      }
      const last = useEditor.getState().layers.length - 1
      moveLayer(layer.id, Math.min(last, Math.max(0, start + rows)), `reorder:${layer.id}`)
    }
    const end = () => {
      button.removeEventListener('pointermove', move)
      button.removeEventListener('pointerup', end)
      button.removeEventListener('pointercancel', end)
      setLifted(false)
      if (moving) endEdit()
    }
    button.addEventListener('pointermove', move)
    button.addEventListener('pointerup', end)
    button.addEventListener('pointercancel', end)
  }

  const pick = () => {
    useEditor.setState({ maskOn: null })
    if (active) return
    settle()
    useEditor.setState({ activeId: layer.id })
  }
  return (
    <li className="layer" data-lifted={lifted} aria-current={active} data-hidden={!layer.visible}>
      <button
        type="button" className="layer-pick" title="Drag to reorder, double-click to rename"
        onPointerDown={startDrag} onClick={pick} onDoubleClick={() => setNaming(true)}
        onKeyDown={(event) => {
          if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
          event.preventDefault()
          event.stopPropagation()
          moveLayer(layer.id, useEditor.getState().layers.indexOf(layer) + (event.key === 'ArrowUp' ? 1 : -1))
        }}
      >
        <Thumbnail layer={layer} />
        {!naming && <span>{layer.name}</span>}
      </button>
      {naming && (
        <input
          className="layer-name" aria-label="Layer name" autoFocus defaultValue={layer.name}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => (event.key === 'Enter' || event.key === 'Escape') && event.currentTarget.blur()}
          onBlur={(event) => {
            const name = event.target.value.trim()
            setNaming(false)
            if (name && name !== layer.name) changeLayer({ ...layer, name }, 'Rename layer')
          }}
        />
      )}
      {layer.mask && !naming && (
        <button
          type="button" className="mask-pick" aria-label={`Mask of ${layer.name}`} title="Change the mask" aria-pressed={masking}
          onClick={() => {
            settle()
            useEditor.setState({ activeId: layer.id, maskOn: layer.id })
          }}
        >
          <Thumbnail layer={{ ...layer, canvas: layer.mask.canvas, x: layer.x + layer.mask.dx, y: layer.y + layer.mask.dy }} />
        </button>
      )}
      {layer.text && !naming && <Type className="layer-kind" aria-label="Text" />}
      <button
        type="button" className="tool" aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`} title={layer.visible ? 'Hide' : 'Show'}
        onClick={() => {
          settle()
          const now = useEditor.getState().layers.find((l) => l.id === layer.id)
          if (now) changeLayer({ ...now, visible: !now.visible }, now.visible ? 'Hide layer' : 'Show layer')
        }}
      >
        {layer.visible ? <Eye /> : <EyeOff />}
      </button>
    </li>
  )
}

function Thumbnail({ layer }: { layer: Layer }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const width = useEditor((s) => s.width)
  const height = useEditor((s) => s.height)
  const { canvas, x, y } = layer
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!
    const side = ctx.canvas.width
    const by = side / Math.max(width, height)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, side, side)
    ctx.translate((side - width * by) / 2, (side - height * by) / 2)
    ctx.beginPath()
    ctx.rect(0, 0, width * by, height * by)
    ctx.clip()
    ctx.fillStyle = '#e4e4e4'
    ctx.fillRect(0, 0, side, side)
    ctx.imageSmoothingQuality = 'medium'
    ctx.drawImage(canvas, x * by, y * by, canvas.width * by, canvas.height * by)
  }, [canvas, x, y, width, height])
  return <canvas ref={ref} width={80} height={80} />
}

function History() {
  const past = useEditor((s) => s.past)
  const future = useEditor((s) => s.future)
  const label = useEditor((s) => s.label)
  const labels = [...past.map((s) => s.label), label, ...future.toReversed().map((s) => s.label)]
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' })
  }, [label, past.length])
  return (
    <ol className="history">
      {labels.map((text, i) => (
        <li key={i}>
          <button type="button" ref={i === past.length ? current : undefined} aria-current={i === past.length} data-undone={i > past.length} onClick={() => { settle(); travel(i - useEditor.getState().past.length) }}>
            {text}
          </button>
        </li>
      ))}
    </ol>
  )
}
