import type { DocumentPlacement, PlaygroundDocumentNode, PlaygroundSnapshot } from '../api'

export type DocumentMove = { id: number; targetId: number; placement: DocumentPlacement }
type ConfirmedTitle = Pick<PlaygroundSnapshot, 'title' | 'version'>

export type DocumentList = {
  nodes: PlaygroundDocumentNode[] | null
  error?: string
  // A direct link can load and save the article before the list is available.
  unlisted?: ConfirmedTitle & { id: number }
}

export function confirmDocumentTitle(list: DocumentList, id: number, { title, version }: ConfirmedTitle): DocumentList {
  if (!list.nodes) {
    if (list.unlisted?.id === id && list.unlisted.version >= version) return list
    return { ...list, unlisted: { id, title, version } }
  }
  const nodes = updateDocumentNode(list.nodes, id, (node) =>
    (node.version ?? -1) >= version ? node : { ...node, title, version })
  return nodes === list.nodes ? list : { nodes }
}

// A move or import can return an older title even though its hierarchy is current.
export function replaceDocumentList(list: DocumentList, nodes: PlaygroundDocumentNode[]): DocumentList {
  if (!list.nodes) {
    return list.unlisted ? confirmDocumentTitle({ nodes }, list.unlisted.id, list.unlisted) : { nodes }
  }

  const previous = new Map<number, PlaygroundDocumentNode>()
  function index(branch: PlaygroundDocumentNode[]) {
    for (const node of branch) {
      previous.set(node.id, node)
      if (node.children.length) index(node.children)
    }
  }
  index(list.nodes)
  return {
    nodes: mapDocumentTitles(nodes, (node) => {
      const old = previous.get(node.id)
      if (!old || (old.version ?? -1) <= (node.version ?? -1)) return node
      return { ...node, title: old.title, version: old.version }
    }),
  }
}

function mapDocumentTitles(
  nodes: PlaygroundDocumentNode[],
  update: (node: PlaygroundDocumentNode) => PlaygroundDocumentNode,
): PlaygroundDocumentNode[] {
  let next = nodes
  for (const [index, node] of nodes.entries()) {
    const children = node.children.length ? mapDocumentTitles(node.children, update) : node.children
    const updated = update(children === node.children ? node : { ...node, children })
    if (updated === node) continue
    if (next === nodes) next = nodes.slice()
    next[index] = updated
  }
  return next
}

export function applyDraftTitles(nodes: PlaygroundDocumentNode[], drafts: ReadonlyMap<number, string>) {
  if (!drafts.size) return nodes
  return mapDocumentTitles(nodes, (node) => {
    const title = drafts.get(node.id)
    return title === undefined || title === node.title ? node : { ...node, title }
  })
}

export function findDocument(
  nodes: PlaygroundDocumentNode[],
  matches: (node: PlaygroundDocumentNode) => boolean,
): PlaygroundDocumentNode | undefined {
  for (const node of nodes) {
    if (matches(node)) return node
    const descendant = findDocument(node.children, matches)
    if (descendant) return descendant
  }
}

export function updateDocumentNode(
  nodes: PlaygroundDocumentNode[],
  id: number,
  update: (node: PlaygroundDocumentNode) => PlaygroundDocumentNode,
): PlaygroundDocumentNode[] {
  for (const [index, node] of nodes.entries()) {
    let updated: PlaygroundDocumentNode
    if (node.id === id) {
      updated = update(node)
      if (updated === node) return nodes
    } else {
      if (!node.children.length) continue
      const children = updateDocumentNode(node.children, id, update)
      if (children === node.children) continue
      updated = { ...node, children }
    }

    const next = nodes.slice()
    next[index] = updated
    return next
  }

  return nodes
}

export function countDocuments(nodes: PlaygroundDocumentNode[]): number {
  return nodes.reduce((total, node) => total + 1 + countDocuments(node.children), 0)
}

type RemovedDocumentBranch = { nodes: PlaygroundDocumentNode[]; removedIds: Set<number>; fallbackId: number | null }

export function removeDocumentBranch(nodes: PlaygroundDocumentNode[], id: number, parentId: number | null = null): RemovedDocumentBranch | null {
  for (const [index, node] of nodes.entries()) {
    if (node.id === id) {
      const removedIds = new Set<number>()
      const pending = [node]
      for (let cursor = 0; cursor < pending.length; cursor++) {
        const descendant = pending[cursor]
        removedIds.add(descendant.id)
        pending.push(...descendant.children)
      }
      return {
        nodes: nodes.filter((entry) => entry.id !== id),
        removedIds,
        fallbackId: parentId ?? nodes[index + 1]?.id ?? nodes[index - 1]?.id ?? null,
      }
    }

    const removed = removeDocumentBranch(node.children, id, node.id)
    if (removed) {
      const remaining = nodes.slice()
      remaining[index] = { ...node, children: removed.nodes }
      return { ...removed, nodes: remaining }
    }
  }

  return null
}

type BranchPosition = { siblings: PlaygroundDocumentNode[]; index: number; parentId: number | null }

function findBranchPosition(nodes: PlaygroundDocumentNode[], id: number, parentId: number | null = null): BranchPosition | null {
  for (const [index, node] of nodes.entries()) {
    if (node.id === id) return { siblings: nodes, index, parentId }
    const position = findBranchPosition(node.children, id, node.id)
    if (position) return position
  }
  return null
}

export function moveDocumentBranch(nodes: PlaygroundDocumentNode[], move: DocumentMove): PlaygroundDocumentNode[] | null {
  if (move.id === move.targetId) return null

  const source = findBranchPosition(nodes, move.id)
  const target = findBranchPosition(nodes, move.targetId)
  if (!source || !target) return null

  const sourceParentId = source.parentId
  const branch = source.siblings[source.index]
  if (findBranchPosition(branch.children, move.targetId)) return null

  const destinationParentId = move.placement === 'inside' ? move.targetId : target.parentId
  const targetIndex = move.placement === 'after' ? target.index + 1 : target.index
  let insertionIndex = move.placement === 'inside' ? target.siblings[target.index].children.length : targetIndex
  if (sourceParentId === destinationParentId) {
    if (source.index < insertionIndex) insertionIndex--
    if (source.index === insertionIndex) return null
  }

  function rebuild(siblings: PlaygroundDocumentNode[], parentId: number | null): PlaygroundDocumentNode[] {
    let ordered = parentId === sourceParentId ? siblings.filter((node) => node !== branch) : siblings
    if (parentId === destinationParentId) ordered = [...ordered.slice(0, insertionIndex), branch, ...ordered.slice(insertionIndex)]

    let result = ordered
    for (const [childIndex, node] of ordered.entries()) {
      if (node === branch) continue
      const children = rebuild(node.children, node.id)
      if (children === node.children) continue
      if (result === ordered) result = ordered.slice()
      result[childIndex] = { ...node, children }
    }
    return result
  }

  return rebuild(nodes, null)
}
