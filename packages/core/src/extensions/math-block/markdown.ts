// A block delimiter must stand on its own line, or surround a complete line of LaTeX.
const formula = /^ {0,3}\$\$[ \t]*\n([\s\S]*?)^ {0,3}\$\$[ \t]*(?:\n|$)|^ {0,3}\$\$(?!\$)((?:\\[^\n]|[^\\$\n]|\$(?!\$))+?)\$\$[ \t]*(?:\n|$)/m

export const mathBlockTokenizer = {
    name: 'blockMath',
    level: 'block' as const,
    start(source: string) {
        // Marked starts searching inside an existing paragraph, after its first character.
        const nextLine = source.indexOf('\n') + 1
        if (!nextLine) return -1
        const match = formula.exec(source.slice(nextLine))
        return match ? nextLine + match.index : -1
    },
    tokenizer(source: string) {
        if (!/^ {0,3}\$\$/.test(source)) return undefined
        const match = formula.exec(source)
        if (!match || match.index !== 0) return undefined

        const latex = (match[1] ?? match[2]).trim()
        return latex ? { type: 'blockMath', raw: match[0], latex } : undefined
    },
}
