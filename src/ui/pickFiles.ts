import { openFiles } from '../editor/files'

export function pickFiles(fresh: boolean) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true })
  input.onchange = () => openFiles([...(input.files ?? [])], fresh)
  input.click()
}
