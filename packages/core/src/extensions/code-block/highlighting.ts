import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { AttrStep } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { loadHighlighter, resolveHighlightLanguage, type Grammar, type Highlighter } from './grammars.ts'

type TokenRange = { from: number; to: number; className: string }
type HighlightNode = ReturnType<Highlighter>['children'][number]
type CodeBlock = { node: ProseMirrorNode; position: number; language: Grammar }
type HighlightState = { blocks: CodeBlock[]; decorations: DecorationSet; pending: Set<Grammar> }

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
    const highlighters = new Map<Grammar, Highlighter>()
    const tokensByNode = new WeakMap<ProseMirrorNode, TokenRange[]>()

    function findCodeBlocks(doc: ProseMirrorNode, from = 0, to = doc.content.size): CodeBlock[] {
        const blocks: CodeBlock[] = []
        doc.nodesBetween(from, to, (node, position) => {
            if (node.type.name !== nodeName) return !node.isTextblock
            const language = resolveHighlightLanguage(node.attrs.language)
            if (language && node.content.size) blocks.push({ node, position, language })
            return false
        })
        return blocks
    }

    function highlightDocument(doc: ProseMirrorNode, blocks: CodeBlock[]): HighlightState {
        const decorations: Decoration[] = []
        const pending = new Set<Grammar>()
        for (const { node, position, language } of blocks) {
            const highlight = highlighters.get(language)
            if (!highlight) {
                pending.add(language)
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
        return { blocks, decorations: DecorationSet.create(doc, decorations), pending }
    }

    return new Plugin<HighlightState>({
        key: highlightKey,
        state: {
            init: (_config, { doc }) => highlightDocument(doc, findCodeBlocks(doc)),
            apply(transaction, state) {
                const { doc, mapping } = transaction
                if (!transaction.docChanged) {
                    return transaction.getMeta(highlightKey) ? highlightDocument(doc, state.blocks) : state
                }

                // Attribute steps have no mapped range, even in a multi-step edit.
                if (transaction.steps.some((step, index) =>
                    step instanceof AttrStep && transaction.docs[index].nodeAt(step.pos)?.type.name === nodeName
                )) {
                    return highlightDocument(doc, findCodeBlocks(doc))
                }

                const range = transaction.changedRange()
                if (!range) return state

                const blocks = findCodeBlocks(doc, range.from, range.to)
                let rebuild = blocks.length > 0
                // Only keep untouched blocks. A changed block may have become plain text.
                for (const { node, position, language } of state.blocks) {
                    const { pos, deleted } = mapping.mapResult(position)
                    if (!deleted && (pos >= range.to || pos + node.nodeSize <= range.from)) {
                        blocks.push({ node, position: pos, language })
                    } else {
                        rebuild = true
                    }
                }

                return rebuild
                    ? highlightDocument(doc, blocks)
                    : { ...state, blocks, decorations: state.decorations.map(mapping, doc) }
            },
        },
        props: {
            decorations: (state) => highlightKey.getState(state)?.decorations,
        },
        view(view) {
            const requested = new Set<Grammar>()
            let destroyed = false

            function requestPending() {
                const state = highlightKey.getState(view.state)
                if (!state) return

                for (const language of state.pending) {
                    if (requested.has(language)) continue
                    requested.add(language)
                    void loadHighlighter(language).then((highlight) => {
                        highlighters.set(language, highlight)
                        if (destroyed || view.isDestroyed || !highlightKey.getState(view.state)?.pending.has(language)) return
                        view.dispatch(view.state.tr.setMeta(highlightKey, true).setMeta('addToHistory', false))
                    }, () => {
                        // Leave the text editable and retry on a later update.
                        requested.delete(language)
                    })
                }
            }

            requestPending()
            return {
                update(nextView, previousState) {
                    if (highlightKey.getState(nextView.state) !== highlightKey.getState(previousState)) requestPending()
                },
                destroy() { destroyed = true },
            }
        },
    })
}
