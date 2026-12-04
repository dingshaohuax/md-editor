import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { LuArchive, LuDownload, LuFileText, LuX } from 'react-icons/lu'
import type { DocumentExportSelection } from '../document-export'
import { findAssetReferences } from '../document-export-assets'

interface DocumentExportDialogProps {
  currentDocumentCount: number
  totalDocumentCount: number
  currentMarkdown: string | null
  onClose: () => void
  onExport: (selection: DocumentExportSelection) => Promise<void>
}

export default function DocumentExportDialog({ currentDocumentCount, totalDocumentCount, currentMarkdown, onClose, onExport }: DocumentExportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const canExportCurrent = currentDocumentCount > 0
  const [selectedScope, setSelectedScope] = useState<DocumentExportSelection['scope']>(canExportCurrent ? 'current' : 'all')
  const [wantsChildren, setWantsChildren] = useState(false)
  const [wantsAssets, setWantsAssets] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const scope = canExportCurrent ? selectedScope : 'all'
  const baseUrl = window.location.href
  const currentHasAssets = useMemo(() => (
    currentMarkdown !== null && findAssetReferences(currentMarkdown, baseUrl).length > 0
  ), [currentMarkdown, baseUrl])
  const canIncludeChildren = scope === 'current' && currentDocumentCount > 1
  const includeChildren = canIncludeChildren && wantsChildren
  const canIncludeAssets = scope === 'all' || includeChildren || currentHasAssets
  const includeAssets = canIncludeAssets && wantsAssets
  const format = scope === 'all' || includeChildren || includeAssets ? 'ZIP' : 'Markdown'
  const documentCount = scope === 'all' ? totalDocumentCount : includeChildren ? currentDocumentCount : 1

  useEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  function close() {
    dialogRef.current?.close()
    onClose()
  }

  async function submit() {
    if (exporting) return

    setExporting(true)
    setError('')
    try {
      await onExport({ scope, includeChildren, includeAssets })
      close()
    } catch (error) {
      setError(error instanceof Error ? error.message : '导出失败，请重试。')
      setExporting(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="playground-export-dialog"
      aria-labelledby={headingId}
      onCancel={(event) => {
        event.preventDefault()
        if (!exporting) close()
      }}
    >
      <form onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}>
        <div className="playground-export-body">
          <header className="playground-export-header">
            <span className="playground-export-emblem"><LuDownload size={18} aria-hidden="true" /></span>
            <h2 id={headingId}>导出文档</h2>
            <button type="button" aria-label="关闭导出弹窗" disabled={exporting} onClick={close}>
              <LuX size={18} aria-hidden="true" />
            </button>
          </header>
          <fieldset aria-label="导出范围" disabled={exporting}>
            <div className="playground-export-scopes">
              <label>
                <input
                  type="radio"
                  name="export-scope"
                  checked={scope === 'current'}
                  disabled={!canExportCurrent}
                  onChange={() => setSelectedScope('current')}
                />
                <span><LuFileText size={15} aria-hidden="true" />仅当前章节</span>
              </label>
              <label>
                <input
                  type="radio"
                  name="export-scope"
                  checked={scope === 'all'}
                  onChange={() => setSelectedScope('all')}
                />
                <span><LuArchive size={15} aria-hidden="true" />全部文档</span>
              </label>
            </div>
          </fieldset>
          {(canIncludeChildren || canIncludeAssets) && (
            <div className="playground-export-options">
              {canIncludeChildren && (
                <label>
                  <span>
                    <strong id={`${headingId}-children`}>包含子章节</strong>
                    <small id={`${headingId}-children-detail`}>导出所有下级并保留目录层级</small>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-labelledby={`${headingId}-children`}
                    aria-describedby={`${headingId}-children-detail`}
                    checked={includeChildren}
                    disabled={exporting}
                    onChange={(event) => setWantsChildren(event.currentTarget.checked)}
                  />
                  <span className="playground-export-switch" aria-hidden="true" />
                </label>
              )}
              {canIncludeAssets && (
                <label className="playground-export-assets">
                  <span>
                    <strong id={`${headingId}-assets`}>同时导出静态资源</strong>
                    <small id={`${headingId}-assets-detail`}>将引用的图片和附件打包到 assets 目录</small>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-labelledby={`${headingId}-assets`}
                    aria-describedby={`${headingId}-assets-detail`}
                    checked={includeAssets}
                    disabled={exporting}
                    onChange={(event) => setWantsAssets(event.currentTarget.checked)}
                  />
                  <span className="playground-export-switch" aria-hidden="true" />
                </label>
              )}
            </div>
          )}
          {error && <p className="playground-export-error" role="alert">{error}</p>}
        </div>
        <footer className="playground-export-footer">
          <output className="playground-export-count">{documentCount} 篇文档</output>
          <div className="playground-export-actions">
            <button type="button" disabled={exporting} onClick={close}>取消</button>
            <button type="submit" className="playground-export-confirm" disabled={exporting}>
              <LuDownload size={15} aria-hidden="true" />
              {exporting ? '正在导出…' : `导出 ${format}`}
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  )
}
