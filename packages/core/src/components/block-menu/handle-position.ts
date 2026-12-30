import type { RuleContext } from '@tiptap/extension-drag-handle'

const textRows = 'p, h1, h2, h3, h4, h5, h6, .md-editor-callout-title'

// posAtCoords 会把容器左侧的留白也算作段落。把边线附近留给整块，
// 其余空间仍可命中子块，包括列表标记和任务复选框。
export function isInContainerGutter({ depth, view, pos }: RuleContext, x: number): boolean {
    if (depth === 1) return false
    const container = view.nodeDOM(pos)?.parentElement?.closest('blockquote, .md-editor-callout, .md-editor-custom-container, .md-editor-tabs')
    return !!container && x < container.getBoundingClientRect().left + 8
}

// 列表和引用可能包含多行甚至多个块，只沿着第一个子块找首行。
function firstRow(block: Element): Element | null {
    if (block.matches('ol, ul, li, blockquote')) {
        return block.firstElementChild && firstRow(block.firstElementChild)
    }
    if (block.matches(`${textRows}, label, hr`)) return block
    if (block.matches('.node-customContainer')) {
        const first = block.querySelector('[contenteditable="false"], .md-editor-custom-container-body')
        return first?.matches('[contenteditable="false"]') ? first : null
    }

    return block.querySelector(
        ':scope > .md-editor-code-toolbar, :scope > .md-editor-diagram-toolbar, ' +
        ':scope > .md-editor-callout-header > .md-editor-callout-title, :scope > .md-editor-custom-container-header, :scope > * > .md-editor-tab-bar',
    )
}

export function firstRowHandleOffset(block: Element, handleHeight: number): number {
    const browser = block.ownerDocument.defaultView
    // 窄屏的容器手柄仍贴顶，段落和标题按各自的首行高度居中。
    if (!browser || (!block.matches(textRows) && !browser.matchMedia('(width > 62rem)').matches)) return 0

    const row = firstRow(block)
    if (!row) return 0
    const rect = row.getBoundingClientRect()
    if (!rect.height) return 0

    const top = row === block ? 0 : rect.top - block.getBoundingClientRect().top
    // 工具栏、任务复选框和分隔线本身就是一行，直接取其中心。
    if (!row.matches(textRows)) {
        return top + (rect.height - handleHeight) / 2
    }

    const style = browser.getComputedStyle(row)
    const lineHeight = parseFloat(style.lineHeight)
    if (!Number.isFinite(lineHeight)) {
        // line-height: normal 没有可直接读取的像素值。
        const range = row.ownerDocument.createRange()
        range.selectNodeContents(row)
        const line = range.getClientRects()[0]
        return line?.height ? top + line.top - rect.top + (line.height - handleHeight) / 2 : top
    }
    return top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop) + (lineHeight - handleHeight) / 2
}
