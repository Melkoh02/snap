/** Keeps projects in this browser, so closing the tab loses nothing. Pictures are apart, so an edit only writes the layer it changed. */
import type { Layer } from './types'

export type SavedLayer = Omit<Layer, 'canvas' | 'mask'> & { picture: string; mask?: { picture: string; dx: number; dy: number } }
export type SavedProject = {
  id: string
  name: string
  width: number
  height: number
  activeId: string | null
  layers: SavedLayer[]
  savedAt: number
  /** A small copy for the project list, as a data URL. */
  poster: string
}

const picturesOf = (project?: SavedProject) => (project?.layers ?? []).flatMap((l) => (l.mask ? [l.picture, l.mask.picture] : [l.picture]))

const PROJECTS = 'projects'
const PICTURES = 'pictures'
let opening: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('snap', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(PROJECTS, { keyPath: 'id' })
      request.result.createObjectStore(PICTURES)
    }
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
  })
  opening.catch(() => (opening = null))
  return opening
}

const resultOf = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
const finished = (change: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    change.oncomplete = () => resolve()
    change.onabort = change.onerror = () => reject(change.error)
  })

const read = async (store: string) => (await open()).transaction(store).objectStore(store)
export const listProjects = async (): Promise<SavedProject[]> =>
  (await resultOf<SavedProject[]>((await read(PROJECTS)).getAll())).sort((a, b) => b.savedAt - a.savedAt)
export const loadProject = async (id: string) => resultOf<SavedProject | undefined>((await read(PROJECTS)).get(id))
export const loadPicture = async (id: string) => resultOf<Blob | undefined>((await read(PICTURES)).get(id))
export const pictureIds = async () => new Set(await resultOf((await read(PICTURES)).getAllKeys()))

/** Write a project and its new pictures, and drop the ones only its last version used. All of it happens, or none. */
export async function saveProject(project: SavedProject, pictures: Map<string, Blob>) {
  const change = (await open()).transaction([PROJECTS, PICTURES], 'readwrite')
  const done = finished(change)
  const before = change.objectStore(PROJECTS).get(project.id)
  before.onsuccess = () => {
    const used = new Set(picturesOf(project))
    for (const picture of picturesOf(before.result)) {
      if (!used.has(picture)) change.objectStore(PICTURES).delete(picture)
    }
    for (const [id, picture] of pictures) change.objectStore(PICTURES).put(picture, id)
    change.objectStore(PROJECTS).put(project)
  }
  await done
}

export async function deleteProject(id: string) {
  const change = (await open()).transaction([PROJECTS, PICTURES], 'readwrite')
  const done = finished(change)
  const project = change.objectStore(PROJECTS).get(id)
  project.onsuccess = () => {
    for (const picture of picturesOf(project.result)) change.objectStore(PICTURES).delete(picture)
    change.objectStore(PROJECTS).delete(id)
  }
  await done
}
