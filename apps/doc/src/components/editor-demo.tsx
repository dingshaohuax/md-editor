import { useState, type ComponentProps } from 'react'
import Editor from '@dingshaohuax/md-editor'
import './custom-block-demo.css'

type Props = Pick<ComponentProps<typeof Editor>, 'defaultValue' | 'customBlocks'>

export default function EditorDemo({ defaultValue, customBlocks }: Props) {
  const [markdown, setMarkdown] = useState('')
  return (
    <div className="not-content reference-demo">
      <Editor defaultValue={defaultValue} customBlocks={customBlocks}
        onCreate={({ editor }) => setMarkdown(editor.getMarkdown())}
        onUpdate={({ editor }) => setMarkdown(editor.getMarkdown())} />
      <div className="reference-output">
        <strong>导出的 Markdown</strong>
        <pre>{markdown}</pre>
      </div>
    </div>
  )
}
