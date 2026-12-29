import { drawn, scaleCanvas } from './canvas'
import { settle } from './commands'
import { flatten } from './draw'
import * as storage from './storage'
import { clearDoc, newId, notify, showDoc, useEditor, whileBusy } from './store'
import type { Canvas, Layer } from './types'

export type { SavedProject } from './storage'

/** Which project to open next time. */
const LAST = 'snap-project'
const WAIT = 800

/** Which stored picture a canvas is. Layers' canvases never change, so each is written only once. */
const stored = new WeakMap<Canvas, string>()
const idOf = (canvas: Canvas) => {
  if (!stored.has(canvas)) stored.set(canvas, newId())
  return stored.get(canvas)!
}

type Shown = ReturnType<typeof useEditor.getState>
let timer: ReturnType<typeof setTimeout> | undefined
let queue: Promise<unknown> = Promise.resolve()
let waiting = 0
let warned = false
/** Whether something would be lost if the page closed right now. */
export const isSaving = () => !!timer || waiting > 0

const toBlob = (canvas: Canvas) =>
  new Promise<Blob>((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('A layer couldn’t be stored')))))

async function write(state: Shown) {
  const { projectId, name, width, height, activeId, layers } = state
  const already = await storage.pictureIds()
  const pictures = new Map<string, Blob>()
  for (const canvas of layers.flatMap((l) => (l.mask ? [l.canvas, l.mask.canvas] : [l.canvas]))) {
    const id = idOf(canvas)
    if (!already.has(id) && !pictures.has(id)) pictures.set(id, await toBlob(canvas))
  }
  const by = Math.min(1, 160 / Math.max(width, height))
  const poster = scaleCanvas(flatten(state), width * by, height * by).toDataURL('image/webp', 0.8)
  await storage.saveProject({
    id: projectId, name, width, height, activeId, savedAt: Date.now(), poster,
    layers: layers.map(({ canvas, mask, ...layer }) => ({ ...layer, picture: idOf(canvas), ...(mask && { mask: { picture: idOf(mask.canvas), dx: mask.dx, dy: mask.dy } }) })),
  }, pictures)
}

/** Saves happen one after another, in the order they were asked for. */
function save(state = useEditor.getState()) {
  clearTimeout(timer)
  timer = undefined
  if (!state.projectId) return queue
  waiting++
  queue = queue.then(() => write(state)).then(
    () => void (warned = false),
    (error) => {
      console.warn('Could not save', error)
      if (!warned) notify('This picture couldn’t be saved in the browser. Export it to keep it.')
      warned = true
    },
  ).finally(() => waiting--)
  return queue
}

/** Only one tab at a time may have a project open, or they would overwrite each other. */
let letGo = () => {}
function hold(id: string): Promise<boolean> {
  if (!navigator.locks) return Promise.resolve(true)
  return new Promise((answer) => {
    navigator.locks.request(`snap:${id}`, { ifAvailable: true }, (lock) => {
      answer(!!lock)
      if (!lock) return
      return new Promise<void>((free) => {
        letGo = free
      })
    }).catch(() => answer(true))
  })
}

async function load(picture: string): Promise<Canvas | null> {
  const blob = await storage.loadPicture(picture)
  if (!blob) return null
  const bitmap = await createImageBitmap(blob)
  const canvas = drawn(bitmap.width, bitmap.height, (ctx) => ctx.drawImage(bitmap, 0, 0))
  bitmap.close()
  stored.set(canvas, picture)
  return canvas
}

async function show(id: string) {
  const project = await storage.loadProject(id)
  if (!project) return false
  const before = letGo
  if (!(await hold(id))) {
    notify(`“${project.name}” is open in another tab.`)
    return false
  }
  const layers = await Promise.all(project.layers.map(async ({ picture, mask, ...layer }): Promise<Layer | null> => {
    const [canvas, hidden] = await Promise.all([load(picture), mask && load(mask.picture)])
    return canvas && { ...layer, canvas, ...(mask && hidden && { mask: { canvas: hidden, dx: mask.dx, dy: mask.dy } }) }
  }))
  const found = layers.filter((l) => l !== null)
  if (!found.length) {
    letGo()
    letGo = before
    notify(`“${project.name}” couldn’t be opened.`)
    return false
  }
  const { width, height, activeId, name } = project
  held = id
  showDoc({ width, height, layers: found, activeId: found.some((l) => l.id === activeId) ? activeId : found[0].id }, name, 'Open', id)
  // The project before this one may still be saving.
  queue.then(before)
  if (found.length < layers.length) notify('Some layers couldn’t be read and were left out.')
  return true
}

/** The project whose lock `show` has already taken. */
let held = ''

export async function startProject() {
  try {
    const last = localStorage.getItem(LAST)
    if (last) await show(last)
  } catch (error) {
    console.warn('Could not open the last picture', error)
  }
  useEditor.subscribe((state, previous) => {
    if (state.projectId !== previous.projectId) {
      if (timer) save(previous)
      localStorage.setItem(LAST, state.projectId)
      if (state.projectId && held !== state.projectId) {
        const before = letGo
        queue.then(before)
        hold(state.projectId)
        save(state)
        navigator.storage?.persist?.().catch(() => {})
      }
      return
    }
    if (state.layers === previous.layers && state.name === previous.name && state.width === previous.width && state.height === previous.height && state.activeId === previous.activeId) return
    if (!state.projectId) return
    clearTimeout(timer)
    timer = setTimeout(save, WAIT)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && timer) save()
  })
}

export async function openProject(id: string) {
  if (id === useEditor.getState().projectId) return
  settle()
  if (timer) save()
  await queue
  await whileBusy('Opening…', async () => void (await show(id)))
}

export async function listProjects() {
  if (timer) save()
  await queue
  return storage.listProjects()
}

export async function deleteProject(id: string) {
  if (id === useEditor.getState().projectId) {
    clearTimeout(timer)
    timer = undefined
    await queue
    clearDoc()
    letGo()
  } else if (navigator.locks) {
    const free = await navigator.locks.request(`snap:${id}`, { ifAvailable: true }, (lock) => !!lock)
    if (!free) return notify('That picture is open in another tab. Close it there first.')
  }
  await storage.deleteProject(id)
}
