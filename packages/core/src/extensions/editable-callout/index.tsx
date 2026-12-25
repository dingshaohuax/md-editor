import { Select } from '@base-ui/react/select'
import { DOMSerializer } from '@tiptap/pm/model'
import { ReactRenderer } from '@tiptap/react'
import { useContext, type RefObject } from 'react'
import type { IconType } from 'react-icons'
import { LuArrowRight, LuBookmark, LuCheck, LuChevronDown, LuFlame, LuInfo, LuLightbulb, LuNotebookText, LuOctagonAlert, LuTriangleAlert } from 'react-icons/lu'
import Callout, { calloutDOMAttributes, convertCalloutToGithub, getKindOptions, getTitle, renderCallout, type CalloutKind } from '../callout'
import { EditorControlsContext } from '../../components/editor-controls'

const kindNames: Record<CalloutKind, string> = {
    note: '备注',
    tip: '提示',
    important: '重要',
    warning: '警告',
    caution: '注意',
    info: '信息',
    danger: '危险',
}

const kindIcons: Record<CalloutKind, IconType> = {
    note: LuNotebookText,
    tip: LuLightbulb,
    important: LuBookmark,
    warning: LuTriangleAlert,
    caution: LuOctagonAlert,
    info: LuInfo,
    danger: LuFlame,
}

type KindPickerProps = {
    kind: CalloutKind
    options: CalloutKind[]
    onKindChange: (kind: CalloutKind) => void
}

function CalloutKindPicker({ kind, options, onKindChange, portalContainer }: KindPickerProps & {
    portalContainer: RefObject<HTMLDivElement | null>
}) {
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
            <Select.Portal container={portalContainer}>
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

type ConversionState = 'available' | 'nested' | null

type CalloutHeaderProps = KindPickerProps & {
    title: string
    conversion: ConversionState
    onConvert: () => void
}

function CalloutHeader({ title, conversion, onConvert, ...picker }: CalloutHeaderProps) {
    const controls = useContext(EditorControlsContext)
    const Icon = kindIcons[picker.kind] ?? kindIcons.tip

    return (
        <>
            <div className="md-editor-callout-title" title={controls?.editable && conversion ? title : undefined}>
                <Icon className="md-editor-callout-icon" aria-hidden="true" focusable="false" />
                <span>{title}</span>
            </div>
            {controls?.editable && (
                <div className="md-editor-callout-kind">
                    {conversion && (
                        <button
                            type="button"
                            className="md-editor-callout-convert"
                            title={conversion === 'nested' ? '移到文档顶层后可转换' : undefined}
                            disabled={conversion === 'nested'}
                            onClick={onConvert}
                        >
                            <LuArrowRight aria-hidden="true" />
                            <span>转为Github标准</span>
                        </button>
                    )}
                    <CalloutKindPicker {...picker} portalContainer={controls.portalContainer} />
                </div>
            )}
        </>
    )
}

const EditableCallout = Callout.extend({
    addNodeView() {
        return ({ node, editor, getPos, view }) => {
            const rendered = DOMSerializer.renderSpec(view.dom.ownerDocument, renderCallout(node.attrs))
            const dom = rendered.dom as HTMLElement
            let currentNode = node

            function getConversion(syntax: unknown): ConversionState {
                if (syntax !== 'container') return null
                const pos = getPos()
                const { doc } = view.state
                return pos !== undefined && pos < doc.content.size && doc.resolve(pos).depth === 0 ? 'available' : 'nested'
            }

            let currentConversion = getConversion(node.attrs.syntax)

            const headerRenderer = new ReactRenderer<unknown, CalloutHeaderProps>(CalloutHeader, {
                editor,
                className: 'md-editor-callout-header',
                props: {
                    title: getTitle(node.attrs),
                    kind: node.attrs.kind,
                    options: getKindOptions(node.attrs),
                    conversion: currentConversion,
                    onConvert() {
                        const pos = getPos()
                        if (!editor.isEditable || pos === undefined || view.state.doc.nodeAt(pos) !== currentNode) return

                        const transaction = view.state.tr
                        if (convertCalloutToGithub(transaction, pos)) {
                            view.dispatch(transaction)
                            view.focus()
                        }
                    },
                    onKindChange(kind: CalloutKind) {
                        const pos = getPos()
                        if (!editor.isEditable || pos === undefined || view.state.doc.nodeAt(pos) !== currentNode ||
                            kind === currentNode.attrs.kind || !getKindOptions(currentNode.attrs).includes(kind)) return

                        view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...currentNode.attrs, kind }))
                    },
                },
            })
            const header = headerRenderer.element
            header.contentEditable = 'false'
            dom.firstElementChild!.replaceWith(header)

            return {
                dom,
                contentDOM: rendered.contentDOM as HTMLElement,
                update(nextNode) {
                    if (nextNode.type !== node.type) return false
                    const attrs = nextNode.attrs
                    const conversion = getConversion(attrs.syntax)
                    if (nextNode.attrs !== currentNode.attrs) {
                        for (const [name, value] of Object.entries(calloutDOMAttributes(attrs))) {
                            if (name === 'class') continue
                            if (value == null) dom.removeAttribute(name)
                            else dom.setAttribute(name, value)
                        }
                    }
                    if (nextNode.attrs !== currentNode.attrs || conversion !== currentConversion) {
                        headerRenderer.updateProps({ title: getTitle(attrs), kind: attrs.kind, options: getKindOptions(attrs), conversion })
                    }
                    currentConversion = conversion
                    currentNode = nextNode
                    return true
                },
                stopEvent({ type, target }) {
                    if (!header.contains(target as globalThis.Node | null)) return false
                    // 标题按下交给编辑器选中提示块，类型和转换按钮仍由工具栏处理。
                    return type !== 'mousedown' || !!(target as Element).closest('.md-editor-callout-kind')
                },
                ignoreMutation: ({ target, type }) => header.contains(target) || (target === dom && type === 'attributes'),
                destroy: () => headerRenderer.destroy(),
            }
        }
    },
})

export default EditableCallout
