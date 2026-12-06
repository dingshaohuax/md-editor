import type { LanguageFn, createLowlight } from 'lowlight'

type GrammarEntry = { load: () => Promise<{ default: LanguageFn }>; aliases?: readonly string[] }

// Keep the same languages and detection order as lowlight's common registry.
const grammars = {
    arduino: { load: () => import('highlight.js/lib/languages/arduino'), aliases: ['ino'] },
    bash: { load: () => import('highlight.js/lib/languages/bash'), aliases: ['sh', 'zsh'] },
    c: { load: () => import('highlight.js/lib/languages/c'), aliases: ['h'] },
    cpp: { load: () => import('highlight.js/lib/languages/cpp'), aliases: ['cc', 'c++', 'h++', 'hpp', 'hh', 'hxx', 'cxx'] },
    csharp: { load: () => import('highlight.js/lib/languages/csharp'), aliases: ['cs', 'c#'] },
    css: { load: () => import('highlight.js/lib/languages/css') },
    diff: { load: () => import('highlight.js/lib/languages/diff'), aliases: ['patch'] },
    go: { load: () => import('highlight.js/lib/languages/go'), aliases: ['golang'] },
    graphql: { load: () => import('highlight.js/lib/languages/graphql'), aliases: ['gql'] },
    ini: { load: () => import('highlight.js/lib/languages/ini'), aliases: ['toml'] },
    java: { load: () => import('highlight.js/lib/languages/java'), aliases: ['jsp'] },
    javascript: { load: () => import('highlight.js/lib/languages/javascript'), aliases: ['js', 'jsx', 'mjs', 'cjs'] },
    json: { load: () => import('highlight.js/lib/languages/json'), aliases: ['jsonc', 'json5'] },
    kotlin: { load: () => import('highlight.js/lib/languages/kotlin'), aliases: ['kt', 'kts'] },
    less: { load: () => import('highlight.js/lib/languages/less') },
    lua: { load: () => import('highlight.js/lib/languages/lua'), aliases: ['pluto'] },
    makefile: { load: () => import('highlight.js/lib/languages/makefile'), aliases: ['mk', 'mak', 'make'] },
    markdown: { load: () => import('highlight.js/lib/languages/markdown'), aliases: ['md', 'mkdown', 'mkd'] },
    objectivec: { load: () => import('highlight.js/lib/languages/objectivec'), aliases: ['mm', 'objc', 'obj-c', 'obj-c++', 'objective-c++'] },
    perl: { load: () => import('highlight.js/lib/languages/perl'), aliases: ['pl', 'pm'] },
    php: { load: () => import('highlight.js/lib/languages/php') },
    'php-template': { load: () => import('highlight.js/lib/languages/php-template') },
    plaintext: { load: () => import('highlight.js/lib/languages/plaintext'), aliases: ['text', 'txt'] },
    python: { load: () => import('highlight.js/lib/languages/python'), aliases: ['py', 'gyp', 'ipython'] },
    'python-repl': { load: () => import('highlight.js/lib/languages/python-repl'), aliases: ['pycon'] },
    r: { load: () => import('highlight.js/lib/languages/r') },
    ruby: { load: () => import('highlight.js/lib/languages/ruby'), aliases: ['rb', 'gemspec', 'podspec', 'thor', 'irb'] },
    rust: { load: () => import('highlight.js/lib/languages/rust'), aliases: ['rs'] },
    scss: { load: () => import('highlight.js/lib/languages/scss') },
    shell: { load: () => import('highlight.js/lib/languages/shell'), aliases: ['console', 'shellsession'] },
    sql: { load: () => import('highlight.js/lib/languages/sql') },
    swift: { load: () => import('highlight.js/lib/languages/swift') },
    typescript: { load: () => import('highlight.js/lib/languages/typescript'), aliases: ['ts', 'tsx', 'mts', 'cts'] },
    vbnet: { load: () => import('highlight.js/lib/languages/vbnet'), aliases: ['vb'] },
    wasm: { load: () => import('highlight.js/lib/languages/wasm') },
    xml: { load: () => import('highlight.js/lib/languages/xml'), aliases: ['html', 'xhtml', 'rss', 'atom', 'xjb', 'xsd', 'xsl', 'plist', 'wsf', 'svg'] },
    yaml: { load: () => import('highlight.js/lib/languages/yaml'), aliases: ['yml'] },
} satisfies Record<string, GrammarEntry>

type Grammar = keyof typeof grammars
type Lowlight = ReturnType<typeof createLowlight>
export type HighlightLanguage = Grammar | 'auto'
export type Highlighter = (code: string) => ReturnType<Lowlight['highlight']>
export const codeLanguages = Object.keys(grammars) as readonly Grammar[]

const languageByName = new Map<string, Grammar>()
for (const id of codeLanguages) {
    const entry: GrammarEntry = grammars[id]
    languageByName.set(id, id)
    for (const alias of entry.aliases ?? []) languageByName.set(alias, id)
}

// A grammar can delegate parts of a block to other installed grammars.
const embeddedLanguages: Partial<Record<Grammar, readonly Grammar[]>> = {
    javascript: ['xml', 'css', 'graphql'],
    markdown: ['xml'],
    'php-template': ['xml', 'php'],
    'python-repl': ['python'],
    shell: ['bash'],
    typescript: ['xml', 'css', 'graphql'],
    xml: ['javascript', 'css'],
    yaml: ['ruby'],
}

const grammarLoads = new Map<Grammar, Promise<void>>()
let engine: Promise<Lowlight> | undefined

export function resolveHighlightLanguage(language: string | null): HighlightLanguage {
    return languageByName.get(language?.toLowerCase() ?? '') ?? 'auto'
}

function loadGrammar(id: Grammar, ready: Promise<Lowlight>): Promise<void> {
    let pending = grammarLoads.get(id)
    if (!pending) {
        pending = Promise.all([ready, grammars[id].load()]).then(([lowlight, { default: grammar }]) => {
            lowlight.register(id, grammar)
        }).catch((error: unknown) => {
            grammarLoads.delete(id)
            throw error
        })
        grammarLoads.set(id, pending)
    }
    return pending
}

export function loadHighlighter(language: HighlightLanguage): Promise<Highlighter> {
    const required = new Set<Grammar>(language === 'auto' ? codeLanguages : [language])
    for (const id of required) {
        for (const embedded of embeddedLanguages[id] ?? []) required.add(embedded)
    }

    engine ??= import('./highlight-engine.ts').then(({ createLowlight }) => createLowlight()).catch((error: unknown) => {
        engine = undefined
        throw error
    })
    const ready = engine
    const registrations = Array.from(required, (id) => loadGrammar(id, ready))
    return Promise.all([ready, ...registrations]).then(([lowlight]) => {
        return language === 'auto'
            ? (code) => lowlight.highlightAuto(code, { subset: codeLanguages })
            : (code) => lowlight.highlight(language, code)
    })
}
