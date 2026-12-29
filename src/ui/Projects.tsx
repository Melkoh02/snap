import { Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { deleteProject, listProjects, openProject, type SavedProject } from '../editor/project'
import { useEditor } from '../editor/store'

function formatDay(time: number) {
  if (!time) return ''
  const day = new Date(time)
  const now = new Date()
  if (day.toDateString() === now.toDateString()) return 'today'
  const sameYear = day.getFullYear() === now.getFullYear()
  return day.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric' })
}

/** The saved pictures, to open or delete. */
export function Projects({ close }: { close: () => void }) {
  const [projects, setProjects] = useState<SavedProject[] | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const current = useEditor((s) => s.projectId)

  const refresh = () => listProjects().then(setProjects, () => setProjects([]))
  useEffect(() => {
    refresh()
  }, [])

  return (
    <>
      {!!projects?.length && (
        <ul className="projects-list">
          {projects.map((project) => {
            const about = [`${project.width} × ${project.height}`, formatDay(project.savedAt)].filter(Boolean).join(', ')
            if (deleting === project.id) {
              return (
                <li key={project.id} className="deleting">
                  <span>Delete “{project.name}” for good?</span>
                  <button type="button" autoFocus onClick={() => setDeleting(null)}>Keep</button>
                  <button type="button" onClick={() => deleteProject(project.id).then(refresh).then(() => setDeleting(null))}>Delete</button>
                </li>
              )
            }
            return (
              <li key={project.id}>
                <button type="button" aria-current={project.id === current} onClick={() => { openProject(project.id); close() }}>
                  <i>{project.poster && <img src={project.poster} alt="" />}</i>
                  <span><b>{project.name || 'Untitled'}</b>{about}</span>
                </button>
                <button type="button" aria-label={`Delete ${project.name}`} title="Delete" onClick={() => setDeleting(project.id)}><Trash2 /></button>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
