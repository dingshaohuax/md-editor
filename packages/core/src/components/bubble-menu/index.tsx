import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { AllSelection, NodeSelection, TextSelection, type EditorState } from '@tiptap/pm/state'
import { getMarkRange, useEditorState, type Editor } from '@tiptap/react'
import { BubbleMenu, type BubbleMenuProps } from '@tiptap/react/menus'
import type {} from '@tiptap/starter-kit' // Load the extension command declarations.
import { useLayoutEffect, useRef, useState, type ReactElement, type RefObject } from 'react'
import { LuArrowRightLeft, LuBold, LuCodeXml, LuItalic, LuLink, LuPencil, LuStrikethrough, LuTrash2, LuUnderline } from 'react-icons/lu'
import { canUseInlineMath } from '../../extensions/inline-math'
import LinkDialog, { type LinkDraft } from '../link-dialog'
import { applyMathEdit, canPlaceMath, isMathSelection, type MathKind } from '../../extensions/math-edit'
import type { MediaKind } from '../../extensions/media'
import { BlockContentSelection } from '../../extensions/scoped-select-all/selection'
import { getScrollViewport } from '../../scroll-target'
import TextColorPicker, { type TextColorKind } from '../text-color-picker'
import MediaMenu from './media-menu'

interface Props {
    editor: Editor
    scrollTarget: HTMLElement | Window | null
    portalContainer: RefObject<HTMLDivElement | null>
    dialogOpen: boolean
    onReplaceImage: (position: number) => void
    onReplaceMedia: (kind: MediaKind, position: number) => void
    onEditMath: (node: ProseMirrorNode, pos: number) => void
}

function hasMenuFocus({ editor, element, view }: Parameters<NonNullable<BubbleMenuProps['shouldShow']>>[0]): boolean {
    return editor.isEditable && (view.hasFocus() || element.contains(element.ownerDocument.activeElement))
}

function getSelectedFormatting({ doc, schema, selection }: EditorState) {
    const headings: number[] = []
    let hasMarks = false
    if ((selection instanceof TextSelection || selection instanceof AllSelection || selection instanceof BlockContentSelection) && !selection.empty) {
        const { from, to } = selection
        doc.nodesBetween(from, to, (node, pos) => {
            hasMarks ||= node.marks.length > 0
            if (node.type === schema.nodes.heading && to > pos + 1 && from < pos + node.nodeSize - 1) {
                headings.push(pos)
            }
        })
    }
    return { hasMarks, headings }
}

function canToggleTextMarks(editor: Editor) {
    const commands = editor.can()
    return commands.toggleBold() || commands.toggleItalic() || commands.toggleStrike() || commands.toggleUnderline()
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

export default function MyBubbleMenu({ editor, scrollTarget, portalContainer, dialogOpen, onReplaceImage, onReplaceMedia, onEditMath }: Props): ReactElement {
    const { bold, italic, strike, underline, code, canToggleMarks, canToggleCode, canClearFormatting, linkActive, canSetLink, canSetTextColor, canSetHighlight, textColor, highlight, mathConversion } = useEditorState({
        editor,
        selector: ({ editor }) => {
            const { selection } = editor.state
            if (isMathSelection(selection)) return { mathConversion: getMathConversion(editor.state.doc, selection) }
            if (selection.empty || selection instanceof NodeSelection) return null

            const hasTextSelection = selection instanceof TextSelection
            const { hasMarks, headings } = getSelectedFormatting(editor.state)
            const textColor: string | null = editor.getAttributes('textStyle').color
            const highlight: string | null = editor.getAttributes('highlight').color
            return {
                bold: editor.isActive('bold'),
                italic: editor.isActive('italic'),
                strike: editor.isActive('strike'),
                underline: editor.isActive('underline'),
                code: editor.isActive('code'),
                canToggleMarks: canToggleTextMarks(editor),
                canToggleCode: editor.can().toggleCode(),
                canClearFormatting: hasMarks || headings.length > 0,
                linkActive: !!getSelectedLink(editor),
                canSetLink: hasTextSelection && editor.can().setLink({ href: '#' }),
                canSetTextColor: hasTextSelection && editor.can().setMark('textStyle'),
                canSetHighlight: hasTextSelection && editor.can().setMark('highlight'),
                textColor: textColor && editor.isActive('textStyle', { color: textColor }) ? textColor : undefined,
                highlight: highlight && editor.isActive('highlight', { color: highlight }) ? highlight : undefined,
            }
        },
    }) ?? {}
    const textMenu = useRef<HTMLDivElement>(null)
    const [openColor, setOpenColor] = useState<TextColorKind | null>(null)
    const [linkDraft, setLinkDraft] = useState<LinkDraft | null>(null)
    const [viewportPaddingTop, setViewportPaddingTop] = useState(0)

    useLayoutEffect(() => {
        if (!scrollTarget || !('scrollY' in scrollTarget)) {
            setViewportPaddingTop(0)
            return
        }

        const updatePadding = () => setViewportPaddingTop(getScrollViewport(scrollTarget).paddingTop)
        updatePadding()
        scrollTarget.addEventListener('resize', updatePadding)
        return () => scrollTarget.removeEventListener('resize', updatePadding)
    }, [scrollTarget])

    const offset = 8
    const options: BubbleMenuProps['options'] = {
        scrollTarget: scrollTarget ?? undefined,
        offset,
        // Tiptap checks for collisions before applying the gap beside the selection.
        flip: viewportPaddingTop > 0 ? { padding: { top: viewportPaddingTop + offset, bottom: offset } } : true,
    }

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

    function clearFormatting() {
        const { state } = editor
        const { hasMarks, headings } = getSelectedFormatting(state)
        if (!editor.isEditable || (!hasMarks && !headings.length)) return

        editor.chain().focus().unsetAllMarks({ ignoreClearable: true }).command(({ tr }) => {
            for (const pos of headings) {
                const from = tr.mapping.map(pos)
                tr.setBlockType(from, from + 1, state.schema.nodes.paragraph)
            }
            return true
        }).run()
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

                    if (canToggleTextMarks(editor) || editor.can().toggleCode()) return true
                    const { hasMarks, headings } = getSelectedFormatting(state)
                    return hasMarks || headings.length > 0
                }}
            >
                {canToggleMarks && (
                    <>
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
                    </>
                )}
                {canToggleCode && (
                    <button
                        type="button"
                        aria-label="行内代码"
                        aria-pressed={code}
                        title="行内代码"
                        onClick={() => editor.chain().focus().toggleCode().run()}
                    >
                        <LuCodeXml aria-hidden="true" />
                    </button>
                )}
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
                {canClearFormatting && (
                    <button type="button" aria-label="清除格式" title="清除格式" onClick={clearFormatting}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M2.5 19 8.5 4l4 10M4.5 14h8" />
                            <path d="m11.5 18 7-7 4 4-7 7zM14 15.5l4 4" />
                        </svg>
                    </button>
                )}
            </BubbleMenu>
            <MediaMenu
                editor={editor}
                viewportPaddingTop={viewportPaddingTop}
                portalContainer={portalContainer}
                dialogOpen={dialogOpen || linkDraft !== null}
                onReplaceImage={onReplaceImage}
                onReplaceMedia={onReplaceMedia}
            />
            <BubbleMenu
                editor={editor}
                options={options}
                updateDelay={0}
                className="md-editor-bubble-menu md-editor-math-menu"
                role="group"
                aria-label="公式操作"
                shouldShow={(context) => hasMenuFocus(context) && isMathSelection(context.state.selection)}
            >
                <button type="button" aria-label="删除公式" title="删除公式" onClick={() => {
                    if (editor.isEditable && isMathSelection(editor.state.selection)) editor.chain().focus().deleteSelection().run()
                }}>
                    <LuTrash2 aria-hidden="true" />
                </button>
                <button type="button" aria-label="编辑公式" title="编辑公式" onClick={() => {
                    const { selection } = editor.state
                    if (isMathSelection(selection)) onEditMath(selection.node, selection.from)
                }}>
                    <LuPencil aria-hidden="true" />
                </button>
                <button type="button" disabled={!mathConversion || !!mathConversion.disabledReason} title={mathConversion?.disabledReason} onClick={convertMath}>
                    <LuArrowRightLeft aria-hidden="true" />
                    {mathConversion?.kind === 'block' ? '转公式块' : '转行内'}
                </button>
            </BubbleMenu>
            {linkDraft && <LinkDialog editor={editor} draft={linkDraft} onClose={() => setLinkDraft(null)} />}
        </>
    )
}
