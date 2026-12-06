import { EditorDialog } from '@dingshaohuax/md-editor'
import { useEffect, useId, useRef } from 'react'

interface DeleteDocumentDialogProps {
  document: { title: string; hasChildren: boolean }
  deleting: boolean
  error: string
  onCancel: () => void
  onConfirm: () => void
}

export default function DeleteDocumentDialog({ document, deleting, error, onCancel, onConfirm }: DeleteDocumentDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const descriptionId = useId()
  const { title, hasChildren } = document

  useEffect(() => {
    cancelRef.current?.focus()
  }, [hasChildren])

  return (
    <EditorDialog
      className="playground-dialog playground-delete-dialog"
      title="删除文档"
      aria-describedby={descriptionId}
      form
      busy={deleting}
      busyLabel="正在删除…"
      confirmLabel={hasChildren ? '一起删除' : '确认删除'}
      onConfirm={onConfirm}
      onDismiss={onCancel}
      cancelRef={cancelRef}
    >
      <div id={descriptionId}>
        <p>{hasChildren ? '当前文档下存在子文档，是否一起删除？' : `确定删除「${title}」吗？`}</p>
        <p>{hasChildren ? `删除后，「${title}」及其全部子文档无法恢复。` : '删除后无法恢复。'}</p>
      </div>
      {error && <p className="playground-dialog-error" role="alert">{error}</p>}
    </EditorDialog>
  )
}
