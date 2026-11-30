import Editor, { getEditorScrollTarget, scrollToAnchor, type EditorOutlineItem, type EditorTheme } from '@dingshaohuax/md-editor'
import { isAxiosError } from 'axios'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { LuChevronDown, LuMenu, LuMoon, LuSave, LuSun } from 'react-icons/lu'
import Skeleton from 'react-loading-skeleton'
import 'react-loading-skeleton/dist/skeleton.css'
import { listPlaygroundDocuments, readPlaygroundDocument, savePlaygroundDocument, type PlaygroundDocumentNode } from '../api'
import DocumentSidebar from './document-sidebar'
import OutlineMenu, { OutlineProgress } from './outline-menu'

type EditorCreate = NonNullable<ComponentProps<typeof Editor>['onCreate']>
type EditorInstance = Parameters<EditorCreate>[0]['editor']
type DocumentSelection = { id: number; attempt: number }
type DocumentList = { nodes: PlaygroundDocumentNode[] } | { error: string }
type LoadedArticle = { selection: DocumentSelection; markdown: string }
type DocumentEditor = { article: LoadedArticle; instance: EditorInstance }
type MobilePanel = 'documents' | 'outline'
type DocumentOutline = {
  selection: DocumentSelection
  items: EditorOutlineItem[]
  activeId: string | null
}

const saveErrorMessages: Partial<Record<number, string>> = {
  401: '写入密钥无效',
  404: '文档不存在',
  503: 'Worker 未配置写入密钥',
}

const skeletonDelay = 180
const minimumSkeletonTime = 120

export default function Demo() {
  const [theme, setTheme] = useState<EditorTheme>('light')
  const [documentList, setDocumentList] = useState<DocumentList | null>(null)
  const [listAttempt, setListAttempt] = useState(0)
  const [selection, setSelection] = useState<DocumentSelection | null>(null)
  const currentSelection = useRef<DocumentSelection | null>(null)
  const [article, setArticle] = useState<LoadedArticle | { selection: DocumentSelection; markdown: null } | null>(null)
  const drafts = useRef(new Map<number, string>())
  const [displayedEditor, setDisplayedEditor] = useState<DocumentEditor | null>(null)
  const [preparedEditor, setPreparedEditor] = useState<DocumentEditor | null>(null)
  const skeletonShownAt = useRef<number | null>(null)
  const [saveTarget, setSaveTarget] = useState<HTMLElement | null>(null)
  const [saveStatus, setSaveStatus] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const saving = useRef(false)
  const writeToken = useRef<string | null>(null)
  const tokenDialog = useRef<HTMLDialogElement>(null)
  const tokenDialogTitle = useId()
  const [outline, setOutline] = useState<DocumentOutline | null>(null)
  const currentAnchor = useRef<string | null>(null)
  const [mobilePanel, setMobilePanel] = useState<MobilePanel | null>(null)
  const documentMenuId = useId()
  const outlineMenuId = useId()
  const documentToggle = useRef<HTMLButtonElement>(null)
  const outlineToggle = useRef<HTMLButtonElement>(null)
  const editor = displayedEditor?.article.selection === selection ? displayedEditor.instance : null
  const articleError = article?.markdown === null
  const editorLoading = documentList === null || (selection !== null && !articleError && editor === null)
  const showSkeleton = editorLoading && !displayedEditor
  const outlineLoading = Boolean(selection && article?.markdown !== null && (!editor || outline?.selection !== selection))
  const activeTitle = outline?.items.find((item) => item.id === outline.activeId)?.title
  const scrollTarget = editor && !outlineLoading ? getEditorScrollTarget(editor) : null

  const closeMobilePanel = useCallback(() => {
    if (!mobilePanel) return

    setMobilePanel(null)
    const trigger = mobilePanel === 'documents' ? documentToggle.current : outlineToggle.current
    trigger?.focus({ preventScroll: true })
  }, [mobilePanel])

  useEffect(() => {
    if (!mobilePanel) return

    const panel = document.getElementById(mobilePanel === 'documents' ? documentMenuId : outlineMenuId)
    const entry = panel?.querySelector<HTMLButtonElement>('button[aria-current]:not(:disabled)')
      ?? panel?.querySelector<HTMLButtonElement>('button:not(:disabled)')
    entry?.focus({ preventScroll: true })

    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') closeMobilePanel()
    }

    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [mobilePanel, documentMenuId, outlineMenuId, closeMobilePanel])

  useEffect(() => {
    setSaveTarget(document.getElementById('playground-save-controls'))
  }, [])

  useLayoutEffect(() => {
    document.documentElement.dataset.playgroundTheme = theme
  }, [theme])

  useEffect(() => {
    const controller = new AbortController()
    void listPlaygroundDocuments(controller.signal).then(
      (nodes) => {
        if (controller.signal.aborted) return
        setDocumentList({ nodes })
        if (!currentSelection.current && nodes[0]) {
          const first = { id: nodes[0].id, attempt: 0 }
          currentSelection.current = first
          setSelection(first)
        }
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        setDocumentList({
          error: error instanceof Error && !isAxiosError(error) ? error.message : '无法加载文档列表。',
        })
      },
    )
    return () => controller.abort()
  }, [listAttempt])

  useEffect(() => {
    if (!selection) return

    const controller = new AbortController()
    const draft = drafts.current.get(selection.id)
    const markdown = draft === undefined ? readPlaygroundDocument(selection.id, controller.signal) : Promise.resolve(draft)
    void markdown.then(
      (content) => {
        if (!controller.signal.aborted && currentSelection.current === selection) {
          setArticle({ selection, markdown: content })
        }
      },
      () => {
        if (!controller.signal.aborted && currentSelection.current === selection) {
          skeletonShownAt.current = null
          setDisplayedEditor(null)
          setArticle({ selection, markdown: null })
          setOutline({ selection, items: [], activeId: null })
        }
      },
    )
    return () => controller.abort()
  }, [selection])

  useEffect(() => {
    if (!selection || !displayedEditor || editor || preparedEditor?.article.selection === selection) return

    const timeout = window.setTimeout(() => {
      if (currentSelection.current !== selection) return
      skeletonShownAt.current = performance.now()
      setDisplayedEditor(null)
    }, skeletonDelay)
    return () => window.clearTimeout(timeout)
  }, [displayedEditor, editor, preparedEditor, selection])

  useLayoutEffect(() => {
    if (!preparedEditor || preparedEditor === displayedEditor || preparedEditor.article.selection !== selection) return

    const reveal = () => {
      if (currentSelection.current !== selection) return
      skeletonShownAt.current = null
      setDisplayedEditor(preparedEditor)
    }

    const remaining = skeletonShownAt.current === null ? 0 : minimumSkeletonTime - (performance.now() - skeletonShownAt.current)
    if (remaining <= 0) {
      reveal()
      return
    }
    const timeout = window.setTimeout(reveal, remaining)
    return () => window.clearTimeout(timeout)
  }, [displayedEditor, preparedEditor, selection])

  useLayoutEffect(() => {
    if (selection?.attempt && (editor || showSkeleton || articleError)) {
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
  }, [articleError, editor, selection, showSkeleton])

  const save = useCallback(async (token?: string) => {
    if (!selection || currentSelection.current !== selection || !editor || editor.isDestroyed || saving.current) return

    const credential = token ?? writeToken.current
    if (!credential) {
      if (tokenDialog.current && !tokenDialog.current.open) tokenDialog.current.showModal()
      return
    }

    const { id } = selection
    const markdown = editor.getMarkdown()
    writeToken.current = credential
    drafts.current.set(id, markdown)
    saving.current = true
    setIsSaving(true)
    setSaveStatus('')

    try {
      await savePlaygroundDocument(id, markdown, credential)
      if (drafts.current.get(id) === markdown) drafts.current.delete(id)
      if (currentSelection.current === selection && !editor.isDestroyed && editor.getMarkdown() === markdown) {
        setSaveStatus('已保存')
      }
    } catch (error) {
      const status = isAxiosError(error) ? error.response?.status : undefined
      if (status === 401) writeToken.current = null
      if (currentSelection.current === selection) {
        setSaveStatus((status && saveErrorMessages[status]) || '保存失败')
      }
    } finally {
      saving.current = false
      setIsSaving(false)
    }
  }, [editor, selection])

  function handleTokenSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const token = String(new FormData(event.currentTarget).get('token') ?? '').trim()
    if (!token) return

    tokenDialog.current?.close()
    void save(token)
  }

  useEffect(() => {
    if (!editor) return

    function handleSaveShortcut(event: KeyboardEvent) {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.isComposing ||
        event.key.toLowerCase() !== 's'
      ) return

      event.preventDefault()
      if (!event.repeat) void save()
    }

    window.addEventListener('keydown', handleSaveShortcut)
    return () => window.removeEventListener('keydown', handleSaveShortcut)
  }, [editor, save])

  function handleOutlineChange(selection: DocumentSelection, items: EditorOutlineItem[]) {
    if (currentSelection.current !== selection) return

    // 一次替换目录和高亮，让旧目录留到新文档的目录就绪。
    const activeId = items.find((item) => item.id === currentAnchor.current)?.id ?? items[0]?.id ?? null
    setOutline({ selection, items, activeId })
  }

  function handleActiveAnchorChange(selection: DocumentSelection, activeId: string | null) {
    if (currentSelection.current !== selection) return

    currentAnchor.current = activeId
    setOutline((previous) => (
      previous?.selection === selection && previous.activeId !== activeId
        ? { ...previous, activeId }
        : previous
    ))
  }

  function handleAnchorSelect(id: string) {
    closeMobilePanel()
    if (editor && outline?.selection === currentSelection.current) scrollToAnchor(editor, id)
  }

  function handleBackToTop() {
    closeMobilePanel()
    if (editor) scrollToAnchor(editor, null)
  }

  function handleDocumentSelect(id: number) {
    closeMobilePanel()
    if (id === currentSelection.current?.id && article?.markdown !== null) return

    // 换篇前暂存这次编辑，回到同一篇时继续使用草稿。
    if (article?.selection === currentSelection.current && editor && !editor.isDestroyed) {
      drafts.current.set(article.selection.id, editor.getMarkdown())
    }
    const nextSelection = { id, attempt: (currentSelection.current?.attempt ?? 0) + 1 }
    currentSelection.current = nextSelection
    currentAnchor.current = null
    setSelection(nextSelection)
    setArticle(null)
    setPreparedEditor(null)
    setSaveStatus('')
  }

  function toggleMobilePanel(panel: MobilePanel) {
    if (mobilePanel === panel) closeMobilePanel()
    else setMobilePanel(panel)
  }

  const listError = documentList && 'error' in documentList ? documentList.error : null
  const documents = documentList && 'nodes' in documentList ? documentList.nodes : null
  const displayedArticle = displayedEditor?.article
  const incomingArticle = article && article.selection === selection && article.markdown !== null && article !== displayedArticle ? article : null
  const feedbackMessage = listError ?? (articleError ? '无法加载这篇文档。' : '暂无文档。')

  return (
    <>
      <nav className="playground-mobile-nav" aria-label="移动端导航">
        <button
          ref={documentToggle}
          type="button"
          className="playground-mobile-nav-button"
          aria-controls={documentMenuId}
          aria-expanded={mobilePanel === 'documents'}
          onClick={() => toggleMobilePanel('documents')}
        >
          <LuMenu size={14} aria-hidden="true" />
          菜单
        </button>
        <button
          ref={outlineToggle}
          type="button"
          className="playground-mobile-nav-button"
          aria-label={activeTitle ? `本文目录，当前章节 ${activeTitle}` : '本文目录'}
          aria-controls={outlineMenuId}
          aria-expanded={mobilePanel === 'outline'}
          disabled={!selection}
          onClick={() => toggleMobilePanel('outline')}
        >
          <span className="playground-mobile-outline-label">{activeTitle ?? '目录'}</span>
          <OutlineProgress scrollTarget={scrollTarget} />
          <LuChevronDown size={14} aria-hidden="true" />
        </button>
      </nav>
      <div className="playground-workspace" data-mobile-panel={mobilePanel ?? undefined}>
        <DocumentSidebar id={documentMenuId} nodes={documents} selectedId={selection?.id ?? null} onSelect={handleDocumentSelect} />
        <div className="playground-document-loading-status" role="status">
          {editorLoading && (selection ? '正在加载文档…' : '正在加载文档列表…')}
        </div>
        <div className="playground-editor" aria-busy={editorLoading || undefined}>
          {[displayedArticle, incomingArticle].map((entry) => {
            if (!entry) return null
            const visible = entry === displayedArticle
            const active = visible && entry.selection === selection
            return (
              <div className="playground-document-editor" key={entry.selection.attempt} data-pending={!visible || undefined} inert={!active}>
                <Editor
                  initialMarkdown={entry.markdown}
                  scrollMode="page"
                  theme={theme}
                  onCreate={({ editor }) => {
                    if (currentSelection.current === entry.selection && !editor.isDestroyed && editor.view.dom.isConnected) {
                      setPreparedEditor({ article: entry, instance: editor })
                    }
                  }}
                  onUpdate={() => {
                    if (currentSelection.current === entry.selection) setSaveStatus('')
                  }}
                  onOutlineChange={active ? (items) => handleOutlineChange(entry.selection, items) : undefined}
                  onActiveAnchorChange={active ? (id) => handleActiveAnchorChange(entry.selection, id) : undefined}
                />
              </div>
            )
          })}
          {showSkeleton ? (
            <div className="playground-document-skeleton" aria-hidden="true">
              <p><Skeleton width="56%" height="1.75rem" /></p>
              <p><Skeleton count={3.7} /></p>
              <p><Skeleton count={2.45} /></p>
            </div>
          ) : !editorLoading && !editor && (
            <div className="playground-document-feedback">
              <p role="status">{feedbackMessage}</p>
              {listError && (
                <button type="button" onClick={() => {
                  setDocumentList(null)
                  setListAttempt((attempt) => attempt + 1)
                }}>重试</button>
              )}
              {articleError && selection && (
                <button type="button" onClick={() => handleDocumentSelect(selection.id)}>重试</button>
              )}
            </div>
          )}
        </div>
        <OutlineMenu
          id={outlineMenuId}
          items={outline?.items ?? []}
          activeId={outline?.activeId ?? null}
          loading={outlineLoading}
          scrollTarget={scrollTarget}
          mobileOpen={mobilePanel === 'outline'}
          onSelect={handleAnchorSelect}
          onBackToTop={handleBackToTop}
        />
        {mobilePanel && (
          <button
            type="button"
            className="playground-mobile-backdrop"
            tabIndex={-1}
            aria-label="关闭导航"
            onClick={closeMobilePanel}
          />
        )}
      </div>
      <dialog
        ref={tokenDialog}
        className="playground-token-dialog"
        aria-labelledby={tokenDialogTitle}
        onClose={(event) => event.currentTarget.querySelector('form')?.reset()}
      >
        <form onSubmit={handleTokenSubmit}>
          <label id={tokenDialogTitle} htmlFor={`${tokenDialogTitle}-input`}>输入 Worker 写入密钥</label>
          <input id={`${tokenDialogTitle}-input`} name="token" type="password" autoComplete="off" required />
          <div className="playground-token-actions">
            <button type="button" onClick={() => tokenDialog.current?.close()}>取消</button>
            <button type="submit">保存</button>
          </div>
        </form>
      </dialog>
      {saveTarget && createPortal(
        <div className="playground-save-controls">
          <span className="playground-save-status" role="status">
            {isSaving ? '正在保存…' : saveStatus}
          </span>
          <button
            type="button"
            className="playground-theme-button"
            aria-label="夜间模式"
            aria-pressed={theme === 'dark'}
            title={theme === 'dark' ? '切换到日间模式' : '切换到夜间模式'}
            onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? <LuSun aria-hidden="true" /> : <LuMoon aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="playground-save-button"
            aria-keyshortcuts="Control+S Meta+S"
            disabled={!editor || isSaving}
            onClick={() => void save()}
          >
            <LuSave size={16} strokeWidth={1.75} aria-hidden="true" />
            保存
          </button>
        </div>,
        saveTarget,
      )}
    </>
  )
}
