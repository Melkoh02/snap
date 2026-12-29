import { settle } from '../editor/commands'
import { openFiles } from '../editor/files'
import { useEditor } from '../editor/store'

/** Ask before a picture with unexported changes is replaced. */
export function leaving(then: () => void) {
  settle()
  if (!useEditor.getState().width || useEditor.getState().saved) return then()
  useEditor.setState({
    session: {
      kind: 'leave',
      then: () => {
        useEditor.setState({ session: null })
        then()
      },
    },
  })
}

export function pickFiles(fresh: boolean) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true })
  input.onchange = () => openFiles([...(input.files ?? [])], fresh)
  input.click()
}
