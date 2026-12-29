import { drawn, scaleCanvas } from './canvas'
import { pasteCopied, settle } from './commands'
import { flatten } from './draw'
import { addLayer, newLayer, notify, showDoc, useEditor, whileBusy } from './store'
import type { Canvas } from './types'

/** What a phone or a desktop can hold comfortably in one layer. */
const MOST_PIXELS = matchMedia('(pointer: coarse)').matches ? 16e6 : 64e6
export const LONGEST = 16000

async function read(file: File): Promise<Canvas> {
  const bitmap = await createImageBitmap(file)
  const by = Math.min(1, Math.sqrt(MOST_PIXELS / (bitmap.width * bitmap.height)), LONGEST / Math.max(bitmap.width, bitmap.height))
  const canvas = drawn(bitmap.width * by, bitmap.height * by, (ctx) => {
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, ctx.canvas.width, ctx.canvas.height)
  })
  bitmap.close()
  if (by < 1) notify(`${file.name} was made smaller, to ${canvas.width} × ${canvas.height}, so this device can work with it.`)
  return canvas
}

const nameOf = (file: File) => file.name.replace(/\.[^.]+$/, '') || 'Picture'

/** Open pictures. The first becomes the document if there is none, or if `fresh`; the rest become layers. */
export function openFiles(files: File[], fresh = false) {
  const pictures = files.filter((f) => f.type.startsWith('image/'))
  if (!pictures.length) return files.length ? notify('Only pictures can be opened here.') : undefined
  settle()
  return whileBusy('Opening…', async () => {
    let replace = fresh || !useEditor.getState().width
    for (const file of pictures) {
      const canvas = await read(file).catch(() => null)
      if (!canvas) {
        notify(`${file.name} couldn’t be opened. This browser may not support its format.`)
        continue
      }
      if (replace) {
        const layer = newLayer('Background', canvas)
        showDoc({ width: canvas.width, height: canvas.height, layers: [layer], activeId: layer.id }, nameOf(file), 'Open')
        replace = false
      } else place(canvas, nameOf(file))
    }
  })
}

/** Add a picture as a layer in the middle, no larger than the document. */
function place(canvas: Canvas, name: string) {
  const { width, height } = useEditor.getState()
  const by = Math.min(1, width / canvas.width, height / canvas.height)
  const fitted = by < 1 ? scaleCanvas(canvas, canvas.width * by, canvas.height * by) : canvas
  addLayer(newLayer(name, fitted, Math.round((width - fitted.width) / 2), Math.round((height - fitted.height) / 2)), 'Add picture')
  useEditor.setState({ tool: 'move' })
}

export function onPaste(event: ClipboardEvent) {
  if ((event.target as HTMLElement).closest?.('input, textarea')) return
  const file = [...(event.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
  event.preventDefault()
  if (!file) return void (useEditor.getState().width && pasteCopied())
  createImageBitmap(file).then((bitmap) => {
    // Our own copy comes back from the clipboard without its place, so use the original.
    if (!useEditor.getState().width || !pasteCopied(bitmap)) openFiles([new File([file], 'Pasted.png', { type: file.type })])
  }, () => notify('What was copied couldn’t be pasted.'))
}

export const FORMATS = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' } as const
export type Format = keyof typeof FORMATS

export function encode(format: Format, quality: number, scale: number): Promise<File> {
  settle()
  const state = useEditor.getState()
  let picture = flatten(state)
  if (scale !== 1) picture = scaleCanvas(picture, picture.width * scale, picture.height * scale)
  if (format === 'jpg') {
    const over = picture
    picture = drawn(over.width, over.height, (ctx) => {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, over.width, over.height)
      ctx.drawImage(over, 0, 0)
    })
  }
  return new Promise((done, fail) => {
    picture.toBlob((blob) => {
      // Some browsers can't write WebP and quietly give PNG instead.
      if (blob?.type !== FORMATS[format]) return fail(new Error('format'))
      done(new File([blob], `${state.name.trim() || 'Untitled'}.${format}`, { type: blob.type }))
    }, FORMATS[format], quality / 100)
  })
}

export function saveToDisk(file: File) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
  useEditor.setState({ saved: true })
}
