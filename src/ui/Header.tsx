import { ChevronDown, Download, FilePlus, FolderOpen, ImagePlus, Keyboard, Layers, Menu as MenuIcon, Redo2, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { MENUS, redo, settle, undo, type Command } from '../editor/commands'
import { encode, saveToDisk, type Format } from '../editor/files'
import { rename, useEditor, whileBusy, notify } from '../editor/store'
import { Choice, Slider } from './controls'
import { toggleHelp } from './help'
import { Menu } from './Menu'
import { install, useInstall } from '../install'
import { pickFiles } from './pickFiles'
import { Projects } from './Projects'

export function Header() {
  const name = useEditor((s) => s.name)
  const empty = useEditor((s) => !s.width)
  const canUndo = useEditor((s) => s.past.length > 0 || !!s.session)
  const canRedo = useEditor((s) => s.future.length > 0 && !s.session)
  const sideOpen = useEditor((s) => s.sideOpen)
  return (
    <header className="header">
      <input
        className="name" aria-label="Picture name" value={name} spellCheck={false}
        onChange={(event) => rename(event.target.value)}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      />
      <Menu label="File" list className="tool files" trigger={<ChevronDown />}>
        {(close) => <FileCommands close={close} empty={empty} />}
      </Menu>
      <nav className="menus" aria-label="Commands">
        {MENUS.map((menu) => (
          <Menu key={menu.name} label={menu.name} list disabled={empty} trigger={menu.name}>
            {(close) => <Commands groups={menu.groups} close={close} />}
          </Menu>
        ))}
      </nav>
      <span className="push" />
      <button type="button" className="tool undo" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!canUndo} onClick={undo}><Undo2 /></button>
      <button type="button" className="tool redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!canRedo} onClick={redo}><Redo2 /></button>
      <button type="button" className="tool narrow" title="Layers" aria-label="Layers" disabled={empty} aria-expanded={sideOpen} onClick={() => { settle(); useEditor.setState({ sideOpen: !sideOpen }) }}><Layers /></button>
      <div className="narrow">
        <Menu label="Commands" list disabled={empty} trigger={<MenuIcon />}>
          {(close) => MENUS.map((menu) => (
            <section key={menu.name}><h2>{menu.name}</h2><Commands groups={menu.groups} close={close} /></section>
          ))}
        </Menu>
      </div>
      <ExportMenu disabled={empty} />
    </header>
  )
}

function FileCommands({ close, empty }: { close: () => void; empty: boolean }) {
  const canInstall = useInstall((s) => !!s.prompt)
  const run = (action: () => void) => () => {
    close()
    action()
  }
  return (
    <div className="commands">
      <button type="button" onClick={run(() => { settle(); useEditor.setState({ session: { kind: 'new' } }) })}><FilePlus />New…</button>
      <button type="button" onClick={run(() => pickFiles(true))}><FolderOpen />Open…<kbd>Ctrl O</kbd></button>
      <button type="button" disabled={empty} onClick={run(() => pickFiles(false))}><ImagePlus />Add a picture as a layer…</button>
      <Projects close={close} />
      <hr />
      {canInstall && <button type="button" onClick={run(install)}><Download />Install as an app</button>}
      <button type="button" className="with-keyboard" onClick={run(toggleHelp)}><Keyboard />Keyboard shortcuts<kbd>?</kbd></button>
    </div>
  )
}

function Commands({ groups, close }: { groups: Command[][]; close: () => void }) {
  const doc = useEditor()
  return (
    <div className="commands">
      {groups.map((group, i) => (
        <div key={i} role="group">
          {i > 0 && <hr />}
          {group.map((command) => (
            <button key={command.label} type="button" disabled={command.disabled?.(doc)} onClick={() => { close(); settle(); command.run() }}>
              {command.label}
              {command.keys && <kbd>{command.keys}</kbd>}
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}

function ExportMenu({ disabled }: { disabled: boolean }) {
  const [format, setFormat] = useState<Format>('png')
  const [quality, setQuality] = useState(90)
  const [scale, setScale] = useState(1)
  const width = useEditor((s) => s.width)
  const height = useEditor((s) => s.height)
  const save = (use: (file: File) => void) =>
    whileBusy('Exporting…', () => encode(format, quality, scale).then(use, () => notify('This browser can’t write that format. Choose PNG or JPG.')))
  const canShare = matchMedia('(pointer: coarse)').matches && !!navigator.canShare
  return (
    <Menu label="Export" align="right" className="primary" disabled={disabled} trigger="Export">
      <Choice label="Format" value={format} onChange={setFormat} options={[{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }, { value: 'webp', label: 'WebP' }]} />
      {format !== 'png' && <Slider label="Quality" min={10} max={100} value={quality} display={`${quality}%`} onChange={setQuality} />}
      <Choice label="Size" value={scale} onChange={setScale} options={[0.25, 0.5, 1, 2].map((value) => ({ value, label: `${value * 100}%` }))} />
      <p>
        {Math.round(width * scale)} × {Math.round(height * scale)}
        <br />
        {{ png: 'Exact, and keeps clear areas', jpg: 'Small files; clear areas turn white', webp: 'Small files, and keeps clear areas' }[format]}
      </p>
      <button type="button" className="primary wide" onClick={() => save(saveToDisk)}>Save picture</button>
      {canShare && <button type="button" className="wide" onClick={() => save((file) => navigator.share({ files: [file] }).catch(() => {}))}>Share</button>}
    </Menu>
  )
}
