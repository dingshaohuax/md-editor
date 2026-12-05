import { Markdown, type MarkdownExtensionOptions } from '@tiptap/markdown'
import { Marked, Tokenizer } from 'marked'
import { serializeEditorInlineMarkdown } from './inline-math.ts'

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
    onBeforeCreate(props) {
        this.parent?.(props)
        const hasInlineMath = !!this.editor.schema.nodes.inlineMath
        if (!hasInlineMath && !this.editor.schema.marks.textStyle && !this.editor.schema.marks.highlight) return

        const { manager } = this.storage
        const serialize = manager.serialize.bind(manager)
        manager.serialize = (doc) => doc ? serializeEditorInlineMarkdown(doc, serialize, hasInlineMath) : serialize(doc)
    },
})

export default EditorMarkdown
