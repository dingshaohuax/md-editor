import { closeHistory } from '@tiptap/pm/history'
import { DOMParser, Fragment, type Node, type ResolvedPos, Slice, type TagParseRule } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { type Editor, getText, getTextSerializersFromSchema } from '@tiptap/react'
import { parseContainerAttributes } from './attributes.ts'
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
                && ref.id === element.getAttribute('data-id') ? ref : false
        },
    }, {
        // An unknown or inconsistent reference stays text. Never parse its child elements.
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
            const attributes = parseContainerAttributes(element.getAttribute('data-md-editor-container-attrs') ?? '')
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

function writeSlice(view: EditorView, slice: Slice, data: DataTransfer) {
    try {
        const { dom, text } = view.serializeForClipboard(slice)
        data.clearData()
        data.setData('text/plain', text)
        data.setData('text/html', dom.innerHTML)
        return data.types.includes('text/plain') && data.types.includes('text/html')
    } catch {
        return false
    }
}

function copyOrCut(view: EditorView, event: ClipboardEvent) {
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
    if (event.clipboardData && writeSlice(view, slice, event.clipboardData) && cut && view.editable && view.state === state) {
        view.dispatch(closeHistory(state.tr.deleteSelection()).scrollIntoView().setMeta('uiEvent', 'cut'))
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
    return new Plugin({
        view: watchDragHandle,
        props: {
            handleDOMEvents: { copy: copyOrCut, cut: copyOrCut },
            // Only the clipboard may reconstruct an HTML reference. Raw HTML
            // in Markdown must not bypass the top-level lexer and duplicate checks.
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
            handlePaste(view, _event, slice) {
                const location = customBlockLocation(slice)
                if (!location) return false
                const { $from, $to } = view.state.selection
                return location === 'nested' || !view.editable || !topLevel($from) || !topLevel($to)
            },
            handleDrop(view, event, slice) {
                const location = customBlockLocation(slice)
                if (!location) return false
                const hit = view.posAtCoords({ left: event.clientX, top: event.clientY })
                return location === 'nested' || !view.editable || !hit || !topLevel(view.state.doc.resolve(hit.pos))
            },
        },
    })
}
