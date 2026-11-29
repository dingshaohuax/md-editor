import type { PlaygroundDocumentNode } from '../playground-documents'

interface DocumentSidebarProps {
  id: string
  nodes: PlaygroundDocumentNode[]
  selectedId: string | null
  onSelect: (id: string) => void
}

function DocumentBranch({
  node,
  selectedId,
  onSelect,
}: {
  node: PlaygroundDocumentNode
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  if (node.type === 'markdown') {
    return (
      <li>
        <button
          type="button"
          className="playground-sidebar-link"
          aria-current={node.id === selectedId ? 'page' : undefined}
          onClick={() => onSelect(node.id)}
        >
          {node.title}
        </button>
      </li>
    )
  }

  return (
    <li>
      <p className="playground-sidebar-group">{node.title}</p>
      <ul className="playground-sidebar-list">
        {node.children.map((child) => (
          <DocumentBranch
            key={child.id}
            node={child}
            selectedId={selectedId}
            onSelect={onSelect}
          />
        ))}
      </ul>
    </li>
  )
}

export default function DocumentSidebar({ id, nodes, selectedId, onSelect }: DocumentSidebarProps) {
  return (
    <nav id={id} className="playground-sidebar" aria-label="文档目录">
      <div className="playground-sidebar-content">
        {nodes.length > 0 ? (
          <ul className="playground-sidebar-list">
            {nodes.map((node) => (
              <DocumentBranch
                key={node.id}
                node={node}
                selectedId={selectedId}
                onSelect={onSelect}
              />
            ))}
          </ul>
        ) : (
          <p className="playground-sidebar-empty">暂无可打开的文档。</p>
        )}
      </div>
    </nav>
  )
}
