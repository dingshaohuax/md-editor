---
title: 扩展与工具
description: 在 Tiptap 中单独使用 ScopedSelectAll，用 EditorDialog 创建弹窗，通过 getEditorScrollTarget 获取编辑器的滚动容器。
---

使用默认导出的 `Editor` 时，[分层全选](../editing/#分层全选)已经启用。要把这个功能加到其他 Tiptap 编辑器里，或给自己的应用添加[弹窗](#编辑器弹窗)和[滚动监听](#滚动容器)，可以按需导入下面的扩展和工具。

## 分层全选

在 Tiptap 3 项目中，从 `@dingshaohuax/md-editor/scoped-select-all` 导入 `ScopedSelectAll`。这个独立入口只加载 Tiptap 和 ProseMirror 相关代码。下面的示例会在页面中创建一个编辑器。

```ts
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { ScopedSelectAll } from '@dingshaohuax/md-editor/scoped-select-all'

const element = document.createElement('div')
document.body.append(element)

const editor = new Editor({
  element,
  extensions: [StarterKit, ScopedSelectAll],
  content: '<blockquote><p>请在周五前确认。</p></blockquote><p>发布计划</p>',
})
```

把光标放在「请在周五前确认。」中，按 `Ctrl+A` / `⌘A` 先选中引用内容，再按一次选中全文。只读模式下，点击正文后按一次全选键即可选中当前编辑器的全部正文。

工具栏可以调用 `editor.commands.selectAllInScope()`，编辑时逐级扩大选区，只读时直接选中正文。`editor.commands.selectAll()` 仍然直接选中全文。

### 配置容器和表格

如果项目还注册了提示块和选项卡，把上例扩展列表里的 `ScopedSelectAll` 换成下面的配置。

```ts
ScopedSelectAll.configure({
  containers: ['blockquote', 'codeBlock', 'callout', 'tab'],
  tables: true,
  selectionClass: 'scoped-select-all',
})
```

<div class="parameter-table" style="--field-2: '默认值'">

| 选项 | 默认值 | 用途 |
| --- | --- | --- |
| `containers` | `['blockquote', 'codeBlock']` | 替换默认列表。填写已注册的可编辑节点名，选项卡填单个面板的节点名，例如 `tab`。 |
| `tables` | `true` | 在已注册表格的编辑器里，先选当前格的内容，再选全表单元格。此时按删除键保留网格。设为 `false` 可沿用原来的表格全选和删除行为。 |
| `selectionClass` | `'scoped-select-all'` | 为整块内容或空选区添加类名，方便自定义高亮。传 `null` 关闭。 |

</div>

扩展不会创建这些节点。Md Editor 在默认容器之外还配置了 `callout`、`tab` 和 `customContainer`。包的主入口和独立入口都导出 `ScopedSelectAll` 和类型 `ScopedSelectAllOptions`。

## 编辑器弹窗

`EditorDialog` 使用和编辑器相同的确定、取消按钮。下面的示例在点「改标题」时打开弹窗，按回车保存标题，按 `Esc` 或点「取消」放弃修改。

```tsx
import { useRef, useState } from 'react'
import { EditorDialog } from '@dingshaohuax/md-editor'

export function DocumentTitle() {
  const [title, setTitle] = useState('发布计划')
  const [open, setOpen] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  return (
    <>
      <h1>{title}</h1>
      <button type="button" onClick={() => setOpen(true)}>改标题</button>
      {open && (
        <EditorDialog
          title="修改标题"
          form
          initialFocusRef={input}
          confirmLabel="保存"
          onConfirm={() => {
            const value = input.current?.value.trim()
            if (!value) return
            setTitle(value)
            setOpen(false)
          }}
          onDismiss={() => setOpen(false)}
        >
          <input ref={input} aria-label="文档标题" defaultValue={title} required />
        </EditorDialog>
      )}
    </>
  )
}
```

**由应用控制弹窗何时关闭。** 点确定时调用 `onConfirm`，取消时调用 `onDismiss`。如果需要请求服务器，可以等保存成功后再关闭，失败时保留输入并显示错误。

| 参数 | 用途 |
| --- | --- |
| `title`、`label` | 提供可见标题，或用 `label` 为没有可见标题的弹窗命名。至少提供一个。 |
| `form` | 传 `true` 启用原生表单校验和回车提交。传 `{ noValidate: true }` 可跳过原生校验。 |
| `initialFocusRef`、`cancelRef` | 打开时优先聚焦指定控件。省略前者并传入后者时，聚焦取消按钮。 |
| `confirmLabel`、`confirmDisabled`、`destructive` | 设置确定按钮的文字、禁用状态或删除操作的警示样式。 |
| `busy`、`busyLabel` | 提交期间传入 `busy` 可禁用确定、取消和 `Esc` 关闭，并用 `busyLabel` 显示进度。 |
| `headerStart`、`footerStart` | 在标题旁或底部按钮之前添加操作。 |

完整参数类型 `EditorDialogProps` 从包的主入口导入。

## 滚动容器

要监听阅读位置，先在 `onCreate` 中调用 `getEditorScrollTarget(editor)`。使用默认的 `scrollMode="editor"` 时返回正文元素（`HTMLElement`），使用 `scrollMode="page"` 时返回所在窗口（`Window`）。编辑器已销毁或找不到对应窗口时返回 `null`。

下面的阅读页滚动超过 300 像素时显示「回到顶部」。编辑器销毁时会移除监听。

```tsx
import { useState } from 'react'
import Editor, { getEditorScrollTarget, scrollToAnchor } from '@dingshaohuax/md-editor'

type Instance = Parameters<typeof getEditorScrollTarget>[0]

export function Reader({ markdown }: { markdown: string }) {
  const [editor, setEditor] = useState<Instance | null>(null)
  const [showTop, setShowTop] = useState(false)

  return (
    <>
      <Editor
        editable={false}
        scrollMode="page"
        defaultValue={markdown}
        onCreate={({ editor }) => {
          const target = getEditorScrollTarget(editor)
          if (!target) return
          setEditor(editor)
          const update = () => {
            const top = 'scrollY' in target ? target.scrollY : target.scrollTop
            setShowTop(top > 300)
          }
          update()
          target.addEventListener('scroll', update, { passive: true })
          editor.on('destroy', () => target.removeEventListener('scroll', update))
        }}
      />
      {showTop && editor && (
        <button
          type="button"
          style={{ position: 'fixed', right: 16, bottom: 16 }}
          onClick={() => scrollToAnchor(editor, null)}
        >
          回到顶部
        </button>
      )}
    </>
  )
}
```

如果应用会切换 `scrollMode`，切换后要移除旧监听，重新获取滚动容器。只需跳转到标题时，直接给 `scrollToAnchor(editor, id)` 传入[文档目录](../editor-props/#文档目录)中的 `id` 即可。
