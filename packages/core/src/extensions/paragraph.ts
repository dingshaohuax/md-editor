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
})

export default MarkdownParagraph
