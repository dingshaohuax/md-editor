import { PointerActivationConstraints, PointerSensor } from '@dnd-kit/dom'
import { DragDropProvider, DragOverlay, useDraggable, useDroppable, type DragEndEvent, type DragMoveEvent } from '@dnd-kit/react'
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { LuCloudOff, LuEllipsisVertical, LuFilePlus, LuLink2, LuTrash2, LuUpload } from 'react-icons/lu'
import Skeleton from 'react-loading-skeleton'
import type { DocumentPlacement, PlaygroundDocumentNode } from '../../api'
import './style.css'

interface DocumentSidebarProps {
  id: string
  inert: boolean
  nodes: PlaygroundDocumentNode[] | null
  loading: boolean
  fallback?: ReactNode
  selectedId: number | null
  saveStatuses: ReadonlyMap<number, { state: string }>
  editable: boolean
  treeActionsDisabled: boolean
  importDisabled: boolean
  onSelect: (id: number) => void
  onMoveDocument: (id: number, targetId: number, placement: DocumentPlacement) => void
  onInsertChild: (parentId: number) => void
  onImportChild: (parentId: number) => void
  onRequestDelete: (node: PlaygroundDocumentNode) => void
  onRequestSlugChange: (node: PlaygroundDocumentNode) => void
}

type Point = { x: number; y: number }
type DropTarget = { targetId: number; placement: DocumentPlacement }

const sensors = [PointerSensor.configure({
  activationConstraints: (event) => event.pointerType === 'touch'
    ? [new PointerActivationConstraints.Delay({ value: 180, tolerance: 8 })]
    : [new PointerActivationConstraints.Distance({ value: 5 })],
})]

type DocumentBranchProps = Omit<DocumentSidebarProps, 'id' | 'inert' | 'nodes' | 'loading' | 'fallback' | 'onMoveDocument'> & {
  node: PlaygroundDocumentNode
  ancestors: readonly number[]
  dropTarget: DropTarget | null
  onMoveKey: (event: KeyboardEvent<HTMLButtonElement>, id: number) => void
}

function getDropTarget({ source, target }: DragMoveEvent['operation'], point: Point): DropTarget | null {
  const row = target?.element
  const entry = row?.firstElementChild
  if (!source || typeof target?.id !== 'number' || !row || !entry || !target.accepts(source)) return null

  // The library may report a shape collision after the pointer has left the row.
  if (!row.contains(row.ownerDocument.elementFromPoint(point.x, point.y))) return null
  const { top, bottom, height } = entry.getBoundingClientRect()
  const edge = Math.min(10, height / 3)
  const placement = point.y - top < edge ? 'before' : bottom - point.y < edge ? 'after' : 'inside'
  return { targetId: target.id, placement }
}

function DocumentBranch({ node, ancestors, ...navigation }: DocumentBranchProps) {
  const { selectedId, editable, treeActionsDisabled, importDisabled, dropTarget, onMoveKey,
    onSelect, onInsertChild, onImportChild, onRequestDelete, onRequestSlugChange } = navigation
  const actionsId = useId()
  const hasChildren = node.children.length > 0
  const disabled = !editable || treeActionsDisabled
  const { ref: branchRef, handleRef, isDragSource } = useDraggable({ id: node.id, data: { node }, disabled })
  const { ref: rowRef } = useDroppable({
    id: node.id,
    disabled,
    accept: (source) => typeof source.id === 'number' && source.id !== node.id && !ancestors.includes(source.id),
  })
  const placement = dropTarget?.targetId === node.id ? dropTarget.placement : undefined
  return (
    <li
      ref={branchRef}
      className="playground-sidebar-branch"
      data-dragging={isDragSource || undefined}
      data-nested-drop-after={hasChildren && placement === 'after' || undefined}
    >
      <div
        ref={rowRef}
        className="playground-sidebar-row"
        data-document-id={node.id}
        data-drop-placement={placement}
      >
        <div className="playground-sidebar-entry">
          <button
            ref={handleRef}
            type="button"
            className="playground-sidebar-link"
            aria-current={node.id === selectedId ? 'page' : undefined}
            aria-description={disabled ? undefined : '方向键上下排序、左右调整层级'}
            aria-keyshortcuts={disabled ? undefined : 'ArrowUp ArrowDown ArrowLeft ArrowRight'}
            data-draggable={!disabled || undefined}
            title={disabled ? undefined : '拖动排序，放到文档中间可设为子文档'}
            onKeyDown={disabled ? undefined : (event) => onMoveKey(event, node.id)}
            onClick={() => onSelect(node.id)}
          >
            {navigation.saveStatuses.get(node.id)?.state === 'error' && (
              <LuCloudOff size={14} className="playground-sidebar-save-error" role="img" aria-label="保存失败" />
            )}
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
                  title="插入子文档"
                  disabled={treeActionsDisabled}
                  onClick={(event) => {
                    event.currentTarget.parentElement?.hidePopover()
                    onInsertChild(node.id)
                  }}
                >
                  <LuFilePlus size={15} aria-hidden="true" />
                  插入
                </button>
                <button
                  type="button"
                  className="playground-sidebar-action"
                  title="导入子文档"
                  disabled={importDisabled}
                  onClick={(event) => {
                    event.currentTarget.parentElement?.hidePopover()
                    onImportChild(node.id)
                  }}
                >
                  <LuUpload size={15} aria-hidden="true" />
                  导入
                </button>
                <button
                  type="button"
                  className="playground-sidebar-action playground-sidebar-action-danger"
                  title="删除文档"
                  disabled={treeActionsDisabled}
                  onClick={(event) => {
                    event.currentTarget.parentElement?.hidePopover()
                    onRequestDelete(node)
                  }}
                >
                  <LuTrash2 size={15} aria-hidden="true" />
                  删除
                </button>
                <button
                  type="button"
                  className="playground-sidebar-action"
                  title="自定义链接路径"
                  disabled={treeActionsDisabled}
                  onClick={(event) => {
                    event.currentTarget.parentElement?.hidePopover()
                    onRequestSlugChange(node)
                  }}
                >
                  <LuLink2 size={15} aria-hidden="true" />
                  路径
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      {hasChildren && (
        <ul className="playground-sidebar-list playground-sidebar-children">
          {node.children.map((child) => (
            <DocumentBranch key={child.id} node={child} ancestors={[...ancestors, node.id]} {...navigation} />
          ))}
        </ul>
      )}
    </li>
  )
}

function DocumentDragPreview({ node, selectedId }: { node: PlaygroundDocumentNode; selectedId: number | null }) {
  return (
    <li>
      <div className="playground-sidebar-entry">
        <span className="playground-sidebar-link" aria-current={node.id === selectedId ? 'page' : undefined}>
          {node.title}
        </span>
      </div>
      {node.children.length > 0 && (
        <ul className="playground-sidebar-list playground-sidebar-children">
          {node.children.map((child) => <DocumentDragPreview key={child.id} node={child} selectedId={selectedId} />)}
        </ul>
      )}
    </li>
  )
}

export default function DocumentSidebar({ id, inert, nodes, loading, fallback, onMoveDocument, ...navigation }: DocumentSidebarProps) {
  const sidebarRef = useRef<HTMLElement>(null)
  const dragging = useRef(false)
  const keyboardFocus = useRef<{ id: number; button: HTMLButtonElement } | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  const canMove = navigation.editable && !navigation.treeActionsDisabled

  useLayoutEffect(() => {
    const focus = keyboardFocus.current
    if (!canMove || !focus || document.activeElement === focus.button) return
    keyboardFocus.current = null
    if (focus.button.isConnected || document.activeElement !== document.body) return

    const button = sidebarRef.current?.querySelector<HTMLButtonElement>(`[data-document-id="${focus.id}"] .playground-sidebar-link`)
    if (button) {
      button.focus({ preventScroll: true })
      keyboardFocus.current = { id: focus.id, button }
    }
  }, [canMove, nodes])

  function previewDrop(operation: DragMoveEvent['operation'], point = operation.position.current) {
    const target = getDropTarget(operation, point)
    setDropTarget((current) => current?.targetId === target?.targetId && current?.placement === target?.placement ? current : target)
  }

  function endDrag({ canceled, nativeEvent, operation }: DragEndEvent) {
    dragging.current = false
    setDropTarget(null)
    if (canceled || !canMove || typeof operation.source?.id !== 'number') return

    const point = nativeEvent instanceof MouseEvent
      ? { x: nativeEvent.clientX, y: nativeEvent.clientY }
      : operation.position.current
    const target = getDropTarget(operation, point)
    if (target) onMoveDocument(operation.source.id, target.targetId, target.placement)
  }

  function moveWithKey(event: KeyboardEvent<HTMLButtonElement>, documentId: number) {
    if (!canMove || dragging.current || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const branch = event.currentTarget.closest('li')
    let target: Element | null | undefined
    let placement: DocumentPlacement
    switch (event.key) {
      case 'ArrowUp':
        target = branch?.previousElementSibling
        placement = 'before'
        break
      case 'ArrowDown':
        target = branch?.nextElementSibling
        placement = 'after'
        break
      case 'ArrowRight':
        target = branch?.previousElementSibling
        placement = 'inside'
        break
      case 'ArrowLeft':
        target = branch?.parentElement?.closest('li')
        placement = 'after'
        break
      default: return
    }
    event.preventDefault()
    const targetId = target?.querySelector<HTMLElement>(':scope > [data-document-id]')?.dataset.documentId
    if (!targetId) return
    keyboardFocus.current = { id: documentId, button: event.currentTarget }
    onMoveDocument(documentId, Number(targetId), placement)
  }

  return (
    <DragDropProvider
      sensors={sensors}
      onDragStart={() => { dragging.current = true }}
      onDragMove={({ operation, to }) => previewDrop(operation, to)}
      onDragOver={({ operation }) => previewDrop(operation)}
      onDragEnd={endDrag}
    >
      <nav ref={sidebarRef} id={id} inert={inert} className="playground-sidebar" aria-label="文档目录" aria-busy={loading || undefined}>
        <div className="playground-sidebar-content">
          {loading ? (
            <div className="playground-navigation-skeleton" aria-hidden="true">
              <p><Skeleton width="68%" /></p>
              <p style={{ paddingInlineStart: '0.75rem' }}><Skeleton width="49%" /></p>
              <p style={{ paddingInlineStart: '0.75rem' }}><Skeleton width="57%" /></p>
              <p><Skeleton width="61%" /></p>
            </div>
          ) : !nodes ? fallback : nodes.length > 0 ? (
            <ul className="playground-sidebar-list">
              {nodes.map((node) => (
                <DocumentBranch key={node.id} node={node} ancestors={[]} {...navigation} dropTarget={dropTarget} onMoveKey={moveWithKey} />
              ))}
            </ul>
          ) : (
            <p className="playground-sidebar-empty">暂无可打开的文档。</p>
          )}
        </div>
      </nav>
      <DragOverlay className="playground-sidebar-drag-preview" dropAnimation={null}>
        {(source) => (
          <ul className="playground-sidebar-list" aria-hidden="true">
            <DocumentDragPreview node={source.data.node} selectedId={navigation.selectedId} />
          </ul>
        )}
      </DragOverlay>
    </DragDropProvider>
  )
}
