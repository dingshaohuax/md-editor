import { Select } from '@base-ui/react/select'
import { DOMSerializer } from '@tiptap/pm/model'
import { ReactRenderer } from '@tiptap/react'
import { useContext } from 'react'
import { LuCheck, LuChevronDown } from 'react-icons/lu'
import Callout, { calloutDOMAttributes, getKindOptions, getTitle, renderCallout, type CalloutKind } from './callout'
import { EditorControlsContext } from './editor-controls'

const kindNames: Record<CalloutKind, string> = {
    note: '备注',
    tip: '提示',
    important: '重要',
    warning: '警告',
    caution: '注意',
    info: '信息',
    danger: '危险',
}

type KindPickerProps = {
    kind: CalloutKind
    options: CalloutKind[]
    onKindChange: (kind: CalloutKind) => void
}

function CalloutKindPicker({ kind, options, onKindChange }: KindPickerProps) {
    const controls = useContext(EditorControlsContext)
    if (!controls?.editable) return null

    return (
        <Select.Root<CalloutKind>
            items={kindNames}
            value={kind}
            modal={false}
            onValueChange={(value) => { if (value !== null) onKindChange(value) }}
        >
            <Select.Trigger className="md-editor-callout-kind-trigger" aria-label={`提示块类型：${kindNames[kind]}`}>
                <Select.Value />
                <Select.Icon render={<LuChevronDown aria-hidden="true" />} />
            </Select.Trigger>
            <Select.Portal container={controls.portalContainer}>
                <Select.Positioner className="md-editor-callout-kind-positioner" alignItemWithTrigger={false} side="bottom" align="end" sideOffset={4}>
                    <Select.Popup className="md-editor-callout-kind-popup">
                        <Select.List className="md-editor-callout-kind-list" aria-label="选择提示块类型">
                            {options.map((option) => (
                                <Select.Item key={option} value={option} className="md-editor-callout-kind-option">
                                    <Select.ItemText>{kindNames[option]}</Select.ItemText>
                                    <Select.ItemIndicator render={<LuCheck aria-hidden="true" />} />
                                </Select.Item>
                            ))}
                        </Select.List>
                    </Select.Popup>
                </Select.Positioner>
            </Select.Portal>
        </Select.Root>
    )
}

const EditableCallout = Callout.extend({
    addNodeView() {
        return ({ node, editor, getPos, view }) => {
            const rendered = DOMSerializer.renderSpec(view.dom.ownerDocument, renderCallout(node.attrs))
            const dom = rendered.dom as HTMLElement
            const header = dom.firstElementChild!
            const title = header.firstElementChild!
            let currentNode = node

            const picker = new ReactRenderer<unknown, KindPickerProps>(CalloutKindPicker, {
                editor,
                className: 'md-editor-callout-kind',
                props: {
                    kind: node.attrs.kind,
                    options: getKindOptions(node.attrs),
                    onKindChange(kind: CalloutKind) {
                        const pos = getPos()
                        if (!editor.isEditable || pos === undefined || view.state.doc.nodeAt(pos) !== currentNode ||
                            kind === currentNode.attrs.kind || !getKindOptions(currentNode.attrs).includes(kind)) return

                        view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...currentNode.attrs, kind }))
                    },
                },
            })
            header.append(picker.element)

            return {
                dom,
                contentDOM: rendered.contentDOM as HTMLElement,
                update(nextNode) {
                    if (nextNode.type !== node.type) return false
                    if (nextNode.attrs !== currentNode.attrs) {
                        const attrs = nextNode.attrs
                        title.textContent = getTitle(attrs)
                        for (const [name, value] of Object.entries(calloutDOMAttributes(attrs))) {
                            if (name === 'class') continue
                            if (value == null) dom.removeAttribute(name)
                            else dom.setAttribute(name, value)
                        }
                        picker.updateProps({ kind: attrs.kind, options: getKindOptions(attrs) })
                    }
                    currentNode = nextNode
                    return true
                },
                stopEvent: ({ target }) => header.contains(target as globalThis.Node | null),
                ignoreMutation: ({ target, type }) => header.contains(target) || (target === dom && type === 'attributes'),
                destroy: () => picker.destroy(),
            }
        }
    },
})

export default EditableCallout
