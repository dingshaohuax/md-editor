import { isAxiosError } from 'axios'
import { useEffect, useState } from 'react'
import { savePlaygroundDocument } from '../api'

type SaveMode = 'auto' | 'manual'

export type PlaygroundSaveStatus =
  | { state: 'pending' }
  | { state: 'saving'; mode: SaveMode }
  | { state: 'saved'; savedAt: number }
  | { state: 'error'; mode: SaveMode; message: string }

type SaveRequest = { markdown: string; mode: SaveMode }

type DocumentSave = {
  baseline?: string
  draft?: string
  storedDraft?: string
  savedAt?: number
  timer?: ReturnType<typeof setTimeout>
  inFlight?: SaveRequest
  queued?: SaveRequest
}

const saveDelay = 1000
const draftStoragePrefix = 'md-editor:playground-draft:'
const saveErrorMessages: Partial<Record<number, string>> = {
  401: 'Worker 拒绝保存',
  404: '文档不存在',
  503: 'Worker 未配置写入密钥',
}

function clearTimer(entry: DocumentSave): void {
  clearTimeout(entry.timer)
  entry.timer = undefined
}

function readStoredDraft(id: number): string | undefined {
  try {
    return window.localStorage.getItem(draftStoragePrefix + id) ?? undefined
  } catch {
    return undefined
  }
}

function setDraft(id: number, entry: DocumentSave, markdown: string): void {
  entry.draft = markdown
  try {
    window.localStorage.setItem(draftStoragePrefix + id, markdown)
    entry.storedDraft = markdown
  } catch {
    // The draft can still be saved to the server when local storage is unavailable.
  }
}

function removeStoredDraft(id: number, expected?: string): void {
  try {
    const key = draftStoragePrefix + id
    const storage = window.localStorage
    // Another tab may have stored a newer draft for the same document.
    if (expected === undefined || storage.getItem(key) === expected) {
      storage.removeItem(key)
    }
  } catch {
    // Local storage may be unavailable.
  }
}

function clearDraft(id: number, entry: DocumentSave): void {
  entry.draft = undefined
  if (entry.storedDraft !== undefined) {
    removeStoredDraft(id, entry.storedDraft)
    entry.storedDraft = undefined
  }
}

function createAutosave(publish: (id: number, status?: PlaygroundSaveStatus) => void) {
  const documents = new Map<number, DocumentSave>()

  function getEntry(id: number): DocumentSave {
    let entry = documents.get(id)
    if (!entry) {
      entry = {}
      documents.set(id, entry)
    }
    return entry
  }

  async function startSave(id: number, entry: DocumentSave, request: SaveRequest): Promise<void> {
    entry.inFlight = request
    publish(id, { state: 'saving', mode: request.mode })

    let outcome: Extract<PlaygroundSaveStatus, { state: 'saved' | 'error' }>
    try {
      await savePlaygroundDocument(id, request.markdown)
      outcome = { state: 'saved', savedAt: Date.now() }
    } catch (error) {
      const status = isAxiosError(error) ? error.response?.status : undefined
      outcome = { state: 'error', mode: request.mode, message: (status && saveErrorMessages[status]) || '保存失败' }
    }

    if (documents.get(id) !== entry) return
    entry.inFlight = undefined
    if (outcome.state === 'saved') {
      entry.baseline = request.markdown
      entry.savedAt = outcome.savedAt
    }

    const next = entry.queued
    entry.queued = undefined
    if (next) {
      void startSave(id, entry, next)
    } else if (entry.draft === request.markdown) {
      if (outcome.state === 'saved') clearDraft(id, entry)
      publish(id, outcome)
    }
  }

  function enqueue(id: number, entry: DocumentSave, request: SaveRequest): void {
    if (entry.inFlight?.markdown === request.markdown) {
      if (request.mode === 'manual') entry.inFlight.mode = 'manual'
      publish(id, { state: 'saving', mode: entry.inFlight.mode })
    } else if (entry.inFlight) {
      entry.queued = request
      publish(id, { state: 'saving', mode: request.mode })
    } else {
      void startSave(id, entry, request)
    }
  }

  function scheduleSave(id: number, entry: DocumentSave, markdown: string): void {
    publish(id, { state: 'pending' })
    entry.timer = setTimeout(() => {
      entry.timer = undefined
      enqueue(id, entry, { markdown, mode: 'auto' })
    }, saveDelay)
  }

  return {
    getDraft(id: number): string | undefined {
      return documents.get(id)?.draft ?? readStoredDraft(id)
    },
    restoreDraft(id: number): string | undefined {
      const entry = getEntry(id)
      if (entry.draft !== undefined) return entry.draft

      const markdown = readStoredDraft(id)
      if (markdown === undefined) return undefined

      entry.draft = markdown
      entry.storedDraft = markdown
      scheduleSave(id, entry, markdown)
      return markdown
    },
    initialize(id: number, markdown: string): void {
      const entry = getEntry(id)
      if (entry.draft !== undefined || entry.inFlight || entry.baseline === markdown) return
      entry.baseline = markdown
      entry.savedAt = undefined
      publish(id)
    },
    updateDraft(id: number, markdown: string): void {
      const entry = getEntry(id)
      if ((entry.draft ?? entry.baseline) === markdown) return
      clearTimer(entry)
      entry.queued = undefined

      if (!entry.inFlight && entry.baseline === markdown) {
        clearDraft(id, entry)
        publish(id, entry.savedAt === undefined ? undefined : { state: 'saved', savedAt: entry.savedAt })
        return
      }

      setDraft(id, entry, markdown)
      if (entry.inFlight?.markdown === markdown) {
        publish(id, { state: 'saving', mode: entry.inFlight.mode })
        return
      }

      scheduleSave(id, entry, markdown)
    },
    saveNow(id: number, markdown: string): void {
      const entry = getEntry(id)
      clearTimer(entry)
      entry.queued = undefined
      if (entry.draft !== markdown) setDraft(id, entry, markdown)
      enqueue(id, entry, { markdown, mode: 'manual' })
    },
    flush(id: number): void {
      const entry = documents.get(id)
      if (entry?.timer === undefined || entry.draft === undefined) return
      clearTimer(entry)
      enqueue(id, entry, { markdown: entry.draft, mode: 'auto' })
    },
    forget(ids: Iterable<number>): void {
      for (const id of ids) {
        removeStoredDraft(id)
        const entry = documents.get(id)
        if (!entry) continue
        clearTimer(entry)
        documents.delete(id)
        publish(id)
      }
    },
    dispose(): void {
      for (const entry of documents.values()) clearTimer(entry)
      documents.clear()
    },
  }
}

export function usePlaygroundAutosave(activeId: number | null) {
  const [statuses, setStatuses] = useState(() => new Map<number, PlaygroundSaveStatus>())
  const [{ dispose, ...methods }] = useState(() => createAutosave((id, status) => {
    setStatuses((previous) => {
      if (!status && !previous.has(id)) return previous
      const next = new Map(previous)
      if (status) next.set(id, status)
      else next.delete(id)
      return next
    })
  }))

  useEffect(() => dispose, [dispose])

  return { ...methods, status: activeId === null ? undefined : statuses.get(activeId) }
}

export default usePlaygroundAutosave
