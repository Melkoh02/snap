import { useEffect } from 'react'
import { openFiles } from './editor/files'
import { useEditor } from './editor/store'
import { restyle } from './editor/tools'
import { Header } from './ui/Header'
import { Side } from './ui/Layers'
import { Notice } from './ui/Notice'
import { Options, OptionsMenu, Zoom } from './ui/Options'
import { Shortcuts } from './ui/Shortcuts'
import { Stage } from './ui/Stage'
import { Tools } from './ui/Tools'
import { useShortcuts } from './ui/useShortcuts'
import { useNarrow } from './ui/useNarrow'

export function App() {
  useShortcuts()
  const narrow = useNarrow()
  // Text being written takes the colour as it is picked.
  useEffect(() => useEditor.subscribe((now, before) => {
    if (now.primary !== before.primary && now.typing && now.typing === before.typing) restyle({ color: now.primary })
  }), [])
  return (
    <div
      className="app"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault()
        openFiles([...event.dataTransfer.files])
      }}
    >
      <Header />
      <Tools />
      <Stage />
      <div className="under">
        {narrow ? <OptionsMenu /> : <Options />}
        <Zoom />
      </div>
      <Side />
      <Notice />
      <Shortcuts />
    </div>
  )
}
