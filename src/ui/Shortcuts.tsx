import { X } from 'lucide-react'
import { HELP_ID, toggleHelp } from './help'
import { TOOLS } from './toolList'

const SHORTCUTS = [
  ['Brush size', '[ ]'],
  ['Swap colours', 'X'],
  ['Pick a colour with the brush', 'Alt Click'],
  ['Straight line with the brush', 'Shift Click'],
  ['Add to a selection', 'Shift Drag'],
  ['Take away from a selection', 'Alt Drag'],
  ['Take back the last corner', 'Backspace'],
  ['Move the layer by one pixel', '← → ↑ ↓'],
  ['Apply or cancel', 'Enter Esc'],
  ['Look around', 'Space Drag'],
  ['Zoom', 'Ctrl Wheel'],
  ['Fit, or actual size', '0 1'],
  ['Undo', 'Ctrl Z'],
  ['Redo', 'Ctrl Shift Z'],
]

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent)

export function Shortcuts() {
  const all = [...TOOLS.flatMap((tool) => (tool ? [[tool.name, tool.key]] : [])), ...SHORTCUTS]
  return (
    <dialog id={HELP_ID} className="help" aria-label="Keyboard shortcuts" onClick={(event) => event.target === event.currentTarget && toggleHelp()}>
      <div>
        <header>
          <h2>Keyboard shortcuts</h2>
          <button type="button" className="tool" aria-label="Close" onClick={toggleHelp}><X /></button>
        </header>
        <dl>
          {all.map(([action, keys]) => (
            <div key={action}>
              <dt>{action}</dt>
              <dd>{keys.split(' ').map((key) => <kbd key={key}>{isMac && key === 'Ctrl' ? '⌘' : key}</kbd>)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </dialog>
  )
}
