import { useEffect } from 'react'
import * as commands from '../editor/commands'
import { onPaste } from '../editor/files'
import { isSaving } from '../editor/project'
import { isBrush, setBrush, swapColors, useEditor } from '../editor/store'
import { fit, glideBy, glideTo } from '../editor/view'
import { toggleHelp } from './help'
import { pickFiles } from './pickFiles'
import { TOOLS } from './toolList'

/** Keys that change what a press on the picture does. */
export const held = { space: false }

const withCtrl: Record<string, (shift: boolean) => void> = {
  z: (shift) => (shift ? commands.redo() : commands.undo()),
  y: () => commands.redo(),
  a: () => commands.selectAll(),
  d: () => commands.deselect(),
  i: () => commands.invertSelection(),
  c: () => void commands.copy(),
  x: () => commands.cut(),
  j: () => commands.duplicateLayer(),
  e: () => commands.mergeDown(),
  n: (shift) => shift && commands.addEmptyLayer(),
}

const plain: Record<string, (shift: boolean) => void> = {
  x: swapColors,
  '0': fit,
  '1': () => glideTo(1),
  '+': () => glideBy(1.4),
  '=': () => glideBy(1.4),
  '-': () => glideBy(1 / 1.4),
  '[': () => resizeBrush(1 / 1.2),
  ']': () => resizeBrush(1.2),
  delete: () => commands.clearSelected(),
  backspace: () => commands.clearSelected(),
  enter: () => void commands.applySession(),
  escape: () => (useEditor.getState().session ? commands.cancelSession() : commands.deselect()),
  arrowleft: (shift) => commands.nudge(shift ? -10 : -1, 0),
  arrowright: (shift) => commands.nudge(shift ? 10 : 1, 0),
  arrowup: (shift) => commands.nudge(0, shift ? -10 : -1),
  arrowdown: (shift) => commands.nudge(0, shift ? 10 : 1),
}

function resizeBrush(by: number) {
  const { tool, options } = useEditor.getState()
  if (!isBrush(tool)) return
  const { size } = options.brushes[tool]
  setBrush(tool, { size: Math.min(500, Math.max(1, by > 1 ? Math.ceil(size * by) : Math.floor(size * by))) })
}

function onKeyDown(event: KeyboardEvent) {
  const target = event.target as HTMLElement
  const typing = target.matches('input:not([type="range"]), textarea, select')
  const key = event.key.toLowerCase()
  if (typing || document.querySelector('dialog[open]')) return
  const { width, session, busy } = useEditor.getState()
  if (key === '?') return toggleHelp()
  if ((event.ctrlKey || event.metaKey) && key === 'o') {
    event.preventDefault()
    return pickFiles(true)
  }
  if (!width || busy) return
  if (key === ' ') {
    if (target.matches('button')) return
    event.preventDefault()
    held.space = true
    return
  }
  const run = event.ctrlKey || event.metaKey ? withCtrl[key] : event.altKey ? undefined : plain[key]
  const tool = TOOLS.find((t) => t?.key.toLowerCase() === key)
  if (event.ctrlKey || event.metaKey) {
    if (!run) return
    event.preventDefault()
    if (key !== 'z' && key !== 'y') commands.settle()
    return run(event.shiftKey)
  }
  if (event.shiftKey && key === 'f') return commands.fillSelection()
  if (run) {
    if (key === 'enter' && target.matches('button')) return
    if (key.startsWith('arrow') && target.matches('input')) return
    if ((key === 'delete' || key === 'backspace') && session) return session.kind === 'corners' ? commands.dropCorner() : undefined
    event.preventDefault()
    run(event.shiftKey)
  } else if (tool && !event.altKey) commands.setTool(tool.id)
}

export function useShortcuts() {
  useEffect(() => {
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === ' ') held.space = false
    }
    const onBlur = () => void (held.space = false)
    const onLeave = (event: BeforeUnloadEvent) => {
      if (isSaving()) event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    window.addEventListener('paste', onPaste)
    window.addEventListener('beforeunload', onLeave)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('paste', onPaste)
      window.removeEventListener('beforeunload', onLeave)
    }
  }, [])
}
