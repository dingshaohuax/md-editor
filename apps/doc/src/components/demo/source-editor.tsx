import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { javascriptLanguage, jsxLanguage, tsxLanguage, typescriptLanguage } from '@codemirror/lang-javascript'
import { markdown } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { openSearchPanel, search, searchPanelOpen } from '@codemirror/search'
import { Annotation, Compartment, EditorState, Transaction } from '@codemirror/state'
import { EditorView, highlightActiveLine, keymap } from '@codemirror/view'
import { Tag, styleTags, tags } from '@lezer/highlight'
import { GFM } from '@lezer/markdown'
import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react'
import { createSourceSearchPanel, sourceSearchKeymap } from './source-search-panel'
import './source-editor.css'

export type SourceEditorHandle = {
  blur(): void
  focus(): void
}

type SourceEditorProps = {
  value: string
  readOnly: boolean
  appearance: 'light' | 'dark'
  hidden?: boolean
  onChange: (markdown: string) => void
  onCompositionStart: () => void
  onCompositionEnd: (markdown: string) => void
  ref?: Ref<SourceEditorHandle>
}

const syncFromProps = Annotation.define<boolean>()
const themes = {
  light: EditorView.theme({}),
  dark: EditorView.theme({}, { dark: true }),
}
const codeLanguages = new Map([
  ['javascript', javascriptLanguage], ['js', javascriptLanguage], ['mjs', javascriptLanguage], ['cjs', javascriptLanguage],
  ['typescript', typescriptLanguage], ['ts', typescriptLanguage], ['mts', typescriptLanguage], ['cts', typescriptLanguage],
  ['jsx', jsxLanguage], ['tsx', tsxLanguage],
])
const quoteMark = Tag.define()
const markdownHighlighting = syntaxHighlighting(HighlightStyle.define([
  { tag: tags.heading, color: 'var(--source-editor-accent)', fontWeight: '600' },
  { tag: tags.comment, color: 'var(--playground-muted)' },
  { tag: tags.quote, class: 'source-quote' },
  { tag: quoteMark, class: 'source-quote-mark' },
  { tag: [tags.link, tags.url], color: 'var(--source-editor-accent)', textDecoration: 'underline' },
  { tag: [tags.monospace, tags.labelName], color: 'var(--source-editor-code)' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '600' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: [tags.contentSeparator, tags.processingInstruction], color: 'var(--playground-muted)' },
  { tag: [tags.keyword, tags.bool, tags.null], color: 'var(--source-editor-keyword)' },
  { tag: [tags.string, tags.regexp], color: 'var(--source-editor-code)' },
  { tag: [tags.number, tags.typeName], color: 'var(--source-editor-accent)' },
]))

const searchPhrases = EditorState.phrases.of({
  'current match': '当前匹配',
  'on line': '行号',
  'replaced match on line $': '已替换第 $ 行的匹配项',
  'replaced $ matches': '已替换 $ 处匹配项',
  'Go to line': '跳转到行',
  go: '跳转',
})

function editorAccess(readOnly: boolean) {
  return [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]
}

function newlineStyle(value: string) {
  const lineBreak = value.match(/\r\n?|\n/)?.[0]
  return lineBreak ?? '\n'
}

function documentChange(previous: string, next: string) {
  let from = 0
  while (from < previous.length && from < next.length && previous[from] === next[from]) from++

  let to = previous.length
  let nextEnd = next.length
  while (to > from && nextEnd > from && previous[to - 1] === next[nextEnd - 1]) {
    to--
    nextEnd--
  }

  return { from, to, insert: next.slice(from, nextEnd) }
}

export default function SourceEditor(props: SourceEditorProps) {
  const { appearance, hidden, readOnly, ref, value } = props
  const mount = useRef<HTMLDivElement>(null)
  const active = useRef<{
    view: EditorView
    sync(markdown: string, readOnly: boolean, appearance: SourceEditorProps['appearance']): void
  }>(null)
  const latest = useRef(props)

  useLayoutEffect(() => { latest.current = props }, [props])

  useLayoutEffect(() => {
    const parent = mount.current
    if (!parent) return

    const editorWindow = parent.ownerDocument.defaultView ?? window
    const viewport = editorWindow.visualViewport
    const touchScreen = editorWindow.matchMedia('(any-pointer: coarse)')
    const reducedMotion = editorWindow.matchMedia('(prefers-reduced-motion: reduce)')
    let layoutWidth = editorWindow.innerWidth
    let fullLayoutHeight = editorWindow.innerHeight
    let keyboardOpen = false
    let keyboardPadding = 0
    let scrollBeforeKeyboard: number | null = null
    let scrollFrame: number | null = null
    let scrollTarget = 0
    const initial = latest.current
    const access = new Compartment()
    const theme = new Compartment()
    let currentMarkdown = initial.value
    let lineBreak = newlineStyle(currentMarkdown)
    let composing = false
    let finishFrame: number | null = null
    let compositionVersion = 0
    let editContext: EventTarget | null = null

    function startComposition() {
      compositionVersion++
      if (finishFrame !== null) editorWindow.cancelAnimationFrame(finishFrame)
      finishFrame = null
      if (composing) return
      composing = true
      latest.current.onCompositionStart()
    }

    function finishComposition() {
      if (!composing) return
      const version = ++compositionVersion
      // Android may flush the final input on an animation frame queued by CodeMirror.
      queueMicrotask(() => {
        if (version !== compositionVersion) return
        if (finishFrame !== null) editorWindow.cancelAnimationFrame(finishFrame)
        finishFrame = editorWindow.requestAnimationFrame(() => {
          finishFrame = null
          composing = false
          latest.current.onCompositionEnd(currentMarkdown)
        })
      })
    }

    const setKeyboardPadding = (padding: number) => {
      if (padding === keyboardPadding) return
      keyboardPadding = padding
      parent.style.paddingBlockEnd = padding ? `${padding}px` : ''
    }

    function cancelScrollAnimation() {
      if (scrollFrame !== null) editorWindow.cancelAnimationFrame(scrollFrame)
      scrollFrame = null
    }

    function releaseKeyboardScroll() {
      scrollBeforeKeyboard = null
      cancelScrollAnimation()
      if (!keyboardOpen) setKeyboardPadding(0)
    }

    function animateScroll(top: number) {
      if (scrollFrame !== null && Math.abs(top - scrollTarget) < 1) return
      cancelScrollAnimation()
      scrollTarget = top
      const from = editorWindow.scrollY
      const start = editorWindow.performance.now()
      const duration = reducedMotion.matches ? 0 : 200

      function step(now: number) {
        const progress = duration ? Math.max(0, Math.min(1, (now - start) / duration)) : 1
        const eased = 1 - (1 - progress) ** 3
        editorWindow.scrollTo({ top: from + (top - from) * eased, behavior: 'instant' })
        scrollFrame = progress < 1 ? editorWindow.requestAnimationFrame(step) : null
        if (scrollFrame === null && !keyboardOpen) releaseKeyboardScroll()
      }

      scrollFrame = editorWindow.requestAnimationFrame(step)
    }

    const revealCaretAboveKeyboard = () => {
      view.requestMeasure({
        key: revealCaretAboveKeyboard,
        read(view) {
          const { innerHeight: layoutHeight, innerWidth } = editorWindow
          fullLayoutHeight = innerWidth === layoutWidth ? Math.max(fullLayoutHeight, layoutHeight) : layoutHeight
          layoutWidth = innerWidth

          const visibleHeight = viewport?.height ?? layoutHeight
          // Android WebViews can resize both viewports when the keyboard opens.
          const layoutShrank = touchScreen.matches && layoutHeight < fullLayoutHeight - 1
          const visualShrank = visibleHeight * (viewport?.scale ?? 1) < layoutHeight - 1
          const open = layoutShrank || visualShrank
          const scrollTop = editorWindow.scrollY
          if (!open || !view.hasFocus || view.state.readOnly) return { open, scrollTop, target: scrollTop, padding: 0 }

          const visibleBottom = (viewport?.offsetTop ?? 0) + visibleHeight
          const { head, assoc } = view.state.selection.main
          const caret = view.coordsAtPos(head, assoc || 1)
          const target = caret ? scrollTop + Math.max(0, caret.bottom + 12 - visibleBottom) : scrollTop
          const scrollHeight = parent.ownerDocument.scrollingElement?.scrollHeight ?? layoutHeight
          const closedScrollLimit = Math.max(0, scrollHeight - keyboardPadding - fullLayoutHeight)
          return {
            open,
            scrollTop,
            target,
            // Keep the page scrollable during the return animation, even at the last line.
            padding: Math.ceil(Math.max(keyboardPadding, layoutHeight - visibleBottom, target - closedScrollLimit)),
          }
        },
        write({ open, scrollTop, target, padding }, view) {
          if (view.state.readOnly) {
            keyboardOpen = false
            releaseKeyboardScroll()
            return
          }

          if (open !== keyboardOpen) cancelScrollAnimation()
          keyboardOpen = open
          if (!open) {
            if (scrollBeforeKeyboard !== null && scrollTop > scrollBeforeKeyboard) animateScroll(scrollBeforeKeyboard)
            else if (scrollFrame === null) releaseKeyboardScroll()
            return
          }

          if (!view.hasFocus) {
            cancelScrollAnimation()
            return
          }

          setKeyboardPadding(padding)
          if (target - scrollTop >= 1) {
            scrollBeforeKeyboard ??= scrollTop
            animateScroll(target)
          } else {
            cancelScrollAnimation()
          }
        },
      })
    }

    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: currentMarkdown,
        extensions: [
          access.of(editorAccess(initial.readOnly)),
          theme.of(themes[initial.appearance]),
          EditorView.contentAttributes.of({
            'aria-label': 'Markdown 源码',
            autocapitalize: 'off',
            autocorrect: 'off',
            spellcheck: 'false',
          }),
          EditorView.lineWrapping,
          EditorState.allowMultipleSelections.of(true),
          EditorState.tabSize.of(4),
          highlightActiveLine(),
          history(),
          keymap.of([...sourceSearchKeymap, ...historyKeymap, ...defaultKeymap]),
          search({ top: true, createPanel: createSourceSearchPanel }),
          searchPhrases,
          markdown({
            extensions: [GFM, { props: [styleTags({ QuoteMark: quoteMark })] }],
            codeLanguages: (name) => codeLanguages.get(name.toLowerCase()) ?? null,
          }),
          markdownHighlighting,
          EditorView.domEventObservers({
            blur: finishComposition,
            compositionstart: startComposition,
            compositionend: finishComposition,
          }),
          EditorView.updateListener.of((update) => {
            if (update.focusChanged || update.selectionSet || update.startState.readOnly !== update.state.readOnly) {
              revealCaretAboveKeyboard()
            }
            if (!update.docChanged || update.transactions.some((transaction) => transaction.annotation(syncFromProps))) return

            const text = update.state.doc.toString()
            currentMarkdown = lineBreak === '\n' ? text : text.replaceAll('\n', lineBreak)
            latest.current.onChange(currentMarkdown)
          }),
        ],
      }),
    })

    editorWindow.addEventListener('resize', revealCaretAboveKeyboard)
    viewport?.addEventListener('resize', revealCaretAboveKeyboard)
    editorWindow.addEventListener('touchmove', releaseKeyboardScroll, { passive: true })
    editorWindow.addEventListener('wheel', releaseKeyboardScroll, { passive: true })

    function bindEditContext(next: EventTarget | null) {
      if (next === editContext) return
      editContext?.removeEventListener('compositionstart', startComposition)
      editContext?.removeEventListener('compositionend', finishComposition)
      editContext = next
      editContext?.addEventListener('compositionstart', startComposition)
      editContext?.addEventListener('compositionend', finishComposition)
    }

    const content = view.contentDOM as HTMLElement & { editContext?: EventTarget | null }
    bindEditContext(content.editContext ?? null)
    active.current = {
      view,
      sync(markdown, readOnly, appearance) {
        const effects = []
        if (view.state.readOnly !== readOnly) effects.push(access.reconfigure(editorAccess(readOnly)))
        if (theme.get(view.state) !== themes[appearance]) effects.push(theme.reconfigure(themes[appearance]))

        let changes
        if (markdown !== currentMarkdown) {
          currentMarkdown = markdown
          lineBreak = newlineStyle(markdown)
          const previous = view.state.doc.toString()
          const next = markdown.replace(/\r\n?/g, '\n')
          // Keep the current selection and history mapped over external edits.
          if (previous !== next) changes = documentChange(previous, next)
        }

        if (changes || effects.length) {
          view.dispatch({
            changes,
            effects,
            annotations: [syncFromProps.of(true), Transaction.addToHistory.of(false)],
          })
          bindEditContext(content.editContext ?? null)
        }
      },
    }

    return () => {
      compositionVersion++
      if (finishFrame !== null) editorWindow.cancelAnimationFrame(finishFrame)
      editorWindow.removeEventListener('resize', revealCaretAboveKeyboard)
      viewport?.removeEventListener('resize', revealCaretAboveKeyboard)
      editorWindow.removeEventListener('touchmove', releaseKeyboardScroll)
      editorWindow.removeEventListener('wheel', releaseKeyboardScroll)
      cancelScrollAnimation()
      setKeyboardPadding(0)
      bindEditContext(null)
      view.destroy()
      active.current = null
    }
  }, [])

  useLayoutEffect(() => {
    active.current?.sync(value, readOnly, appearance)
  }, [value, readOnly, appearance])

  useLayoutEffect(() => {
    const view = active.current?.view
    if (hidden || !view) return

    if (!readOnly && !searchPanelOpen(view.state)) openSearchPanel(view)
    view.requestMeasure()
  }, [hidden, readOnly])

  useImperativeHandle(ref, () => ({
    blur() { active.current?.view.contentDOM.blur() },
    focus() { active.current?.view.focus() },
  }), [])

  return <div ref={mount} className="playground-source-editor" data-appearance={appearance} hidden={hidden} />
}
