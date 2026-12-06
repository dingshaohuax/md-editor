/// <reference path="../assets.d.ts" />
export type {} from '@tiptap/markdown' // Expose Tiptap's Markdown command types to consumers.
import "@vizel/core/styles.css"
import 'katex/dist/katex.min.css'
import './components/editor-dialog/style.css'
import "./style.css"

export { default, type EditorTheme } from './components/editor'
export { default as EditorDialog, type EditorDialogProps } from './components/editor-dialog'
export { scrollToAnchor } from './hooks/use-active-anchor'
export { getEditorScrollTarget } from './scroll-target'
export type { EditorOutlineItem } from './hooks/use-editor-outline'
export type { FileUploadHandler } from './hooks/use-image-upload'
// export { Input } from './input'
