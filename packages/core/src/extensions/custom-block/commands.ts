import { closeHistory } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import type { Editor } from '@tiptap/react'
import { blockInsertionRange } from '../../components/block-menu/target.ts'
import { validBlockAttributes, type CustomBlockAttributes } from './attributes.ts'
import { blockAttributes, getCustomBlockRegistry, isCustomBlockType } from './registry.ts'

function canEdit(editor: Editor) {
    return !editor.isDestroyed && editor.isEditable && !editor.view.composing
}

function editablePosition(editor: Editor, node: Node, getPos: () => number | undefined) {
    if (!canEdit(editor)) return
    const pos = getPos()
    const { doc } = editor.state
    if (pos !== undefined && pos >= 0 && pos < doc.content.size && doc.nodeAt(pos) === node) return pos
}

export function removeCustomBlock(editor: Editor, node: Node, getPos: () => number | undefined): boolean {
    const pos = editablePosition(editor, node, getPos)
    if (pos === undefined) return false
    const { doc, tr } = editor.state
    editor.view.dispatch(closeHistory(tr).delete(pos, pos + node.nodeSize))
    return editor.state.doc !== doc
}

export function updateCustomBlockAttributes(
    editor: Editor, node: Node, getPos: () => number | undefined, patch: CustomBlockAttributes,
): boolean {
    const pos = editablePosition(editor, node, getPos)
    if (pos === undefined || !isCustomBlockType(node.type.name) || !validBlockAttributes(patch)) return false
    const { attributes } = node.attrs
    if (Object.entries(patch).every(([key, value]) => attributes[key] === value)) return false
    const { doc, tr } = editor.state
    // An attribute step preserves the body, selection and any mapped positions inside it.
    editor.view.dispatch(closeHistory(tr).setNodeAttribute(pos, 'attributes', { ...attributes, ...patch }))
    return editor.state.doc !== doc
}

// This runs only for a successful explicit insertion, never for a remounted view or undo.
function focusInsertedBlock(editor: Editor, node: Node) {
    const { view } = editor
    if (!('dom' in view)) return
    const { ownerDocument } = view.dom
    view.focus()
    if (!getCustomBlockRegistry(editor)?.get(node.attrs.kind)?.focusOnInsert) return
    const browser = ownerDocument.defaultView!
    const frame = browser.requestAnimationFrame(() => {
        editor.off('selectionUpdate', cancel)
        if (!canEdit(editor) || !view.hasFocus()) return
        const { selection } = editor.state
        if (!(selection instanceof NodeSelection) || selection.node !== node) return
        const root = (view.nodeDOM(selection.from) as HTMLElement | null)?.querySelector<HTMLElement>('[data-md-editor-custom-block]')
        if (root) getCustomBlockRegistry(editor)?.get(node.attrs.kind)?.focusOnInsert?.(root)
    })
    function cancel() {
        editor.off('selectionUpdate', cancel)
        browser.cancelAnimationFrame(frame)
    }
    editor.on('selectionUpdate', cancel)
}

type Target = { editor: Editor; pos: number; node: Node }

function insertionRange(editor: Editor, target?: Target) {
    if (target) return target.editor === editor && target.node.isBlock && blockInsertionRange(target, 'customBlock')

    const { $from, empty } = editor.state.selection
    // A gap cursor already identifies an exact boundary between top-level blocks.
    if (!$from.depth && empty) return { from: $from.pos, to: $from.pos }
    const pos = $from.depth ? $from.before(1) : $from.pos
    const node = editor.state.doc.nodeAt(pos)
    return node && blockInsertionRange({ editor, pos, node }, 'customBlock')
}

export function insertCustomBlockAt(editor: Editor, name: string, target?: Target, attrs?: CustomBlockAttributes): boolean {
    if (!editor || !canEdit(editor)) return false
    const registry = getCustomBlockRegistry(editor)
    if (!registry || (attrs !== undefined && !validBlockAttributes(attrs))) return false
    const range = insertionRange(editor, target)
    if (!range) return false

    const { doc, schema } = editor.state
    const container = registry.containers.has(name)
    let node: Node
    if (container) {
        node = schema.nodes.customContainer.create({ kind: name, attributes: { ...attrs } }, schema.nodes.paragraph.create())
    } else {
        const type = registry.get(name)
        if (!type) return false
        const attributes = attrs === undefined && type.create ? blockAttributes(type.create()) : { ...attrs }
        if (!attributes) return false
        const ref = { kind: name, attributes }
        if (!registry.serialize(ref) || !canEdit(editor) || editor.state.doc !== doc) return false
        node = schema.nodes.customBlock.create(ref)
    }
    const tr = closeHistory(editor.state.tr).replaceWith(range.from, range.to, node)
    tr.setSelection(container ? TextSelection.create(tr.doc, range.from + 2) : NodeSelection.create(tr.doc, range.from))
    editor.view.dispatch(tr.scrollIntoView())
    // A transaction filter can still reject the insertion.
    if (editor.state.doc === doc) return false
    if (canEdit(editor)) focusInsertedBlock(editor, node)
    return true
}

/** Insert a registered block. Passing attributes skips the optional create callback. */
export function insertCustomBlock(editor: Editor, name: string, attrs?: CustomBlockAttributes): boolean {
    return insertCustomBlockAt(editor, name, undefined, attrs)
}
