import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { NodeSelection, TextSelection, type Selection } from '@tiptap/pm/state'
import { getMarkRange, useEditorState, type Editor } from '@tiptap/react'
import { BubbleMenu, type BubbleMenuProps } from '@tiptap/react/menus'
import type {} from '@tiptap/starter-kit' // Load the extension command declarations.
import { useRef, useState, type FormEvent, type ReactElement } from 'react'
import { LuArrowRightLeft, LuBold, LuImagePlus, LuItalic, LuLink, LuMoveHorizontal, LuPencil, LuRotateCcw, LuStrikethrough, LuTrash2, LuUnderline } from 'react-icons/lu'
import EditorDialog, { EditorDialogHeader } from './editor-dialog'
import { canUseInlineMath } from './inline-math'
import LinkDialog, { type LinkDraft } from './link-dialog'
import { applyMathEdit, canPlaceMath, isMathSelection, type MathKind } from './math-edit'
import TextColorPicker, { type TextColorKind } from './text-color-picker'

interface Props {
    editor: Editor
    options?: BubbleMenuProps['options']
    onReplaceImage?: (position: number) => void
    onEditMath: (node: ProseMirrorNode, pos: number) => void
}

const imageWidthLabel = '图片宽度（px）'

function isImageSelection(selection: Selection): selection is NodeSelection {
    return selection instanceof NodeSelection && selection.node.type.name === 'image'
}

function hasMenuFocus({ editor, element, view }: Parameters<NonNullable<BubbleMenuProps['shouldShow']>>[0]): boolean {
    return editor.isEditable && (view.hasFocus() || element.contains(element.ownerDocument.activeElement))
}

function getSelectedLink(editor: Editor) {
    const { doc, schema, selection } = editor.state
    if (!(selection instanceof TextSelection)) return null

    const type = schema.marks.link
    const range = getMarkRange(selection.$from, type)
    if (!range || range.to < selection.to) return null

    const href = doc.resolve(range.from).nodeAfter?.marks.find((mark) => mark.type === type)?.attrs.href
    return typeof href === 'string' && href ? { range, href } : null
}

function getMathConversion(doc: ProseMirrorNode, selection: NodeSelection) {
    const kind: MathKind = selection.node.isInline ? 'block' : 'inline'
    const latex: string = selection.node.attrs.latex
    let disabledReason: string | undefined
    if (kind === 'inline' && !canUseInlineMath(latex)) disabledReason = '此公式的 LaTeX 无法保存为行内格式'
    else if (!canPlaceMath(doc, selection, kind)) disabledReason = '当前位置无法转换公式类型'
    return { kind, latex, disabledReason }
}

export default function MyBubbleMenu({ editor, options, onReplaceImage, onEditMath }: Props): ReactElement {
    const { bold, italic, strike, underline, linkActive, canSetLink, canSetTextColor, canSetHighlight, textColor, highlight, canResetImageSize, mathConversion } = useEditorState({
        editor,
        selector: ({ editor }) => {
            const { selection } = editor.state
            const image = isImageSelection(selection) ? selection : null
            const hasTextSelection = selection instanceof TextSelection && !selection.empty
            const textColor: string | null = editor.getAttributes('textStyle').color
            const highlight: string | null = editor.getAttributes('highlight').color
            return {
                bold: editor.isActive('bold'),
                italic: editor.isActive('italic'),
                strike: editor.isActive('strike'),
                underline: editor.isActive('underline'),
                linkActive: !!getSelectedLink(editor),
                canSetLink: hasTextSelection && editor.can().setLink({ href: '#' }),
                canSetTextColor: hasTextSelection && editor.can().setMark('textStyle'),
                canSetHighlight: hasTextSelection && editor.can().setMark('highlight'),
                textColor: textColor && editor.isActive('textStyle', { color: textColor }) ? textColor : undefined,
                highlight: highlight && editor.isActive('highlight', { color: highlight }) ? highlight : undefined,
                canResetImageSize: image?.node.attrs.width != null || image?.node.attrs.height != null,
                mathConversion: isMathSelection(selection) ? getMathConversion(editor.state.doc, selection) : null,
            }
        },
    })
    const textMenu = useRef<HTMLDivElement>(null)
    const [openColor, setOpenColor] = useState<TextColorKind | null>(null)
    const [linkDraft, setLinkDraft] = useState<LinkDraft | null>(null)
    const [widthDraft, setWidthDraft] = useState<{ target: NodeSelection; initialWidth: number } | null>(null)
    const widthInput = useRef<HTMLInputElement>(null)

    function updateColorPicker(kind: TextColorKind, open: boolean) {
        if (open) setOpenColor(kind)
        else setOpenColor((current) => current === kind ? null : current)
    }

    function openLinkDialog() {
        const { doc, selection } = editor.state
        if (!editor.isEditable || !(selection instanceof TextSelection) || selection.empty) return

        const link = getSelectedLink(editor)
        setLinkDraft({
            doc,
            range: link?.range ?? { from: selection.from, to: selection.to },
            href: link?.href,
        })
    }

    function openWidthDialog() {
        const { selection } = editor.state
        if (!isImageSelection(selection)) return

        const dom = editor.view.nodeDOM(selection.from)
        const displayedWidth = dom instanceof Element ? dom.querySelector('img')?.getBoundingClientRect().width : undefined
        const savedWidth: unknown = selection.node.attrs.width
        const initialWidth = typeof savedWidth === 'number' && savedWidth > 0 ? savedWidth : Math.round(displayedWidth ?? 0)
        setWidthDraft({ target: selection, initialWidth })
    }

    function closeWidthDialog() {
        setWidthDraft(null)
    }

    function applyImageWidth(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const width = widthInput.current?.valueAsNumber ?? 0
        if (!Number.isSafeInteger(width) || width < 1) return

        const target = widthDraft?.target
        closeWidthDialog()
        if (!target || editor.isDestroyed || !editor.isEditable || editor.state.doc.nodeAt(target.from) !== target.node) return

        const transaction = editor.state.tr
            .setNodeAttribute(target.from, 'width', width)
            .setNodeAttribute(target.from, 'height', null)
        editor.view.dispatch(transaction)
    }

    function convertMath() {
        const { doc, selection } = editor.state
        if (!editor.isEditable || !isMathSelection(selection)) return

        const { kind, latex, disabledReason } = getMathConversion(doc, selection)
        if (!disabledReason) {
            editor.chain().focus().command(({ tr }) => applyMathEdit(tr, selection, kind, latex)).scrollIntoView().run()
        }
    }

    return (
        <>
            <BubbleMenu
                ref={textMenu}
                editor={editor}
                options={{
                    ...options,
                    onHide() {
                        setOpenColor(null)
                        options?.onHide?.()
                    },
                }}
                updateDelay={0}
                className="md-editor-bubble-menu"
                role="group"
                aria-label="Text formatting"
                shouldShow={(context) => {
                    const { editor, state, from, to } = context
                    if (!hasMenuFocus(context) || state.selection instanceof NodeSelection || state.selection.empty) return false
                    if (!state.doc.textBetween(from, to)) return false

                    const commands = editor.can()
                    return commands.toggleBold() || commands.toggleItalic() || commands.toggleStrike() || commands.toggleUnderline()
                }}
            >
                <button
                    type="button"
                    aria-label="Bold"
                    aria-pressed={bold}
                    onClick={() => editor.chain().focus().toggleBold().run()}
                >
                    <LuBold aria-hidden="true" />
                </button>
                <button
                    type="button"
                    aria-label="Italic"
                    aria-pressed={italic}
                    onClick={() => editor.chain().focus().toggleItalic().run()}
                >
                    <LuItalic aria-hidden="true" />
                </button>
                <button
                    type="button"
                    aria-label="Strikethrough"
                    aria-pressed={strike}
                    title="删除线"
                    onClick={() => editor.chain().focus().toggleStrike().run()}
                >
                    <LuStrikethrough aria-hidden="true" />
                </button>
                <button
                    type="button"
                    aria-label="Underline"
                    aria-pressed={underline}
                    title="下划线"
                    onClick={() => editor.chain().focus().toggleUnderline().run()}
                >
                    <LuUnderline aria-hidden="true" />
                </button>
                {canSetLink && (
                    <button
                        type="button"
                        aria-label={linkActive ? '编辑链接' : '添加链接'}
                        title={linkActive ? '编辑链接' : '添加链接'}
                        aria-pressed={linkActive}
                        onClick={openLinkDialog}
                    >
                        <LuLink aria-hidden="true" />
                    </button>
                )}
                {canSetTextColor && (
                    <TextColorPicker
                        editor={editor}
                        container={textMenu}
                        kind="textColor"
                        value={textColor}
                        open={openColor === 'textColor'}
                        onOpenChange={(open) => updateColorPicker('textColor', open)}
                    />
                )}
                {canSetHighlight && (
                    <TextColorPicker
                        editor={editor}
                        container={textMenu}
                        kind="highlight"
                        value={highlight}
                        open={openColor === 'highlight'}
                        onOpenChange={(open) => updateColorPicker('highlight', open)}
                    />
                )}
            </BubbleMenu>
            <BubbleMenu
                editor={editor}
                options={options}
                updateDelay={0}
                className="md-editor-bubble-menu md-editor-image-menu"
                role="group"
                aria-label="图片操作"
                shouldShow={(context) => hasMenuFocus(context) && isImageSelection(context.state.selection)}
            >
                {onReplaceImage && (
                    <button
                        type="button"
                        aria-label="替换图片"
                        onClick={() => {
                            const { selection } = editor.state
                            if (isImageSelection(selection)) onReplaceImage(selection.from)
                        }}
                    >
                        <LuImagePlus aria-hidden="true" />
                        替换
                    </button>
                )}
                <button type="button" className="md-editor-image-width-button" onClick={openWidthDialog}>
                    <LuMoveHorizontal aria-hidden="true" />
                    调整宽度
                </button>
                {canResetImageSize && (
                    <button
                        type="button"
                        onClick={() => {
                            const { selection } = editor.state
                            if (isImageSelection(selection)) {
                                editor.chain().focus().resetAttributes('image', ['width', 'height']).setNodeSelection(selection.from).run()
                            }
                        }}
                    >
                        <LuRotateCcw aria-hidden="true" />
                        重置大小
                    </button>
                )}
                <button
                    type="button"
                    aria-label="删除图片"
                    onClick={() => {
                        if (isImageSelection(editor.state.selection)) editor.chain().focus().deleteSelection().run()
                    }}
                >
                    <LuTrash2 aria-hidden="true" />
                    删除
                </button>
            </BubbleMenu>
            <BubbleMenu
                editor={editor}
                options={options}
                updateDelay={0}
                className="md-editor-bubble-menu md-editor-math-menu"
                role="group"
                aria-label="公式操作"
                shouldShow={(context) => hasMenuFocus(context) && isMathSelection(context.state.selection)}
            >
                <button type="button" onClick={() => {
                    if (editor.isEditable && isMathSelection(editor.state.selection)) editor.chain().focus().deleteSelection().run()
                }}>
                    <LuTrash2 aria-hidden="true" />
                    删除
                </button>
                <button type="button" onClick={() => {
                    const { selection } = editor.state
                    if (isMathSelection(selection)) onEditMath(selection.node, selection.from)
                }}>
                    <LuPencil aria-hidden="true" />
                    编辑
                </button>
                <button type="button" disabled={!mathConversion || !!mathConversion.disabledReason} title={mathConversion?.disabledReason} onClick={convertMath}>
                    <LuArrowRightLeft aria-hidden="true" />
                    {mathConversion?.kind === 'block' ? '转公式块' : '转行内'}
                </button>
            </BubbleMenu>
            {linkDraft && <LinkDialog editor={editor} draft={linkDraft} onClose={() => setLinkDraft(null)} />}
            {widthDraft && (
                <EditorDialog
                    className="md-editor-image-width-dialog"
                    label={imageWidthLabel}
                    initialFocusRef={widthInput}
                    onDismiss={closeWidthDialog}
                >
                    <form onSubmit={applyImageWidth}>
                        <EditorDialogHeader
                            title={imageWidthLabel}
                            confirm={{ label: '应用', type: 'submit' }}
                            onDismiss={closeWidthDialog}
                        />
                        <input
                            ref={widthInput}
                            type="number"
                            inputMode="numeric"
                            aria-label={imageWidthLabel}
                            defaultValue={widthDraft.initialWidth || ''}
                            min={1}
                            max={Number.MAX_SAFE_INTEGER}
                            step={1}
                            required
                        />
                    </form>
                </EditorDialog>
            )}
        </>
    )
}
