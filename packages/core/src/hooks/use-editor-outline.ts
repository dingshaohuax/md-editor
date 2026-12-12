import type { Editor } from '@tiptap/react'
import { useEffect, useEffectEvent } from 'react'
import { getOutline, type EditorOutlineItem } from '../extensions/editor-outline.ts'

export function useEditorOutline(
    editor: Editor | null,
    onOutlineChange?: (outline: EditorOutlineItem[]) => void,
): void {
    const enabled = onOutlineChange !== undefined
    const notify = useEffectEvent((items: EditorOutlineItem[]) => onOutlineChange?.(items))

    useEffect(() => {
        if (!enabled || !editor || editor.isDestroyed) return

        let published: EditorOutlineItem[] | undefined
        const publish = () => {
            const items = getOutline(editor.state)
            if (items === published) return
            published = items
            notify(items.map(item => ({ ...item })))
        }
        const subscribe = () => {
            editor.on('transaction', publish)
            publish()
        }

        if (editor.isInitialized) subscribe()
        else editor.on('create', subscribe)

        return () => {
            editor.off('create', subscribe)
            editor.off('transaction', publish)
        }
    }, [editor, enabled])
}
