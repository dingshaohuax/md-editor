import { Tiptap, useEditor, type UseEditorOptions } from '@tiptap/react'
import { Markdown } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'
import { useLayoutEffect, useState, type ReactElement } from 'react'
import { useActiveAnchor } from '../hooks/use-active-anchor'
import { useEditorOutline, type EditorOutlineItem } from '../hooks/use-editor-outline'
import BlockMenu, { createBlockMenuDragHandle } from './block-menu'
import BubbleMenu from "./bubble-menu"
import FloatingMenu from './floating-menu'
import { resolveEditorScrollTarget, type EditorScrollMode } from '../scroll-target'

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
}: EditorProps): ReactElement | null {
    const [dragHandle] = useState(createBlockMenuDragHandle)
    const tableOfContents = useEditorOutline(onOutlineChange)
    const editor = useEditor({
        extensions: [StarterKit, Markdown, dragHandle, tableOfContents],
        content: initialMarkdown,
        contentType: 'markdown',
        editable,
        onCreate,
        onUpdate,
        editorProps: {
            attributes: {
                class: 'md-editor-content',
                'data-md-editor-scroll-mode': scrollMode,
            },
        },
    })

    useLayoutEffect(() => {
        if (!editor || editor.isEditable === editable) return

        editor.setEditable(editable, false)
        // Start with a fresh hover target when editing resumes.
        editor.commands.setMeta('hideDragHandle', true)
    }, [editor, editable])

    useActiveAnchor(editor, scrollMode, onActiveAnchorChange)

    if (!editor) return null

    const menuOptions = { scrollTarget: resolveEditorScrollTarget(editor.view.dom, scrollMode) ?? undefined }

    return (
        <Tiptap editor={editor}>
            <div className="md-editor-theme" data-vizel-theme={theme}>
                <Tiptap.Content className="md-editor" />
                {editable && (
                    <>
                        <BlockMenu editor={editor} />
                        <BubbleMenu editor={editor} options={menuOptions} />
                        <FloatingMenu editor={editor} options={menuOptions} />
                    </>
                )}
            </div>
        </Tiptap>
    )
}

export default Editor
