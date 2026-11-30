import { useEffect, useId, useRef, useState } from 'react'
import { playgroundDocumentPath } from '../playground-path'

interface DocumentSlugDialogProps {
  document: { id: number; title: string; slug: string | null }
  saving: boolean
  error: string
  onCancel: () => void
  onSave: (slug: string | null) => void
}

export default function DocumentSlugDialog({ document, saving, error, onCancel, onSave }: DocumentSlugDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const slugRef = useRef<HTMLInputElement>(null)
  const headingId = useId()
  const hintId = useId()
  const errorId = useId()
  const [value, setValue] = useState(document.slug ?? '')
  const slug = value.trim()
  const preview = playgroundDocumentPath(slug.normalize('NFC').toLowerCase().normalize('NFC') || String(document.id))

  useEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
    slugRef.current?.focus()
    slugRef.current?.select()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className="playground-slug-dialog"
      closedby={saving ? 'none' : undefined}
      aria-labelledby={headingId}
      onCancel={(event) => {
        event.preventDefault()
        if (!saving) onCancel()
      }}
      onClose={(event) => {
        if (saving && event.currentTarget.isConnected) event.currentTarget.showModal()
      }}
    >
      <form onSubmit={(event) => {
        event.preventDefault()
        if (!saving) onSave(slug || null)
      }}>
        <h2 id={headingId}>自定义 Slug</h2>
        <p>文档「{document.title}」</p>
        <label className="playground-slug-field">
          Slug
          <input
            ref={slugRef}
            type="text"
            value={value}
            placeholder="例如 getting-started"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={saving}
            aria-describedby={error ? `${hintId} ${errorId}` : hintId}
            aria-invalid={error ? true : undefined}
            onChange={(event) => setValue(event.currentTarget.value)}
          />
        </label>
        <div id={hintId} className="playground-slug-hint">
          <p>最多 80 个字符，支持中文、字母、数字和中间的连字符。不能全为半角数字，留空则使用文档 ID。</p>
          <p>链接预览 <code>{preview}</code></p>
        </div>
        {error && <p id={errorId} className="playground-slug-error" role="alert">{error}</p>}
        <div className="playground-slug-actions">
          <button type="button" disabled={saving} onClick={onCancel}>取消</button>
          <button type="submit" className="playground-slug-save" disabled={saving}>
            {saving ? '正在保存…' : '保存'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
