import type { RuleContext } from '@tiptap/extension-drag-handle'

const textRows = 'p, h1, h2, h3, h4, h5, h6'

// posAtCoords 会把容器左侧的留白也算作段落。把边线附近留给整块，
// 其余空间仍可命中子块，包括列表标记和任务复选框。
export function isInContainerGutter({ depth, view, pos }: RuleContext, x: number): boolean {
    if (depth === 1) return false
    const container = view.nodeDOM(pos)?.parentElement?.closest('blockquote, .md-editor-callout, .md-editor-custom-container')
    return !!container && x < container.getBoundingClientRect().left + 8
}

// 只有列表需要往下找首行。容器手柄贴着外框顶部，不跟随标题栏或正文。
function firstRow(block: Element): Element | null {
    if (block.matches('ol, ul, li')) {
        return block.firstElementChild && firstRow(block.firstElementChild)
    }
    return block.matches(`${textRows}, label, hr`) ? block : null
}

export function firstRowHandleOffset(block: Element, handleHeight: number): number {
    const row = firstRow(block)
    if (!row) return 0
    const browser = block.ownerDocument.defaultView
    // 窄屏只给段落和标题做首行居中。
    if (!browser || (!block.matches(textRows) && !browser.matchMedia('(width > 62rem)').matches)) return 0

    const rect = row.getBoundingClientRect()
    if (!rect.height) return 0

    const top = row === block ? 0 : rect.top - block.getBoundingClientRect().top
    // 任务复选框和分隔线本身就是一行，直接取其中心。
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
