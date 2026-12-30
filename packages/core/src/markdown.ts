import { Marked } from 'marked'
import { serializeBlockOpening, validBlockAttributes, type CustomBlockAttributes } from './extensions/custom-block/attributes.ts'
import { containerTokenizer, scanBlockSources, serializeContainer } from './extensions/custom-block/markdown.ts'
import { createBlockSyntax, validateBlockName, type MarkdownBlockDefinition } from './extensions/custom-block/syntax.ts'
import { calloutContainer, tabsContainer } from './extensions/markdown-container.ts'
import { listBoundaries } from './extensions/markdown-lists.ts'
import { mathBlockTokenizer } from './extensions/math-block/markdown.ts'
import { mediaHtml, tokenizeMedia } from './extensions/media-markdown.ts'

export type { CustomBlockAttributes, MarkdownBlockDefinition }

export type MarkdownBlock = {
    name: string
    attrs?: CustomBlockAttributes
    /** Omit for a single-line block. An empty string denotes an empty container. */
    content?: string
}

export type ParsedMarkdownBlock = MarkdownBlock & {
    attrs: CustomBlockAttributes
    /** Original source including indentation and trailing spaces, excluding the final line break. */
    raw: string
    /** UTF-16 offsets into the original string, so markdown.slice(from, to) === raw. */
    from: number
    to: number
}

/** Find registered top-level blocks without rendering or normalizing their source. */
export function parseMarkdownBlocks(markdown: string, definitions: readonly MarkdownBlockDefinition[]): ParsedMarkdownBlock[] {
    if (!definitions.length) return []
    const syntax = createBlockSyntax(definitions)
    const marked = new Marked({
        tokenizer: { html: mediaHtml },
        extensions: [
            calloutContainer, tabsContainer, mathBlockTokenizer, listBoundaries,
            { name: 'media', level: 'inline', tokenizer: source => tokenizeMedia(source) },
        ],
    })
    if (syntax.containers.size) marked.use({ extensions: [containerTokenizer(syntax.containers)] })
    const matches = scanBlockSources(markdown, syntax, marked.defaults)
    return matches.map(({ ref, from, to, content }) => {
        const block = { name: ref.kind, attrs: ref.attributes, raw: markdown.slice(from, to), from, to }
        return content === undefined ? block : { ...block, content }
    })
}

/** Serialize one block. Supply the parsing definitions to use a custom single-line format. */
export function serializeMarkdownBlock(
    { name, attrs = {}, content }: MarkdownBlock,
    definitions?: readonly MarkdownBlockDefinition[],
): string {
    validateBlockName(name)
    if (!validBlockAttributes(attrs)) throw new TypeError(`Invalid attributes for custom block "${name}"`)
    const syntax = definitions && createBlockSyntax(definitions)
    if (content === undefined) {
        if (!syntax) return serializeBlockOpening(name, attrs)
        const line = syntax.serialize({ kind: name, attributes: attrs })
        if (line !== null) return line
    } else if (typeof content === 'string' && (!syntax || syntax.containers.has(name))) {
        return serializeContainer(name, attrs, content)
    }
    throw new Error(`Cannot serialize custom block "${name}" with the supplied syntax and content`)
}
