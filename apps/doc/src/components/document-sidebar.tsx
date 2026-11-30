import type { PlaygroundDocumentNode } from '../api'

interface DocumentSidebarProps {
  id: string
  nodes: PlaygroundDocumentNode[] | null
  selectedId: number | null
  onSelect: (id: number) => void
}

function DocumentBranch({
  node,
  selectedId,
  onSelect,
}: {
  node: PlaygroundDocumentNode
  selectedId: number | null
  onSelect: (id: number) => void
}) {
  const hasChildren = node.children.length > 0
  return (
    <li>
      <button
        type="button"
        className={hasChildren ? 'playground-sidebar-link playground-sidebar-group' : 'playground-sidebar-link'}
        aria-current={node.id === selectedId ? 'page' : undefined}
        onClick={() => onSelect(node.id)}
      >
        {node.title}
      </button>
      {hasChildren && (
        <ul className="playground-sidebar-list playground-sidebar-children">
          {node.children.map((child) => (
            <DocumentBranch
              key={child.id}
              node={child}
              selectedId={selectedId}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

export default function DocumentSidebar({ id, nodes, selectedId, onSelect }: DocumentSidebarProps) {
  return (
    <nav id={id} className="playground-sidebar" aria-label="文档目录">
      <div className="playground-sidebar-content">
        {nodes && nodes.length > 0 ? (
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
        ) : nodes && (
          <p className="playground-sidebar-empty">暂无可打开的文档。</p>
        )}
      </div>
    </nav>
  )
}
