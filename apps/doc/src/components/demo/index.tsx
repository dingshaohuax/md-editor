import Editor, { getEditorScrollTarget, scrollToAnchor, type EditorOutlineItem } from '@dingshaohuax/md-editor'
import { isAxiosError } from 'axios'
import { Suspense, lazy, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import { LuArrowUp, LuCheck, LuChevronDown, LuCloud, LuCloudOff, LuCodeXml, LuDownload, LuEllipsis, LuEye, LuMenu, LuMoon, LuPalette, LuPencil, LuSave, LuSparkles, LuSun, LuUpload } from 'react-icons/lu'
import Skeleton from 'react-loading-skeleton'
import 'react-loading-skeleton/dist/skeleton.css'
import {
  createPlaygroundChild,
  deletePlaygroundDocument,
  importPlaygroundDocuments,
  listPlaygroundDocuments,
  movePlaygroundDocument,
  readPlaygroundDocument,
  setPlaygroundDocumentSlug,
  uploadFile,
  type CreatedPlaygroundDocument,
  type DocumentPlacement,
  type PlaygroundDocumentNode,
} from '../../api'
import { exportDocuments } from '../../document-export'
import { countDocuments, findDocument, moveDocumentBranch, updateDocumentNode, type DocumentMove } from '../../document-position'
import { usePlaygroundAutosave, type PlaygroundSaveStatus } from '../../hooks/use-playground-autosave'
import { playgroundDocumentPath, readPlaygroundDocumentKey, restorePlaygroundPathFromFallback } from '../../playground-path'
import { defaultPlaygroundTheme, playgroundColorThemes, playgroundThemeStorageKey, type PlaygroundThemePreference } from '../../playground-theme'
import DeleteDocumentDialog from '../document-dialogs/delete-document-dialog'
import DocumentAiCopyDialog from '../document-dialogs/document-ai-copy-dialog'
import DocumentSlugDialog from '../document-dialogs/document-slug-dialog'
import DocumentNavigation from '../document-navigation'
import DocumentSidebar from '../document-sidebar'
import OutlineMenu, { OutlineProgress, withOutlineFragments, type PlaygroundOutlineItem } from '../outline-menu'
import type { SourceEditorHandle } from './source-editor'
import './style.css'

const DocumentExportDialog = lazy(() => import('../document-dialogs/document-export-dialog'))
const SourceEditor = lazy(() => import('./source-editor'))

type EditorCreate = NonNullable<ComponentProps<typeof Editor>['onCreate']>
type EditorInstance = Parameters<EditorCreate>[0]['editor']
type DocumentSelection = { id: number; attempt: number; initialMarkdown?: string }
type HistoryMethod = 'pushState' | 'replaceState'
type DocumentLinkChange = { method: HistoryMethod; preserveHash: boolean }
type DocumentFocus = 'title' | 'body'
type DocumentSelectOptions = { focus?: DocumentFocus; initialMarkdown?: string; history?: HistoryMethod; preserveHash?: boolean }
type AnchorRequest = { documentId: number; hash: string }
type DocumentList = { nodes: PlaygroundDocumentNode[] } | { error: string }
type ChildInsertion =
  | { state: 'pending' }
  | { state: 'created'; parentId: number; document: CreatedPlaygroundDocument }
  | { state: 'failed'; message: string }
type DocumentDeletion = { id: number; title: string; hasChildren: boolean; pending: boolean; error: string }
type SlugChange = { id: number; title: string; slug: string | null; saving: boolean; error: string }
type RemovedDocumentBranch = { nodes: PlaygroundDocumentNode[]; removedIds: Set<number>; fallbackId: number | null }
type LoadedArticle = { selection: DocumentSelection; markdown: string }
type TitleEdit = { selection: DocumentSelection; value: string }
type DocumentEditor = { article: LoadedArticle; instance: EditorInstance; initialRichMarkdown: string }
// richMarkdown 为 null 时，源码改动尚未应用到可视化编辑器。
type MarkdownEdit = { article: LoadedArticle; text: string; richMarkdown: string | null }
type PendingRichDraft = DocumentEditor & {
  doc: EditorInstance['state']['doc']
  timer: ReturnType<typeof setTimeout>
}
type MobilePanel = 'documents' | 'outline'
type DocumentOutline = {
  selection: DocumentSelection
  items: PlaygroundOutlineItem[]
  activeId: string | null
}

const deleteErrorMessages: Partial<Record<number, string>> = {
  401: '删除权限校验失败。',
  403: '没有删除权限。',
  404: '文档已不存在，请刷新后重试。',
  503: '删除服务暂不可用。',
}

const moveErrorMessages: Partial<Record<number, string>> = {
  401: '移动权限校验失败。',
  404: '文档或目标位置已不存在，请刷新后重试。',
  409: '不能将文档移动到自身或子文档下。',
}

const importErrorMessages: Partial<Record<number, string>> = {
  400: '导入内容格式无效。',
  401: '导入权限校验失败。',
  403: '没有导入权限。',
  404: '上级文档已不存在，请刷新后重试。',
  405: '导入服务暂不可用。',
  413: '导入内容过大，请拆分后重试。',
  503: '导入服务暂不可用。',
}

const skeletonDelay = 180
const minimumSkeletonTime = 120
const richDraftDelay = 250
const untitledDocumentTitle = '未命名文档'
const editableStorageKey = 'md-editor:playground-editable'
const savedTimeFormat = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

function getSaveLabel(status: PlaygroundSaveStatus | undefined): string {
  switch (status?.state) {
    case 'pending': return '待保存'
    case 'saving': return status.mode === 'auto' ? '自动保存中…' : '正在保存…'
    case 'saved': return `已保存 ${savedTimeFormat.format(status.savedAt)}`
    case 'error': return status.mode === 'auto' ? '自动保存失败' : status.message
    default: return ''
  }
}

function combineSaveStatus(content: PlaygroundSaveStatus | undefined, title: PlaygroundSaveStatus | undefined) {
  if (content?.state === 'saved' && title?.state === 'saved') return title.savedAt > content.savedAt ? title : content
  return content?.state === 'error' ? content
    : title?.state === 'error' ? title
    : content?.state === 'saving' || content?.state === 'pending' ? content
    : title ?? content
}

function readDocumentLink(nodes: PlaygroundDocumentNode[]) {
  const key = readPlaygroundDocumentKey(window.location.pathname)
  if (key === null) return { id: nodes[0]?.id ?? null, unresolved: false }

  const normalized = key.trim().normalize('NFC').toLowerCase().normalize('NFC')
  const node = /^[0-9]+$/.test(normalized)
    ? findDocument(nodes, (item) => item.id === Number(normalized))
    : findDocument(nodes, (item) => item.slug === normalized)
  return { id: node?.id ?? null, unresolved: !node }
}

function writeDocumentLink(node: PlaygroundDocumentNode | null, { method, preserveHash }: DocumentLinkChange) {
  const path = playgroundDocumentPath(node ? (node.slug ?? String(node.id)) : null)
  const { location, history } = window
  const hash = preserveHash ? location.hash : ''
  if (location.pathname === path && location.hash === hash && !location.search) return
  history[method](history.state, '', path + hash)
}

function pushHeadingHash(fragment: string | null) {
  const { location, history } = window
  const hash = fragment === null ? '' : `#${encodeURIComponent(fragment)}`
  if (location.hash !== hash) history.pushState(history.state, '', location.pathname + location.search + hash)
}

function decodeHeadingHash(hash: string): string | null {
  try {
    return decodeURIComponent(hash.slice(1))
  } catch {
    return null
  }
}

function removeDocumentBranch(nodes: PlaygroundDocumentNode[], id: number, parentId: number | null = null): RemovedDocumentBranch | null {
  for (const [index, node] of nodes.entries()) {
    if (node.id === id) {
      const removedIds = new Set<number>()
      const pending = [node]
      for (let cursor = 0; cursor < pending.length; cursor++) {
        const descendant = pending[cursor]
        removedIds.add(descendant.id)
        pending.push(...descendant.children)
      }
      return {
        nodes: nodes.filter((entry) => entry.id !== id),
        removedIds,
        fallbackId: parentId ?? nodes[index + 1]?.id ?? nodes[index - 1]?.id ?? null,
      }
    }

    const removed = removeDocumentBranch(node.children, id, node.id)
    if (removed) {
      const remaining = nodes.slice()
      remaining[index] = { ...node, children: removed.nodes }
      return { ...removed, nodes: remaining }
    }
  }

  return null
}

export default function Demo() {
  const [theme, setTheme] = useState(defaultPlaygroundTheme)
  const [editable, setEditable] = useState(false)
  const [sourceMode, setSourceMode] = useState(false)
  const [titleEdit, setTitleEdit] = useState<TitleEdit | null>(null)
  const [editedTitles, setEditedTitles] = useState(() => new Map<number, string>())
  const titleComposing = useRef<DocumentSelection | null>(null)
  // Keep the current source view mounted across mode switches to retain its selection and history.
  const [sourceArticle, setSourceArticle] = useState<LoadedArticle>()
  const [markdownEdit, setMarkdownEdit] = useState<MarkdownEdit | null>(null)
  // Save and navigation can read the edit before React renders it.
  const latestMarkdownEdit = useRef<MarkdownEdit | null>(null)
  const pendingRichDraft = useRef<PendingRichDraft | null>(null)
  const sourceInput = useRef<SourceEditorHandle>(null)
  const sourceComposing = useRef(false)
  const afterSourceComposition = useRef<(() => void) | null>(null)
  const [documentList, setDocumentList] = useState<DocumentList | null>(null)
  const [listAttempt, setListAttempt] = useState(0)
  const [selection, setSelection] = useState<DocumentSelection | null>(null)
  const currentSelection = useRef<DocumentSelection | null>(null)
  const nextLinkChange = useRef<DocumentLinkChange>({ method: 'replaceState', preserveHash: true })
  const [anchorRequest, setAnchorRequest] = useState<AnchorRequest | null>(null)
  const [unresolvedLink, setUnresolvedLink] = useState(false)
  const titleInput = useRef<HTMLInputElement>(null)
  const focusRequest = useRef<{ selection: DocumentSelection; target: DocumentFocus } | null>(null)
  const [article, setArticle] = useState<LoadedArticle | { selection: DocumentSelection; markdown: null } | null>(null)
  const { status: contentSaveStatus, getDraft, restoreDraft, initialize, updateDraft, saveNow, flush, forget } = usePlaygroundAutosave(selection?.id ?? null)
  const {
    status: titleSaveStatus, restoreDraft: restoreTitleDraft, initialize: initializeTitle,
    updateDraft: updateTitleDraft, saveNow: saveTitleNow, flush: flushTitle, forget: forgetTitle,
  } = usePlaygroundAutosave(selection?.id ?? null, 'title')
  const saveStatus = combineSaveStatus(contentSaveStatus, titleSaveStatus)
  const [displayedEditor, setDisplayedEditor] = useState<DocumentEditor | null>(null)
  const [preparedEditor, setPreparedEditor] = useState<DocumentEditor | null>(null)
  const skeletonShownAt = useRef<number | null>(null)
  const [toolbarTarget, setToolbarTarget] = useState<HTMLElement | null>(null)
  const [compactToolbar, setCompactToolbar] = useState(false)
  const toolbarPopoverId = useId()
  const toolbarPopover = useRef<HTMLDivElement>(null)
  const themePopoverId = useId()
  const themePopover = useRef<HTMLDivElement>(null)
  const [operationStatus, setOperationStatus] = useState('')
  const [pendingMoves, setPendingMoves] = useState<DocumentMove[]>([])
  const moveQueue = useRef<DocumentMove[]>([])
  const treeMutationInProgress = useRef<'move' | 'edit' | null>(null)
  const importInput = useRef<HTMLInputElement>(null)
  const importParentId = useRef<number | null>(null)
  const importController = useRef<AbortController | null>(null)
  const [importing, setImporting] = useState(false)
  const [childInsertion, setChildInsertion] = useState<ChildInsertion | null>(null)
  const [deletion, setDeletion] = useState<DocumentDeletion | null>(null)
  const [slugChange, setSlugChange] = useState<SlugChange | null>(null)
  const [showExport, setShowExport] = useState(false)
  const [showAiCopy, setShowAiCopy] = useState(false)
  const [outline, setOutline] = useState<DocumentOutline | null>(null)
  const currentAnchor = useRef<string | null>(null)
  const [mobilePanel, setMobilePanel] = useState<MobilePanel | null>(null)
  const documentMenuId = useId()
  const outlineMenuId = useId()
  const documentToggle = useRef<HTMLButtonElement>(null)
  const outlineToggle = useRef<HTMLButtonElement>(null)
  const editorPane = useRef<HTMLDivElement>(null)
  const displayedArticle = displayedEditor?.article
  const editor = displayedEditor?.article.selection === selection ? displayedEditor.instance : null
  const currentMarkdownEdit = markdownEdit?.article === displayedArticle ? markdownEdit : null
  const currentMarkdown = currentMarkdownEdit?.text ?? displayedArticle?.markdown ?? ''
  const showSource = editable && sourceMode
  const showToolbarOverflow = compactToolbar && editable
  const confirmedDocuments = documentList && 'nodes' in documentList ? documentList.nodes : null
  const documents = useMemo(() => {
    if (!confirmedDocuments) return null

    // A move or import response can contain an older snapshot of a locally edited title.
    let titledDocuments = confirmedDocuments
    for (const [id, title] of editedTitles) {
      titledDocuments = updateDocumentNode(titledDocuments, id, (node) => node.title === title ? node : { ...node, title })
    }
    return pendingMoves.reduce((nodes, move) => moveDocumentBranch(nodes, move) ?? nodes, titledDocuments)
  }, [confirmedDocuments, editedTitles, pendingMoves])
  const selectedTitle = selection && documents ? findDocument(documents, (node) => node.id === selection.id)?.title : undefined
  const articleError = article?.markdown === null
  const editorLoading = documentList === null || (selection !== null && !articleError && editor === null)
  const showSkeleton = editorLoading && !displayedEditor
  const outlineLoading = editorLoading || (editor !== null && outline?.selection !== selection)
  const showOutlineSkeleton = outlineLoading && !outline?.items.length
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
    const entry = panel?.querySelector<HTMLElement>('button[aria-current]:not(:disabled), a[aria-current][href]')
      ?? panel?.querySelector<HTMLElement>('button:not(:disabled), a[href]')
    entry?.focus({ preventScroll: true })

    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return

      const overlayOpen = themePopover.current?.matches(':popover-open')
        || toolbarPopover.current?.matches(':popover-open')
        || panel?.querySelector(':popover-open')
        || document.querySelector('.playground dialog[open]')
      if (!overlayOpen) closeMobilePanel()
    }

    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [mobilePanel, documentMenuId, outlineMenuId, closeMobilePanel])

  useEffect(() => {
    setToolbarTarget(document.getElementById('playground-toolbar-controls'))
    const toolbarViewport = window.matchMedia('(max-width: 30rem)')
    const syncToolbarWidth = () => setCompactToolbar(toolbarViewport.matches)
    syncToolbarWidth()
    toolbarViewport.addEventListener('change', syncToolbarWidth)
    try {
      setEditable(window.localStorage.getItem(editableStorageKey) === 'true')
    } catch {
      // Keep the default when browser storage is unavailable.
    }
    return () => toolbarViewport.removeEventListener('change', syncToolbarWidth)
  }, [])

  useLayoutEffect(() => {
    const { playgroundTheme, vizelTheme } = document.documentElement.dataset
    const color = playgroundColorThemes.find((preset) => preset.id === playgroundTheme)?.id
    setTheme({
      color: color ?? defaultPlaygroundTheme.color,
      appearance: vizelTheme === 'dark' ? 'dark' : defaultPlaygroundTheme.appearance,
    })
  }, [])

  useEffect(() => () => importController.current?.abort(), [])

  function selectTheme(preference: PlaygroundThemePreference) {
    themePopover.current?.hidePopover()
    document.documentElement.dataset.playgroundTheme = preference.color
    document.documentElement.dataset.vizelTheme = preference.appearance
    setTheme(preference)
    try {
      window.localStorage.setItem(playgroundThemeStorageKey, JSON.stringify(preference))
    } catch {
      // The current theme can still be changed when browser storage is unavailable.
    }
  }

  useEffect(() => {
    restorePlaygroundPathFromFallback()
    const controller = new AbortController()
    void listPlaygroundDocuments(controller.signal).then(
      (nodes) => {
        if (controller.signal.aborted) return
        setDocumentList({ nodes })
        if (!currentSelection.current) {
          const { id, unresolved } = readDocumentLink(nodes)
          setUnresolvedLink(unresolved)
          if (id !== null) {
            const initialSelection = { id, attempt: 0 }
            currentSelection.current = initialSelection
            setSelection(initialSelection)
            if (window.location.hash) setAnchorRequest({ documentId: id, hash: window.location.hash })
          }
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

  const showEditedTitle = useCallback((id: number, title: string) => {
    setEditedTitles((previous) => {
      if (previous.get(id) === title) return previous
      return new Map(previous).set(id, title)
    })
  }, [])

  useEffect(() => {
    if (!selection || selectedTitle === undefined) return

    const draft = restoreTitleDraft(selection.id)
    if (draft === undefined) initializeTitle(selection.id, selectedTitle)
    else showEditedTitle(selection.id, draft)
  }, [initializeTitle, restoreTitleDraft, selectedTitle, selection, showEditedTitle])

  useEffect(() => {
    if (!selection) return

    const controller = new AbortController()
    const draft = restoreDraft(selection.id) ?? selection.initialMarkdown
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
  }, [restoreDraft, selection])

  useEffect(() => {
    if (!selection || !displayedEditor || editor || preparedEditor?.article.selection === selection) return

    const timeout = window.setTimeout(() => {
      if (currentSelection.current !== selection) return
      skeletonShownAt.current = performance.now()
      setDisplayedEditor(null)
      setOutline(null)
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

  useLayoutEffect(() => {
    if (showSource && editor) setSourceArticle(displayedArticle)
  }, [displayedArticle, editor, showSource])

  const connectSourceInput = useCallback((input: SourceEditorHandle | null) => {
    sourceInput.current = input
    const request = focusRequest.current
    if (input && request?.target === 'body' && request.selection === currentSelection.current) {
      focusRequest.current = null
      input.focus()
    }
  }, [])

  const finishSourceCompositionBefore = useCallback((action: () => void) => {
    if (sourceComposing.current) {
      // CodeMirror may still be processing the last composition input.
      afterSourceComposition.current = action
      sourceInput.current?.blur()
    } else {
      action()
    }
  }, [])

  const focusDocument = useCallback((target: DocumentFocus, instance: EditorInstance, source: boolean) => {
    if (target === 'body' && !source) {
      instance.commands.focus()
      return true
    }
    const input = target === 'title' ? titleInput.current : sourceInput.current
    if (!input) return false
    input.focus()
    return true
  }, [])

  useEffect(() => {
    const request = focusRequest.current
    if (editable && editor && request?.selection === selection && focusDocument(request.target, editor, showSource)) {
      focusRequest.current = null
    }
  }, [editable, editor, focusDocument, selection, showSource])

  const recordDraft = useCallback((entry: LoadedArticle, markdown: string) => {
    setOperationStatus('')
    updateDraft(entry.selection.id, markdown)
  }, [updateDraft])

  const updateMarkdownEdit = useCallback((edit: MarkdownEdit) => {
    latestMarkdownEdit.current = edit
    setMarkdownEdit(edit)
  }, [])

  const commitRichDraft = useCallback(() => {
    const pending = pendingRichDraft.current
    if (!pending) return

    clearTimeout(pending.timer)
    pendingRichDraft.current = null
    const { article, instance, doc, initialRichMarkdown } = pending
    if (currentSelection.current !== article.selection || instance.isDestroyed) return

    // If composition has started again, serialize the last committed document.
    const markdown = instance.state.doc === doc ? instance.getMarkdown() : instance.markdown?.serialize(doc.toJSON())
    const previous = latestMarkdownEdit.current
    const previousRichMarkdown = previous?.article === article ? previous.richMarkdown : initialRichMarkdown
    if (markdown === undefined || markdown === previousRichMarkdown) return

    updateMarkdownEdit({ article, text: markdown, richMarkdown: markdown })
    recordDraft(article, markdown)
  }, [recordDraft, updateMarkdownEdit])

  function scheduleRichDraft(entry: LoadedArticle, instance: EditorInstance) {
    if (showSource || displayedEditor?.instance !== instance || currentSelection.current !== entry.selection ||
      instance.isDestroyed || !instance.isInitialized || !instance.isEditable || instance.view.composing) return

    const pending = pendingRichDraft.current
    const { doc } = instance.state
    if (pending?.instance === instance) {
      pending.doc = doc
      return
    }

    // Keep the checkpoint interval bounded even while the user keeps typing.
    clearTimeout(pending?.timer)
    pendingRichDraft.current = { ...displayedEditor, doc, timer: setTimeout(commitRichDraft, richDraftDelay) }
  }

  useEffect(() => {
    function checkpointWhenHidden() {
      if (document.visibilityState === 'hidden') commitRichDraft()
    }

    document.addEventListener('visibilitychange', checkpointWhenHidden)
    window.addEventListener('pagehide', commitRichDraft)
    return () => {
      document.removeEventListener('visibilitychange', checkpointWhenHidden)
      window.removeEventListener('pagehide', commitRichDraft)
      clearTimeout(pendingRichDraft.current?.timer)
      pendingRichDraft.current = null
    }
  }, [commitRichDraft])

  function recordSourceDraft(entry: LoadedArticle, markdown: string) {
    if (currentSelection.current !== entry.selection) return

    const edit = latestMarkdownEdit.current
    if (markdown !== (edit?.article === entry ? edit.text : entry.markdown)) {
      updateMarkdownEdit({ article: entry, text: markdown, richMarkdown: null })
    }
    if (!sourceComposing.current) recordDraft(entry, markdown)
  }

  function recordTitleDraft(selection: DocumentSelection, value: string) {
    if (currentSelection.current !== selection) return

    const title = value.trim() || untitledDocumentTitle
    setOperationStatus('')
    showEditedTitle(selection.id, title)
    updateTitleDraft(selection.id, title)
  }

  function switchToRichEditor() {
    const edit = latestMarkdownEdit.current
    if (displayedEditor && edit?.article === displayedEditor.article && edit.richMarkdown === null && !displayedEditor.instance.isDestroyed) {
      const { instance } = displayedEditor
      instance.commands.setContent(edit.text, { contentType: 'markdown', emitUpdate: false })
      updateMarkdownEdit({ ...edit, richMarkdown: instance.getMarkdown() })
    }
    setSourceMode(false)
  }

  const save = useCallback(() => {
    if (!editable || !selection || currentSelection.current !== selection || !displayedArticle || !editor || editor.isDestroyed || sourceComposing.current) return

    commitRichDraft()
    const edit = latestMarkdownEdit.current
    setOperationStatus('')
    const savingTitle = titleComposing.current !== selection && saveTitleNow(selection.id)
    const markdown = edit?.article === displayedArticle ? edit.text : displayedArticle.markdown
    saveNow(selection.id, savingTitle ? undefined : markdown)
  }, [commitRichDraft, displayedArticle, editable, editor, saveNow, saveTitleNow, selection])

  useEffect(() => {
    if (!editable || !editor || deletion || slugChange || showExport) return

    function handleSaveShortcut(event: KeyboardEvent) {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.isComposing ||
        event.key.toLowerCase() !== 's'
      ) return

      event.preventDefault()
      if (!event.repeat) finishSourceCompositionBefore(save)
    }

    window.addEventListener('keydown', handleSaveShortcut)
    return () => window.removeEventListener('keydown', handleSaveShortcut)
  }, [deletion, editable, editor, finishSourceCompositionBefore, save, showExport, slugChange])

  function handleOutlineChange(selection: DocumentSelection, items: EditorOutlineItem[]) {
    if (currentSelection.current !== selection) return

    // 一次替换目录和高亮，让旧目录留到新文档的目录就绪。
    const activeId = items.find((item) => item.id === currentAnchor.current)?.id ?? items[0]?.id ?? null
    setOutline({ selection, items: withOutlineFragments(items), activeId })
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
    if (!editor || outline?.selection !== currentSelection.current) return
    const item = outline.items.find((entry) => entry.id === id)
    if (item && scrollToAnchor(editor, id)) pushHeadingHash(item.fragment)
  }

  function handleBackToTop() {
    closeMobilePanel()
    if (editor && scrollToAnchor(editor, null)) pushHeadingHash(null)
  }

  const selectDocument = useCallback((id: number | null, {
    focus, initialMarkdown, history = 'pushState', preserveHash = false,
  }: DocumentSelectOptions = {}) => {
    closeMobilePanel()
    setChildInsertion((insertion) => insertion?.state === 'failed' ? null : insertion)
    setUnresolvedLink(false)
    focusRequest.current = null
    const previousSelection = currentSelection.current
    if (id === previousSelection?.id && article?.markdown !== null) {
      if (focus && (!editor || !focusDocument(focus, editor, showSource))) {
        focusRequest.current = { selection: previousSelection, target: focus }
      }
      return
    }

    if (previousSelection) {
      commitRichDraft()
      flush(previousSelection.id)
      flushTitle(previousSelection.id)
    }
    const nextSelection = id === null ? null : { id, attempt: (previousSelection?.attempt ?? 0) + 1, initialMarkdown }
    currentSelection.current = nextSelection
    nextLinkChange.current = { method: history, preserveHash }
    setAnchorRequest(preserveHash && id !== null ? { documentId: id, hash: window.location.hash } : null)
    if (focus && nextSelection) focusRequest.current = { selection: nextSelection, target: focus }
    currentAnchor.current = null
    setSelection(nextSelection)
    setArticle(null)
    setPreparedEditor(null)
    setShowAiCopy(false)
    setOperationStatus('')
    if (id === null) {
      skeletonShownAt.current = null
      setDisplayedEditor(null)
      setOutline(null)
    }
  }, [article?.markdown, closeMobilePanel, commitRichDraft, editor, flush, flushTitle, focusDocument, showSource])

  const handleDocumentSelect = useCallback((id: number | null, options?: DocumentSelectOptions) => {
    finishSourceCompositionBefore(() => selectDocument(id, options))
  }, [finishSourceCompositionBefore, selectDocument])

  useEffect(() => {
    if (!documents) return

    const onLocationChange = () => {
      const { id, unresolved } = readDocumentLink(documents)
      if (id === currentSelection.current?.id) {
        setAnchorRequest({ documentId: id, hash: window.location.hash })
      } else {
        handleDocumentSelect(id, { history: 'replaceState', preserveHash: true })
      }
      setUnresolvedLink(unresolved)
    }

    window.addEventListener('popstate', onLocationChange)
    window.addEventListener('hashchange', onLocationChange)
    return () => {
      window.removeEventListener('popstate', onLocationChange)
      window.removeEventListener('hashchange', onLocationChange)
    }
  }, [documents, handleDocumentSelect])

  useEffect(() => {
    if (!documents || unresolvedLink || currentSelection.current !== selection) return

    const node = selection ? findDocument(documents, (item) => item.id === selection.id) : null
    if (node === undefined) return
    writeDocumentLink(node, nextLinkChange.current)
    nextLinkChange.current = { method: 'replaceState', preserveHash: true }
  }, [documents, selection, unresolvedLink])

  useEffect(() => {
    if (showSource || !anchorRequest || !editor || selection !== currentSelection.current || selection?.id !== anchorRequest.documentId) return
    if (anchorRequest.hash && outline?.selection !== selection) return

    const fragment = decodeHeadingHash(anchorRequest.hash)
    const item = outline?.items.find((entry) => entry.fragment === fragment)
    if (!anchorRequest.hash) scrollToAnchor(editor, null)
    else if (item) scrollToAnchor(editor, item.id)
    setAnchorRequest(null)
  }, [anchorRequest, editor, outline, selection, showSource])

  async function handleMoveDocument(id: number, targetId: number, placement: DocumentPlacement) {
    if (!editable || !documents || treeMutationInProgress.current === 'edit' || deletion || slugChange) return
    const move = { id, targetId, placement }
    if (!moveDocumentBranch(documents, move)) return

    const queue = moveQueue.current
    queue.push(move)
    setPendingMoves(queue.slice())
    if (treeMutationInProgress.current === 'move') return

    treeMutationInProgress.current = 'move'
    setOperationStatus('')
    if (childInsertion?.state === 'failed') setChildInsertion(null)
    let moveError = ''
    try {
      while (queue.length) {
        const next = queue[0]
        try {
          const nodes = await movePlaygroundDocument(next.id, next.targetId, next.placement)
          setDocumentList({ nodes })
        } catch (error) {
          const status = isAxiosError(error) ? error.response?.status : undefined
          moveError = (status && moveErrorMessages[status]) || '移动文档失败，请重试。'
          setOperationStatus(moveError)
        }
        queue.shift()
        setPendingMoves(queue.slice())
      }
      setOperationStatus(moveError || '文档位置已更新')
    } finally {
      treeMutationInProgress.current = null
    }
  }

  async function handleInsertChild(parentId: number) {
    if (!editable || treeMutationInProgress.current || deletion || slugChange) return

    treeMutationInProgress.current = 'edit'
    setChildInsertion({ state: 'pending' })
    try {
      const document = await createPlaygroundChild(parentId)
      setChildInsertion({ state: 'created', parentId, document })
    } catch (error) {
      treeMutationInProgress.current = null
      const missingParent = isAxiosError(error) && error.response?.status === 404
      setChildInsertion({ state: 'failed', message: missingParent ? '上级文档不存在' : '插入子文档失败' })
    }
  }

  function openImportPicker(parentId: number | null) {
    if (!editable || importDisabled || treeMutationInProgress.current) return

    importParentId.current = parentId
    importInput.current?.click()
  }

  async function handleDocumentImport(file: File, parentId: number | null) {
    if (!editable || importDisabled || treeMutationInProgress.current) return

    const controller = new AbortController()
    importController.current = controller
    treeMutationInProgress.current = 'edit'
    setImporting(true)
    setOperationStatus('')
    setChildInsertion(null)

    try {
      const { prepareDocumentImport } = await import('../../document-import')
      const imported = await prepareDocumentImport(file, controller.signal)
      if (controller.signal.aborted) return

      const { nodes, importedIds } = await importPlaygroundDocuments(parentId, imported)
      if (controller.signal.aborted) return

      setDocumentList({ nodes })
      const [firstImportedId] = importedIds
      if (firstImportedId !== undefined) handleDocumentSelect(firstImportedId)
      setOperationStatus(`已导入 ${importedIds.length} 篇文档`)
    } catch (error) {
      if (controller.signal.aborted) return

      let message = '导入失败，请重试。'
      if (isAxiosError(error)) {
        message = error.response
          ? importErrorMessages[error.response.status] ?? message
          : '未能确认导入结果，请刷新页面后查看。'
      } else if (error instanceof Error && error.message) {
        message = error.message
      }
      setOperationStatus(message)
    } finally {
      importController.current = null
      treeMutationInProgress.current = null
      if (!controller.signal.aborted) setImporting(false)
    }
  }

  const updateListedDocument = useCallback((id: number, update: (node: PlaygroundDocumentNode) => PlaygroundDocumentNode) => {
    setDocumentList((list) => {
      if (!list || !('nodes' in list)) return list
      const nodes = updateDocumentNode(list.nodes, id, update)
      return nodes === list.nodes ? list : { nodes }
    })
  }, [])

  useEffect(() => {
    if (childInsertion?.state !== 'created') return

    const { parentId, document: { id, title, slug, content } } = childInsertion
    const child = { id, title, slug: slug ?? null, children: [] }
    updateListedDocument(parentId, (node) => ({ ...node, children: [...node.children, child] }))
    handleDocumentSelect(id, { focus: editable ? 'title' : undefined, initialMarkdown: content ?? '' })
    treeMutationInProgress.current = null
    setChildInsertion(null)
  }, [childInsertion, editable, handleDocumentSelect, updateListedDocument])

  function handleRequestDelete(node: PlaygroundDocumentNode) {
    if (!editable || treeMutationInProgress.current || deletion || slugChange) return
    setDeletion({ id: node.id, title: node.title, hasChildren: node.children.length > 0, pending: false, error: '' })
  }

  async function handleConfirmDelete() {
    if (!deletion || !documents || treeMutationInProgress.current) return

    const removed = removeDocumentBranch(documents, deletion.id)
    if (!removed) return

    treeMutationInProgress.current = 'edit'
    setDeletion({ ...deletion, pending: true, error: '' })
    try {
      await deletePlaygroundDocument(deletion.id, deletion.hasChildren)
      setDeletion(null)
      setDocumentList({ nodes: removed.nodes })

      const selected = currentSelection.current
      const deletedSelection = selected !== null && removed.removedIds.has(selected.id)
      if (deletedSelection) {
        clearTimeout(pendingRichDraft.current?.timer)
        pendingRichDraft.current = null
      }
      forget(removed.removedIds)
      forgetTitle(removed.removedIds)
      setEditedTitles((previous) => new Map([...previous].filter(([id]) => !removed.removedIds.has(id))))
      if (deletedSelection) {
        handleDocumentSelect(removed.fallbackId, { focus: 'body', history: 'replaceState' })
      }
      setOperationStatus('已删除')
    } catch (error) {
      const status = isAxiosError(error) ? error.response?.status : undefined
      if (status === 409 && !deletion.hasChildren) {
        setDeletion({ ...deletion, hasChildren: true, pending: false, error: '' })
      } else {
        setDeletion({ ...deletion, pending: false, error: (status && deleteErrorMessages[status]) || '删除失败，请重试。' })
      }
    } finally {
      treeMutationInProgress.current = null
    }
  }

  function handleRequestSlugChange(node: PlaygroundDocumentNode) {
    if (!editable || treeMutationInProgress.current || slugChange || deletion) return
    setSlugChange({ id: node.id, title: node.title, slug: node.slug, saving: false, error: '' })
  }

  async function handleSaveSlug(value: string | null) {
    if (!slugChange || treeMutationInProgress.current) return
    if (value === slugChange.slug) {
      setSlugChange(null)
      return
    }

    treeMutationInProgress.current = 'edit'
    setSlugChange({ ...slugChange, saving: true, error: '' })
    try {
      const slug = await setPlaygroundDocumentSlug(slugChange.id, value)
      updateListedDocument(slugChange.id, (node) => node.slug === slug ? node : { ...node, slug })
      setSlugChange(null)
      setOperationStatus('链接已更新')
    } catch (error) {
      const status = isAxiosError(error) ? error.response?.status : undefined
      const message = status === 409 ? '这个 Slug 已被其他文档使用。'
        : status === 400 ? 'Slug 格式无效，请按提示修改。'
        : status === 404 ? '无法更新链接，请刷新后重试。'
        : '更新链接失败，请重试。'
      setSlugChange({ ...slugChange, saving: false, error: message })
    } finally {
      treeMutationInProgress.current = null
    }
  }

  function toggleMobilePanel(panel: MobilePanel) {
    if (mobilePanel === panel) closeMobilePanel()
    else setMobilePanel(panel)
  }

  const listError = documentList && 'error' in documentList ? documentList.error : null
  const incomingArticle = article && article.selection === selection && article.markdown !== null && article !== displayedArticle ? article : null
  const feedbackMessage = listError ?? (unresolvedLink ? '未找到此链接对应的文档。' : articleError ? '无法加载这篇文档。' : '暂无文档。')
  const creatingChild = childInsertion !== null && childInsertion.state !== 'failed'
  const treeActionsDisabled = creatingChild || importing || deletion !== null || slugChange !== null
  const importDisabled = documents === null || treeActionsDisabled || pendingMoves.length > 0
  const childStatus = creatingChild ? '正在插入…' : childInsertion?.state === 'failed' ? childInsertion.message : ''
  const toolbarFeedback = importing ? '正在导入…' : childStatus || operationStatus || (pendingMoves.length ? '正在保存目录…' : '')
  const toolbarSaveStatus = editable && !toolbarFeedback ? saveStatus : undefined
  const toolbarStatus = toolbarFeedback || getSaveLabel(toolbarSaveStatus)
  const currentDocument = showExport && documents && selection
    ? findDocument(documents, (node) => node.id === selection.id)
    : undefined
  const exportMarkdown = displayedArticle?.selection === selection ? currentMarkdown
    : article?.selection === selection ? article.markdown : null
  const modeActionLabel = editable ? '只读' : '编辑'
  const sourceActionLabel = sourceMode ? '可视化' : '源码'
  const themeActionLabel = theme.appearance === 'dark' ? '日间模式' : '夜间模式'
  const toolbarActions = (
    <>
      {editable && (
        <>
          <button
            type="button"
            className="playground-save-button"
            aria-label="保存"
            title="保存"
            aria-keyshortcuts="Control+S Meta+S"
            disabled={!editor || saveStatus?.state === 'saving'}
            onClick={() => finishSourceCompositionBefore(save)}
          >
            <LuSave aria-hidden="true" />
            {showToolbarOverflow && '保存'}
          </button>
          <button
            type="button"
            className="playground-source-button"
            aria-label={sourceActionLabel}
            title={sourceActionLabel}
            disabled={!editor}
            onClick={() => {
              if (sourceMode) {
                finishSourceCompositionBefore(switchToRichEditor)
              } else {
                commitRichDraft()
                if (mobilePanel === 'outline') setMobilePanel(null)
                if (selection) focusRequest.current = { selection, target: 'body' }
                setSourceMode(true)
              }
            }}
          >
            <LuCodeXml aria-hidden="true" />
            {showToolbarOverflow && sourceActionLabel}
          </button>
          <button
            type="button"
            className="playground-ai-button"
            aria-label="复制给 AI"
            aria-haspopup="dialog"
            title="复制给 AI"
            disabled={!editor}
            onClick={() => setShowAiCopy(true)}
          >
            <LuSparkles aria-hidden="true" />
          </button>
          <button
            type="button"
            className="playground-import-button"
            aria-label="导入"
            title="导入"
            disabled={importDisabled}
            onClick={() => openImportPicker(null)}
          >
            <LuUpload aria-hidden="true" />
            {showToolbarOverflow && '导入'}
          </button>
        </>
      )}
      <button
        type="button"
        className="playground-export-button"
        aria-label="导出"
        aria-haspopup="dialog"
        title="导出"
        disabled={!documents?.length}
        onClick={() => {
          commitRichDraft()
          setShowExport(true)
        }}
      >
        <LuDownload aria-hidden="true" />
        {showToolbarOverflow && '导出'}
      </button>
    </>
  )

  return (
    <>
      <input
        ref={importInput}
        type="file"
        accept=".md,.markdown,.zip"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void handleDocumentImport(file, importParentId.current)
        }}
      />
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
        {!showSource && (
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
        )}
      </nav>
      <div className="playground-workspace" data-source={showSource || undefined} data-mobile-panel={mobilePanel ?? undefined}>
        <DocumentSidebar
          id={documentMenuId}
          nodes={documents}
          loading={documentList === null}
          selectedId={selection?.id ?? null}
          editable={editable}
          treeActionsDisabled={treeActionsDisabled}
          importDisabled={importDisabled}
          onSelect={handleDocumentSelect}
          onInsertChild={(id) => void handleInsertChild(id)}
          onImportChild={openImportPicker}
          onRequestDelete={handleRequestDelete}
          onRequestSlugChange={handleRequestSlugChange}
          onMoveDocument={handleMoveDocument}
        />
        <div className="playground-document-loading-status" role="status">
          {editorLoading && (selection ? '正在加载文档…' : '正在加载文档列表…')}
        </div>
        <div className="playground-editor" ref={editorPane} tabIndex={-1} role="region" aria-label="文档正文" aria-busy={editorLoading || undefined}>
          {[displayedArticle, incomingArticle].map((entry) => {
            if (!entry) return null
            const visible = entry === displayedArticle
            const active = visible && entry.selection === selection
            const sourceVisible = visible && showSource
            const title = documents ? findDocument(documents, (node) => node.id === entry.selection.id)?.title : undefined
            return (
              <div
                className="playground-document-editor"
                key={entry.selection.attempt}
                data-pending={!visible || undefined}
                data-source={sourceVisible || undefined}
                inert={!active}
                onCompositionEnd={active && editor && !sourceVisible ? () => queueMicrotask(() => scheduleRichDraft(entry, editor)) : undefined}
              >
                {title !== undefined && (
                  <div className="playground-document-header">
                    {editable && active ? (
                      <input
                        ref={titleInput}
                        type="text"
                        className="playground-document-title"
                        aria-label="文档标题"
                        placeholder="请输入标题"
                        value={titleEdit?.selection === entry.selection ? titleEdit.value : title === untitledDocumentTitle ? '' : title}
                        onChange={(event) => {
                          const { value } = event.currentTarget
                          setTitleEdit({ selection: entry.selection, value })
                          if (titleComposing.current !== entry.selection) recordTitleDraft(entry.selection, value)
                        }}
                        onCompositionStart={() => { titleComposing.current = entry.selection }}
                        onCompositionEnd={(event) => {
                          titleComposing.current = null
                          recordTitleDraft(entry.selection, event.currentTarget.value)
                        }}
                        onBlur={() => setTitleEdit(null)}
                        onKeyDown={(event) => {
                          if (event.key !== 'Enter' || event.nativeEvent.isComposing || titleComposing.current === entry.selection) return
                          event.preventDefault()
                          if (!sourceVisible) editor?.commands.focus('start')
                          else if (sourceInput.current) sourceInput.current.focus()
                          else focusRequest.current = { selection: entry.selection, target: 'body' }
                        }}
                      />
                    ) : <h1 className="playground-document-title">{title}</h1>}
                  </div>
                )}
                <Editor
                  initialMarkdown={entry.markdown}
                  scrollMode="page"
                  theme={theme.appearance}
                  editable={editable && active && !sourceVisible}
                  onCreate={({ editor }) => {
                    if (currentSelection.current === entry.selection && !editor.isDestroyed && editor.view.dom.isConnected) {
                      initialize(entry.selection.id, entry.markdown)
                      setPreparedEditor({ article: entry, instance: editor, initialRichMarkdown: editor.getMarkdown() })
                    }
                  }}
                  onUpdate={({ editor }) => scheduleRichDraft(entry, editor)}
                  onUpload={(file, signal) => uploadFile(file, signal, `documents/${entry.selection.id}`)}
                  onOutlineChange={active ? (items) => handleOutlineChange(entry.selection, items) : undefined}
                  onActiveAnchorChange={active && !sourceVisible ? (id) => handleActiveAnchorChange(entry.selection, id) : undefined}
                />
                {visible && (sourceVisible || sourceArticle === entry) && (
                  <Suspense fallback={sourceVisible && <div className="playground-source-loading" role="status">正在载入源码编辑器…</div>}>
                    <SourceEditor
                      ref={active && sourceVisible ? connectSourceInput : undefined}
                      hidden={!sourceVisible}
                      value={currentMarkdown}
                      readOnly={!active || !sourceVisible}
                      appearance={theme.appearance}
                      onChange={(markdown) => recordSourceDraft(entry, markdown)}
                      onCompositionStart={() => {
                        if (currentSelection.current === entry.selection) sourceComposing.current = true
                      }}
                      onCompositionEnd={(markdown) => {
                        if (currentSelection.current !== entry.selection) return
                        sourceComposing.current = false
                        recordSourceDraft(entry, markdown)
                        const action = afterSourceComposition.current
                        afterSourceComposition.current = null
                        action?.()
                      }}
                    />
                  </Suspense>
                )}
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
                <button type="button" onClick={() => handleDocumentSelect(selection.id, { history: 'replaceState', preserveHash: true })}>重试</button>
              )}
            </div>
          )}
          {editor && selection && documents && (
            <DocumentNavigation
              nodes={documents}
              selectedId={selection.id}
              onSelect={(id) => {
                handleDocumentSelect(id)
                editorPane.current?.focus({ preventScroll: true })
              }}
            />
          )}
        </div>
        {!showSource && (
          <OutlineMenu
            id={outlineMenuId}
            items={outline?.items ?? []}
            activeId={outline?.activeId ?? null}
            loading={outlineLoading}
            showSkeleton={showOutlineSkeleton}
            scrollTarget={scrollTarget}
            mobileOpen={mobilePanel === 'outline'}
            onSelect={handleAnchorSelect}
            onBackToTop={handleBackToTop}
          />
        )}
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
      {deletion && (
        <DeleteDocumentDialog
          document={deletion}
          deleting={deletion.pending}
          error={deletion.error}
          onCancel={() => setDeletion(null)}
          onConfirm={() => void handleConfirmDelete()}
        />
      )}
      {slugChange && (
        <DocumentSlugDialog
          document={slugChange}
          saving={slugChange.saving}
          error={slugChange.error}
          onCancel={() => setSlugChange(null)}
          onSave={(slug) => void handleSaveSlug(slug)}
        />
      )}
      {editable && showAiCopy && selection && editor && (
        <DocumentAiCopyDialog
          documentId={selection.id}
          onClose={() => setShowAiCopy(false)}
          onCopied={() => {
            if (currentSelection.current !== selection) return
            setShowAiCopy(false)
            setOperationStatus('已复制给 AI')
          }}
        />
      )}
      {showExport && documents && (
        <Suspense fallback={null}>
          <DocumentExportDialog
            currentDocumentCount={currentDocument ? countDocuments([currentDocument]) : 0}
            totalDocumentCount={countDocuments(documents)}
            currentMarkdown={exportMarkdown}
            onClose={() => setShowExport(false)}
            onExport={(exportSelection) => {
              commitRichDraft()
              const edit = latestMarkdownEdit.current
              const markdown = edit && edit.article.selection === selection ? edit.text : exportMarkdown
              return exportDocuments({
                documents,
                currentId: currentDocument?.id ?? null,
                ...exportSelection,
                readMarkdown: async (id) => {
                  if (id === currentDocument?.id && markdown !== null) return markdown
                  return getDraft(id) ?? readPlaygroundDocument(id)
                },
              })
            }}
          />
        </Suspense>
      )}
      {toolbarTarget && createPortal(
        <div className="playground-toolbar-controls">
          {(editable || toolbarFeedback) && (
            <span className="playground-save-status" role="status" title={toolbarSaveStatus?.state === 'error' ? toolbarSaveStatus.message : toolbarStatus || undefined}>
              {toolbarStatus && (
                <span className={toolbarFeedback || toolbarSaveStatus?.state === 'error' ? 'playground-save-status-text' : 'playground-save-status-announcement'}>
                  {toolbarStatus}
                </span>
              )}
              {toolbarSaveStatus && (
                <span className="playground-save-icon" data-state={toolbarSaveStatus.state} aria-hidden="true">
                  {toolbarSaveStatus.state === 'error' ? <LuCloudOff /> : <LuCloud />}
                  {(toolbarSaveStatus.state === 'saving' || toolbarSaveStatus.state === 'saved') && (
                    <span className="playground-save-icon-mark">
                      {toolbarSaveStatus.state === 'saving'
                        ? <LuArrowUp className="playground-save-arrow" strokeWidth={4.25} />
                        : <LuCheck strokeWidth={4.25} />}
                    </span>
                  )}
                </span>
              )}
            </span>
          )}
          {!showToolbarOverflow && toolbarActions}
          <button
            type="button"
            className="playground-mode-button"
            aria-label={modeActionLabel}
            title={modeActionLabel}
            onClick={() => finishSourceCompositionBefore(() => {
              const nextEditable = !editable
              if (!nextEditable) {
                commitRichDraft()
                if (currentSelection.current) {
                  flush(currentSelection.current.id)
                  flushTitle(currentSelection.current.id)
                }
                focusRequest.current = null
                setShowAiCopy(false)
                if (sourceMode) switchToRichEditor()
              }
              setEditable(nextEditable)
              try {
                window.localStorage.setItem(editableStorageKey, String(nextEditable))
              } catch {
                // The mode switch also works without browser storage.
              }
            })}
          >
            {editable ? <LuEye aria-hidden="true" /> : <LuPencil aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="playground-theme-button"
            aria-label="主题"
            title="主题"
            popoverTarget={themePopoverId}
          >
            <LuPalette aria-hidden="true" />
          </button>
          <div
            ref={themePopover}
            id={themePopoverId}
            className="playground-toolbar-popover playground-theme-popover"
            popover="auto"
            role="group"
            aria-label="主题"
          >
            {playgroundColorThemes.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={id === theme.color}
                onClick={() => selectTheme({ ...theme, color: id })}
              >
                <span className="playground-theme-swatch" data-theme={id} aria-hidden="true" />
                {label}
                {id === theme.color && <LuCheck className="playground-theme-check" aria-hidden="true" />}
              </button>
            ))}
            <hr />
            <button
              type="button"
              onClick={() => selectTheme({ ...theme, appearance: theme.appearance === 'dark' ? 'light' : 'dark' })}
            >
              {theme.appearance === 'dark' ? <LuSun aria-hidden="true" /> : <LuMoon aria-hidden="true" />}
              {themeActionLabel}
            </button>
          </div>
          {compactToolbar && (
            <button
              type="button"
              className="playground-more-button"
              aria-label="更多操作"
              title="更多操作"
              disabled={!editable}
              popoverTarget={showToolbarOverflow ? toolbarPopoverId : undefined}
            >
              <LuEllipsis aria-hidden="true" />
            </button>
          )}
          {showToolbarOverflow && (
            <div
              ref={toolbarPopover}
              id={toolbarPopoverId}
              className="playground-toolbar-popover"
              popover="auto"
              role="group"
              aria-label="更多操作"
              onClickCapture={(event) => {
                if (event.target instanceof Element && event.target.closest('button:not(:disabled)')) {
                  event.currentTarget.hidePopover()
                }
              }}
            >
              {toolbarActions}
            </div>
          )}
        </div>,
        toolbarTarget,
      )}
    </>
  )
}
