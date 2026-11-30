import { useEffect, useId, useRef } from 'react'

interface DeleteDocumentDialogProps {
  document: { title: string; hasChildren: boolean }
  deleting: boolean
  error: string
  onCancel: () => void
  onConfirm: () => void
}

export default function DeleteDocumentDialog({ document, deleting, error, onCancel, onConfirm }: DeleteDocumentDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const headingId = useId()
  const descriptionId = useId()
  const { title, hasChildren } = document

  useEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  useEffect(() => {
    cancelRef.current?.focus()
  }, [hasChildren])

  return (
    <dialog
      ref={dialogRef}
      className="playground-delete-dialog"
      closedby={deleting ? 'none' : undefined}
      aria-labelledby={headingId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault()
        if (!deleting) onCancel()
      }}
      onClose={(event) => {
        if (deleting && event.currentTarget.isConnected) event.currentTarget.showModal()
      }}
    >
      <h2 id={headingId}>删除文档</h2>
      <div id={descriptionId}>
        <p>{hasChildren ? '当前文档下存在子文档，是否一起删除？' : `确定删除「${title}」吗？`}</p>
        <p>{hasChildren ? `删除后，「${title}」及其全部子文档无法恢复。` : '删除后无法恢复。'}</p>
      </div>
      {error && <p className="playground-delete-dialog-error" role="alert">{error}</p>}
      <div className="playground-delete-dialog-actions">
        <button ref={cancelRef} type="button" disabled={deleting} onClick={onCancel}>取消</button>
        <button type="button" className="playground-delete-dialog-confirm" disabled={deleting} onClick={onConfirm}>
          {deleting ? '正在删除…' : hasChildren ? '一起删除' : '确认删除'}
        </button>
      </div>
    </dialog>
  )
}
