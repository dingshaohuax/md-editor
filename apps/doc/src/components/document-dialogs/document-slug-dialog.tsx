import { EditorDialog } from '@dingshaohuax/md-editor'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { playgroundDocumentPath } from '../../playground-path'

interface DocumentSlugDialogProps {
  document: { id: number; title: string; slug: string | null }
  saving: boolean
  error: string
  onCancel: () => void
  onSave: (slug: string | null) => void
}

export default function DocumentSlugDialog({ document, saving, error, onCancel, onSave }: DocumentSlugDialogProps) {
  const slugRef = useRef<HTMLInputElement>(null)
  const hintId = useId()
  const errorId = useId()
  const [value, setValue] = useState(document.slug ?? '')
  const slug = value.trim()
  const preview = playgroundDocumentPath(slug.normalize('NFC').toLowerCase().normalize('NFC') || String(document.id))

  useLayoutEffect(() => {
    slugRef.current?.select()
  }, [])

  return (
    <EditorDialog
      className="playground-dialog playground-slug-dialog"
      title={document.title}
      form
      busy={saving}
      busyLabel="正在保存…"
      confirmLabel="保存"
      onConfirm={() => onSave(slug || null)}
      onDismiss={onCancel}
      initialFocusRef={slugRef}
    >
      <input
        ref={slugRef}
        className="playground-slug-input"
        type="text"
        value={value}
        placeholder="例如 getting-started"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        disabled={saving}
        aria-label="Slug"
        aria-describedby={error ? `${hintId} ${errorId}` : hintId}
        aria-invalid={error ? true : undefined}
        onChange={(event) => setValue(event.currentTarget.value)}
      />
      <p id={hintId} className="playground-slug-hint">最多 80 个字符，支持中文、字母、数字和中间的连字符。不能全为半角数字，留空则使用文档 ID。</p>
      <div className="playground-slug-preview">
        <span>链接预览</span>
        <code>{preview}</code>
      </div>
      {error && <p id={errorId} className="playground-dialog-error" role="alert">{error}</p>}
    </EditorDialog>
  )
}
