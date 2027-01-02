import { getText, getTextSerializersFromSchema, type Editor } from '@tiptap/core'
import { keydownHandler } from '@tiptap/pm/keymap'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, Selection, TextSelection, type EditorState } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { ScopedSelectAllOptions } from './index.ts'
import { BlockContentSelection, ContentTextSelection, enclosingSelection } from './selection.ts'
import { handleTableContentDelete, isWholeTableSelection } from './table-selection.ts'

const selectAllKey = keydownHandler({ 'Mod-a': () => true, 'Mod-A': () => true })
const pluginKey = new PluginKey('scopedSelectAll')

// 容器以工具栏等不可编辑的 DOM 开头时，Chrome 会在组词前算错起点，留下首个拼音字符。
// 给选区起点一个可定位的文本节点。它只存在于视图，不进入文档、历史或剪贴板。
function selectionAnchor(view: EditorView) {
    const span = view.dom.ownerDocument.createElement('span')
    span.className = 'scoped-select-all-anchor'
    span.style.cssText = 'position:absolute;pointer-events:none;opacity:0'
    span.setAttribute('aria-hidden', 'true')
    span.textContent = '\u200b'
    return span
}

// 单一子块逐级全选时文字高亮相同，空块则没有文字可供高亮。
function selectedContentDecoration({ doc, selection }: EditorState, selectionClass: string | null) {
    const { $from } = selection
    if (!(selection instanceof BlockContentSelection || selection instanceof ContentTextSelection)) return null
    if (selection instanceof ContentTextSelection && $from.parent.children.some(node => node.isText)) return null
    const decorations: Decoration[] = []
    if (selectionClass) {
        const depth = selection instanceof ContentTextSelection ? selection.scopeDepth : $from.depth
        decorations.push(Decoration.node($from.before(depth), $from.after(depth), { class: selectionClass }))
    }
    const first = $from.parent.firstChild
    if (selection instanceof BlockContentSelection && (!first?.isTextblock || first.type.spec.code)) {
        decorations.push(Decoration.widget(selection.from, selectionAnchor, { raw: true, side: 1 }))
    }
    return decorations.length ? DecorationSet.create(doc, decorations) : null
}

// 方向键向选区内收起。首尾块本身也可能嵌套 Tab，跳过隐藏面板，避免跟随光标切页。
function contentEdge(view: EditorView, selection: BlockContentSelection, dir: 1 | -1, containers: readonly string[]) {
    let edge = dir === 1 ? selection.$from : selection.$to
    while (edge.pos >= selection.from && edge.pos <= selection.to) {
        const next = Selection.findFrom(edge, dir)
        if (!next || next.from < selection.from || next.to > selection.to) return
        // 未挂载的 Tiptap 编辑器仅提供状态和事务，读取 nodeDOM 会抛错。
        if (!('nodeDOM' in view)) return next
        const { $from } = next
        let depth = selection.$from.depth + 1
        for (; depth <= $from.depth; depth++) {
            if (containers.includes($from.node(depth).type.name) &&
                (view.nodeDOM($from.before(depth)) as HTMLElement | null)?.hidden) break
        }
        if (depth > $from.depth) return next
        edge = $from.doc.resolve(dir === 1 ? $from.after(depth) : $from.before(depth))
    }
}

// 浏览器开始组词时会把结构化选区转成 DOM 文本范围，可能把输入落到相邻格子或隐藏面板。
// 先在原范围内生成光标，再交给 ProseMirror 继续处理输入法。
function handleSelectionInput(view: EditorView, event: CompositionEvent | InputEvent, tables: boolean): boolean {
    if (event.target !== view.dom || !view.editable || view.composing || event.defaultPrevented) return false
    const { selection } = view.state
    if (!(selection instanceof BlockContentSelection) &&
        !(tables && selection instanceof CellSelection && isWholeTableSelection(selection))) return false
    if (event.type === 'compositionstart') {
        view.dispatch(view.state.tr.deleteSelection())
        return false
    }
    // 虚拟键盘和字符面板可以直接触发 beforeinput，跳过 keypress。
    if (!('inputType' in event) || event.inputType !== 'insertText' || !event.data || !event.cancelable) return false
    event.preventDefault()
    view.dispatch(view.state.tr.insertText(event.data).scrollIntoView())
    return true
}

function handleSelectionKeyDown(view: EditorView, event: KeyboardEvent, options: ScopedSelectAllOptions): boolean {
    if (!view.editable || view.composing || event.isComposing || event.defaultPrevented) return false
    const { selection } = view.state
    if (options.tables && selection instanceof CellSelection && handleTableContentDelete(view, event)) return true
    if (selection instanceof BlockContentSelection && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const start = event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        if (start || event.key === 'ArrowRight' || event.key === 'ArrowDown') {
            const next = contentEdge(view, selection, start ? 1 : -1, options.containers)
            if (next) view.dispatch(view.state.tr.setSelection(next).scrollIntoView())
            return true
        }
        if (event.key === 'Enter') {
            view.dispatch(view.state.tr.deleteSelection().scrollIntoView())
            return true
        }
    }
    // Tiptap 的删除快捷键会直接 deleteRange，绕过选区的 replace 方法。
    if ((selection instanceof BlockContentSelection || selection instanceof ContentTextSelection) &&
        (event.key === 'Backspace' || (event.key === 'Delete' && !event.shiftKey))) {
        const { tr, doc } = view.state
        if (!selection.empty) tr.deleteSelection().scrollIntoView()
        else if (selection instanceof ContentTextSelection) tr.setSelection(TextSelection.create(doc, selection.from))
        else return true
        view.dispatch(tr)
        return true
    }
    if ((!event.ctrlKey && !event.metaKey) || event.shiftKey || !selectAllKey(view, event)) return false
    if (event.repeat) return true
    const next = enclosingSelection(selection, options)
    // 文档级全选仍交给编辑器原有的 Mod-a 和 selectAll 命令。
    if (!next) return false
    view.dispatch(view.state.tr.setSelection(next))
    return true
}

export function createScopedSelectAllPlugin(options: ScopedSelectAllOptions, editor?: Editor) {
    const core = editor?.options.coreExtensionOptions
    return new Plugin({
        key: pluginKey,
        props: {
            // 只读正文点击后可以接收按键，不增加页面的 Tab 停靠点。
            attributes: (): Record<string, string> => editor?.isEditable === false ? { tabindex: core?.tabindex?.value ?? '-1' } : {},
            decorations: state => selectedContentDecoration(state, options.selectionClass),
            handleKeyDown: (view, event) => handleSelectionKeyDown(view, event, options),
            clipboardTextSerializer(slice, { state: { selection, schema } }) {
                // 块菜单可能复制另一块，只处理当前容器正文或整表的纯文本。
                const body = selection instanceof BlockContentSelection && slice.content.eq(selection.$from.parent.content)
                const table = options.tables && selection instanceof CellSelection && isWholeTableSelection(selection)
                    && slice.content.firstChild === selection.$anchorCell.node(-1)
                if (!body && !table) return ''

                // Tiptap 给每层块都加分隔符。跳过表格、列表等外壳，保留原有段落和节点的文本序列化。
                const blocks: Node[] = []
                slice.content.descendants(node => {
                    if (!node.isTextblock && !node.isLeaf && !node.type.spec.toText) return
                    blocks.push(node)
                    return false
                })
                return getText(schema.topNodeType.create(null, blocks), {
                    blockSeparator: core?.clipboardTextSerializer?.blockSeparator,
                    textSerializers: getTextSerializersFromSchema(schema),
                })
            },
            handleDOMEvents: {
                compositionstart: (view, event) => handleSelectionInput(view, event, options.tables),
                beforeinput: (view, event) => handleSelectionInput(view, event, options.tables),
                // 只读全选的范围在根节点外侧，交给浏览器复制，避免沿用编辑器内的旧选区。
                copy(view) {
                    return !view.editable && view.dom.ownerDocument.getSelection()?.anchorNode === view.dom.parentNode
                },
                keydown(view, event) {
                    if (event.target === view.dom) {
                        // ProseMirror 在只读模式下跳过 handleKeyDown。
                        if (view.editable || event.defaultPrevented || event.isComposing || event.shiftKey) return false
                        if (!selectAllKey(view, event) || !editor?.commands.selectAllInScope()) return false
                        event.preventDefault()
                        return true
                    }
                    // 嵌入的表单控件和独立编辑区保留原生快捷键。
                    const control = (event.target as Element | null)?.closest?.('input, textarea, select, [contenteditable]')
                    return !!control && control !== view.dom
                },
            },
        },
    })
}
