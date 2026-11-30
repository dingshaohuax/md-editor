import Skeleton from 'react-loading-skeleton'
import type { PlaygroundDocumentNode } from '../api'

interface DocumentSidebarProps {
  id: string
  nodes: PlaygroundDocumentNode[] | null
  loading: boolean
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

export default function DocumentSidebar({ id, nodes, loading, selectedId, onSelect }: DocumentSidebarProps) {
  return (
    <nav id={id} className="playground-sidebar" aria-label="文档目录" aria-busy={loading || undefined}>
      <div className="playground-sidebar-content">
        {loading ? (
          <div className="playground-navigation-skeleton" aria-hidden="true">
            <p><Skeleton width="68%" /></p>
            <p style={{ paddingInlineStart: '0.75rem' }}><Skeleton width="49%" /></p>
            <p style={{ paddingInlineStart: '0.75rem' }}><Skeleton width="57%" /></p>
            <p><Skeleton width="61%" /></p>
          </div>
        ) : nodes && nodes.length > 0 ? (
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
