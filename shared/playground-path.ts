export function playgroundDocumentPath(key?: string | number | null, baseUrl = ''): string {
  const root = `${baseUrl.replace(/\/+$/, '')}/playground/`
  return key == null ? root : `${root}${encodeURIComponent(key)}/`
}

export function normalizeDocumentSlug(input: string): string {
  return input.trim().normalize('NFC').toLowerCase().normalize('NFC')
}

// The path or query segment has already been URL-decoded by the caller.
export function parsePlaygroundDocumentKey(input: string): string | number | null {
  const key = normalizeDocumentSlug(input)
  if (/^[0-9]+$/.test(key)) {
    const id = Number(key)
    return Number.isSafeInteger(id) && id > 0 ? id : null
  }
  if (Array.from(key).length > 80) return null
  return /^[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:-[\p{L}\p{N}][\p{L}\p{N}\p{M}]*)*$/u.test(key) ? key : null
}
