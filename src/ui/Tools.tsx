import { Circle } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { setTool } from '../editor/commands'
import { calm } from '../editor/motion'
import { useEditor } from '../editor/store'
import { ColorPicker } from './Color'
import { Glide } from './Glide'
import { Menu } from './Menu'
import { TOOLS } from './toolList'

export function Tools() {
  const tool = useEditor((s) => s.tool)
  const empty = useEditor((s) => !s.width)
  const primary = useEditor((s) => s.primary)
  const row = useRef<HTMLDivElement>(null)
  // On a phone the row scrolls, so bring the current tool into sight.
  useEffect(() => {
    row.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: calm() ? 'auto' : 'smooth' })
  }, [tool])
  return (
    <div ref={row} className="tools" role="toolbar" aria-label="Tools">
      <Menu label="Colour" className="tool colors" trigger={<><Circle fill={primary} /><span className="small-only">Colour</span></>}>
        <ColorPicker />
      </Menu>
      {TOOLS.map((item, i) => item ? (
        <button
          key={item.id} type="button" className="tool" title={`${item.name} (${item.key})`} aria-label={item.name}
          aria-pressed={tool === item.id} disabled={empty} onClick={() => setTool(item.id)}
        >
          <item.Icon />
          <span className="small-only">{item.name.replace('Colour picker', 'Picker').replace('Select brush', 'Mark')}</span>
        </button>
      ) : <hr key={i} />)}
      <Glide />
    </div>
  )
}
