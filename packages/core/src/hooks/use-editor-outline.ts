import { TableOfContents } from '@tiptap/extension-table-of-contents'
import { useEffect, useRef, useState } from 'react'

export type EditorOutlineItem = {
    id: string
    title: string
    level: number
}

export function useEditorOutline(
    onOutlineChange?: (outline: EditorOutlineItem[]) => void,
): typeof TableOfContents {
    const [outline, setOutline] = useState<{ items: EditorOutlineItem[]; signature: string } | null>(null)
    const publishedOutline = useRef<typeof outline>(null)
    const [tableOfContents] = useState(() => TableOfContents.configure({
        scrollParent: undefined,
        onUpdate(anchors) {
            const items: EditorOutlineItem[] = []
            for (const { id, textContent, originalLevel } of anchors) {
                const title = textContent.trim()
                if (id && title) items.push({ id, title, level: originalLevel })
            }

            // 扩展可能在正文编辑时重新上报目录，只在标题数据变化时更新。
            const signature = JSON.stringify(items)
            setOutline((previous) => previous?.signature === signature ? previous : { items, signature })
        },
    }))

    useEffect(() => {
        if (!onOutlineChange) {
            publishedOutline.current = null
            return
        }
        // 父组件重新渲染可能生成新的回调，已发布的目录无需再通知。
        if (!outline || publishedOutline.current === outline) return

        publishedOutline.current = outline
        onOutlineChange(outline.items)
    }, [outline, onOutlineChange])

    return tableOfContents
}
