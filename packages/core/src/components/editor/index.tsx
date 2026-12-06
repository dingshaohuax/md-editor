import { Tiptap, useEditor, type Editor as TiptapEditor, type UseEditorOptions } from '@tiptap/react'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { createVizelTableExtensions, handleVizelImageDrop, handleVizelImagePaste, type VizelUploadImageFn } from '@vizel/core'
import { useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import MarkdownCodeBlock from '../../extensions/code-block'
import EditableCallout from '../../extensions/editable-callout'
import EditableDiagram from '../../extensions/editable-diagram'
import EditorMarkdown from '../../extensions/editor-markdown'
import MarkdownImage from '../../extensions/image'
import MarkdownInlineMath from '../../extensions/inline-math'
import MarkdownLink from '../../extensions/link'
import MarkdownMathBlock from '../../extensions/math-block'
import { applyMathEdit, canPlaceMath, isMathSelection, type MathKind, type MathRanges } from '../../extensions/math-edit'
import MarkdownParagraph from '../../extensions/paragraph'
import { textColorExtensions } from '../../extensions/text-colors'
import { useActiveAnchor } from '../../hooks/use-active-anchor'
import { useEditorOutline, type EditorOutlineItem } from '../../hooks/use-editor-outline'
import { useImageUpload, type FileUploadHandler } from '../../hooks/use-image-upload'
import { resolveEditorScrollTarget, type EditorScrollMode } from '../../scroll-target'
import BlockMenu, { createBlockMenuDragHandle } from '../block-menu'
import BubbleMenu from '../bubble-menu'
import { EditorControlsContext } from '../editor-controls'
import MathBlockDialog, { type MathDraft } from '../math-block-dialog'

const [table, ...tableParts] = createVizelTableExtensions({ controls: false })
const markdownTables = [table.configure({ renderWrapper: true }), ...tableParts]

export type EditorTheme = 'light' | 'dark'

type EditorProps = Pick<UseEditorOptions, 'onCreate' | 'onUpdate'> & {
    initialMarkdown?: string
    /** Enables document editing and editing menus. Defaults to true. */
    editable?: boolean
    /** Sets the theme for this editor. Defaults to light. */
    theme?: EditorTheme
    /** Uses the page or the editor itself as the scrolling surface. Defaults to the editor. */
    scrollMode?: EditorScrollMode
    /** Emits the initial outline and changes to the headings. */
    onOutlineChange?: (outline: EditorOutlineItem[]) => void
    /** Emits the currently visible outline anchor, or null when there are no headings. */
    onActiveAnchorChange?: (id: string | null) => void
    /** Uploads an image and returns a browser-accessible address. Enables built-in image uploads. */
    onUpload?: FileUploadHandler
    /** Receives images pasted or dropped into the editable document. */
    onImageFiles?: (files: File[], position: number) => void
    /** Opens an image picker for the requested position from the block menu. */
    onInsertImage?: (position: number) => void
    /** Opens an image picker to replace the selected image node. */
    onReplaceImage?: (position: number) => void
}

function Editor({
    initialMarkdown = 'Hello World!',
    editable = true,
    theme = 'light',
    scrollMode = 'editor',
    onCreate,
    onUpdate,
    onOutlineChange,
    onActiveAnchorChange,
    onUpload,
    onImageFiles,
    onInsertImage,
    onReplaceImage,
}: EditorProps): ReactElement | null {
    const [dragHandle] = useState(createBlockMenuDragHandle)
    const editorRef = useRef<TiptapEditor | null>(null)
    const [mathDraft, setMathDraft] = useState<MathDraft | null>(null)
    const [mathExtensions] = useState(() => [
        MarkdownMathBlock.configure({ onClick: selectMath }),
        MarkdownInlineMath.configure({ onClick: selectMath }),
    ])
    const portalContainer = useRef<HTMLDivElement>(null)
    const editorControls = useMemo(() => ({ editable, theme, portalContainer }), [editable, theme])
    const tableOfContents = useEditorOutline(onOutlineChange)

    function openMath(kind: MathKind, ranges: MathRanges, node?: ProseMirrorNode): boolean {
        const instance = editorRef.current
        if (!instance?.isEditable || instance.isDestroyed) return false
        const { doc } = instance.state
        if (!canPlaceMath(doc, ranges[kind], kind)) return false

        setMathDraft({
            kind,
            latex: node?.attrs.latex,
            blockAllowed: canPlaceMath(doc, ranges.block, 'block'),
            apply(latex, nextKind) {
                if (!instance.isEditable || instance.isDestroyed || instance.state.doc !== doc) return false
                if (node && nextKind === kind && latex === node.attrs.latex) return true

                return instance.chain().focus().command(({ tr }) => applyMathEdit(tr, ranges[nextKind], nextKind, latex)).scrollIntoView().run()
            },
        })
        return true
    }

    function editMath(node: ProseMirrorNode, pos: number): boolean {
        const kind = node.type.name === 'inlineMath' ? 'inline' : 'block'
        const range = { from: pos, to: pos + node.nodeSize }
        return openMath(kind, { inline: range, block: range }, node)
    }

    function selectMath(node: ProseMirrorNode, pos: number) {
        const instance = editorRef.current
        if (!instance?.isEditable || instance.isDestroyed || instance.state.doc.nodeAt(pos) !== node) return

        instance.view.focus()
        instance.commands.setNodeSelection(pos)
    }

    function receiveImageFiles(handle: (collect: VizelUploadImageFn) => boolean): boolean {
        if (!editable || (!onImageFiles && !onUpload)) return false

        const files: File[] = []
        let position = 0
        const handled = handle((file, _view, pos) => {
            files.push(file)
            position = pos
        })
        if (handled) (onImageFiles ?? imageUpload.onImageFiles)(files, position)
        return handled
    }

    const editor = useEditor({
        extensions: [StarterKit.configure({ paragraph: false, codeBlock: false, link: false }), ...textColorExtensions, MarkdownParagraph, MarkdownCodeBlock, MarkdownLink, EditableDiagram, ...mathExtensions, MarkdownImage, EditableCallout, ...markdownTables, EditorMarkdown, dragHandle, tableOfContents],
        content: initialMarkdown,
        contentType: 'markdown',
        editable,
        onCreate,
        onUpdate,
        editorProps: {
            handleKeyDown: (view, event) => {
                const { selection } = view.state
                return event.key === 'Enter' && !event.isComposing && isMathSelection(selection) && editMath(selection.node, selection.from)
            },
            handleDOMEvents: {
                contextmenu: (view, event) => {
                    if (!view.editable || view.composing || event.button === 2) return false

                    // Releasing a selection handle can fire contextmenu without a touch pointer type.
                    const touchOnly = view.dom.ownerDocument.defaultView?.matchMedia('(hover: none) and (pointer: coarse)').matches
                    if (!touchOnly) return false

                    // The DOM range can change before ProseMirror updates its selection.
                    const selection = (view.root as Document).getSelection()
                    if (!selection || selection.isCollapsed || !view.dom.contains(selection.anchorNode) ||
                        !view.dom.contains(selection.focusNode) || !selection.toString()) return false

                    event.preventDefault()
                    return true
                },
            },
            handlePaste: (view, event) => receiveImageFiles((collect) => handleVizelImagePaste(view, event, collect)),
            handleDrop: (view, event, _slice, moved) => receiveImageFiles((collect) => handleVizelImageDrop(view, event, moved, collect)),
            attributes: {
                class: 'md-editor-content',
                'data-md-editor-scroll-mode': scrollMode,
            },
        },
    })

    const imageUpload = useImageUpload(editor, editable, onUpload)

    useLayoutEffect(() => {
        editorRef.current = editor
        return () => { editorRef.current = null }
    }, [editor])

    useLayoutEffect(() => {
        if (!editor || editor.isEditable === editable) return

        editor.setEditable(editable, false)
        // Resizable image views remove their handles in read-only mode.
        if (editable) editor.createNodeViews()
        else setMathDraft(null)
        // Start with a fresh hover target when editing resumes.
        editor.commands.setMeta('hideDragHandle', true)
    }, [editor, editable])

    useActiveAnchor(editor, scrollMode, onActiveAnchorChange)

    if (!editor) return null

    const menuOptions = { scrollTarget: resolveEditorScrollTarget(editor.view.dom, scrollMode) ?? undefined }

    return (
        <Tiptap editor={editor}>
            <div ref={portalContainer} className="md-editor-theme" data-vizel-theme={theme}>
                <EditorControlsContext.Provider value={editorControls}>
                    <Tiptap.Content className="md-editor" />
                </EditorControlsContext.Provider>
                {editable && (
                    <>
                        <BlockMenu
                            editor={editor}
                            portalContainer={portalContainer}
                            onInsertImage={onInsertImage ?? (onUpload ? imageUpload.onInsertImage : undefined)}
                            onInsertMath={(ranges) => openMath('block', ranges)}
                        />
                        <BubbleMenu
                            editor={editor}
                            options={menuOptions}
                            onEditMath={editMath}
                            onReplaceImage={onReplaceImage ?? (onUpload ? imageUpload.onReplaceImage : undefined)}
                        />
                        {mathDraft && <MathBlockDialog draft={mathDraft} onClose={() => setMathDraft(null)} />}
                        {onUpload && (
                            <input ref={imageUpload.inputRef} type="file" accept="image/*" hidden onChange={imageUpload.onFileChange} />
                        )}
                        {imageUpload.status && <p className="md-editor-image-upload-status" role="status">{imageUpload.status}</p>}
                    </>
                )}
            </div>
        </Tiptap>
    )
}

export default Editor
