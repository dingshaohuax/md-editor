import { Markdown, type MarkdownExtensionOptions } from '@tiptap/markdown'
import { InputRule } from '@tiptap/react'
import { Marked, Tokenizer, type Tokens } from 'marked'
import { attachmentTitle } from './attachment-markdown.ts'
import { containerTokenizer, customBlockLexer, escapeCustomBlockLiterals } from './custom-block/markdown.ts'
import { getCustomBlockRegistry } from './custom-block/registry.ts'
import { tokenizeEmphasis } from './emphasis-markdown.ts'
import { tokenizeSizedImage } from './image-markdown.ts'
import { inlineCaret } from './inline-caret.ts'
import { inlineContext, isPlainTextRange, protectInlineLiterals } from './inline-input.ts'
import { serializeEditorInlineMarkdown } from './inline-math.ts'
import { orderedOpening } from './markdown-lists.ts'
import { MediaListLexer, renderListItemMarkdown } from './media-list-markdown.ts'
import { tokenizeMedia } from './media-markdown.ts'
import { escapeLiteralTabs } from './tabs.ts'

const inlineMarks: Record<string, string[]> = {
    '*': ['italic'], '_': ['italic'],
    '**': ['bold'], '__': ['bold'],
    '***': ['bold', 'italic'], '___': ['bold', 'italic'],
    '~~': ['strike'], '==': ['highlight'], '<u>': ['underline'], '`': ['code'],
}

// Capture the entire opener so a partial bold or bold-italic span cannot turn into italic.
// Allow adjacent Chinese text, but leave underscores inside identifiers alone.
const inlinePatterns = [
    /(?<![\\\w*`])(\*{1,3})(?!\s)([^*\r\n]+)(?<![\\\s])\1 ?$/,
    /(?<![\\\w`])(_{1,3})(?!\s)([^_\r\n]+)(?<![\\\s])\1 ?$/,
    /(?<![\\~`])(~~)(?!\s)([^~\r\n]+)(?<![\\\s])\1 ?$/,
    /(?<![\\\w=`])(==)(?!\s)([^=\r\n]+)(?<![\\\s])\1 ?$/,
    /(?<![\\`])(<u>)(?!\s)([^<\r\n]+)(?<!\s)<\/u> ?$/i,
    // StarterKit already handles a closing backtick without preceding whitespace.
    /(?<![\\`])(`)([^`\r\n]+)\1 $/,
]

const EditorMarkdown = Markdown.extend<MarkdownExtensionOptions>({
    addProseMirrorPlugins() {
        return [protectInlineLiterals, inlineCaret]
    },
    addInputRules() {
        const { marks } = this.editor.schema
        return inlinePatterns.map(find => new InputRule({
            find,
            handler: ({ state, range: { from, to }, match }) => {
                const [, opener, text] = match
                const before = state.doc.resolve(from)
                if (inlineContext(before)) return null
                // Emphasis beside a word and punctuation can reopen as literal delimiters.
                // Keep the original text for these ambiguous, newly supported word boundaries.
                if (/^[*_]/.test(opener) && /[\p{L}\p{N}]$/u.test(before.nodeBefore?.text ?? '') &&
                    /^[\p{P}\p{S}]|[\p{P}\p{S}]$/u.test(text)) return null
                const types = inlineMarks[opener.toLowerCase()].map(name => marks[name])
                if (types.includes(marks.code) && !isPlainTextRange(state.doc, from, to)) return null
                if (types.some(type => !type) || (marks.code && state.doc.rangeHasMark(from, to, marks.code))) return null

                // Remove only the delimiters and optional trigger space, preserving nested formatting.
                const start = from + opener.length
                const tr = state.tr.delete(start + text.length, to).delete(from, start)
                for (const type of types) tr.addMark(from, from + text.length, type.create())
                for (const type of types) tr.removeStoredMark(type)
            },
        }))
    },
    addOptions() {
        // Tiptap registers custom tokenizers on the parser instance during editor creation.
        const marked = new Marked({
            tokenizer: {
                emStrong: tokenizeEmphasis,
                list(src) {
                    // Marked re-parses list continuations inside quotes without consulting
                    // extensions. Its native list parser cannot read Tiptap's letter markers.
                    if (!orderedOpening.test(src)) return false
                    const native = Tokenizer.prototype.list.call(this, src)
                    if (native) return native
                    for (const tokenize of this.lexer.options.extensions?.block ?? []) {
                        const token = tokenize.call({ lexer: this.lexer }, src, [])
                        if (token?.type === 'list') return token as Tokens.List
                    }
                },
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
        const customBlocks = getCustomBlockRegistry(this.editor)
        if (normalizeLists && marked instanceof Marked) marked.Lexer = MediaListLexer
        if (customBlocks && marked instanceof Marked) {
            if (customBlocks.containers.size) marked.use({ extensions: [containerTokenizer(customBlocks.containers)] })
            marked.Lexer = customBlockLexer(marked.Lexer, customBlocks)
        }

        this.parent?.(props)
        const { manager } = this.storage
        if (normalizeLists || tabs || customBlocks) {
            const render = manager.renderNodeToMarkdown.bind(manager)
            manager.renderNodeToMarkdown = (node, parent, index = 0, level, meta) => {
                let markdown = render(node, parent, index, level, meta)
                if (customBlocks && node.type === 'paragraph' && parent?.type === 'doc') {
                    markdown = escapeCustomBlockLiterals(markdown, customBlocks)
                }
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
