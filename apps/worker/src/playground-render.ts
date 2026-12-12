import type { Context } from 'hono'
import { html, raw } from 'hono/html'
import { initialArticleId, initialDataId, type InitialArticleData } from '../../../shared/playground-bootstrap'
import { playgroundDocumentPath } from '../../../shared/playground-path'
import type { PlaygroundArticle } from './store'

async function fetchPlaygroundTemplate(articleUrl: string) {
  try {
    const response = await fetch(new URL(playgroundDocumentPath(), articleUrl), {
      redirect: 'manual',
      signal: AbortSignal.timeout(3_000),
    })
    return response.ok ? await response.text() : ''
  } catch (error) {
    console.warn('Playground page template could not be loaded', error)
    return ''
  }
}

export async function renderPlaygroundArticle(c: Context, document: PlaygroundArticle) {
  const segment = document.slug ?? String(document.id)
  const canonical = new URL(playgroundDocumentPath(segment), c.req.url)
  const markdown = document.content
  const body = document.html === null ? html`<pre>${markdown}</pre>` : raw(document.html)
  const article = await html`<article>
    <h1>${document.title}</h1>
    <div data-playground-article-body>${body}</div>
  </article>`
  const canonicalLink = await html`<link rel="canonical" href="${canonical.href}">`

  const template = await fetchPlaygroundTemplate(c.req.url)
  if (template.includes(`id="${initialArticleId}"`)) {
    const data: InitialArticleData = { id: document.id, title: document.title, markdown, version: document.version }
    const initialData = JSON.stringify(data).replaceAll('<', '\\u003c')
    return new HTMLRewriter()
      .on('html', { element: (element) => { element.setAttribute('data-playground-article', '') } })
      .on('head > title', { element: (element) => { element.setInnerContent(document.title) } })
      .on('head', { element: (element) => { element.append(canonicalLink, { html: true }) } })
      .on(`#${initialArticleId}`, {
        element(element) {
          element.setInnerContent(article, { html: true })
          element.append(`<script id="${initialDataId}" type="application/json">${initialData}</script>`, { html: true })
        },
      })
      .transform(c.html(template))
  }

  return c.html(html`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${document.title}</title>
  <link rel="icon" type="image/x-icon" href="/favicon.ico">
  <link rel="icon" type="image/png" sizes="192x192" href="/favicon.png">
  <link rel="icon" type="image/svg+xml" sizes="any" href="/favicon.svg">
  ${canonicalLink}
  <style>
    :root { color-scheme: light dark; font: 16px/1.65 system-ui, sans-serif; }
    body { max-width: 52rem; margin: auto; padding: 1.25rem 1rem 3rem; }
    header { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0.75rem; }
    h1, h2, h3 { line-height: 1.25; }
    article { overflow-wrap: anywhere; }
    article a[title="attachment"] {
      display: block; width: fit-content; max-width: 100%;
      color: LinkText; font-weight: 400;
      overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
    }
    img { max-width: 100%; height: auto; }
    pre { overflow: auto; padding: 1rem; border-radius: 0.4rem; background: color-mix(in srgb, CanvasText 8%, Canvas); }
  </style>
</head>
<body>
  <header>
    <a href="${playgroundDocumentPath()}">Md Editor</a>
    <a href="${playgroundDocumentPath()}?document=${encodeURIComponent(segment)}">打开编辑器</a>
  </header>
  <main>${article}</main>
</body>
</html>`)
}
