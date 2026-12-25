import Paragraph from '@tiptap/extension-paragraph'
import { nodeInputRule, wrappingInputRule } from '@tiptap/react'
import { paragraphRule } from './block-input.ts'

const MarkdownParagraph = Paragraph.extend({
    addInputRules() {
        const { horizontalRule, orderedList } = this.editor.schema.nodes
        const rules = []
        if (horizontalRule) rules.push(paragraphRule(nodeInputRule({ find: /^--- $/, type: horizontalRule })))

        // Match the joining behavior of StarterKit's period-delimited ordered lists.
        if (orderedList) rules.push(paragraphRule(wrappingInputRule({
            find: /^(\d{1,9})\) $/,
            type: orderedList,
            getAttributes: match => ({ start: Number(match[1]) }),
            joinPredicate: (match, list) => (!list.attrs.type || list.attrs.type === '1') &&
                list.attrs.start + list.childCount === Number(match[1]),
        }), { allowFollowingText: true }))
        return rules
    },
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
