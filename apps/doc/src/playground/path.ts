import { parsePlaygroundDocumentKey, playgroundDocumentPath as documentPath } from '../../../../shared/playground-path'
import type { PlaygroundDocumentNode } from '../api'
import { findDocument } from '../documents/tree'

export { normalizeDocumentSlug } from '../../../../shared/playground-path'
export const playgroundLocationStorageKey = 'md-editor:playground-location'
export type DocumentLinkChange = { method: 'pushState' | 'replaceState'; preserveHash: boolean }

export function playgroundDocumentPath(key?: string | number | null): string {
  return documentPath(key, import.meta.env.BASE_URL)
}

const playgroundPath = playgroundDocumentPath()

function readPlaygroundDocumentSegment(pathname: string): string | null {
  if (!pathname.startsWith(playgroundPath)) return null
  const segment = pathname.slice(playgroundPath.length).replace(/\/$/, '')
  return segment && !segment.includes('/') ? segment : null
}

function readPlaygroundDocumentKey(pathname: string): string | null {
  const segment = readPlaygroundDocumentSegment(pathname)
  if (segment === null) return null

  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

export function readDocumentLink(nodes: PlaygroundDocumentNode[]) {
  const value = readPlaygroundDocumentKey(window.location.pathname) ?? new URLSearchParams(window.location.search).get('document')
  if (value === null) return { id: nodes[0]?.id ?? null, unresolved: false }

  const key = parsePlaygroundDocumentKey(value)
  const node = key === null ? undefined : findDocument(nodes, (item) => item.id === key || item.slug === key)
  return { id: node?.id ?? null, unresolved: !node }
}

export function writeDocumentLink(path: string, { method, preserveHash }: DocumentLinkChange) {
  const { location, history } = window
  const url = path + (preserveHash ? location.hash : '')
  if (location.pathname + location.search + location.hash === url) return
  history[method](history.state, '', url)
}

export function syncDocumentCanonical(path: string | null) {
  const canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (path === null) {
    canonical?.remove()
    return
  }

  const href = new URL(path, window.location.origin).href
  if (canonical?.href === href) return
  const link = canonical ?? document.createElement('link')
  link.rel = 'canonical'
  link.href = href
  if (!canonical) document.head.append(link)
}

export function pushHeadingHash(fragment: string | null) {
  const { location, history } = window
  const hash = fragment === null ? '' : `#${encodeURIComponent(fragment)}`
  if (location.hash !== hash) history.pushState(history.state, '', location.pathname + location.search + hash)
}

export function decodeHeadingHash(hash: string): string | null {
  try {
    return decodeURIComponent(hash.slice(1))
  } catch {
    return null
  }
}

export function restorePlaygroundPathFromFallback(): void {
  const { location, history } = window

  try {
    const savedLocation = window.sessionStorage.getItem(playgroundLocationStorageKey)
    if (savedLocation === null) return
    window.sessionStorage.removeItem(playgroundLocationStorageKey)
    if (location.pathname !== playgroundPath || location.search || location.hash) return

    const target = new URL(savedLocation)
    if (target.origin !== location.origin || savedLocation !== target.origin + target.pathname + target.hash) return
    const segment = readPlaygroundDocumentSegment(target.pathname)
    if (segment === null || /[/\\]/.test(decodeURIComponent(segment))) return

    history.replaceState(history.state, '', target.pathname + target.hash)
  } catch {
    // Ignore malformed fallback data or unavailable session storage.
  }
}
