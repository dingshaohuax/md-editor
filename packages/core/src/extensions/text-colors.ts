import type { JSONContent, MarkdownParseHelpers, MarkdownRendererHelpers, MarkdownToken, MarkdownTokenizer } from '@tiptap/react'
import { createVizelHighlightExtension, createVizelTextColorExtensions } from '@vizel/core'

const colorTagStart = /<(?:span|mark)(?=[\s>])/i
const colorValueCharacters = /^[#a-z\d(),.%+ /-]+$/i

function readColor(value: unknown): string | undefined {
    if (typeof value !== 'string') return

    const color = value.trim()
    if (colorValueCharacters.test(color) && (typeof CSS === 'undefined' || CSS.supports('color', color))) return color
}

function readInlineColors(attributes: string) {
    const htmlAttributes = /([^\s"'<>/=`]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
    let style: string | undefined
    let dataColor: string | undefined
    for (const [, name, doubleQuoted, singleQuoted, unquoted] of attributes.matchAll(htmlAttributes)) {
        const value = doubleQuoted ?? singleQuoted ?? unquoted ?? ''
        if (name.toLowerCase() === 'style') style ??= value
        if (name.toLowerCase() === 'data-color') dataColor ??= value
    }

    let foreground: string | undefined
    let background: string | undefined
    for (const declaration of style?.split(';') ?? []) {
        const colon = declaration.indexOf(':')
        if (colon === -1) continue

        const property = declaration.slice(0, colon).trim().toLowerCase()
        const value = declaration.slice(colon + 1).replace(/\s*!important\s*$/i, '')
        if (property === 'color') foreground = readColor(value)
        if (property === 'background-color') background = readColor(value)
    }
    // Tiptap emits `color: inherit` on highlights so they preserve an outer text color.
    if (foreground && /^(inherit|currentcolor)$/i.test(foreground)) foreground = undefined

    return { foreground, background, dataColor: readColor(dataColor) }
}

const colorTokenizer: MarkdownTokenizer = {
    name: 'editorColor',
    level: 'inline',
    start: (source) => source.search(colorTagStart),
    tokenize(source, _tokens, lexer) {
        if (!source.startsWith('<')) return

        const opening = /^<(span|mark)(?=[\s>])((?:[^"'<>]|"[^"]*"|'[^']*')*)>/i.exec(source)
        if (!opening || opening[1] === undefined || opening[2] === undefined || opening[0].endsWith('/>')) return

        const tag = opening[1].toLowerCase()
        const { foreground, background, dataColor } = readInlineColors(opening[2])
        if (tag === 'span' && !foreground && !background) return

        // Skip escaped brackets, comments and inline code while finding the matching HTML tag.
        const inlineFragments = /\\[\\<`]|<!--[\s\S]*?-->|(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|<(\/?)([a-z][\w-]*)(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi
        inlineFragments.lastIndex = opening[0].length
        let depth = 1
        for (let fragment = inlineFragments.exec(source); fragment; fragment = inlineFragments.exec(source)) {
            if (fragment[3]?.toLowerCase() !== tag || fragment[0].endsWith('/>')) continue

            depth += fragment[2] ? -1 : 1
            if (depth === 0) {
                return {
                    type: 'editorColor',
                    raw: source.slice(0, inlineFragments.lastIndex),
                    tokens: lexer.inlineTokens(source.slice(opening[0].length, fragment.index)),
                    foreground,
                    background: tag === 'mark' ? dataColor ?? background ?? null : background,
                }
            }
        }
    },
}

function applyColors(node: JSONContent, colors: NonNullable<JSONContent['marks']>): JSONContent {
    if (node.type !== 'text' || !node.text) return node

    const inheritedColors = colors.filter((color) => !node.marks?.some((mark) => mark.type === color.type))
    return inheritedColors.length ? { ...node, marks: [...node.marks ?? [], ...inheritedColors] } : node
}

const [TextStyle, Color] = createVizelTextColorExtensions()
const [Highlight] = createVizelHighlightExtension()

const MarkdownTextStyle = TextStyle.extend({
    markdownTokenName: colorTokenizer.name,
    markdownTokenizer: colorTokenizer,
    parseMarkdown(token: MarkdownToken, helpers: MarkdownParseHelpers) {
        const colors: NonNullable<JSONContent['marks']> = []
        if (token.foreground) colors.push({ type: 'textStyle', attrs: { color: token.foreground } })
        if (token.background !== undefined) colors.push({ type: 'highlight', attrs: { color: token.background } })

        return helpers.parseInline(token.tokens ?? []).map((node) => applyColors(node, colors))
    },
    renderMarkdown(node: JSONContent, helpers: MarkdownRendererHelpers) {
        const text = helpers.renderChildren(node)
        const color = readColor(node.attrs?.color)
        return color ? `<span style="color: ${color}">${text}</span>` : text
    },
})

const MarkdownHighlight = Highlight.extend({
    // EditorMarkdown handles typed ==text==. Loading and pasting keep literal equals signs.
    markdownTokenizer: null,
    addInputRules() {
        return []
    },
    addPasteRules() {
        return []
    },
    renderMarkdown(node: JSONContent, helpers: MarkdownRendererHelpers) {
        const text = helpers.renderChildren(node)
        const color = readColor(node.attrs?.color)
        if (color) return `<mark style="background-color: ${color}; color: inherit">${text}</mark>`

        return node.attrs?.color == null ? `<mark>${text}</mark>` : text
    },
})

export const textColorExtensions = [MarkdownTextStyle, Color, MarkdownHighlight]
