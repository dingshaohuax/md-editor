import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import { DOMParser, Fragment, type Node, type ResolvedPos, Slice, type TagParseRule } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state'
import { dropPoint, ReplaceStep } from '@tiptap/pm/transform'
import type { EditorView } from '@tiptap/pm/view'
import { type Editor, getText, getTextSerializersFromSchema } from '@tiptap/react'
import { parseBlockAttributes, validBlockAttributes } from './attributes.ts'
import { scanCustomBlockLines } from './markdown.ts'
import type { CustomBlockRegistry } from './registry.ts'

function customBlockHTML(registry: CustomBlockRegistry): TagParseRule[] {
    const tag = 'div[data-md-editor-custom-block]'
    const body = ':scope > .md-editor-custom-container-body'
    return [{
        tag, node: 'customBlock',
        getAttrs(element) {
            if (element.childElementCount) return false
            const ref = registry.parse(element.textContent ?? '')
            return ref && ref.kind === element.getAttribute('data-md-editor-custom-block')
                && (ref.attributes.id ?? null) === element.getAttribute('data-id') ? ref : false
        },
    }, {
        // An unknown or inconsistent marker stays text. Never parse its child elements.
        tag,
        node: 'paragraph',
        getContent(element, schema) {
            return element.textContent ? Fragment.from(schema.text(element.textContent)) : Fragment.empty
        },
    }, {
        tag: 'div[data-md-editor-container]', node: 'customContainer', contentElement: body,
        getAttrs(element) {
            const kind = element.getAttribute('data-md-editor-container')
            if (!kind || !registry.containers.has(kind) || !element.querySelector(body)) return false
            const attributes = parseBlockAttributes(element.getAttribute('data-md-editor-container-attrs') ?? '')
            return attributes ? { kind, attributes } : false
        },
    }, {
        // For unknown kinds, keep the ordinary body blocks without the UI label.
        tag: 'div[data-md-editor-container] > .md-editor-custom-container-header', ignore: true,
    }]
}

function closed(slice: Slice, pos: number, node: Node) {
    return !(slice.openStart && pos === 0 || slice.openEnd && pos + node.nodeSize === slice.content.size)
}

function customBlockLocation(slice: Slice) {
    let location: 'top' | 'nested' | undefined
    slice.content.descendants((node, pos, parent) => {
        const custom = node.type.name === 'customBlock' || (node.type.name === 'customContainer' && closed(slice, pos, node))
        if (custom && location !== 'nested') location = parent ? 'nested' : 'top'
        return location !== 'nested' && !node.isTextblock
    })
    return location
}

function parseText(editor: Editor, registry: CustomBlockRegistry, text: string, context: ResolvedPos) {
    const marks = context.marks()
    if (context.parent.type.spec.code || marks.some(mark => mark.type.spec.code)) return null
    const matches = scanCustomBlockLines(editor, text, registry)
    if (!matches.length) return null

    // Parse Markdown inside complete containers only. Keep the rest of a
    // plain-text paste as literal paragraphs with ProseMirror's line splitting.
    const byLine = new Map(matches.map(match => [match.line, match]))
    const { schema } = editor
    const lines = text.split(/\r\n?|\n/)
    const blocks: Node[] = []
    for (let index = 0; index < lines.length; index++) {
        const match = byLine.get(index)
        const line = lines[index]
        if (match && 'container' in match) {
            const node = editor.markdown?.parse(match.container).content?.[0]
            if (node?.type !== 'customContainer') return null
            blocks.push(schema.nodeFromJSON(node))
            index += match.container.split('\n').length - 1
        } else if (match) {
            blocks.push(schema.nodes.customBlock.create(match.ref))
        } else if (line || !index || index === lines.length - 1) {
            blocks.push(schema.nodes.paragraph.create(null, line ? schema.text(line, marks) : undefined))
        }
    }
    return Slice.maxOpen(Fragment.fromArray(blocks), false)
}

function duplicateHook(node: Node, registry: CustomBlockRegistry) {
    if (node.type.name === 'customContainer') return registry.containers.get(node.attrs.kind)?.onDuplicate
    if (node.type.name === 'customBlock') return registry.get(node.attrs.kind)?.onDuplicate
}

// Only complete top-level occurrences are new blocks. Return the original slice
// to delegate unchanged copies to ProseMirror, or null to reject invalid output.
function duplicateSlice(slice: Slice, registry: CustomBlockRegistry): Slice | null {
    let nodes: Node[] | undefined
    let pos = 0
    for (const [index, node] of slice.content.content.entries()) {
        const hook = closed(slice, pos, node) && duplicateHook(node, registry)
        pos += node.nodeSize
        if (!hook) continue
        const result = hook(Object.freeze({ ...node.attrs.attributes }))
        if (result === undefined) continue
        if (!validBlockAttributes(result)) return null
        const attributes = { ...result }
        if (node.type.name === 'customBlock' && !registry.serialize({ kind: node.attrs.kind, attributes })) return null
        nodes ??= slice.content.content.slice()
        nodes[index] = node.type.create({ ...node.attrs, attributes }, node.content, node.marks)
    }
    return nodes ? new Slice(Fragment.fromArray(nodes), slice.openStart, slice.openEnd) : slice
}

// Keep the one-use cut marker out of Markdown and the document. The receiving
// editor must have committed the corresponding deletion to recognize a move.
const pendingCut = new PluginKey<string | null>('mdEditorCustomBlockCut')

export function serializeBlockClipboard(view: EditorView, slice: Slice, cutRegistry?: CustomBlockRegistry) {
    const { dom, text } = view.serializeForClipboard(slice)
    let token: string | null = null
    if (cutRegistry && dom.firstElementChild && slice.content.content.some(node => duplicateHook(node, cutRegistry))) {
        token = crypto.getRandomValues(new Uint32Array(4)).join('-')
        dom.firstElementChild.setAttribute('data-md-editor-cut', token)
    }
    return { html: dom.innerHTML, text, token }
}

export function cutTransaction(tr: Transaction, token: string | null) {
    return closeHistory(tr).setMeta('uiEvent', 'cut').setMeta(pendingCut, token)
}

function writeSlice(view: EditorView, slice: Slice, data: DataTransfer, cutRegistry?: CustomBlockRegistry) {
    try {
        const serialized = serializeBlockClipboard(view, slice, cutRegistry)
        data.clearData()
        data.setData('text/plain', serialized.text)
        data.setData('text/html', serialized.html)
        return data.types.includes('text/plain') && data.types.includes('text/html') && serialized
    } catch {
        return false
    }
}

function copyOrCut(view: EditorView, event: ClipboardEvent, registry: CustomBlockRegistry) {
    const { state } = view
    if (state.selection.empty) return false
    // A browser may target the outer editable even when the user highlighted
    // text inside a card. Keep that native copy independent of a stale selection.
    const selection = (view.root as Document).getSelection?.()
    if (selection && !selection.isCollapsed && selection.anchorNode) {
        const { anchorNode, focusNode } = selection
        const anchor = anchorNode.nodeType === 1 ? anchorNode as Element : anchorNode.parentElement
        const block = anchor?.closest('[data-md-editor-custom-block]')
        if (block && view.dom.contains(block) && block.contains(focusNode)) return true
    }
    const slice = state.selection.content()
    if (!customBlockLocation(slice)) return false
    // The native fallback can copy a detached, schema-rendered DOM fragment. For
    // cuts it would also delete the selection without verifying a write.
    const cut = event.type === 'cut'
    if (!event.clipboardData && !cut) return false
    event.preventDefault()
    const written = event.clipboardData && writeSlice(view, slice, event.clipboardData, cut && view.editable ? registry : undefined)
    if (written && cut && view.editable && view.state === state) {
        view.dispatch(cutTransaction(state.tr.deleteSelection(), written.token).scrollIntoView())
    }
    return true
}

function topLevel(pos: ResolvedPos) {
    return !pos.depth || (pos.depth === 1 && pos.parent.isTextblock && !pos.parent.type.spec.code)
}

// Tiptap's handle lives beside the editor. Its dragstart handler installs the
// internal slice and clears DataTransfer, so fill it after that handler runs.
function watchDragHandle(view: EditorView) {
    const parent = view.dom.parentElement
    function onDrag(event: DragEvent) {
        const target = event.target as Element
        if (view.dom.contains(target)) {
            // Tiptap's global drag listener would treat a link or inner editor as
            // a drag of the outer selection, deleting it on a cross-editor drop.
            if (event.type === 'dragstart' && target.closest('.node-customBlock')) event.stopPropagation()
            return
        }
        if (!target.closest('[data-vizel-drag-handle]') || !view.dragging || !customBlockLocation(view.dragging.slice)) return
        if (event.type === 'dragend') {
            view.dragging = null
            return
        }
        // Other Tiptap instances must not delete the source after an external drop.
        event.stopPropagation()
        if (!view.editable || !event.dataTransfer || !writeSlice(view, view.dragging.slice, event.dataTransfer)) {
            event.preventDefault()
            view.dragging = null
        }
    }
    parent?.addEventListener('dragstart', onDrag)
    parent?.addEventListener('dragend', onDrag)
    return {
        destroy() {
            parent?.removeEventListener('dragstart', onDrag)
            parent?.removeEventListener('dragend', onDrag)
        },
    }
}

export function customBlockClipboard(editor: Editor, registry: CustomBlockRegistry): Plugin {
    const write = (view: EditorView, event: ClipboardEvent) => copyOrCut(view, event, registry)
    return new Plugin<string | null>({
        key: pendingCut,
        state: {
            init: () => null,
            apply(tr, token) {
                if (tr.getMeta('uiEvent') === 'cut') return tr.getMeta(pendingCut) ?? null
                if (tr.getMeta('paste') || isHistoryTransaction(tr)) return null
                // setContent can restore the cut block without going through history.
                if (token && tr.steps.some((step, i) => step instanceof ReplaceStep &&
                    step.from === 0 && step.to === tr.docs[i].content.size)) return null
                return token
            },
        },
        view: watchDragHandle,
        props: {
            handleDOMEvents: { copy: write, cut: write },
            // Only the clipboard may reconstruct a block from HTML. Raw HTML
            // in Markdown must not bypass the top-level lexer.
            clipboardParser: new DOMParser(editor.schema, [
                ...customBlockHTML(registry),
                ...DOMParser.fromSchema(editor.schema).rules,
            ]),
            clipboardTextSerializer(slice) {
                // The menu can copy a different block from the active selection.
                if (!customBlockLocation(slice)) return ''
                const { schema, markdown } = editor
                const textSerializers = getTextSerializersFromSchema(schema)
                textSerializers.customContainer = ({ node, pos }) => markdown && closed(slice, pos, node)
                    ? markdown.serialize(node.toJSON()) : getText(node, { textSerializers })
                return getText(schema.topNodeType.create(null, slice.content), { textSerializers })
            },
            // A null parser result delegates to ProseMirror's default text parser.
            clipboardTextParser: (text, context) => parseText(editor, registry, text, context)!,
            // An open container is selection context. ProseMirror may otherwise
            // close it into a new block with the original attributes on paste or drop.
            transformPasted(slice) {
                const { content, openStart, openEnd } = slice
                const first = openStart > 0 && content.firstChild?.type.name === 'customContainer'
                const last = openEnd > 0 && content.lastChild?.type.name === 'customContainer'
                if (!first && !last) return slice
                const nodes = content.content.flatMap((node, i) =>
                    (first && i === 0 || last && i === content.childCount - 1) ? node.content.content : node)
                return new Slice(Fragment.fromArray(nodes), openStart - Number(first), openEnd - Number(last))
            },
            handlePaste(view, event, slice) {
                const location = customBlockLocation(slice)
                if (!location) return false
                const { state } = view
                const { $from, $to } = state.selection
                if (location === 'nested' || !view.editable || !topLevel($from) || !topLevel($to)) return true
                const token = pendingCut.getState(state)
                const move = token && event.clipboardData?.getData('text/html')?.includes(`data-md-editor-cut="${token}"`)
                const pasted = move ? slice : duplicateSlice(slice, registry)
                if (!pasted || view.state !== state || !view.editable) return true
                if (!move && pasted === slice) return false
                view.dispatch(closeHistory(state.tr.replaceSelection(pasted)).scrollIntoView()
                    .setMeta('paste', true).setMeta('uiEvent', 'paste'))
                return true
            },
            handleDrop(view, event, slice, moved) {
                const location = customBlockLocation(slice)
                if (!location) return false
                const hit = view.posAtCoords({ left: event.clientX, top: event.clientY })
                const { state } = view
                if (location === 'nested' || !view.editable || !hit || !topLevel(state.doc.resolve(hit.pos))) return true
                if (moved) return false
                const copied = duplicateSlice(slice, registry)
                if (!copied || view.state !== state || !view.editable) return true
                if (copied === slice) return false
                // Mirror the native drop target and selection without deleting the source.
                const pos = dropPoint(state.doc, hit.pos, copied) ?? hit.pos
                const tr = closeHistory(state.tr).replaceRange(pos, pos, copied)
                if (!tr.docChanged) return true
                const $pos = tr.doc.resolve(pos)
                if (!copied.openStart && !copied.openEnd && copied.content.childCount === 1 &&
                    $pos.nodeAfter?.sameMarkup(copied.content.firstChild!) && NodeSelection.isSelectable($pos.nodeAfter)) {
                    tr.setSelection(new NodeSelection($pos))
                } else {
                    tr.setSelection(TextSelection.between($pos, tr.doc.resolve(tr.mapping.map(pos))))
                }
                view.focus()
                view.dispatch(tr.setMeta('uiEvent', 'drop'))
                return true
            },
        },
    })
}
