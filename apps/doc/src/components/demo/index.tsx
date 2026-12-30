import Editor, { getEditorScrollTarget, scrollToAnchor, type EditorOutlineItem } from '@dingshaohuax/md-editor'
import { isAxiosError } from 'axios'
import { Suspense, lazy, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import { LuCheck, LuChevronDown, LuCodeXml, LuDownload, LuEllipsis, LuEye, LuList, LuMenu, LuMoon, LuPalette, LuPencil, LuSave, LuSparkles, LuSun, LuUpload } from 'react-icons/lu'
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
  type PlaygroundSnapshot,
} from '../../api'
import type { TitleChange } from '../../documents/autosave'
import { exportDocuments } from '../../documents/export'
import {
  applyDraftTitles, confirmDocumentTitle, countDocuments, findDocument, moveDocumentBranch, replaceDocumentList,
  updateDocumentNode, type DocumentList, type DocumentMove,
} from '../../documents/tree'
import { usePlaygroundAutosave, type PlaygroundSaveStatus } from '../../hooks/use-playground-autosave'
import { discardInitialArticle, readInitialSelection, usePlaygroundBootstrap } from '../../hooks/use-playground-bootstrap'
import {
  decodeHeadingHash, playgroundDocumentPath, pushHeadingHash, readDocumentLink, restorePlaygroundPathFromFallback,
  syncDocumentCanonical, writeDocumentLink, type DocumentLinkChange,
} from '../../playground/path'
import { defaultPlaygroundTheme, playgroundColorThemes, playgroundThemeStorageKey, type PlaygroundThemePreference } from '../../playground/theme'
import DeleteDocumentDialog from '../document-dialogs/delete-document-dialog'
import DocumentAiCopyDialog from '../document-dialogs/document-ai-copy-dialog'
import DocumentSlugDialog from '../document-dialogs/document-slug-dialog'
import DocumentNavigation from '../document-navigation'
import DocumentSidebar from '../document-sidebar'
import OutlineMenu, { OutlineProgress, withOutlineFragments, type PlaygroundOutlineItem } from '../outline-menu'
import { replaceRichDocument, richDraft } from './editor-markdown'
import { memo, memoColors } from './memo'
import SaveStatus from './save-status'
import type { SourceEditorHandle } from './source-editor'
import './style.css'

const DocumentExportDialog = lazy(() => import('../document-dialogs/document-export-dialog'))
const SourceEditor = lazy(() => import('./source-editor'))
const customBlocks = [memo]

type EditorCreate = NonNullable<ComponentProps<typeof Editor>['onCreate']>
type EditorInstance = Parameters<EditorCreate>[0]['editor']
type DocumentSelection = { id: number; attempt: number; snapshot?: PlaygroundSnapshot }
type DocumentFocus = 'title' | 'body'
type DocumentSelectOptions = { focus?: DocumentFocus; snapshot?: PlaygroundSnapshot; history?: DocumentLinkChange['method']; preserveHash?: boolean }
type AnchorRequest = { documentId: number; hash: string }
type ChildInsertion =
  | { state: 'pending' }
  | { state: 'created'; parentId: number; document: CreatedPlaygroundDocument }
  | { state: 'failed'; message: string }
type OperationStatus = string | { state: 'saved'; savedAt: number } | { state: 'error'; message: string }
type DocumentDeletion = { id: number; title: string; hasChildren: boolean; pending: boolean; error: string }
type SlugChange = { id: number; title: string; slug: string | null; saving: boolean; error: string }
type RemovedDocumentBranch = { nodes: PlaygroundDocumentNode[]; removedIds: Set<number>; fallbackId: number | null }
type LoadedArticle = { selection: DocumentSelection; markdown: string }
type TitleEdit = { selection: DocumentSelection; value: string }
type RichInput = { text: string; richMarkdown: string }
type DocumentEditor = { article: LoadedArticle; instance: EditorInstance; initial: RichInput }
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

const documentSwitchSkeletonDelay = 600
const untitledDocumentTitle = '未命名文档'
const editableStorageKey = 'md-editor:playground-editable'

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
  const [draftTitles, setDraftTitles] = useState(() => new Map<number, string>())
  const titleComposing = useRef<DocumentSelection | null>(null)
  // A source preview changes neither editor's history nor the Markdown last parsed by Tiptap.
  const [syncedMarkdown, setSyncedMarkdown] = useState<{ article: LoadedArticle; text: string; richInput: RichInput }>()
  const sourceInput = useRef<SourceEditorHandle>(null)
  const sourceComposing = useRef(false)
  const afterSourceComposition = useRef<(() => void) | null>(null)
  const [documentList, setDocumentList] = useState<DocumentList>({ nodes: null })
  const [listAttempt, setListAttempt] = useState(0)
  const [selection, setSelection] = useState<DocumentSelection | null>(null)
  const currentSelection = useRef<DocumentSelection | null>(null)
  const nextLinkChange = useRef<DocumentLinkChange>({ method: 'replaceState', preserveHash: true })
  const [anchorRequest, setAnchorRequest] = useState<AnchorRequest | null>(null)
  const [unresolvedLink, setUnresolvedLink] = useState(false)
  const titleInput = useRef<HTMLTextAreaElement>(null)
  const focusRequest = useRef<{ selection: DocumentSelection; target: DocumentFocus } | null>(null)
  const [article, setArticle] = useState<LoadedArticle | { selection: DocumentSelection; markdown: null } | null>(null)
  const syncTitle = useCallback<TitleChange>((id, draft, confirmed) => {
    if (confirmed) setDocumentList((list) => confirmDocumentTitle(list, id, confirmed))
    setDraftTitles((previous) => {
      if (previous.get(id) === draft) return previous
      const next = new Map(previous)
      if (draft === undefined) next.delete(id)
      else next.set(id, draft)
      return next
    })
  }, [])
  const {
    status: saveStatus, statuses, getContent, getPending, initialize, updateContent, updateTitle, saveNow, flush, forget,
  } = usePlaygroundAutosave(selection?.id ?? null, syncTitle)
  const [displayedEditor, setDisplayedEditor] = useState<DocumentEditor | null>(null)
  const [preparedEditor, setPreparedEditor] = useState<DocumentEditor | null>(null)
  const [slowSelection, setSlowSelection] = useState<DocumentSelection | null>(null)
  const [toolbarTarget, setToolbarTarget] = useState<HTMLElement | null>(null)
  const [compactToolbar, setCompactToolbar] = useState(false)
  const toolbarPopoverId = useId()
  const themePopoverId = useId()
  const themePopover = useRef<HTMLDivElement>(null)
  const [operationStatus, setOperationStatus] = useState<OperationStatus>('')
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
  const [exportDialog, setExportDialog] = useState<{ markdown: string | null } | null>(null)
  const [showAiCopy, setShowAiCopy] = useState(false)
  const [outline, setOutline] = useState<DocumentOutline | null>(null)
  const currentAnchor = useRef<string | null>(null)
  const [mobilePanel, setMobilePanel] = useState<MobilePanel | null>(null)
  const documentMenuId = useId()
  const outlineMenuId = useId()
  const documentToggle = useRef<HTMLButtonElement>(null)
  const outlineToggle = useRef<HTMLButtonElement>(null)
  const toolbarOutlineToggle = useRef<HTMLButtonElement>(null)
  const editorPane = useRef<HTMLDivElement>(null)
  const displayedArticle = displayedEditor?.article
  const editor = displayedEditor?.article.selection === selection ? displayedEditor.instance : null
  const showSource = editable && sourceMode
  const showToolbarOverflow = compactToolbar && editable
  const confirmedDocuments = documentList.nodes
  const loadingDocuments = !confirmedDocuments && documentList.error === undefined
  const documents = useMemo(() => {
    if (!confirmedDocuments) return null

    const titledDocuments = applyDraftTitles(confirmedDocuments, draftTitles)
    return pendingMoves.reduce((nodes, move) => moveDocumentBranch(nodes, move) ?? nodes, titledDocuments)
  }, [confirmedDocuments, draftTitles, pendingMoves])
  const currentDocument = selection && documents ? findDocument(documents, (node) => node.id === selection.id) : undefined

  function documentTitleFor(target: DocumentSelection) {
    const node = target === selection ? currentDocument : documents && findDocument(documents, (item) => item.id === target.id)
    const unlisted = documentList.unlisted?.id === target.id ? documentList.unlisted.title : undefined
    return node?.title ?? draftTitles.get(target.id) ?? unlisted ?? target.snapshot?.title
  }

  const selectedTitle = selection ? documentTitleFor(selection) : undefined
  const pageTitle = selectedTitle ?? (documents ? '组件演示' : undefined)
  const articleError = article?.markdown === null
  const editorLoading = selection ? !articleError && editor === null : loadingDocuments
  const pendingSwitch = displayedEditor && !editor && !articleError ? selection : null
  const showSwitchSkeleton = pendingSwitch !== null && slowSelection === pendingSwitch
  const showSkeleton = editorLoading && (!displayedEditor || showSwitchSkeleton)
  const outlineLoading = editorLoading || (editor !== null && outline?.selection !== selection)
  const showOutlineSkeleton = outlineLoading && !displayedEditor && !outline?.items.length
  const activeTitle = outline?.items.find((item) => item.id === outline.activeId)?.title
  const scrollTarget = editor && !outlineLoading ? getEditorScrollTarget(editor) : null

  useEffect(() => {
    if (!pendingSwitch) return
    const timeout = window.setTimeout(() => setSlowSelection(pendingSwitch), documentSwitchSkeletonDelay)
    return () => window.clearTimeout(timeout)
  }, [pendingSwitch])

  const closeMobilePanel = useCallback(() => {
    if (!mobilePanel) return

    setMobilePanel(null)
    const trigger = mobilePanel === 'documents' ? documentToggle.current
      : [outlineToggle.current, toolbarOutlineToggle.current].find((button) => button?.offsetWidth)
    trigger?.focus({ preventScroll: true })
  }, [mobilePanel])

  useEffect(() => {
    if (!mobilePanel) return

    const docked = window.matchMedia(mobilePanel === 'documents' ? '(width >= 60rem)' : '(width > 72rem)')
    const resetPanel = () => setMobilePanel(null)
    if (docked.matches) {
      resetPanel()
      return
    }

    const panel = document.getElementById(mobilePanel === 'documents' ? documentMenuId : outlineMenuId)
    const entry = panel?.querySelector<HTMLElement>('button[aria-current]:not(:disabled), a[aria-current][href]')
      ?? panel?.querySelector<HTMLElement>('button:not(:disabled), a[href]')
    entry?.focus({ preventScroll: true })

    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return

      const overlayOpen = document.querySelector('.topbar :popover-open')
        || panel?.querySelector(':popover-open')
        || document.querySelector('.playground dialog[open]')
      if (!overlayOpen) closeMobilePanel()
    }

    docked.addEventListener('change', resetPanel)
    window.addEventListener('keydown', handleEscape)
    return () => {
      docked.removeEventListener('change', resetPanel)
      window.removeEventListener('keydown', handleEscape)
    }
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
    const initialSelection = currentSelection.current === null ? readInitialSelection() : null
    if (initialSelection) {
      currentSelection.current = initialSelection
      setSelection(initialSelection)
      if (window.location.hash) setAnchorRequest({ documentId: initialSelection.id, hash: window.location.hash })
    }
    const controller = new AbortController()
    void listPlaygroundDocuments(controller.signal).then(
      (nodes) => {
        if (controller.signal.aborted) return
        setDocumentList((list) => replaceDocumentList(list, nodes))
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
        setDocumentList((list) => ({
          ...list,
          error: error instanceof Error && !isAxiosError(error) ? error.message : '无法加载文档列表。',
        }))
      },
    )
    return () => controller.abort()
  }, [listAttempt])

  useEffect(() => {
    if (!selection) return
    const { id, snapshot } = selection
    const pending = !snapshot && getPending(id)
    if (pending) {
      // Returning to a document with an outstanding write must not reset its queue.
      setArticle({ selection, markdown: pending.content })
      return
    }

    const controller = new AbortController()
    const request = snapshot ? Promise.resolve(snapshot) : readPlaygroundDocument(id, controller.signal)
    void request.then(
      (remote) => {
        if (controller.signal.aborted || currentSelection.current !== selection) return
        initialize(id, remote)
        setArticle({ selection, markdown: remote.content })
      },
      () => {
        if (controller.signal.aborted || currentSelection.current !== selection) return
        setDisplayedEditor(null)
        setArticle({ selection, markdown: null })
        setOutline({ selection, items: [], activeId: null })
      },
    )
    return () => controller.abort()
  }, [getPending, initialize, selection])

  const nextEditor = preparedEditor?.article.selection === selection && preparedEditor !== displayedEditor ? preparedEditor : null
  const revealEditor = useCallback(() => {
    if (nextEditor && currentSelection.current === nextEditor.article.selection) setDisplayedEditor(nextEditor)
  }, [nextEditor])
  usePlaygroundBootstrap(
    nextEditor && !nextEditor.instance.isDestroyed ? nextEditor.instance.view.dom : null,
    editor && !editor.isDestroyed ? editor.view.dom : null,
    revealEditor,
  )

  useLayoutEffect(() => {
    if (selection?.attempt && (editor || showSkeleton || articleError)) {
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
  }, [articleError, editor, selection, showSkeleton])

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

  function editBody(entry: LoadedArticle, read: () => string | undefined) {
    if (currentSelection.current !== entry.selection) return
    const { id } = entry.selection
    updateContent(id, read)
    // Uploads can finish while the export dialog is counting assets.
    if (exportDialog) setExportDialog({ markdown: getContent(id) ?? entry.markdown })
    if (operationStatus) setOperationStatus('')
  }

  function recordRichEdit(entry: LoadedArticle, instance: EditorInstance) {
    if (showSource || displayedEditor?.instance !== instance || instance.isDestroyed ||
      !instance.isInitialized || !instance.isEditable || instance.view.composing) return

    const { doc } = instance.state
    const original = syncedMarkdown?.richInput ?? displayedEditor.initial
    editBody(entry, () => {
      // If composition has started again, serialize the last committed document.
      const markdown = instance.state.doc === doc ? instance.getMarkdown() : instance.markdown?.serialize(doc.toJSON())
      return markdown === undefined ? undefined : richDraft(markdown, original)
    })
  }

  useEffect(() => {
    function saveBeforeHide() {
      // A background tab may suspend the frame that collects the final IME input.
      sourceInput.current?.captureFinishedComposition()
      if (currentSelection.current) flush(currentSelection.current.id)
    }

    function saveWhenHidden() {
      if (document.visibilityState === 'hidden') saveBeforeHide()
    }

    document.addEventListener('visibilitychange', saveWhenHidden)
    window.addEventListener('pagehide', saveBeforeHide)
    return () => {
      document.removeEventListener('visibilitychange', saveWhenHidden)
      window.removeEventListener('pagehide', saveBeforeHide)
    }
  }, [flush])

  function recordTitleEdit(selection: DocumentSelection, input: string) {
    if (currentSelection.current !== selection) return

    const value = input.replace(/[\r\n]/g, '')
    setTitleEdit({ selection, value })
    if (titleComposing.current === selection) return

    const title = value.trim() || untitledDocumentTitle
    setOperationStatus('')
    updateTitle(selection.id, title)
  }

  function switchEditor(mode: 'source' | 'visual') {
    if (displayedEditor && editor && !editor.isDestroyed) {
      const { article, initial } = displayedEditor
      const text = getContent(article.selection.id) ?? article.markdown
      let richInput = syncedMarkdown?.richInput ?? initial
      if (mode === 'visual' && text !== (syncedMarkdown?.text ?? article.markdown)) {
        const next = editor.schema.nodeFromJSON(editor.storage.markdown.manager.parse(text))
        replaceRichDocument(editor.view, next)
        richInput = { text, richMarkdown: editor.getMarkdown() }
      }
      setSyncedMarkdown({ article, text, richInput })
    }
    setSourceMode(mode === 'source')
  }

  const save = useCallback(() => {
    if (!editable || !selection || currentSelection.current !== selection || !editor || editor.isDestroyed ||
      sourceComposing.current || titleComposing.current === selection) return

    setOperationStatus('')
    saveNow(selection.id)
  }, [editable, editor, saveNow, selection])

  useEffect(() => {
    if (!editable || !editor || deletion || slugChange || exportDialog) return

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
  }, [deletion, editable, editor, exportDialog, finishSourceCompositionBefore, save, slugChange])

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
    focus, snapshot, history = 'pushState', preserveHash = false,
  }: DocumentSelectOptions = {}) => {
    closeMobilePanel()
    setChildInsertion((insertion) => insertion?.state === 'failed' ? null : insertion)
    setUnresolvedLink(false)
    focusRequest.current = null
    const previousSelection = currentSelection.current
    if (!snapshot && id === previousSelection?.id && article?.markdown !== null) {
      if (focus && (!editor || !focusDocument(focus, editor, showSource))) {
        focusRequest.current = { selection: previousSelection, target: focus }
      }
      return
    }

    if (previousSelection) {
      // The initial fallback belongs to the document we are leaving, even if the next load fails.
      discardInitialArticle()
      flush(previousSelection.id)
      setSyncedMarkdown(undefined)
    }
    const nextSelection = id === null ? null : { id, attempt: (previousSelection?.attempt ?? 0) + 1, snapshot }
    currentSelection.current = nextSelection
    nextLinkChange.current = { method: history, preserveHash }
    setAnchorRequest(preserveHash && id !== null ? { documentId: id, hash: window.location.hash } : null)
    if (focus && nextSelection) focusRequest.current = { selection: nextSelection, target: focus }
    currentAnchor.current = null
    setSelection(nextSelection)
    setArticle(null)
    setExportDialog(null)
    setPreparedEditor(null)
    setShowAiCopy(false)
    setOperationStatus('')
    if (id === null) {
      setDisplayedEditor(null)
      setOutline(null)
    }
  }, [article?.markdown, closeMobilePanel, editor, flush, focusDocument, showSource])

  const handleDocumentSelect = useCallback((id: number | null, options?: DocumentSelectOptions) => {
    finishSourceCompositionBefore(() => selectDocument(id, options))
  }, [finishSourceCompositionBefore, selectDocument])

  useEffect(() => {
    if (!documents) return

    const onLocationChange = () => finishSourceCompositionBefore(() => {
      const { id, unresolved } = readDocumentLink(documents)
      if (id === currentSelection.current?.id) {
        setAnchorRequest({ documentId: id, hash: window.location.hash })
      } else {
        selectDocument(id, { history: 'replaceState', preserveHash: true })
      }
      setUnresolvedLink(unresolved)
    })

    window.addEventListener('popstate', onLocationChange)
    window.addEventListener('hashchange', onLocationChange)
    return () => {
      window.removeEventListener('popstate', onLocationChange)
      window.removeEventListener('hashchange', onLocationChange)
    }
  }, [documents, finishSourceCompositionBefore, selectDocument])

  useEffect(() => {
    if (!documents || currentSelection.current !== selection || (selection && !currentDocument)) return

    const path = currentDocument ? playgroundDocumentPath(currentDocument.slug ?? String(currentDocument.id)) : null
    if (!unresolvedLink) writeDocumentLink(path ?? playgroundDocumentPath(), nextLinkChange.current)
    syncDocumentCanonical(path)
    nextLinkChange.current = { method: 'replaceState', preserveHash: true }
  }, [currentDocument, documents, selection, unresolvedLink])

  useEffect(() => {
    if (pageTitle !== undefined && document.title !== pageTitle) document.title = pageTitle
  }, [pageTitle])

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
    let moveError: OperationStatus | undefined
    try {
      while (queue.length) {
        const next = queue[0]
        try {
          const nodes = await movePlaygroundDocument(next.id, next.targetId, next.placement)
          setDocumentList((list) => replaceDocumentList(list, nodes))
        } catch (error) {
          const status = isAxiosError(error) ? error.response?.status : undefined
          moveError = { state: 'error', message: (status && moveErrorMessages[status]) || '移动文档失败，请重试。' }
          setOperationStatus(moveError)
        }
        queue.shift()
        setPendingMoves(queue.slice())
      }
      setOperationStatus(moveError ?? { state: 'saved', savedAt: Date.now() })
    } finally {
      treeMutationInProgress.current = null
    }
  }

  async function handleInsertChild(parentId: number) {
    if (!editable || treeMutationInProgress.current || deletion || slugChange) return

    treeMutationInProgress.current = 'edit'
    setOperationStatus('')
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
      const { prepareDocumentImport } = await import('../../documents/import')
      const imported = await prepareDocumentImport(file, controller.signal)
      if (controller.signal.aborted) return

      const { nodes, importedIds } = await importPlaygroundDocuments(parentId, imported)
      if (controller.signal.aborted) return

      setDocumentList((list) => replaceDocumentList(list, nodes))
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
      setOperationStatus({ state: 'error', message })
    } finally {
      importController.current = null
      treeMutationInProgress.current = null
      if (!controller.signal.aborted) setImporting(false)
    }
  }

  const updateListedDocument = useCallback((id: number, update: (node: PlaygroundDocumentNode) => PlaygroundDocumentNode) => {
    setDocumentList((list) => {
      if (!list.nodes) return list
      const nodes = updateDocumentNode(list.nodes, id, update)
      return nodes === list.nodes ? list : { nodes }
    })
  }, [])

  useEffect(() => {
    if (childInsertion?.state !== 'created') return

    const { parentId, document: { id, title, slug, content, version } } = childInsertion
    const child = { id, title, version, slug: slug ?? null, children: [] }
    updateListedDocument(parentId, (node) => ({ ...node, children: [...node.children, child] }))
    handleDocumentSelect(id, { focus: editable ? 'title' : undefined, snapshot: { title, content, version } })
    treeMutationInProgress.current = null
    setChildInsertion(null)
  }, [childInsertion, editable, handleDocumentSelect, updateListedDocument])

  function handleRequestDelete(node: PlaygroundDocumentNode) {
    if (!editable || treeMutationInProgress.current || deletion || slugChange) return
    setDeletion({ id: node.id, title: node.title, hasChildren: node.children.length > 0, pending: false, error: '' })
  }

  async function handleConfirmDelete() {
    if (!deletion || !confirmedDocuments || treeMutationInProgress.current) return

    const removed = removeDocumentBranch(confirmedDocuments, deletion.id)
    if (!removed) return

    treeMutationInProgress.current = 'edit'
    setDeletion({ ...deletion, pending: true, error: '' })
    try {
      await deletePlaygroundDocument(deletion.id, deletion.hasChildren)
      setDeletion(null)
      setDocumentList((list) => replaceDocumentList(list, removed.nodes))

      const selected = currentSelection.current
      const deletedSelection = selected !== null && removed.removedIds.has(selected.id)
      forget(removed.removedIds)
      setDraftTitles((previous) => new Map([...previous].filter(([id]) => !removed.removedIds.has(id))))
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

  const listFeedback = documentList.error !== undefined ? (
    <div className="playground-document-feedback">
      <p role="status">{documentList.error}</p>
      <button type="button" onClick={() => {
        setDocumentList((list) => ({ ...list, error: undefined }))
        setListAttempt((attempt) => attempt + 1)
      }}>重试</button>
    </div>
  ) : null
  const incomingArticle = article && article.selection === selection && article.markdown !== null && article !== displayedArticle ? article : null
  const feedbackMessage = unresolvedLink ? '未找到此链接对应的文档。' : articleError ? '无法加载这篇文档。' : '暂无文档。'
  const creatingChild = childInsertion !== null && childInsertion.state !== 'failed'
  const treeActionsDisabled = creatingChild || importing || deletion !== null || slugChange !== null
  const importDisabled = documents === null || treeActionsDisabled || pendingMoves.length > 0
  const saveError = saveStatus?.state === 'error' ? saveStatus : undefined
  const operation = typeof operationStatus === 'string' ? undefined : operationStatus
  const operationError = childInsertion?.state === 'failed' ? childInsertion.message
    : operation?.state === 'error' ? operation.message : undefined
  const feedback = importing ? '正在导入…' : creatingChild ? '正在插入…'
    : typeof operationStatus === 'string' ? operationStatus : ''
  let toolbarSaveStatus: PlaygroundSaveStatus | undefined = editable ? saveStatus : saveError
  if (pendingMoves.length || importing || creatingChild) {
    toolbarSaveStatus = { state: 'saving', mode: 'auto' }
  } else if (editable && operation?.state === 'saved' &&
    (!saveStatus || (saveStatus.state === 'saved' && saveStatus.savedAt < operation.savedAt))) {
    toolbarSaveStatus = operation
  }

  async function reloadDocument() {
    if (!selection) return
    try {
      const snapshot = await readPlaygroundDocument(selection.id)
      if (selection !== currentSelection.current) return
      finishSourceCompositionBefore(() => {
        if (selection !== currentSelection.current) return
        if (!window.confirm('重新加载会丢弃这篇文档未保存的标题和正文。请先复制或导出需要保留的内容。确定重新加载吗？')) return
        selectDocument(selection.id, { snapshot, history: 'replaceState', preserveHash: true })
      })
    } catch {
      if (selection === currentSelection.current) window.alert('无法读取服务器版本，当前修改已保留。请稍后重试。')
    }
  }

  const modeActionLabel = editable ? '只读' : '编辑'
  const sourceActionLabel = sourceMode ? '可视化' : '源码'
  const themeActionLabel = theme.appearance === 'dark' ? '日间模式' : '夜间模式'
  const outlineToggleProps = {
    'aria-controls': outlineMenuId,
    'aria-expanded': mobilePanel === 'outline',
    disabled: !selection,
    onClick: () => toggleMobilePanel('outline'),
  }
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
            disabled={!editor || saveError?.needsRefresh || saveStatus?.state === 'saving'}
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
                finishSourceCompositionBefore(() => switchEditor('visual'))
              } else {
                if (mobilePanel === 'outline') setMobilePanel(null)
                if (selection) focusRequest.current = { selection, target: 'body' }
                switchEditor('source')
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
        onClick={() => finishSourceCompositionBefore(() => {
          setExportDialog({ markdown: selection ? getContent(selection.id) ?? null : null })
        })}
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
            {...outlineToggleProps}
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
          inert={mobilePanel === 'outline'}
          nodes={documents}
          loading={loadingDocuments}
          fallback={selection ? listFeedback : null}
          selectedId={selection?.id ?? null}
          saveStatuses={statuses}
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
          {showSkeleton && (selection ? '正在加载文档…' : '正在加载文档列表…')}
        </div>
        <div className="playground-editor" ref={editorPane} inert={mobilePanel !== null} data-md-editor-layout={editable ? 'editable' : 'readonly'} tabIndex={-1} role="region" aria-label="文档正文" aria-busy={editorLoading || undefined}>
          {editor && selection && saveError && (
            <div className="playground-save-notice" role="alert">
              {saveError.message}
              {saveError.needsRefresh
                ? <button type="button" onClick={reloadDocument}>重新加载服务器版本</button>
                : <button type="button" onClick={() => finishSourceCompositionBefore(() => saveNow(selection.id))}>重试保存</button>}
            </div>
          )}
          {[displayedArticle, incomingArticle].map((entry) => {
            if (!entry) return null
            const visible = entry === displayedArticle
            const active = visible && entry.selection === selection
            const sourceVisible = visible && showSource
            const title = documentTitleFor(entry.selection)
            return (
              <div
                className="playground-document-editor"
                key={entry.selection.attempt}
                data-pending={!visible || showSwitchSkeleton || undefined}
                data-source={sourceVisible || undefined}
                inert={!active}
                onCompositionEnd={active && editor && !sourceVisible ? () => queueMicrotask(() => recordRichEdit(entry, editor)) : undefined}
              >
                {title !== undefined && (
                  <div className="playground-document-header">
                    {editable && active ? (
                      <textarea
                        ref={titleInput}
                        rows={1}
                        className="playground-document-title"
                        aria-label="文档标题"
                        placeholder="请输入标题"
                        value={titleEdit?.selection === entry.selection ? titleEdit.value : title === untitledDocumentTitle ? '' : title}
                        onChange={(event) => recordTitleEdit(entry.selection, event.currentTarget.value)}
                        onCompositionStart={() => { titleComposing.current = entry.selection }}
                        onCompositionEnd={(event) => {
                          titleComposing.current = null
                          recordTitleEdit(entry.selection, event.currentTarget.value)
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
                  defaultValue={entry.markdown}
                  customBlocks={customBlocks}
                  scrollMode="page"
                  theme={theme.appearance}
                  editable={editable && active && !sourceVisible}
                  onCreate={({ editor }) => {
                    if (currentSelection.current === entry.selection && !editor.isDestroyed && editor.view.dom.isConnected) {
                      editor.registerPlugin(memoColors)
                      const initial = { text: entry.markdown, richMarkdown: editor.getMarkdown() }
                      setPreparedEditor({ article: entry, instance: editor, initial })
                    }
                  }}
                  onUpdate={({ editor }) => recordRichEdit(entry, editor)}
                  onUpload={(file, signal) => uploadFile(file, signal, `documents/${entry.selection.id}`)}
                  onOutlineChange={active ? (items) => handleOutlineChange(entry.selection, items) : undefined}
                  onActiveAnchorChange={active && !sourceVisible ? (id) => handleActiveAnchorChange(entry.selection, id) : undefined}
                />
                {visible && (sourceVisible || syncedMarkdown?.article === entry) && (
                  <Suspense fallback={sourceVisible && <div className="playground-source-loading" role="status">正在载入源码编辑器…</div>}>
                    <SourceEditor
                      ref={active && sourceVisible ? connectSourceInput : undefined}
                      hidden={!sourceVisible}
                      markdown={syncedMarkdown?.article === entry ? syncedMarkdown.text : entry.markdown}
                      readOnly={!active || !sourceVisible}
                      appearance={theme.appearance}
                      onChange={(readMarkdown) => editBody(entry, readMarkdown)}
                      onCompositionStart={() => {
                        if (currentSelection.current === entry.selection) sourceComposing.current = true
                      }}
                      onCompositionEnd={() => {
                        if (currentSelection.current !== entry.selection) return
                        sourceComposing.current = false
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
          ) : !editorLoading && !editor && (listFeedback ?? (
            <div className="playground-document-feedback">
              <p role="status">{feedbackMessage}</p>
              {articleError && selection && (
                <button type="button" onClick={() => handleDocumentSelect(selection.id, { history: 'replaceState', preserveHash: true })}>重试</button>
              )}
            </div>
          ))}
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
      {exportDialog && documents && (
        <Suspense fallback={null}>
          <DocumentExportDialog
            currentDocumentCount={currentDocument ? countDocuments([currentDocument]) : 0}
            totalDocumentCount={countDocuments(documents)}
            currentMarkdown={exportDialog.markdown}
            onClose={() => setExportDialog(null)}
            onExport={(exportSelection) => exportDocuments({
              documents,
              currentId: currentDocument?.id ?? null,
              ...exportSelection,
              readMarkdown: async (id) => getContent(id) ?? (await readPlaygroundDocument(id)).content,
            })}
          />
        </Suspense>
      )}
      {toolbarTarget && createPortal(
        <div className="playground-toolbar-controls">
          {!showSource && (
            <button
              ref={toolbarOutlineToggle}
              type="button"
              className="playground-outline-toggle"
              aria-label="本文目录"
              {...outlineToggleProps}
            >
              <LuList aria-hidden="true" />
              目录
            </button>
          )}
          {(editable || toolbarSaveStatus || operationError || feedback) && (
            <SaveStatus
              key={selection?.id}
              status={toolbarSaveStatus}
              error={saveError?.message ?? operationError}
              feedback={feedback}
            />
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
                if (currentSelection.current) flush(currentSelection.current.id)
                focusRequest.current = null
                setShowAiCopy(false)
                if (sourceMode) switchEditor('visual')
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
