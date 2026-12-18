import { resolveHighlightLanguage, type Grammar } from './grammars.ts'

const namedMarks = ['highlight', 'focus', 'warning', 'error'] as const
export type CodeLineMark = { line: number; kind: 'add' | 'remove' | (typeof namedMarks)[number]; suffix: string }

export function lineStarts(code: string) {
    const starts = [0]
    for (let i = code.indexOf('\n'); i !== -1; i = code.indexOf('\n', i + 1)) starts.push(i + 1)
    return starts
}

function markKind(token: string): CodeLineMark['kind'] | undefined {
    if (token === '++') return 'add'
    if (token === '--') return 'remove'
    return namedMarks.find(kind => kind === token)
}

function commentStart(grammar?: Grammar) {
    switch (grammar) {
        case undefined: case 'diff': case 'vbnet': case 'wasm': return null
        case 'bash': case 'graphql': case 'ini': case 'makefile': case 'perl':
        case 'python': case 'python-repl': case 'r': case 'ruby': case 'shell': case 'yaml': return '#'
        case 'sql': case 'lua': return '--'
        case 'css': return '/*'
        case 'markdown': case 'php-template': case 'vue': case 'xml': return '<!--'
        default: return '//'
    }
}

function commentEnd(start: string) {
    if (start === '/*') return '*/'
    if (start === '<!--') return '-->'
    return ''
}

export function diffSuffix(language: string | null, kind: CodeLineMark['kind']): string | null {
    const start = commentStart(resolveHighlightLanguage(language))
    if (!start) return null
    const end = commentEnd(start)
    const token = kind === 'add' ? '++' : kind === 'remove' ? '--' : kind
    return ` ${start} [!code ${token}]${end && ' ' + end}`
}

const annotation = /(\/\/|#|--|\/\*|<!--)[ \t]*\[!code[ \t]+(\+\+|--|[a-z]+)\](?:[ \t]*(\*\/|-->))?[ \t]*$/

function acceptsComment(start: string, actual: string, grammar: Grammar) {
    if (actual === start) return true
    if (actual === '#' && grammar === 'php') return true
    if (actual === '/*' && (start === '//' || grammar === 'sql')) return true
    // Template files can embed script and style sections.
    return start === '<!--' && grammar !== 'markdown' && (actual === '//' || actual === '/*')
}

// Markdown parsing is synchronous, before the lazy syntax grammars are available.
// Track delimiters across lines so marker examples inside literals stay editable.
function openDelimiter(text: string, open: string, start: string, grammar: Grammar): string {
    const lineComment = !commentEnd(start)
    for (let i = 0; i < text.length; i++) {
        const ch = text[i]
        if (open) {
            if (ch === '\\' && open !== '*/' && open !== '-->') i++
            else if (text.startsWith(open, i)) {
                i += open.length - 1
                open = ''
            }
        } else if (lineComment && text.startsWith(start, i)) {
            break
        } else if (ch === '/' && text.startsWith('/*', i) && acceptsComment(start, '/*', grammar)) {
            open = '*/'
            i++
        } else if (ch === '<' && start === '<!--' && text.startsWith('<!--', i)) {
            open = '-->'
            i += 3
        } else if (ch === '"' || ch === "'" || ch === '`') {
            open = ch
            if (text.startsWith(ch.repeat(3), i)) {
                open = ch.repeat(3)
                i += 2
            }
        }
    }
    return open
}

// Use the same end-of-line check for importing annotations and offering them in the gutter.
function lineChecker(start: string, grammar: Grammar) {
    const multilineQuotes = grammar === 'sql' || grammar === 'bash' || grammar === 'shell'
    let open = ''
    return (text: string) => {
        open = openDelimiter(text, open, start, grammar)
        const closed = !open
        if ((open === '"' || open === "'") && !multilineQuotes && !text.endsWith('\\')) open = ''
        return closed
    }
}

export function markableLines(code: string, language: string | null): boolean[] {
    const grammar = resolveHighlightLanguage(language)
    const start = commentStart(grammar)
    return grammar && start ? code.split(/\r?\n/).map(lineChecker(start, grammar)) : []
}

export function parseCodeDiffs(code: string, language: string | null): { code: string; diffs: CodeLineMark[] | null } {
    if (!code.includes('[!code')) return { code, diffs: null }
    const grammar = resolveHighlightLanguage(language)
    const start = commentStart(grammar)
    if (!grammar || !start) return { code, diffs: null }

    const diffs: CodeLineMark[] = []
    const lines = code.split('\n')
    const canMark = lineChecker(start, grammar)
    for (let line = 0; line < lines.length; line++) {
        const text = lines[line].replace(/\r$/, '')
        const match = annotation.exec(text)
        const kind = match && markKind(match[2])
        const valid = match && kind && acceptsComment(start, match[1], grammar) && commentEnd(match[1]) === (match[3] ?? '')
        const available = canMark(valid ? text.slice(0, match.index) : text)
        if (valid && available) {
            let from = match.index
            while (text[from - 1] === ' ' || text[from - 1] === '\t') from--
            // On an empty line only the separator added by diffSuffix belongs to the mark.
            if (from === 0) from = text[match.index - 1] === ' ' ? match.index - 1 : match.index
            diffs.push({ line, kind, suffix: text.slice(from) })
            lines[line] = text.slice(0, from) + lines[line].slice(text.length)
        }
    }
    return { code: lines.join('\n'), diffs: diffs.length ? diffs : null }
}

export function codeForCopy(code: string, diffs: readonly CodeLineMark[] | null): string {
    if (!diffs?.length) return code
    const removed = new Set(diffs.filter(mark => mark.kind === 'remove').map(mark => mark.line))
    if (!removed.size) return code
    // Splitting on LF preserves mixed line endings. Drop a CR left by a removed final row.
    return code.split('\n').filter((_, line) => !removed.has(line)).join('\n').replace(/\r$/, '')
}
