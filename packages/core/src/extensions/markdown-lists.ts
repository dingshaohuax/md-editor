import type { TokenizerExtension } from 'marked'

export const taskOpening = /^( {0,3})[-+*][ \t]+\[[ xX]\](?=[ \t]|\n|$)/
export const orderedOpening = /^[ \t]*(?:\d+|[a-z]{1,2}|[ivxlcdm]+)[.)][ \t]+/i
const interruptsItem = /^(?:#{1,6}(?:\s|$)|[-+*]\s+|`{3}|~{3}|\$\$|(?:(?:-\s*){3,}|(?:_\s*){3,}|(?:\*\s*){3,})$)/

// The editor uses Tiptap's extended lists. For extraction we only need to skip
// their source, including lazy continuations and indented children.
export const listBoundaries: TokenizerExtension = {
    name: 'editorList',
    level: 'block',
    tokenizer(source, tokens) {
        if (tokens !== this.lexer.tokens) return
        const task = taskOpening.exec(source)
        if (!task && !orderedOpening.test(source)) return

        let end = 0
        let blank = false
        for (const { 0: line, index } of source.matchAll(/^[^\n]*/gm)) {
            if (!line.trim()) {
                blank = true
                continue
            }
            if (task) {
                // A task only owns lines indented further than its marker.
                if (index && line.search(/\S/) <= task[1].length) break
            } else if (orderedOpening.test(line)) {
                blank = false
            } else if (!/^\s/.test(line) && (blank || interruptsItem.test(line))) break
            end = index + line.length
        }
        return { type: 'editorList', raw: source.slice(0, end) }
    },
}
