import type { Text } from '@codemirror/state'
import { history } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'

function newlineStyle(value: string) {
  return value.match(/\r\n?|\n/)?.[0] ?? '\n'
}

export function sourceDraft(doc: Text, original: { text: string; doc: Text }) {
  // CodeMirror represents all line breaks alike, including mixed LF and CRLF.
  if (doc.eq(original.doc)) return original.text
  return doc.sliceString(0, doc.length, newlineStyle(original.text))
}

// Tiptap can normalize list markers and whitespace. Undo back to the original
// document must also restore the original Markdown bytes.
export function richDraft(markdown: string, original: { text: string; richMarkdown: string }) {
  if (markdown === original.richMarkdown) return original.text
  const separator = newlineStyle(original.text)
  return separator === '\n' ? markdown : markdown.replace(/\r\n?|\n/g, separator)
}

export function replaceRichDocument(view: EditorView, next: Node) {
  const { state } = view
  // Reinitialize only history. The replacement still runs outline and trailing-node plugins.
  const historyPlugin = history().spec.key?.get(state)
  const withoutHistory = state.reconfigure({ plugins: state.plugins.filter(plugin => plugin !== historyPlugin) })
  view.updateState(withoutHistory.reconfigure({ plugins: state.plugins }))
  view.dispatch(view.state.tr.replaceWith(0, state.doc.content.size, next.content)
    .setMeta('preventUpdate', true).setMeta('addToHistory', false))
}
