import { Markdown, type MarkdownExtensionOptions } from '@tiptap/markdown'
import { Marked, Tokenizer } from 'marked'
import { attachmentTitle } from './attachment-markdown.ts'
import { tokenizeSizedImage } from './image-markdown.ts'
import { serializeEditorInlineMarkdown } from './inline-math.ts'
import { MediaListLexer, renderListItemMarkdown } from './media-list-markdown.ts'
import { tokenizeMedia } from './media-markdown.ts'
import { escapeLiteralTabs } from './tabs.ts'

const EditorMarkdown = Markdown.extend({
    addOptions() {
        // Tiptap registers custom tokenizers on the parser instance during editor creation.
        const marked = new Marked({
            tokenizer: {
                url(src) {
                    // An autolink can otherwise swallow the label of an adjacent attachment.
                    const url = Tokenizer.prototype.url.call(this, src)
                    const start = url?.raw.lastIndexOf('[') ?? -1
                    if (start > 0 && this.link(src.slice(start))?.title === attachmentTitle) return undefined
                    return url
                },
                html(src) {
                    const content = src.replace(/^ {0,3}/, '')
                    const image = tokenizeSizedImage(content)
                    // A sized image followed by a Markdown line break belongs to the paragraph.
                    if (image && /^(?: {2,}|\\)\n/.test(content.slice(image.raw.length))) return undefined
                    if (tokenizeMedia(content)) return undefined
                    return false
                },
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
        const { audio, video, attachment, codeBlock, tabs } = this.editor.schema.nodes
        const normalizeLists = audio || video || attachment || codeBlock
        const { marked } = this.options
        if (normalizeLists && marked instanceof Marked) marked.Lexer = MediaListLexer

        this.parent?.(props)
        const { manager } = this.storage
        if (normalizeLists || tabs) {
            const render = manager.renderNodeToMarkdown.bind(manager)
            manager.renderNodeToMarkdown = (node, parent, index = 0, level, meta) => {
                const markdown = render(node, parent, index, level, meta)
                if (tabs && node.type === 'paragraph' && markdown.includes(':::')) {
                    return escapeLiteralTabs(markdown, !!parent?.content?.[index + 1])
                }
                if (node.type !== 'listItem') return markdown
                return renderListItemMarkdown(node, markdown, paragraph => render(paragraph, node, 0, level))
            }
        }
        const hasInlineMath = !!this.editor.schema.nodes.inlineMath
        if (!hasInlineMath && !this.editor.schema.marks.textStyle && !this.editor.schema.marks.highlight) return

        const serialize = manager.serialize.bind(manager)
        manager.serialize = (doc) => doc ? serializeEditorInlineMarkdown(doc, serialize, hasInlineMath) : serialize(doc)
    },
})

export default EditorMarkdown
