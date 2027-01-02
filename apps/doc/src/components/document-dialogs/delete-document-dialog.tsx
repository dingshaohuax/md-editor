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
      destructive
      busy={deleting}
      busyLabel="正在删除…"
      onConfirm={onConfirm}
      onDismiss={onCancel}
      cancelRef={cancelRef}
    >
      <p id={descriptionId}>要永久删除「{title}」{hasChildren && '及所有子文档'}吗？</p>
      {error && <p className="playground-dialog-error" role="alert">{error}</p>}
    </EditorDialog>
  )
}
