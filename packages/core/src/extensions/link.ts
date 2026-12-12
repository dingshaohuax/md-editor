import { createVizelLinkExtension } from '@vizel/core'
import { readAttachmentLink } from './attachment-markdown.ts'

const MarkdownLink = createVizelLinkExtension({ defaultProtocol: 'http' }).extend({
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
