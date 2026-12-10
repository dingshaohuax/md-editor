import type { DocumentPlacement, PlaygroundDocumentNode } from '../api'

export type DocumentMove = { id: number; targetId: number; placement: DocumentPlacement }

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
