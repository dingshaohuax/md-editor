import Editor, { type EditorOutlineItem } from '@dingshaohuax/md-editor'
import { useCallback, useEffect, useState, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import { LuSave } from 'react-icons/lu'

type EditorCreate = NonNullable<ComponentProps<typeof Editor>['onCreate']>
type EditorInstance = Parameters<EditorCreate>[0]['editor']

export default function Demo() {
  const [editor, setEditor] = useState<EditorInstance | null>(null)
  const [saveTarget, setSaveTarget] = useState<HTMLElement | null>(null)
  const [hasOutput, setHasOutput] = useState(false)

  useEffect(() => {
    setSaveTarget(document.getElementById('playground-save-controls'))
  }, [])

  const save = useCallback(() => {
    if (!editor || editor.isDestroyed) return

    console.log('[md-editor] 保存内容', editor.getMarkdown())
    setHasOutput(true)
  }, [editor])

  useEffect(() => {
    if (!editor) return

    function handleSaveShortcut(event: KeyboardEvent) {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.isComposing ||
        event.key.toLowerCase() !== 's'
      ) return

      event.preventDefault()
      if (!event.repeat) save()
    }

    window.addEventListener('keydown', handleSaveShortcut)
    return () => window.removeEventListener('keydown', handleSaveShortcut)
  }, [editor, save])

  // 查看编辑器初始化和目录变化时返回的标题列表。
  function printOutline(outline: EditorOutlineItem[]) {
    console.log('[md-editor] 目录', outline)
  }

  return (
    <>
      <Editor
        initialMarkdown="Hello **World**!"
        onCreate={({ editor }) => setEditor(editor)}
        onUpdate={() => setHasOutput(false)}
        onOutlineChange={printOutline}
      />
      {saveTarget && createPortal(
        <div className="playground-save-controls">
          <span className="playground-save-status" role="status">
            {hasOutput ? '已输出' : ''}
          </span>
          <button
            type="button"
            className="playground-save-button"
            aria-keyshortcuts="Control+S Meta+S"
            disabled={!editor}
            onClick={save}
          >
            <LuSave size={16} strokeWidth={1.75} aria-hidden="true" />
            保存
          </button>
        </div>,
        saveTarget,
      )}
    </>
  )
}
