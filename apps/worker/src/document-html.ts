import MarkdownIt from 'markdown-it'

const markdown = new MarkdownIt('commonmark', { html: false })
const encoder = new TextEncoder()
// Reserve room in the D1 row for the slug, timestamps, integers and SQLite record header.
export const documentTextBudget = 2_000_000 - 1_024

export function renderDocumentHtml(content: string | null, title = ''): string | null {
  if (!content) return ''
  const remaining = documentTextBudget - encoder.encode(content).byteLength - encoder.encode(title).byteLength
  if (remaining <= 0) return null
  try {
    const html = markdown.render(content)
    return encoder.encode(html).byteLength <= remaining ? html : null
  } catch (error) {
    console.warn('Could not generate document HTML', error)
    return null
  }
}
