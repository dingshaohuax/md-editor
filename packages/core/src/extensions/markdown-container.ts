export const calloutLabels = {
    note: 'Note',
    tip: 'Tip',
    important: 'Important',
    warning: 'Warning',
    caution: 'Caution',
    info: 'Info',
    danger: 'Danger',
}

export type CalloutKind = keyof typeof calloutLabels

export function isCalloutKind(kind: string): boolean {
    return Object.hasOwn(calloutLabels, kind)
}

export type ContainerLine = { index: number, end: number, indent: string, marker: string, title: string }

// Marked drops the first character of an open paragraph. Only search between real newlines and the next blank line.
export function containerStart(opening: RegExp, valid?: (source: string) => boolean) {
    const next = new RegExp(`\\n(?=(${opening.source})|[ \\t]*\\n)`, 'gm')
    return (source: string) => {
        for (const match of source.matchAll(next)) {
            if (!match[1]) break
            // Splitting on malformed groups makes Marked retry the entire remaining document for each opener.
            if (!valid || valid(source.slice(match.index + 1))) return match.index + 1
        }
        return -1
    }
}

export function containerWidth(body: string, minimum = 3) {
    for (const line of containerLines(body)) {
        if (line.marker[0] === ':') minimum = Math.max(minimum, line.marker.length + 1)
    }
    return minimum
}

// A fence can start directly after a list marker. Ignore literal container examples until it closes.
export function* containerLines(source: string): Generator<ContainerLine> {
    let code: { fence: string, maxIndent: number } | undefined
    const lines = /^( *)((?:[-+*]|\d{1,9}[.)])[ \t]+)?(`{3,}|~{3,}|:{3,}|@tab(?::active)?)([^\n]*)/gm
    for (const line of source.matchAll(lines)) {
        const [, indent, list, marker, rest] = line
        if (code) {
            if (!list && indent.length <= code.maxIndent && marker.startsWith(code.fence) && !rest.trim()) code = undefined
            continue
        }
        if (indent.length > 3) continue
        if (marker[0] === '`' || marker[0] === '~') {
            if (marker[0] === '`' && rest.includes('`')) continue
            code = { fence: marker, maxIndent: list ? indent.length + list.length + 3 : 3 }
            continue
        }
        if (list) continue
        const title = rest.trim()
        if (marker[0] === ':' ? title && title !== 'tabs' : !/^[ \t]+\S/.test(rest)) continue
        yield { index: line.index, end: line.index + line[0].length, indent, marker, title }
    }
}

export const calloutOpening = /^ {0,3}(:{3,})[ \t]*(note|tip|important|warning|caution|info|danger)(?=[ \t\[{\\\n])([^\n]*)\n/

export const calloutContainer = {
    name: 'callout',
    level: 'block' as const,
    start: containerStart(calloutOpening),
    tokenizer(source: string) {
        const container = source.match(calloutOpening)
        if (!container) return

        const [opening, fence, kind, suffix] = container
        const rest = source.slice(opening.length)
        for (const line of containerLines(rest)) {
            if (line.title || line.marker.length < fence.length) continue
            return {
                type: 'callout',
                raw: source.slice(0, opening.length + line.end),
                kind, suffix, opening: opening.trimEnd(), closing: line.indent + line.marker,
                body: rest.slice(0, line.index),
            }
        }
    },
}

const tabsOpening = /^ {0,3}(:{3,})[ \t]*tabs[ \t]*\n/

function readTabs(source: string) {
    const container = tabsOpening.exec(source)
    if (!container) return

    const body = source.slice(container[0].length)
    const headers: ContainerLine[] = []
    for (const line of containerLines(body)) {
        if (line.marker[0] === '@') {
            if (!headers.length && body.slice(0, line.index).trim()) return
            if (headers.length && line.indent !== headers[0].indent) continue
            // Leave value suffixes for renderers that support synchronized tab groups.
            if (/[^\\](?:\\\\)*#\S/.test(line.title)) return
            headers.push(line)
            continue
        }
        if (line.marker.length < container[1].length) continue
        if (line.title || !headers.length) return
        return {
            type: 'tabs', raw: source.slice(0, container[0].length + line.end),
            body: body.slice(0, line.index), headers,
        }
    }
}

export const tabsContainer = {
    name: 'tabs',
    level: 'block' as const,
    start: containerStart(tabsOpening, source => !!readTabs(source)),
    tokenizer: readTabs,
}
