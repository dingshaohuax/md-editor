import { useLayoutEffect } from 'react'
import { initialArticleId, initialDataId, type InitialArticleData } from '../../../../shared/playground-bootstrap'

function initialArticle() {
  const article = document.getElementById(initialArticleId)
  return article?.firstElementChild ? article : null
}

export function readInitialSelection() {
  const data = document.getElementById(initialDataId)?.textContent
  if (!data) return null
  const { id, title, markdown, version } = JSON.parse(data) as InitialArticleData
  // Older HTML lacks a version. Fetch the document before editing it.
  if (!Number.isSafeInteger(version) || version < 0) return { id, attempt: 0 }
  return { id, attempt: 0, snapshot: { title, content: markdown, version } }
}

export function discardInitialArticle(article = initialArticle()) {
  if (!article) return
  article.remove()
  document.documentElement.removeAttribute('data-playground-booting')
}

export function usePlaygroundBootstrap(
  preparedBody: HTMLElement | null,
  displayedBody: HTMLElement | null,
  revealEditor: () => void,
) {
  useLayoutEffect(() => {
    if (!preparedBody) return
    const hasPendingPreview = () => preparedBody.querySelector('[aria-busy="true"]') !== null
    if (!initialArticle() || !hasPendingPreview()) {
      revealEditor()
      return
    }

    const observer = new MutationObserver(() => {
      if (!hasPendingPreview()) revealEditor()
    })
    observer.observe(preparedBody, { subtree: true, childList: true, attributeFilter: ['aria-busy'] })
    const timeout = window.setTimeout(revealEditor, 3_000)
    return () => {
      observer.disconnect()
      window.clearTimeout(timeout)
    }
  }, [preparedBody, revealEditor])

  useLayoutEffect(() => {
    if (!displayedBody) return
    const article = initialArticle()
    if (!article) return
    if (window.scrollY === 0 || window.location.hash || document.documentElement.hasAttribute('data-playground-booting')) {
      discardInitialArticle(article)
      return
    }

    // Keep the last heading above the reading area at the same viewport position.
    const selector = 'h1, h2, h3, h4, h5, h6'
    const headings = Array.from(article.querySelector('[data-playground-article-body]')?.querySelectorAll(selector) ?? [])
    const readingTop = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0
    const index = headings.findLastIndex((heading) => heading.getBoundingClientRect().top <= readingTop)
    const top = headings[index]?.getBoundingClientRect().top
    discardInitialArticle(article)
    if (top === undefined) return
    const heading = displayedBody.querySelectorAll(selector)[index]
    if (heading) window.scrollBy({ top: heading.getBoundingClientRect().top - top, behavior: 'instant' })
  }, [displayedBody])
}
