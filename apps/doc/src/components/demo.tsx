import Editor, { getEditorScrollTarget, scrollToAnchor, type EditorOutlineItem } from '@dingshaohuax/md-editor'
import { useCallback, useEffect, useId, useRef, useState, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import { LuChevronDown, LuMenu, LuSave } from 'react-icons/lu'
import { listPlaygroundDocuments, readPlaygroundDocument, type PlaygroundDocumentNode } from '../playground-documents'
import DocumentSidebar from './document-sidebar'
import OutlineMenu, { OutlineProgress } from './outline-menu'

type EditorCreate = NonNullable<ComponentProps<typeof Editor>['onCreate']>
type EditorInstance = Parameters<EditorCreate>[0]['editor']
type DocumentSelection = { id: string }
type MobilePanel = 'documents' | 'outline'
type DocumentOutline = {
  selection: DocumentSelection
  items: EditorOutlineItem[]
  activeId: string | null
}

export default function Demo() {
  const [documents, setDocuments] = useState<PlaygroundDocumentNode[]>([])
  const [selection, setSelection] = useState<DocumentSelection>({ id: 'overview' })
  const currentSelection = useRef(selection)
  const [article, setArticle] = useState<{ selection: DocumentSelection; markdown: string | null } | null>(null)
  const drafts = useRef(new Map<string, string>())
  const [editor, setEditor] = useState<EditorInstance | null>(null)
  const [saveTarget, setSaveTarget] = useState<HTMLElement | null>(null)
  const [hasOutput, setHasOutput] = useState(false)
  const [outline, setOutline] = useState<DocumentOutline | null>(null)
  const currentAnchor = useRef<string | null>(null)
  const [mobilePanel, setMobilePanel] = useState<MobilePanel | null>(null)
  const documentMenuId = useId()
  const outlineMenuId = useId()
  const documentToggle = useRef<HTMLButtonElement>(null)
  const outlineToggle = useRef<HTMLButtonElement>(null)
  const outlineLoading = article?.markdown !== null && (!editor || outline?.selection !== selection)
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

  useEffect(() => {
    let cancelled = false
    void listPlaygroundDocuments().then((nodes) => {
      if (!cancelled) setDocuments(nodes)
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    const draft = drafts.current.get(selection.id)
    const markdown = draft === undefined ? readPlaygroundDocument(selection.id) : Promise.resolve(draft)
    void markdown.then(
      (content) => {
        if (!cancelled && currentSelection.current === selection) {
          setArticle({ selection, markdown: content })
        }
      },
      () => {
        if (!cancelled && currentSelection.current === selection) {
          setArticle({ selection, markdown: null })
          setOutline({ selection, items: [], activeId: null })
        }
      },
    )
    return () => { cancelled = true }
  }, [selection])

  const save = useCallback(() => {
    if (!editor || editor.isDestroyed) return

    console.log('[md-editor] 保存内容', editor.getMarkdown())
    setHasOutput(true)
  }, [editor])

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
      if (!event.repeat) save()
    }

    window.addEventListener('keydown', handleSaveShortcut)
    return () => window.removeEventListener('keydown', handleSaveShortcut)
  }, [editor, save])

  function handleOutlineChange(selection: DocumentSelection, items: EditorOutlineItem[]) {
    if (currentSelection.current !== selection) return

    // 一次替换目录和高亮，让旧目录留到新文档的目录就绪。
    const activeId = items.find((item) => item.id === currentAnchor.current)?.id ?? items[0]?.id ?? null
    setOutline({ selection, items, activeId })
    console.log('[md-editor] 目录', items)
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

  function handleDocumentSelect(id: string) {
    closeMobilePanel()
    if (id === currentSelection.current.id) return

    // 换篇前暂存这次编辑，回到同一篇时继续使用草稿。
    if (article?.selection === currentSelection.current && editor && !editor.isDestroyed) {
      drafts.current.set(article.selection.id, editor.getMarkdown())
    }
    const nextSelection = { id }
    currentSelection.current = nextSelection
    currentAnchor.current = null
    setSelection(nextSelection)
    setArticle(null)
    setEditor(null)
    setHasOutput(false)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  function toggleMobilePanel(panel: MobilePanel) {
    if (mobilePanel === panel) closeMobilePanel()
    else setMobilePanel(panel)
  }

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
          onClick={() => toggleMobilePanel('outline')}
        >
          <span className="playground-mobile-outline-label">{activeTitle ?? '目录'}</span>
          <OutlineProgress scrollTarget={scrollTarget} />
          <LuChevronDown size={14} aria-hidden="true" />
        </button>
      </nav>
      <div className="playground-workspace" data-mobile-panel={mobilePanel ?? undefined}>
        <DocumentSidebar id={documentMenuId} nodes={documents} selectedId={selection.id} onSelect={handleDocumentSelect} />
        <div className="playground-editor">
          {article?.selection === selection && article.markdown !== null ? (
            <Editor
              key={article.selection.id}
              initialMarkdown={article.markdown}
              scrollMode="page"
              onCreate={({ editor }) => {
                if (currentSelection.current === article.selection && !editor.isDestroyed && editor.view.dom.isConnected) {
                  setEditor(editor)
                }
              }}
              onUpdate={() => setHasOutput(false)}
              onOutlineChange={(items) => handleOutlineChange(article.selection, items)}
              onActiveAnchorChange={(id) => handleActiveAnchorChange(article.selection, id)}
            />
          ) : (
            <p role="status">{article?.markdown === null ? '无法加载这篇文档。' : '正在加载文档…'}</p>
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
      {saveTarget && createPortal(
        <div className="playground-save-controls">
          <span className="playground-save-status" role="status">
            {hasOutput ? '已输出' : ''}
          </span>
          <button
            type="button"
            className="playground-save-button"
            aria-keyshortcuts="Control+S Meta+S"
            disabled={!editor}
            onClick={save}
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
