import { createContext, useContext, useState } from 'react'
import { LuChartNoAxesColumn, LuTicketCheck } from 'react-icons/lu'
import Editor, { insertCustomBlock, type CustomBlockDefinition } from '@dingshaohuax/md-editor'
import { memo } from './demo/memo'
import './custom-block-demo.css'

type Instance = Parameters<typeof insertCustomBlock>[0]
const Votes = createContext({ count: 0, vote: () => {} })

const memoExample = `:::memo{#001233 title="发布提醒" color="red"}
周五前确认 **发布计划**。

- 更新文档
- 检查示例
:::`

const defaultMemo: CustomBlockDefinition = { name: 'memo', label: '便签', content: 'markdown' }

export function MemoDemo({ appearance }: { appearance: 'default' | 'custom' }) {
  const [markdown, setMarkdown] = useState('')
  return (
    <div className="not-content reference-demo">
      <Editor customBlocks={[appearance === 'default' ? defaultMemo : memo]} defaultValue={memoExample}
        onCreate={({ editor }) => setMarkdown(editor.getMarkdown())}
        onUpdate={({ editor }) => setMarkdown(editor.getMarkdown())} />
      <div className="reference-output">
        <strong>导出的 Markdown</strong>
        <pre>{markdown}</pre>
      </div>
    </div>
  )
}

function Poll({ id }: { id: string }) {
  const { count, vote } = useContext(Votes)
  return (
    <div className="reference-card">
      <LuChartNoAxesColumn aria-hidden />
      <span>投票 #{id} · 优先支持批量导出</span>
      <button type="button" onClick={vote}>赞成 · {count}</button>
    </div>
  )
}

const blocks: CustomBlockDefinition[] = [
  {
    name: 'issue',
    label: '工单卡片',
    icon: <LuTicketCheck />,
    parse: line => /^:::issue\{([A-Z]+-\d+)\}$/.exec(line)?.[1] ?? null,
    serialize: id => `:::issue{${id}}`,
    create: () => 'BUG-42',
    render: ({ id, editable, remove }) => (
      <div className="reference-card">
        <LuTicketCheck aria-hidden />
        <span>{id} · 修复导出文件名乱码</span>
        {editable && <button type="button" onClick={() => remove()}>移除</button>}
      </div>
    ),
  },
  {
    name: 'poll',
    label: '投票',
    icon: <LuChartNoAxesColumn />,
    unique: true,
    parse: line => /^:::poll\{(\d+)\}$/.exec(line)?.[1] ?? /^@poll\((\d+)\)$/.exec(line)?.[1] ?? null,
    serialize: id => `:::poll{${id}}`,
    create: () => '17',
    render: ({ id }) => <Poll id={id} />,
  },
]

export default function CustomBlockDemo() {
  const [editor, setEditor] = useState<Instance | null>(null)
  const [markdown, setMarkdown] = useState('')
  const [count, setCount] = useState(0)
  const [editable, setEditable] = useState(true)
  const [message, setMessage] = useState('')

  function insert(name: string) {
    if (!editor || !editable) return
    if (!insertCustomBlock(editor, name)) setMessage('投票 #17 已在文中，每篇文章只能引用一次。')
  }

  return (
    <div className="not-content reference-demo">
      <div className="reference-tools">
        <button type="button" disabled={!editor || !editable} onClick={() => insert('issue')}>插入工单</button>
        <button type="button" disabled={!editor || !editable} onClick={() => insert('poll')}>插入投票</button>
        <button type="button" onClick={() => setEditable(value => !value)}>{editable ? '只读预览' : '继续编辑'}</button>
      </div>
      {message && <div role="status">{message}</div>}
      <Votes.Provider value={{ count, vote: () => setCount(n => n + 1) }}>
        <Editor
          customBlocks={blocks}
          editable={editable}
          defaultValue={'本周已解决\n\n:::issue{BUG-42}\n\n下周计划\n\n@poll(17)'}
          onCreate={({ editor }) => {
            setEditor(editor)
            setMarkdown(editor.getMarkdown())
          }}
          onUpdate={({ editor }) => {
            setMessage('')
            setMarkdown(editor.getMarkdown())
          }}
        />
      </Votes.Provider>
      <div className="reference-output">
        <strong>保存的 Markdown</strong>
        <pre>{markdown}</pre>
      </div>
    </div>
  )
}
