import { isAxiosError } from 'axios'
import type { PlaygroundSnapshot, savePlaygroundDocument } from '../api'

type SaveMode = 'auto' | 'manual'
type TextFields = Pick<PlaygroundSnapshot, 'title' | 'content'>
type Changes = Partial<TextFields>
export type TitleChange = (id: number, pending: string | undefined, confirmed?: Pick<PlaygroundSnapshot, 'title' | 'version'>) => void

export type PlaygroundSaveStatus =
  | { state: 'pending' }
  | { state: 'saving'; mode: SaveMode }
  | { state: 'saved'; savedAt: number }
  | { state: 'error'; message: string; needsRefresh: boolean }

type DocumentSave = TextFields & {
  baseline: PlaygroundSnapshot
  readContent?: () => string | undefined
  idleTimer?: ReturnType<typeof setTimeout>
  maxTimer?: ReturnType<typeof setTimeout>
  inFlight?: Changes
  unconfirmed?: Changes
  queued?: SaveMode
  needsRefresh?: boolean
  publishedState?: PlaygroundSaveStatus['state']
}

const saveErrorMessages: Partial<Record<number, string>> = {
  401: 'Worker 拒绝保存',
  404: '文档不存在',
  409: '服务器上的文档已更新，自动保存已暂停。请先复制或导出未保存的内容。',
  503: 'Worker 未配置写入密钥',
}

function clearTimers(entry: DocumentSave) {
  clearTimeout(entry.idleTimer)
  clearTimeout(entry.maxTimer)
  entry.idleTimer = entry.maxTimer = undefined
}

function hasChanges(entry: DocumentSave) {
  return !!entry.readContent || entry.title !== entry.baseline.title || entry.content !== entry.baseline.content
}

// Read only the last immutable editor snapshot, including an intentionally empty document.
function readContent(entry: DocumentSave) {
  if (entry.readContent) {
    entry.content = entry.readContent() ?? entry.content
    entry.readContent = undefined
  }
  return entry.content
}

export function createAutosave(
  save: typeof savePlaygroundDocument,
  onStatus: (id: number, status?: PlaygroundSaveStatus) => void,
  onTitleChange?: TitleChange,
) {
  const documents = new Map<number, DocumentSave>()
  let activeId: number | null = null

  function releaseIfIdle(id: number) {
    const entry = documents.get(id)
    if (entry && id !== activeId && !entry.inFlight && !entry.needsRefresh && !hasChanges(entry)) {
      clearTimers(entry)
      documents.delete(id)
    }
  }

  function setActive(id: number | null) {
    const previous = activeId
    activeId = id
    if (previous !== null && previous !== id) releaseIfIdle(previous)
  }

  function publish(id: number, status?: PlaygroundSaveStatus) {
    const entry = documents.get(id)
    if (entry) {
      if (status?.state === 'pending' && entry.publishedState === 'pending') return
      entry.publishedState = status?.state
      releaseIfIdle(id)
    }
    onStatus(id, status)
  }

  function pauseForUnconfirmedUndo(id: number, entry: DocumentSave) {
    const { unconfirmed, baseline } = entry
    if (!unconfirmed || entry.inFlight) return false
    // The server may have committed a request whose response was lost.
    const undone = (unconfirmed.title !== undefined && entry.title === baseline.title)
      || (unconfirmed.content !== undefined && !entry.readContent && entry.content === baseline.content)
    if (!undone) return false
    clearTimers(entry)
    entry.needsRefresh = true
    publish(id, { state: 'error', needsRefresh: true, message: '无法确认上次保存结果，请先复制或导出未保存的内容。' })
    return true
  }

  async function send(id: number, entry: DocumentSave, mode: SaveMode) {
    const { baseline } = entry
    const changes: Changes = {}
    if (entry.title !== baseline.title) changes.title = entry.title
    if (entry.content !== baseline.content) changes.content = entry.content
    // Refresh the HTML on manual save without treating unchanged Markdown as an edit.
    const request = { ...changes, version: baseline.version }
    if (mode === 'manual') request.content = entry.content
    entry.inFlight = changes
    publish(id, { state: 'saving', mode })
    let snapshot: PlaygroundSnapshot
    try {
      snapshot = await save(id, request)
    } catch (error) {
      if (documents.get(id) !== entry) return
      const status = isAxiosError(error) ? error.response?.status : undefined
      clearTimers(entry)
      entry.inFlight = undefined
      entry.queued = undefined
      readContent(entry)
      const hadChanges = changes.title !== undefined || changes.content !== undefined
      if (hadChanges && (status === undefined || ![400, 401, 403, 404, 503].includes(status))) entry.unconfirmed = changes
      if (status !== 409 && pauseForUnconfirmedUndo(id, entry)) return
      if (hadChanges && !entry.unconfirmed && !hasChanges(entry)) {
        onTitleChange?.(id, undefined)
        publish(id)
        return
      }
      entry.needsRefresh = status === 409
      const message = (status && saveErrorMessages[status]) || '保存失败，请重试。'
      publish(id, { state: 'error', needsRefresh: entry.needsRefresh, message })
      return
    }

    if (documents.get(id) !== entry) return
    entry.baseline = snapshot
    entry.inFlight = undefined
    entry.unconfirmed = undefined
    const queued = entry.queued
    entry.queued = undefined
    onTitleChange?.(id, entry.title === snapshot.title ? undefined : entry.title, snapshot)
    const needsBody = queued === 'manual' && request.content === undefined
    if (!needsBody && !hasChanges(entry)) {
      clearTimers(entry)
      publish(id, { state: 'saved', savedAt: Date.now() })
    } else if (queued) {
      // Re-read any edits made while waiting and use the acknowledged version.
      flush(id, queued)
    } else {
      publish(id, { state: 'pending' })
    }
  }

  function flush(id: number, mode: SaveMode = 'auto') {
    const entry = documents.get(id)
    if (!entry) return
    readContent(entry)
    if (mode === 'auto' && entry.publishedState !== 'pending') return
    clearTimers(entry)
    if (entry.needsRefresh || pauseForUnconfirmedUndo(id, entry)) return
    if (entry.inFlight) {
      if (entry.queued !== 'manual') entry.queued = mode
    } else if (mode === 'manual' || hasChanges(entry)) {
      void send(id, entry, mode)
    } else if (entry.publishedState === 'pending') {
      publish(id)
    }
  }

  function schedule(id: number, entry: DocumentSave) {
    if (entry.needsRefresh || pauseForUnconfirmedUndo(id, entry)) return
    if (!entry.inFlight && !hasChanges(entry)) {
      clearTimers(entry)
      publish(id)
      return
    }
    publish(id, { state: 'pending' })
    clearTimeout(entry.idleTimer)
    entry.idleTimer = setTimeout(() => flush(id), 1000)
    entry.maxTimer ??= setTimeout(() => flush(id), 15_000)
  }

  return {
    setActive,
    initialize(id: number, snapshot: PlaygroundSnapshot) {
      setActive(id)
      const previous = documents.get(id)
      if (previous) clearTimers(previous)
      documents.set(id, { baseline: snapshot, title: snapshot.title, content: snapshot.content })
      onTitleChange?.(id, undefined, snapshot)
      publish(id)
    },
    getContent(id: number) {
      const entry = documents.get(id)
      return entry && readContent(entry)
    },
    getPending(id: number) {
      const entry = documents.get(id)
      if (!entry) return undefined
      const content = readContent(entry)
      if (!entry.inFlight && !entry.needsRefresh && !hasChanges(entry)) return undefined
      return { title: entry.title, content }
    },
    updateContent(id: number, read: () => string | undefined) {
      const entry = documents.get(id)
      if (!entry) return
      entry.readContent = read
      schedule(id, entry)
    },
    updateTitle(id: number, title: string) {
      const entry = documents.get(id)
      if (!entry || title === entry.title) return
      entry.title = title
      const restored = title === entry.baseline.title && entry.inFlight?.title === undefined && entry.unconfirmed?.title === undefined
      onTitleChange?.(id, restored ? undefined : title)
      schedule(id, entry)
    },
    saveNow(id: number) {
      flush(id, 'manual')
    },
    flush,
    forget(ids: Iterable<number>) {
      for (const id of ids) {
        const entry = documents.get(id)
        if (entry) clearTimers(entry)
        documents.delete(id)
        publish(id)
      }
    },
    dispose() {
      for (const entry of documents.values()) clearTimers(entry)
      documents.clear()
      activeId = null
    },
  }
}
