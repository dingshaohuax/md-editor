import { parse, postprocess, preprocess } from 'micromark'
import { decodeString } from 'micromark-util-decode-string'
import { normalizeIdentifier } from 'micromark-util-normalize-identifier'

export type AssetReference = { url: string; start: number; end: number }

type Destination = { value: string; start: number; end: number; attachment?: boolean }
type ReferenceKind = 'link' | 'embedded' | 'attachment'
type Link = {
  type: 'image' | 'link' | 'definition'
  insideImage: boolean
  label?: string
  reference?: string
  inline?: boolean
  destination?: Destination
}

const mediaElements = new Set(['img', 'audio', 'video', 'source', 'track'])
const attachmentExtension = /\.(?:7z|avif|csv|docx?|gif|gz|ico|jpe?g|m4a|mov|mp[34]|ogg|pdf|png|pptx?|rar|svg|tar|wav|web[mp]|xlsx?|zip)$/i

function resolveAssetUrl(destination: string, baseUrl: string, kind: ReferenceKind): string | undefined {
  if (!destination || destination.startsWith('#')) return

  let url: URL
  try {
    url = new URL(destination, baseUrl)
  } catch {
    return
  }

  if (url.protocol === 'data:' && kind === 'embedded' && /^data:image\//i.test(url.href)) return url.href
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return
  if (kind !== 'link' || attachmentExtension.test(url.pathname)
    || (url.hostname === 'file-hub.dingshaohua.com' && url.pathname.startsWith('/md-editor/'))) return url.href
}

function findHtmlDestinations(raw: string, offset: number, add: (destination: Destination, embedded: boolean) => void) {
  // Token ranges retain the original tag, attribute order, quotes, and dimensions.
  const tags = /<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title)(?=[\s/>])[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|<([a-z][\w:-]*)(?=[\s/>])((?:[^"'<>]|"[^"]*"|'[^']*')*)>/gi
  for (const tag of raw.matchAll(tags)) {
    if (!tag[2]) continue
    const element = tag[2].toLowerCase()
    if (!mediaElements.has(element) && element !== 'a') continue

    const attributeOffset = offset + tag.index + 1 + tag[2].length
    const attributes = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/gd
    const seen = new Set<string>()
    for (const attribute of tag[3].matchAll(attributes)) {
      const name = attribute[1].toLowerCase()
      if (seen.has(name)) continue
      seen.add(name)
      const embedded = element === 'a' ? false : name === 'src' || (element === 'video' && name === 'poster')
      if (!embedded && (element !== 'a' || name !== 'href')) continue

      const range = attribute.indices?.[2] ?? attribute.indices?.[3] ?? attribute.indices?.[4]
      if (range) {
        const [start, end] = range
        add({ value: tag[3].slice(start, end), start: attributeOffset + start, end: attributeOffset + end }, embedded)
      }
    }
  }
}

export function findAssetReferences(markdown: string, baseUrl: string): AssetReference[] {
  return findMarkdownReferences(markdown, (destination, kind) => resolveAssetUrl(destination, baseUrl, kind))
}

export function findMarkdownReferences(
  markdown: string,
  resolve: (destination: string, kind: ReferenceKind) => string | undefined,
): AssetReference[] {
  const references: AssetReference[] = []
  const links: Link[] = []
  const definitions = new Map<string, Destination | undefined>()
  const usedDefinitions = new Map<string, boolean>()
  const offset = markdown.startsWith('\uFEFF') ? 1 : 0
  const events = postprocess(parse().document().write(preprocess()(markdown, undefined, true)))

  function addReference({ value, start, end, attachment }: Destination, embedded: boolean) {
    const url = resolve(decodeString(value).trim(), embedded ? 'embedded' : attachment ? 'attachment' : 'link')
    if (url) references.push({ url, start, end })
  }

  for (const [action, token, context] of events) {
    const { type, start, end } = token
    if (type === 'image' || type === 'link' || type === 'definition') {
      if (action === 'enter') {
        const enclosingLink = links.at(-1)
        links.push({ type, insideImage: enclosingLink?.type === 'image' || enclosingLink?.insideImage === true })
      } else {
        const link = links.pop()!
        if (link.insideImage) continue
        const identifier = link.reference ?? link.label
        if (type === 'definition') {
          if (identifier && !definitions.has(identifier)) definitions.set(identifier, link.destination)
        } else if (link.inline) {
          if (link.destination) addReference(link.destination, type === 'image')
        } else if (identifier) {
          usedDefinitions.set(identifier, type === 'image' || usedDefinitions.get(identifier) === true)
        }
      }
      continue
    }
    if (action !== 'enter') continue

    const link = links.at(-1)
    if ((type === 'htmlText' || type === 'htmlFlow') && link?.type !== 'image' && !link?.insideImage) {
      findHtmlDestinations(markdown.slice(start.offset + offset, end.offset + offset), start.offset + offset, addReference)
    }

    if (!link) continue
    switch (type) {
      case 'resource':
        link.inline = true
        break
      case 'labelText':
      case 'definitionLabelString':
        link.label = normalizeIdentifier(context.sliceSerialize(token))
        break
      case 'referenceString':
        link.reference = normalizeIdentifier(context.sliceSerialize(token))
        break
      case 'resourceDestinationString':
      case 'definitionDestinationString':
        link.destination = { value: context.sliceSerialize(token), start: start.offset + offset, end: end.offset + offset }
        break
      case 'resourceTitleString':
      case 'definitionTitleString':
        if (link.destination) link.destination.attachment = context.sliceSerialize(token) === 'attachment'
        break
    }
  }

  for (const [identifier, embedded] of usedDefinitions) {
    const destination = definitions.get(identifier)
    if (destination) addReference(destination, embedded)
  }

  return references.sort((left, right) => left.start - right.start)
}
