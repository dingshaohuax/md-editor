const playgroundPath = `${import.meta.env.BASE_URL.replace(/\/+$/, '')}/playground/`
export const playgroundLocationStorageKey = 'md-editor:playground-location'

export function playgroundDocumentPath(key?: string | null): string {
  return key == null ? playgroundPath : `${playgroundPath}${encodeURIComponent(key)}/`
}

function readPlaygroundDocumentSegment(pathname: string): string | null {
  if (!pathname.startsWith(playgroundPath)) return null
  const segment = pathname.slice(playgroundPath.length).replace(/\/$/, '')
  return segment && !segment.includes('/') ? segment : null
}

export function readPlaygroundDocumentKey(pathname: string): string | null {
  const segment = readPlaygroundDocumentSegment(pathname)
  if (segment === null) return null

  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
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
