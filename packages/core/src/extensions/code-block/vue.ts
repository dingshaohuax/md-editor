import xml from 'highlight.js/lib/languages/xml'
import type { LanguageFn } from 'lowlight'

const vue: LanguageFn = (hljs) => {
    const grammar = xml(hljs)
    grammar.contains.push({ scope: 'template-variable', begin: /\{\{/, end: /\}\}/, subLanguage: 'javascript' })
    return { ...grammar, name: 'Vue', aliases: [] }
}

export default vue
