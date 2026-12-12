import { EditorDialog } from '@dingshaohuax/md-editor'
import { useId, useState } from 'react'
import { getPlaygroundApiBaseUrl, playgroundWriteAuthorization } from '../../api'

interface DocumentAiCopyDialogProps {
  documentId: number
  onClose: () => void
  onCopied: () => void
}

export default function DocumentAiCopyDialog({ documentId, onClose, onCopied }: DocumentAiCopyDialogProps) {
  const helpId = useId()
  const [text, setText] = useState(() => {
    const baseUrl = new URL(getPlaygroundApiBaseUrl(), window.location.href).href
    const documentPath = `/documents/${documentId}`
    return [
      `接口 Base URL：${baseUrl}`,
      `当前文档 ID：${documentId}`,
      '请按我的要求操作 Markdown 文档。请求地址为 Base URL 加下方路径。',
      '',
      '请求头与写入授权：',
      'GET 不需要令牌；带 JSON 请求体时设置 Content-Type: application/json。',
      `保存标题或正文、新建子文档、设置别名、移动或删除文档时，发送 Authorization: ${playgroundWriteAuthorization}。这是 Playground 的公开演示令牌，无需配置 WRITE_TOKEN。`,
      '通用新建（POST /documents），或直接在 PATCH /documents/:id 中修改 parent_id 或 sort_order，必须从当前客户端的环境变量 WRITE_TOKEN 读取私密令牌并发送 Authorization: Bearer <WRITE_TOKEN>。未配置时请停止该操作并说明，不要要求在聊天中粘贴令牌。',
      '',
      'GET /documents · 列出文档，返回 documents，每项包含 title。',
      `GET ${documentPath} · 修改前先读取文档。请根据 document.title 和 document.content 编辑，并记下同一次响应中的 document.version。`,
      'POST /documents · 新建，提交 {"title":"标题","content":"Markdown 正文"}，可传 parent_id。新文档 ID 在 document.id。',
      `POST ${documentPath}/children · 新建子文档，无请求体。`,
      `PATCH ${documentPath} · 提交读取时的 version 和实际修改的字段。假设读到的版本是 7，只改标题提交 {"version":7,"title":"新标题"}，只改正文提交 {"version":7,"content":"完整 Markdown 正文"}。同时修改时合并为一次请求。`,
      'content 只接受字符串，不要传 null。省略 content 时，新建文档默认为空正文，更新文档保留原正文。仅在明确要求清空正文时将 content 设为 ""。',
      '标题和正文共用版本号。只有标题或正文实际变化时，服务器才将版本号加 1。保存后以响应中的 document.version 为准，不要自行递增。',
      '缺少版本或版本无效会返回 400。遇到 409 且 code 为 version_conflict 时，停止写入，重新读取并向我说明差异。不要仅替换版本号重试旧内容。',
      `DELETE ${documentPath} · 删除文档。有子文档时返回 409，加 ?recursive=true 可一并删除所有下级。`,
      `PATCH ${documentPath}/slug · 设置别名，提交 {"slug":"别名"}。`,
      `PATCH ${documentPath}/position · 移动文档，提交 {"target_id":123,"placement":"inside"}。placement 也可为 before 或 after。`,
      '',
      `保存成功后，再用 GET ${documentPath} 回读并核对修改过的字段。请求失败时，请报告 HTTP 状态码和错误信息，不要输出私密令牌。`,
      '',
      '我的修改要求：',
    ].join('\n')
  })
  const [copying, setCopying] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)

  async function copy() {
    setCopying(true)
    setCopyFailed(false)
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      setCopyFailed(true)
      setCopying(false)
      return
    }
    onCopied()
  }

  return (
    <EditorDialog
      className="playground-dialog playground-ai-copy-dialog"
      title="复制给 AI"
      aria-describedby={helpId}
      confirmLabel="复制"
      confirmDisabled={!text.trim()}
      busy={copying}
      busyLabel="正在复制…"
      onConfirm={copy}
      onDismiss={onClose}
    >
      <div className="playground-ai-copy-body">
        <p id={helpId}>在下方补充操作要求，点对号复制，再粘贴给 Codex 等 AI 客户端。</p>
        <textarea
          className="playground-ai-copy-input"
          aria-label="给 AI 的说明"
          rows={10}
          value={text}
          readOnly={copying}
          spellCheck={false}
          onChange={(event) => setText(event.currentTarget.value)}
        />
        {copyFailed && <p className="playground-dialog-error" role="alert">无法访问剪贴板，请重试或手动复制文本。</p>}
      </div>
    </EditorDialog>
  )
}
