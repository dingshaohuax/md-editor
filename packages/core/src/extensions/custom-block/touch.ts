import { closeHistory } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import { NodeSelection, Plugin } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { isCustomBlockType } from './registry.ts'

type Target = { node: Node | null; pos: number }

function dropPosition(view: EditorView, { clientX: left, clientY: top }: PointerEvent) {
    const editor = view.root.elementFromPoint(left, top)?.closest('.md-editor-content')
    if (editor && editor !== view.dom) return
    const hit = view.posAtCoords({ left, top })
    if (!hit) return
    const $hit = view.state.doc.resolve(hit.pos)
    if (!$hit.depth) return hit.pos
    // Never split text or lift a drop out of a nested container.
    if ($hit.depth !== 1 || !$hit.parent.isTextblock || $hit.parent.type.spec.code) return
    const block = view.nodeDOM($hit.before()) as HTMLElement | null
    if (!block) return
    const rect = block.getBoundingClientRect()
    return top < (rect.top + rect.bottom) / 2 ? $hit.before() : $hit.after()
}

// The touch handle opens a menu on tap. Use a pointer gesture for sorting instead
// of native HTML drag, which mobile browsers may reserve for text selection.
export function customBlockTouch(handle: HTMLButtonElement, getTarget: () => Target | null) {
    return new Plugin({
        view(view) {
            const marker = view.dom.ownerDocument.createElement('div')
            marker.className = 'md-editor-block-drop-line'
            let drag: { id: number; y: number; doc: Node; from: number; to: number } | undefined
            let moved = false

            function start(event: PointerEvent) {
                if (!event.isPrimary) return
                moved = false
                const target = getTarget()
                const { doc } = view.state
                if (event.pointerType !== 'touch' || !view.editable || view.composing || !target?.node || !isCustomBlockType(target.node.type.name) ||
                    target.pos < 0 || target.pos >= doc.content.size || doc.nodeAt(target.pos) !== target.node) return
                const from = target.pos
                drag = { id: event.pointerId, y: event.clientY, doc, from, to: from + target.node.nodeSize }
                handle.setPointerCapture(event.pointerId)
            }

            function move(event: PointerEvent) {
                if (!drag || drag.id !== event.pointerId || (!moved && Math.abs(event.clientY - drag.y) < 8)) return
                moved = true
                const pos = dropPosition(view, event)
                if (pos === undefined || (pos >= drag.from && pos <= drag.to)) return marker.remove()
                const surface = view.dom.parentElement!
                marker.style.top = `${view.coordsAtPos(pos).top - surface.getBoundingClientRect().top}px`
                if (!marker.parentNode) surface.append(marker)
            }

            function cancel() {
                drag = undefined
                marker.remove()
            }

            function finish(event: PointerEvent) {
                if (!drag || drag.id !== event.pointerId) return
                const { from, to, doc } = drag
                cancel()
                if (!moved || !view.editable || view.composing || view.state.doc !== doc) return
                const pos = dropPosition(view, event)
                if (pos === undefined || (pos >= from && pos <= to)) return
                const tr = closeHistory(view.state.tr).delete(from, to)
                const next = tr.mapping.map(pos)
                tr.insert(next, doc.nodeAt(from)!)
                view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, next)).setMeta('hideDragHandle', true).scrollIntoView())
            }

            function click(event: MouseEvent) {
                if (!moved || !event.detail) return
                event.preventDefault()
                event.stopImmediatePropagation()
            }

            const controller = new AbortController()
            const { signal } = controller
            handle.addEventListener('pointerdown', start, { signal })
            handle.addEventListener('pointermove', move, { signal })
            handle.addEventListener('pointerup', finish, { signal })
            handle.addEventListener('pointercancel', cancel, { signal })
            handle.addEventListener('lostpointercapture', cancel, { signal })
            handle.addEventListener('click', click, { capture: true, signal })
            return {
                destroy() {
                    cancel()
                    controller.abort()
                },
            }
        },
    })
}
