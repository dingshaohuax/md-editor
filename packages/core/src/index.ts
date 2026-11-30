/// <reference path="../assets.d.ts" />
export type {} from '@tiptap/markdown' // Expose Tiptap's Markdown command types to consumers.
import "@vizel/core/styles.css"
import "./style.css"

export { default, type EditorTheme } from './components/editor'
export { scrollToAnchor } from './hooks/use-active-anchor'
export { getEditorScrollTarget } from './scroll-target'
export type { EditorOutlineItem } from './hooks/use-editor-outline'
// export { Input } from './input'
