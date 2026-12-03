import { GapCursor } from '@tiptap/pm/gapcursor'
import { NodeSelection, Plugin, Selection } from '@tiptap/pm/state'
import { VizelDiagram } from '@vizel/core'

export const defaultDiagramCode = `flowchart LR
    A([开始]) --> B{检查通过？}
    B -->|是| C[发布文档]
    B -->|否| D[返回修改]
    D --> B`

const MarkdownDiagram = VizelDiagram.extend({
    markdownTokenName: 'code',
    parseMarkdown(token, helpers) {
        if (token.lang?.toLowerCase() !== 'mermaid') return []
        return helpers.createNode('diagram', { type: 'mermaid', code: token.text ?? '' })
    },
    renderMarkdown(node) {
        const code = String(node.attrs?.code ?? '')
        const fenceLength = [...code.matchAll(/^ {0,3}(`{3,})/gm)]
            .reduce((length, match) => Math.max(length, match[1].length + 1), 3)
        const fence = '`'.repeat(fenceLength)
        return `${fence}mermaid\n${code}\n${fence}`
    },
    onCreate({ editor }) {
        const { selection } = editor.state
        if (!editor.isEditable && selection instanceof NodeSelection && selection.node.type === this.type) {
            editor.view.dispatch(editor.state.tr)
        }
    },
    addProseMirrorPlugins() {
        return [new Plugin({
            appendTransaction: (_transactions, _oldState, state) => {
                const { selection } = state
                if (this.editor.isEditable || !(selection instanceof NodeSelection) || selection.node.type !== this.type) return null

                // Read-only mode can start with a diagram already selected, including in diagram-only documents.
                const { $from, $to } = selection
                const readingSelection = Selection.findFrom($to, 1, true) ?? Selection.findFrom($from, -1, true) ?? new GapCursor($from)
                return state.tr.setSelection(readingSelection)
            },
        })]
    },
})

export default MarkdownDiagram
