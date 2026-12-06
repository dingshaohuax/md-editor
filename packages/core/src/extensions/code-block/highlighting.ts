import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { loadHighlighter, resolveHighlightLanguage, type Highlighter, type HighlightLanguage } from './grammars'

type TokenRange = { from: number; to: number; className: string }
type HighlightNode = ReturnType<Highlighter>['children'][number]
type CodeBlock = { node: ProseMirrorNode; position: number }
type HighlightState = { blocks: CodeBlock[]; decorations: DecorationSet; missing: Set<HighlightLanguage> }

const highlightKey = new PluginKey<HighlightState>('mdEditorCodeHighlight')

function readTokenRanges(highlight: Highlighter, code: string): TokenRange[] {
    const ranges: TokenRange[] = []
    let from = 0

    function visit(nodes: HighlightNode[], inheritedClass: string) {
        for (const node of nodes) {
            if (node.type === 'element') {
                const ownClasses = node.properties.className
                const className = Array.isArray(ownClasses) ? ownClasses.join(' ') : ''
                visit(node.children, [inheritedClass, className].filter(Boolean).join(' '))
            } else if (node.type === 'text') {
                const to = from + node.value.length
                if (inheritedClass && from < to) ranges.push({ from, to, className: inheritedClass })
                from = to
            }
        }
    }

    visit(highlight(code).children, '')
    return ranges
}

export function codeHighlighting(nodeName: string): Plugin<HighlightState> {
    const highlighters = new Map<HighlightLanguage, Highlighter>()
    const requested = new Set<HighlightLanguage>()
    const tokensByNode = new WeakMap<ProseMirrorNode, TokenRange[]>()

    function findCodeBlocks(doc: ProseMirrorNode): CodeBlock[] {
        const blocks: CodeBlock[] = []
        doc.descendants((node, position) => {
            if (node.type.name !== nodeName) return
            blocks.push({ node, position })
            return false
        })
        return blocks
    }

    function highlightDocument(doc: ProseMirrorNode, blocks: CodeBlock[]): HighlightState {
        const decorations: Decoration[] = []
        const missing = new Set<HighlightLanguage>()
        for (const { node, position } of blocks) {
            const language = resolveHighlightLanguage(node.attrs.language)
            if (language === 'plaintext' || node.content.size === 0) continue

            const highlight = highlighters.get(language)
            if (!highlight) {
                missing.add(language)
                continue
            }

            let tokens = tokensByNode.get(node)
            if (!tokens) {
                tokens = readTokenRanges(highlight, node.textContent)
                tokensByNode.set(node, tokens)
            }

            const start = position + 1
            for (const { from, to, className } of tokens) {
                decorations.push(Decoration.inline(start + from, start + to, { class: className }))
            }
        }
        return { blocks, decorations: DecorationSet.create(doc, decorations), missing }
    }

    function requestMissing(view: EditorView) {
        const state = highlightKey.getState(view.state)
        if (!state) return

        for (const language of state.missing) {
            if (requested.has(language)) continue
            requested.add(language)
            void loadHighlighter(language).then((highlight) => {
                highlighters.set(language, highlight)
                if (view.isDestroyed || !highlightKey.getState(view.state)?.missing.has(language)) return

                // Repaint the latest document without recording an edit or an undo step.
                view.dispatch(view.state.tr.setMeta(highlightKey, true).setMeta('addToHistory', false))
            }, () => {
                // A missing chunk leaves the code visible and editable as plain text.
            })
        }
    }

    return new Plugin({
        key: highlightKey,
        state: {
            init: (_config, { doc }) => highlightDocument(doc, findCodeBlocks(doc)),
            apply(transaction, state) {
                const repaint = transaction.getMeta(highlightKey)
                if (!transaction.docChanged && !repaint) return state

                const { doc, mapping } = transaction
                const blocks = transaction.docChanged ? findCodeBlocks(doc) : state.blocks
                if (repaint) return highlightDocument(doc, blocks)

                const sameBlocks = blocks.length === state.blocks.length && blocks.every(({ node, position }, index) => {
                    const previous = state.blocks[index]
                    const mapped = mapping.mapResult(previous.position)
                    return previous.node === node && !mapped.deleted && mapped.pos === position
                })

                // An edit elsewhere can shift code without changing its tokens.
                return sameBlocks
                    ? { ...state, blocks, decorations: state.decorations.map(mapping, doc) }
                    : highlightDocument(doc, blocks)
            },
        },
        props: {
            decorations: (state) => highlightKey.getState(state)?.decorations,
        },
        view(view) {
            requestMissing(view)
            return {
                update(nextView, previousState) {
                    if (highlightKey.getState(nextView.state) !== highlightKey.getState(previousState)) requestMissing(nextView)
                },
            }
        },
    })
}
