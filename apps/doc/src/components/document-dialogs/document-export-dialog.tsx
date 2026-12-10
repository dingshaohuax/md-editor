import { EditorDialog } from '@dingshaohuax/md-editor'
import { useId, useMemo, useState } from 'react'
import { LuArchive, LuFileText } from 'react-icons/lu'
import type { DocumentExportSelection } from '../../documents/export'
import { findAssetReferences } from '../../documents/asset-references'

interface DocumentExportDialogProps {
  currentDocumentCount: number
  totalDocumentCount: number
  currentMarkdown: string | null
  onClose: () => void
  onExport: (selection: DocumentExportSelection) => Promise<void>
}

export default function DocumentExportDialog({ currentDocumentCount, totalDocumentCount, currentMarkdown, onClose, onExport }: DocumentExportDialogProps) {
  const optionsId = useId()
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

  async function submit() {
    setExporting(true)
    setError('')
    try {
      await onExport({ scope, includeChildren, includeAssets })
      onClose()
    } catch (error) {
      setError(error instanceof Error ? error.message : '导出失败，请重试。')
      setExporting(false)
    }
  }

  return (
    <EditorDialog
      className="playground-dialog playground-export-dialog"
      title="导出文档"
      headerStart={!exporting && <output className="playground-export-count">{documentCount} 篇 · {format}</output>}
      form
      busy={exporting}
      busyLabel="正在导出…"
      confirmLabel={`导出 ${format}`}
      onConfirm={submit}
      onDismiss={onClose}
    >
      <div className="playground-export-body">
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
                  <strong id={`${optionsId}-children`}>包含子章节</strong>
                  <small id={`${optionsId}-children-detail`}>导出所有下级并保留目录层级</small>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-labelledby={`${optionsId}-children`}
                  aria-describedby={`${optionsId}-children-detail`}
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
                  <strong id={`${optionsId}-assets`}>同时导出静态资源</strong>
                  <small id={`${optionsId}-assets-detail`}>将引用的图片和附件打包到 assets 目录</small>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-labelledby={`${optionsId}-assets`}
                  aria-describedby={`${optionsId}-assets-detail`}
                  checked={includeAssets}
                  disabled={exporting}
                  onChange={(event) => setWantsAssets(event.currentTarget.checked)}
                />
                <span className="playground-export-switch" aria-hidden="true" />
              </label>
            )}
          </div>
        )}
        {error && <p className="playground-dialog-error" role="alert">{error}</p>}
      </div>
    </EditorDialog>
  )
}
