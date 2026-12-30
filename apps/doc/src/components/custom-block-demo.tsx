import { createContext, useContext, useState } from 'react'
import { LuChartNoAxesColumn, LuTicketCheck } from 'react-icons/lu'
import Editor, { insertCustomBlock, type CustomBlockDefinition, type CustomBlockRenderProps } from '@dingshaohuax/md-editor'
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

function Progress({ attrs, editable, updateAttributes }: CustomBlockRenderProps) {
  const value = Math.max(0, Math.min(100, Number(attrs.value) || 0))
  const next = value === 100 ? 0 : Math.min(100, value + 10)
  return (
    <div className="reference-card">
      <progress aria-label="完成进度" max={100} value={value} />
      {value}%
      {editable && (
        <button type="button" onClick={() => updateAttributes({ value: String(next) })}>
          {value === 100 ? '重置' : '+10%'}
        </button>
      )}
    </div>
  )
}

function IssueCard({ attrs, editable, updateAttributes, remove }: CustomBlockRenderProps) {
  const compact = attrs.view === 'compact'
  return (
    <div className="reference-card">
      <LuTicketCheck aria-hidden />
      <span>{attrs.id || '工单'}{!compact && ' · 修复导出文件名乱码'}</span>
      {editable && (
        <>
          <button type="button" onClick={() => updateAttributes({ view: compact ? 'full' : 'compact' })}>
            {compact ? '展开' : '精简'}
          </button>
          <button type="button" onClick={() => remove()}>移除</button>
        </>
      )}
    </div>
  )
}

function Poll({ id }: { id?: string }) {
  const { count, vote } = useContext(Votes)
  return (
    <div className="reference-card">
      <LuChartNoAxesColumn aria-hidden />
      <span>投票{id && ` #${id}`} · 优先支持批量导出</span>
      <button type="button" onClick={vote}>赞成 · {count}</button>
    </div>
  )
}

const blocks: CustomBlockDefinition[] = [
  { name: 'divider', label: '分隔线', render: () => <hr /> },
  { name: 'progress', label: '进度条', render: props => <Progress {...props} /> },
  {
    name: 'issue',
    label: '工单卡片',
    icon: <LuTicketCheck />,
    create: () => ({ id: 'BUG-42', view: 'compact' }),
    render: props => <IssueCard {...props} />,
  },
  {
    name: 'poll',
    label: '投票',
    icon: <LuChartNoAxesColumn />,
    create: () => ({ id: '17' }),
    render: ({ attrs }) => <Poll id={attrs.id} />,
  },
  {
    ...memo,
    create: () => ({ id: crypto.randomUUID(), color: 'blue' }),
    onDuplicate: attrs => ({ ...attrs, id: crypto.randomUUID() }),
  },
]

export default function CustomBlockDemo() {
  const [editor, setEditor] = useState<Instance | null>(null)
  const [markdown, setMarkdown] = useState('')
  const [count, setCount] = useState(0)
  const [editable, setEditable] = useState(true)

  return (
    <div className="not-content reference-demo">
      <div className="reference-tools">
        {blocks.map(({ name, label }) => (
          <button key={name} type="button" disabled={!editor || !editable}
            onClick={() => editor && insertCustomBlock(editor, name)}>插入{label}</button>
        ))}
        <button type="button" onClick={() => setEditable(value => !value)}>{editable ? '只读预览' : '继续编辑'}</button>
      </div>
      <Votes.Provider value={{ count, vote: () => setCount(n => n + 1) }}>
        <Editor
          customBlocks={blocks}
          editable={editable}
          defaultValue={'本周进度\n\n:::progress{value="80"}\n\n:::issue{#BUG-42 view="compact"}\n\n:::divider\n\n下周计划\n\n:::poll{#17}'}
          onCreate={({ editor }) => {
            setEditor(editor)
            setMarkdown(editor.getMarkdown())
          }}
          onUpdate={({ editor }) => setMarkdown(editor.getMarkdown())}
        />
      </Votes.Provider>
      <div className="reference-output">
        <strong>保存的 Markdown</strong>
        <pre>{markdown}</pre>
      </div>
    </div>
  )
}
