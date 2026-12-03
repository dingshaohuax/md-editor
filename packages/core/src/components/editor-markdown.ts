import { Markdown, type MarkdownExtensionOptions } from '@tiptap/markdown'
import { Marked, Tokenizer } from 'marked'

const EditorMarkdown = Markdown.extend({
    addOptions() {
        // Tiptap registers custom tokenizers on the parser instance during editor creation.
        const marked = new Marked({
            tokenizer: {
                del(src, maskedSrc, previousCharacter) {
                    if (!src.startsWith('~~')) return false

                    const standard = Tokenizer.prototype.del.call(this, src, maskedSrc, previousCharacter)
                    if (standard) return standard

                    // Preserve editor-generated strike spans beside punctuation or nested <u> tags.
                    const match = this.rules.inline.del.exec(maskedSrc.slice(-src.length))
                    if (match?.[1] !== '~~') return undefined

                    const raw = src.slice(0, match[0].length)
                    const text = raw.slice(2, -2)
                    return { type: 'del', raw, text, tokens: this.lexer.inlineTokens(text) }
                },
            },
        })
        return {
            ...this.parent?.(),
            marked: marked as unknown as NonNullable<MarkdownExtensionOptions['marked']>,
        }
    },
})

export default EditorMarkdown
