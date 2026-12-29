import {
  AlignCenter, AlignLeft, AlignRight, ArrowUpRight, Bold, Check, Circle, Italic, Minus, Plus, SlidersHorizontal, Square, SquareDashed, Star, Triangle, X, CircleDashed,
  SquaresExclude, SquaresIntersect, SquaresSubtract, SquaresUnite, Squircle,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { applySession, cancelSession, setTool } from '../editor/commands'
import { live } from '../editor/live'
import { isLine } from '../editor/shapes'
import { isBrush, setBrush, setOptions, useEditor, type BrushTool } from '../editor/store'
import { FONTS } from '../editor/text'
import { finishTyping, restyle } from '../editor/tools'
import { fit, glideBy, glideTo, viewOf } from '../editor/view'
import { Choice, Select, Slider } from './controls'
import { Menu } from './Menu'
import { useNarrow } from './useNarrow'

/** What the current tool can do differently, in the row under the picture. */
export function Options() {
  const tool = useEditor((s) => s.tool)
  const empty = useEditor((s) => !s.width)
  const kind = useEditor((s) => s.session?.kind)
  const masking = useEditor((s) => s.maskOn !== null && s.maskOn === s.activeId && !!s.layers.find((l) => l.id === s.activeId)?.mask)
  return (
    <div key={`${tool} ${kind}`} className="options" role="toolbar" aria-label="Tool options">
      {!empty && (kind === 'transform' ? <Finish>Drag the corners to resize. Hold Shift to stretch.</Finish> : kind === 'corners' ? <Finish>Click each corner. Click the first one to finish.</Finish> : (
        <>
          {isBrush(tool) && <BrushOptions tool={tool} />}
          {masking && (tool === 'brush' || tool === 'eraser') && <p>Mask: erase to hide, brush to bring back.</p>}
          {tool === 'move' && <p>Drag to move the layer. Drag a corner to resize it, or the top handle to turn it.</p>}
          {(tool === 'select' || tool === 'lasso' || tool === 'wand') && <SelectOptions tool={tool} />}
          {tool === 'crop' && <CropOptions />}
          {tool === 'fill' && <Matching />}
          {tool === 'gradient' && (masking ? <p>On the mask, drag from what should stay to what should fade away.</p> : <GradientOptions />)}
          {tool === 'shape' && <ShapeOptions />}
          {tool === 'text' && <TextOptions />}
          {tool === 'picker' && <p>Click a colour to use it. Alt+click sets the second colour.</p>}
          {tool === 'hand' && <p>Drag to look around. Holding Space does the same with any tool.</p>}
        </>
      ))}
    </div>
  )
}

export function Zoom() {
  const empty = useEditor((s) => !s.width)
  const zoom = useEditor((s) => viewOf(s).zoom)
  return (
    <div className="zoom">
      <button type="button" className="tool" title="Zoom out (−)" aria-label="Zoom out" disabled={empty} onClick={() => glideBy(1 / 1.4)}><Minus /></button>
      <button type="button" className="tool percent" title="Fit the picture (0). Double-click for actual size (1)" disabled={empty} onClick={fit} onDoubleClick={() => glideTo(1)}>
        {empty ? '100%' : `${zoom < 0.1 ? (zoom * 100).toFixed(1) : Math.round(zoom * 100)}%`}
      </button>
      <button type="button" className="tool" title="Zoom in (+)" aria-label="Zoom in" disabled={empty} onClick={() => glideBy(1.4)}><Plus /></button>
    </div>
  )
}

function Finish({ children }: { children?: ReactNode }) {
  return (
    <>
      {children && <p>{children}</p>}
      <button type="button" className="tool" title="Cancel (Esc)" onClick={cancelSession}><X /><span>Cancel</span></button>
      <button type="button" className="tool solid" title="Apply (Enter)" onClick={applySession}><Check /><span>Apply</span></button>
    </>
  )
}

function Toggle({ label, icon, on, onChange }: { label: string; icon?: ReactNode; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" className="tool toggle" aria-pressed={on} aria-label={label} title={label} onClick={() => onChange(!on)}>
      {icon ?? <><i className="tick">{on && <Check />}</i><span>{label}</span></>}
    </button>
  )
}

const percent = (value: number) => `${Math.round(value)}%`

function BrushOptions({ tool }: { tool: BrushTool }) {
  const brush = useEditor((s) => s.options.brushes[tool])
  const { pixelBrush, retouch, allLayers } = useEditor((s) => s.options)
  const marking = useEditor((s) => s.options.selectMode)
  const square = pixelBrush && (tool === 'brush' || tool === 'eraser')
  if (tool === 'mark') {
    return (
      <>
        <Slider label="Size" min={1} max={500} curved value={brush.size} display={`${brush.size} px`} onChange={(size) => setBrush(tool, { size })} />
        <Choice
          label="Mode" value={marking === 'subtract' ? 'subtract' : 'add'} onChange={(value) => setOptions({ selectMode: value })}
          options={[{ value: 'add', title: 'Add', label: <SquaresUnite /> }, { value: 'subtract', title: 'Take away (Alt)', label: <SquaresSubtract /> }]}
        />
        <p>Paint over what you want to select.</p>
      </>
    )
  }
  return (
    <>
      {tool === 'retouch' && (
        <Select label="Retouch" value={retouch} onChange={(value) => setOptions({ retouch: value })} options={{ blur: 'Blur', sharpen: 'Sharpen', lighten: 'Lighten', darken: 'Darken', smudge: 'Smudge' }} />
      )}
      <Slider label="Size" min={1} max={500} curved value={brush.size} display={`${brush.size} px`} onChange={(size) => setBrush(tool, { size })} />
      {!square && tool !== 'heal' && <Slider label="Softness" min={0} max={100} value={brush.softness} display={percent(brush.softness)} onChange={(softness) => setBrush(tool, { softness })} />}
      {tool === 'heal' ? <p>Paint over something to replace it with what is around it.</p> : <Slider label={tool === 'retouch' ? 'Strength' : 'Opacity'} min={1} max={100} value={brush.opacity} display={percent(brush.opacity)} onChange={(opacity) => setBrush(tool, { opacity })} />}
      {(tool === 'brush' || tool === 'eraser') && <Toggle label="Pixels" on={pixelBrush} onChange={(on) => setOptions({ pixelBrush: on })} />}
      {tool === 'clone' && (
        <>
          <PickSource />
          <Toggle label="All layers" on={allLayers} onChange={(on) => setOptions({ allLayers: on })} />
        </>
      )}
    </>
  )
}

function PickSource() {
  const picking = useEditor((s) => s.pickingSource)
  return (
    <button type="button" className="tool toggle" aria-pressed={picking} title="Choose what to copy (Alt+click)" onClick={() => useEditor.setState({ pickingSource: !picking })}>
      <SquareDashed /><span>Pick source</span>
    </button>
  )
}

function Matching() {
  const { tolerance, connected, allLayers } = useEditor((s) => s.options)
  return (
    <>
      <Slider label="Tolerance" min={0} max={100} value={tolerance} display={percent(tolerance)} onChange={(value) => setOptions({ tolerance: value })} />
      <Toggle label="Connected" on={connected} onChange={(on) => setOptions({ connected: on })} />
      <Toggle label="All layers" on={allLayers} onChange={(on) => setOptions({ allLayers: on })} />
    </>
  )
}

function SelectOptions({ tool }: { tool: 'select' | 'lasso' | 'wand' }) {
  const { selectShape, selectMode, lasso } = useEditor((s) => s.options)
  return (
    <>
      {tool === 'select' && (
        <Choice
          label="Shape" value={selectShape} onChange={(value) => setOptions({ selectShape: value })}
          options={[{ value: 'rectangle', title: 'Rectangle', label: <SquareDashed /> }, { value: 'ellipse', title: 'Ellipse', label: <CircleDashed /> }]}
        />
      )}
      {tool === 'lasso' && (
        <Choice
          label="Draw" value={lasso} onChange={(value) => setOptions({ lasso: value })}
          options={[{ value: 'free', label: 'Freehand' }, { value: 'corners', label: 'Corners' }]}
        />
      )}
      <Choice
        label="Mode" value={selectMode} onChange={(value) => setOptions({ selectMode: value })}
        options={[
          { value: 'replace', title: 'New selection', label: <SquaresExclude /> },
          { value: 'add', title: 'Add (Shift)', label: <SquaresUnite /> },
          { value: 'subtract', title: 'Take away (Alt)', label: <SquaresSubtract /> },
          { value: 'intersect', title: 'Keep the overlap (Shift+Alt)', label: <SquaresIntersect /> },
        ]}
      />
      {tool === 'wand' && <Matching />}
    </>
  )
}

const RATIOS = { 0: 'Free', 1: '1:1', 0.8: '4:5', 1.5: '3:2', 1.7777777777777777: '16:9', 0.5625: '9:16' }

function CropOptions() {
  const session = useEditor((s) => s.session)
  const ratio = useEditor((s) => s.options.cropRatio)
  const setRatio = (cropRatio: number) => {
    setOptions({ cropRatio })
    const { width, height } = useEditor.getState()
    if (!cropRatio) return
    const w = Math.round(Math.min(width, height * cropRatio))
    const h = Math.round(w / cropRatio)
    if (session?.kind === 'crop') live.cropFrom = { box: session.box, at: performance.now() }
    useEditor.setState({ session: { kind: 'crop', box: { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), width: w, height: h } } })
  }
  if (session?.kind !== 'crop') return <button type="button" className="tool" onClick={() => setTool('crop')}>Crop again</button>
  return (
    <>
      <Select label="Shape" value={String(ratio)} onChange={(value) => setRatio(Number(value))} options={RATIOS as Record<string, string>} />
      <p className="numbers">{session.box.width} × {session.box.height}</p>
      <Finish />
    </>
  )
}

function GradientOptions() {
  const { gradient, gradientTo } = useEditor((s) => s.options)
  return (
    <>
      <Choice label="Shape" value={gradient} onChange={(value) => setOptions({ gradient: value })} options={[{ value: 'linear', label: 'Straight' }, { value: 'radial', label: 'Round' }]} />
      <Choice label="Ends in" value={gradientTo} onChange={(value) => setOptions({ gradientTo: value })} options={[{ value: 'second', label: 'Second colour' }, { value: 'clear', label: 'Clear' }]} />
    </>
  )
}

function ShapeOptions() {
  const { shape, shapeFilled, shapeLine } = useEditor((s) => s.options)
  return (
    <>
      <Choice
        label="Shape" value={shape} onChange={(value) => setOptions({ shape: value })}
        options={[
          { value: 'rectangle', title: 'Rectangle', label: <Square /> },
          { value: 'rounded', title: 'Rounded rectangle', label: <Squircle /> },
          { value: 'ellipse', title: 'Ellipse', label: <Circle /> },
          { value: 'triangle', title: 'Triangle', label: <Triangle /> },
          { value: 'star', title: 'Star', label: <Star /> },
          { value: 'line', title: 'Line', label: <Minus /> },
          { value: 'arrow', title: 'Arrow', label: <ArrowUpRight /> },
        ]}
      />
      {!isLine(shape) && <Choice label="Style" value={shapeFilled ? 'fill' : 'line'} onChange={(value) => setOptions({ shapeFilled: value === 'fill' })} options={[{ value: 'fill', label: 'Filled' }, { value: 'line', label: 'Outline' }]} />}
      {(isLine(shape) || !shapeFilled) && <Slider label="Line" min={1} max={100} curved value={shapeLine} display={`${shapeLine} px`} onChange={(value) => setOptions({ shapeLine: value })} />}
    </>
  )
}

const Done = () => <button type="button" className="tool solid" onClick={finishTyping}><Check /><span>Done</span></button>

function TextOptions() {
  const { font, fontSize, bold, italic, align } = useEditor((s) => s.options)
  const typing = useEditor((s) => s.typing)
  const narrow = useNarrow()
  return (
    <>
      <Select label="Font" value={font} onChange={(value) => restyle({ font: value })} options={Object.fromEntries(FONTS.map((f) => [f, f.replace(' Variable', '')]))} />
      <Slider label="Size" min={6} max={600} curved value={fontSize} display={`${Math.round(fontSize)} px`} onChange={(size) => restyle({ size })} />
      <span className="together">
        <Toggle label="Bold" icon={<Bold />} on={bold} onChange={(on) => restyle({ bold: on })} />
        <Toggle label="Italic" icon={<Italic />} on={italic} onChange={(on) => restyle({ italic: on })} />
      </span>
      <Choice
        label="Align" value={align} onChange={(value) => restyle({ align: value })}
        options={[{ value: 'left', title: 'Left', label: <AlignLeft /> }, { value: 'center', title: 'Centre', label: <AlignCenter /> }, { value: 'right', title: 'Right', label: <AlignRight /> }]}
      />
      {typing && !narrow && <Done />}
    </>
  )
}

/** On a narrow screen the options fold into one sheet, so none are out of reach. */
export function OptionsMenu() {
  const tool = useEditor((s) => s.tool)
  const kind = useEditor((s) => s.session?.kind)
  const typing = useEditor((s) => s.typing)
  const plain = tool === 'move' || tool === 'hand' || tool === 'picker'
  // What finishes something is never hidden in the sheet.
  if (kind === 'crop') return <div className="options"><CropOptions /></div>
  if (kind === 'transform' || kind === 'corners') return <div className="options"><Finish /></div>
  return (
    <>
      <Menu label="Tool options" disabled={plain} trigger={<><SlidersHorizontal /><span>Options</span></>}><Options /></Menu>
      {typing && <Done />}
    </>
  )
}
