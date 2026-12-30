import { useState } from 'react'
import { parseMarkdownBlocks, serializeMarkdownBlock } from '@dingshaohuax/md-editor/markdown'
import './custom-block-demo.css'

const example = `发布计划

:::memo{#123 color="blue"}
周五前确认 **发布日期**。
:::

:::issue{#BUG-42}`

export default function MarkdownBlocksDemo() {
  const [markdown, setMarkdown] = useState(example)
  const blocks = parseMarkdownBlocks(markdown, [{ name: 'memo', content: 'markdown' }, { name: 'issue' }])

  return (
    <div className="not-content reference-demo">
      <label className="reference-input">
        <strong>Markdown 原文</strong>
        <textarea rows={7} spellCheck={false} value={markdown} onChange={event => setMarkdown(event.target.value)} />
      </label>
      <div className="reference-output">
        <strong>提取并重新生成的块（{blocks.length}）</strong>
        <pre>{blocks.length ? blocks.map(block => serializeMarkdownBlock(block)).join('\n\n') : '未找到自定义块'}</pre>
      </div>
      <details className="reference-output">
        <summary>查看解析结果和原文位置</summary>
        <pre>{JSON.stringify(blocks, null, 2)}</pre>
      </details>
    </div>
  )
}
