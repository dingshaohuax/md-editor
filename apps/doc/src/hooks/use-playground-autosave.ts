import { useEffect, useState } from 'react'
import { savePlaygroundDocument } from '../api'
import { createAutosave, type PlaygroundSaveStatus, type TitleChange } from '../documents/autosave'

export type { PlaygroundSaveStatus }

export function usePlaygroundAutosave(activeId: number | null, onTitleChange: TitleChange) {
  const [statuses, setStatuses] = useState(() => new Map<number, PlaygroundSaveStatus>())
  const [{ dispose, setActive, ...methods }] = useState(() => createAutosave(savePlaygroundDocument, (id, status) => {
    setStatuses((previous) => {
      if (!status && !previous.has(id)) return previous
      const next = new Map(previous)
      if (status) next.set(id, status)
      else next.delete(id)
      return next
    })
  }, onTitleChange))

  useEffect(() => setActive(activeId), [activeId, setActive])
  useEffect(() => dispose, [dispose])

  const unsaved = Array.from(statuses.values()).some(status => status.state !== 'saved')
  useEffect(() => {
    if (!unsaved) return
    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warnBeforeLeaving)
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving)
  }, [unsaved])

  return { ...methods, statuses, status: activeId === null ? undefined : statuses.get(activeId) }
}
