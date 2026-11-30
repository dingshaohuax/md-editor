import { useId } from 'react'
import { LuEllipsisVertical, LuFilePlus, LuLink2, LuPencil, LuTrash2 } from 'react-icons/lu'
import Skeleton from 'react-loading-skeleton'
import type { PlaygroundDocumentNode } from '../api'

interface DocumentSidebarProps {
  id: string
  nodes: PlaygroundDocumentNode[] | null
  loading: boolean
  selectedId: number | null
  editable: boolean
  canDelete: boolean
  creatingChild: boolean
  onSelect: (id: number) => void
  onEdit: (id: number) => void
  onInsertChild: (parentId: number) => void
  onRequestDelete: (node: PlaygroundDocumentNode) => void
  onRequestSlugChange: (node: PlaygroundDocumentNode) => void
}

type DocumentBranchProps = Omit<DocumentSidebarProps, 'id' | 'nodes' | 'loading'> & {
  node: PlaygroundDocumentNode
}

function DocumentBranch({ node, ...navigation }: DocumentBranchProps) {
  const { selectedId, editable, canDelete, creatingChild, onSelect, onEdit, onInsertChild, onRequestDelete, onRequestSlugChange } = navigation
  const actionsId = useId()
  const hasChildren = node.children.length > 0
  return (
    <li>
      <div className="playground-sidebar-row" data-editable={editable || undefined}>
        <button
          type="button"
          className={hasChildren ? 'playground-sidebar-link playground-sidebar-group' : 'playground-sidebar-link'}
          aria-current={node.id === selectedId ? 'page' : undefined}
          onClick={() => onSelect(node.id)}
        >
          {node.title}
        </button>
        {editable && (
          <>
            <button
              type="button"
              className="playground-sidebar-actions-trigger"
              aria-label={`${node.title}的操作`}
              popoverTarget={actionsId}
            >
              <LuEllipsisVertical size={16} aria-hidden="true" />
            </button>
            <div id={actionsId} className="playground-sidebar-actions-popover" popover="auto">
              <button
                type="button"
                className="playground-sidebar-action"
                disabled={creatingChild}
                onClick={(event) => {
                  event.currentTarget.parentElement?.hidePopover()
                  onInsertChild(node.id)
                }}
              >
                <LuFilePlus size={15} aria-hidden="true" />
                插入子文档
              </button>
              {canDelete && (
                <button
                  type="button"
                  className="playground-sidebar-action playground-sidebar-action-danger"
                  disabled={creatingChild}
                  onClick={(event) => {
                    event.currentTarget.parentElement?.hidePopover()
                    onRequestDelete(node)
                  }}
                >
                  <LuTrash2 size={15} aria-hidden="true" />
                  删除文档
                </button>
              )}
              <button
                type="button"
                className="playground-sidebar-action"
                onClick={(event) => {
                  event.currentTarget.parentElement?.hidePopover()
                  onEdit(node.id)
                }}
              >
                <LuPencil size={15} aria-hidden="true" />
                编辑文档
              </button>
              <button
                type="button"
                className="playground-sidebar-action"
                onClick={(event) => {
                  event.currentTarget.parentElement?.hidePopover()
                  onRequestSlugChange(node)
                }}
              >
                <LuLink2 size={15} aria-hidden="true" />
                自定义 Slug
              </button>
            </div>
          </>
        )}
      </div>
      {hasChildren && (
        <ul className="playground-sidebar-list playground-sidebar-children">
          {node.children.map((child) => (
            <DocumentBranch key={child.id} node={child} {...navigation} />
          ))}
        </ul>
      )}
    </li>
  )
}

export default function DocumentSidebar({ id, nodes, loading, ...navigation }: DocumentSidebarProps) {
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
              <DocumentBranch key={node.id} node={node} {...navigation} />
            ))}
          </ul>
        ) : nodes && (
          <p className="playground-sidebar-empty">暂无可打开的文档。</p>
        )}
      </div>
    </nav>
  )
}
