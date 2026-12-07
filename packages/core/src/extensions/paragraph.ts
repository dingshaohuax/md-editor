import Paragraph from '@tiptap/extension-paragraph'

const MarkdownParagraph = Paragraph.extend({
    parseMarkdown(token, helpers) {
        const tokens = token.tokens ?? []
        // Tiptap normally lifts a single image out of its paragraph for block images.
        if (tokens.length === 1 && tokens[0].type === 'image') {
            return helpers.createNode('paragraph', undefined, helpers.parseInline(tokens))
        }
        return this.parent!(token, helpers)
    },
    renderMarkdown(node, helpers, context) {
        // Clearing marks can expose a literal Markdown block marker at the start of a paragraph.
        return this.parent!(node, helpers, context)
            .replace(/^( {0,3})(?=(?:#{1,6}|[-+])(?:[ \t]|$)|-(?:[ \t]*-){2,}[ \t]*$)/, '$1\\')
            .replace(/^( {0,3}\d{1,9})(?=[.)](?:[ \t]|$))/, '$1\\')
    },
})

export default MarkdownParagraph
