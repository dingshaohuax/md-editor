import { InputRule, markInputRule } from '@tiptap/react'
import { createVizelLinkExtension } from '@vizel/core'
import { readAttachmentLink } from './attachment-markdown.ts'
import { inlineContext } from './inline-input.ts'

const MarkdownLink = createVizelLinkExtension({ defaultProtocol: 'http' }).extend({
    // 由 inlineCaret 处理左右键，避免默认退出行为在段尾写入空格。
    exitable: false,
    addInputRules() {
        const angleLink = markInputRule({
            find: /(?<!\\)<(https?:\/\/[^\s<>]+|[\w.+-]+@[\w.-]+\.[a-z]{2,})> ?$/i,
            type: this.type,
            getAttributes(match) {
                const label = match[1]
                return { href: /^https?:/i.test(label) ? label : 'mailto:' + label }
            },
        })
        return [...(this.parent?.() ?? []), angleLink].map(rule => {
            const { find } = rule
            return new InputRule({
                ...rule,
                // The original link finder still validates the destination and title.
                find: typeof find !== 'function' ? find : text => {
                    if (!text.endsWith(') ')) return find(text)
                    const link = find(text.slice(0, -1))
                    return link && { ...link, text: link.text + ' ' }
                },
                handler(props) {
                    const { state, range } = props
                    if (inlineContext(state.doc.resolve(range.from))) return null
                    if (state.doc.rangeHasMark(range.from, range.to, state.schema.marks.link)) return null
                    return rule.handler(props)
                },
            })
        })
    },
    parseMarkdown(token, helpers) {
        const attachment = readAttachmentLink(token)
        return attachment ? helpers.createNode('attachment', attachment) : this.parent!(token, helpers)
    },
    renderHTML(props) {
        const { href } = props.HTMLAttributes
        return this.parent!({
            ...props,
            HTMLAttributes: typeof href === 'string' && href.startsWith('#')
                ? { ...props.HTMLAttributes, target: '_self' }
                : props.HTMLAttributes,
        })
    },
    renderMarkdown(node, helpers) {
        const href = node.attrs?.href ?? ''
        const title = node.attrs?.title ?? ''
        // Markdown otherwise truncates destinations with an unmatched parenthesis.
        const destination = /[\s\\()<>]/.test(href) ? `<${href.replace(/[\\<>]/g, '\\$&')}>` : href
        const titleSuffix = title ? ` "${title.replace(/[\\"]/g, '\\$&')}"` : ''
        return `[${helpers.renderChildren(node)}](${destination}${titleSuffix})`
    },
}).configure({
    openOnClick: false,
    enableClickSelection: true,
    markdownLinks: true,
    HTMLAttributes: { class: null },
})

export default MarkdownLink
