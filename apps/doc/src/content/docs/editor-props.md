---
title: 参数说明
description: 查阅 React 组件 Editor 的参数类型、默认值和回调示例，包括编辑模式、主题、文档目录与文件上传。
---

`@dingshaohuax/md-editor` 默认导出的 `Editor` 组件所有参数均为可选。首次接入可先看[快速开始](../getting-started/)。

## 基础配置

<div class="parameter-table" style="--field-2: '类型'; --field-3: '默认值'">

| 参数 | 类型 | 默认值 | 用途 |
| --- | --- | --- | --- |
| `defaultValue` | `string` | `'Hello World!'` | 初始化时载入的 Markdown。要打开空白文档，传入空字符串 `''`。 |
| `editable` | `boolean` | `true` | 传入 `false` 进入只读模式并隐藏编辑菜单。切换模式会保留当前内容。 |
| `theme` | `'light'` 或 `'dark'` | `'light'` | 设置编辑器和弹窗的浅色或深色主题。 |
| `scrollMode` | `'editor'` 或 `'page'` | `'editor'` | 固定高度的编辑区用 `'editor'` 在内部滚动。长文章用 `'page'` 随整页滚动。 |

</div>

例如，下面的阅读页跟随应用切换主题，读者可以滚动整页查看文章。

```tsx
import Editor from '@dingshaohuax/md-editor'

export function Reader({ darkMode = false }: { darkMode?: boolean }) {
  return (
    <Editor
      defaultValue={'# 旅行清单\n\n- 雨衣\n- 地图'}
      editable={false}
      theme={darkMode ? 'dark' : 'light'}
      scrollMode="page"
    />
  )
}
```

`defaultValue` 只在创建编辑器时生效。切换文章时，可以用文档 ID 作为 React 的 `key`，例如 `<Editor key={doc.id} defaultValue={doc.content} />`。切换前请先保存当前修改。

## 编辑器事件

两个回调都接收 Tiptap 事件对象，可以从中取出编辑器实例 `editor`。

<div class="parameter-table" style="--field-2: '触发时机'">

| 回调 | 触发时机 | 常见用法 |
| --- | --- | --- |
| `onCreate` | 编辑器初始化完成时 | 获取实例或读取初始正文。 |
| `onUpdate` | 文档内容发生变化时 | 用 `editor.getMarkdown()` 获取最新正文。只移动光标或切换只读模式不会触发。 |

</div>

下面的示例在编辑器下方显示最新的 Markdown 源码。需要保存到服务器时，可以把读取到的字符串交给应用的保存逻辑。

```tsx
import { useState } from 'react'
import Editor from '@dingshaohuax/md-editor'

export function Draft() {
  const [markdown, setMarkdown] = useState('')

  return (
    <>
      <Editor
        defaultValue="# 草稿"
        onCreate={({ editor }) => setMarkdown(editor.getMarkdown())}
        onUpdate={({ editor }) => setMarkdown(editor.getMarkdown())}
      />
      <pre>{markdown}</pre>
    </>
  )
}
```

## 文档目录

<div class="parameter-table" style="--field-2: '接收的值'">

| 回调 | 接收的值 | 触发时机 |
| --- | --- | --- |
| `onOutlineChange` | `EditorOutlineItem[]` | 初次生成目录以及标题列表变化时。没有有效标题时收到 `[]`。 |
| `onActiveAnchorChange` | `string` 或 `null` | 首次确定当前章节以及当前章节变化时。没有有效标题时收到 `null`。 |

</div>

每个目录项包含锚点 `id`、标题文字 `title` 和原始标题级别 `level`。例如，`## 行程安排` 对应的 `level` 为 `2`。可以用当前锚点 ID 高亮目录项，点击时调用包导出的 `scrollToAnchor(editor, id)` 跳到对应标题。传入 `null` 则回到顶部。

如果目标标题在未显示的选项卡中，跳转时会自动切到对应标签。跳转成功返回 `true`，找不到目标时返回 `false`。需要监听滚动位置时，用 [`getEditorScrollTarget(editor)`](../utilities/#滚动容器) 获取正文元素或窗口。

## 文件上传

`onUpload` 的类型为 `FileUploadHandler`，签名是 `(file: File, signal: AbortSignal) => Promise<FileUploadResult>`。配置后，用户可以拖入或粘贴本地文件。图片、音频和视频使用各自的展示方式，其他文件显示为[附件卡片](../media/#附件卡片)。阅读已保存的附件无需配置上传回调。

编辑器每次传入一个文件。将 `signal` 交给 `fetch`，编辑器取消上传时，请求也会中止。上传成功后可以直接返回浏览器可访问的地址。如果服务端重命名、压缩或转码了文件，可以一起返回处理后的文件信息。

```ts
type FileUploadResult = string | {
  url: string
  file?: Pick<File, 'name' | 'size' | 'type'>
}
```

省略 `file` 时沿用原文件信息。插入新图片时，文件名用作替代文本。插入附件时，文件名用作卡片显示名，大小和 MIME 类型保存在附件节点中，导出 Markdown 时只保留显示名和地址。

### 自定义上传错误提示

`renderUploadError(error: Error, dismiss: () => void)` 接收上传时抛出的错误实例，可以按错误类型返回不同的提示。调用 `dismiss()` 关闭当前提示。省略回调或让它返回 `null` 或 `undefined` 时，编辑器显示默认提示。

下面假设 `POST /api/upload` 接收名为 `file` 的表单字段，返回 `{ url, file }`。

```tsx
import Editor, { type FileUploadHandler } from '@dingshaohuax/md-editor'

const uploadFile: FileUploadHandler = async (file, signal) => {
  const body = new FormData()
  body.append('file', file)
  const response = await fetch('/api/upload', { method: 'POST', body, signal })
  if (!response.ok) throw new Error('文件上传失败')

  const { url, file: uploaded } = await response.json()
  if (typeof url !== 'string' || !url) throw new Error('缺少文件地址')
  return { url, file: uploaded }
}

export function AttachmentEditor() {
  return (
    <Editor
      defaultValue=""
      onUpload={uploadFile}
      renderUploadError={(error, dismiss) => (
        <div role="alert">
          {error.message}
          <button type="button" onClick={dismiss}>关闭</button>
        </div>
      )}
    />
  )
}
```

在线演示使用[文档 API](../backend/worker/#接口)直接发送文件内容，按文档 ID 存入 R2。ZIP 导入的附件则按导入批次存放。

## 自定义块

用 `customBlocks?: readonly CustomBlockDefinition[]` 为当前编辑器注册顶层块。注册项按数组顺序追加到六点菜单的「插入」列表。省略这个参数时，编辑器按普通 Markdown 读取这些标记。

两类块使用相同的[属性写法](../custom-blocks/#属性写法)。所有属性都可省略，多个块可以完全相同。`id` 是可选的字符串属性，输入时支持 `#id` 简写，导出时写为 `id="…"`。两种 `render` 都可以通过 `attrs` 读取属性，通过 `updateAttributes(patch)` 更新当前块。

**[容器块](../custom-blocks/#容器块)** 只需注册 `{ name: 'memo', label: '便签', content: 'markdown' }`。正文和属性随文档保存，`getTitle` 和 `render` 都可选。

- 省略两者时，编辑器显示[默认外观](../custom-blocks/#注册便签)，用 `label` 作标题，下方是可编辑的 Markdown 正文。
- [只修改标题](../custom-blocks/#只修改标题)时，用 `getTitle({ name, attrs })` 返回纯文本，保留默认布局和样式。
- [自定义外观和交互](../custom-blocks/#用-react-自定义外观)时，用 `render: props => <MemoCard {...props} />` 接入 React 组件。组件用 `children` 放置正文。

**[单行块](../custom-blocks/#单行块)** 只需注册 `{ name: 'divider', label: '分隔线', render: () => <hr /> }` 即可使用 `:::divider`。单行块没有 Markdown 正文。仅在自定义标记格式时需要成对提供 `parse` 和 `serialize`。

两类块都支持[新建和复制回调](../custom-blocks/#新建和复制)。`create()` 提供初始属性，`onDuplicate(attrs)` 返回副本的完整属性。省略回调时，新建使用空属性，复制保留原属性和正文。

拖拽移动时保留原属性。剪切后在原编辑器首次粘贴时，若剪切标记仍有效，也会保留原属性。撤销剪切后再粘贴则按复制处理，详见[复制和移动的区别](../custom-blocks/#复制和移动的区别)。

从包入口导入 `insertCustomBlock` 后，调用 `insertCustomBlock(editor, name, attrs?)` 插入已注册的块。显式[传入属性对象](../custom-blocks/#插入带属性的块)会跳过 `create()`。函数返回布尔值表示是否插入成功。

需要在编辑器外提取或生成自定义块时，从 [`@dingshaohuax/md-editor/markdown`](../custom-blocks/#独立处理-markdown) 导入 `parseMarkdownBlocks` 和 `serializeMarkdownBlock`。

## 自定义资源操作

`renderAssetActions(asset: EditorAsset)` 在编辑模式下为图片、音频、视频的浮动菜单和附件卡片添加操作。返回 `null` 可跳过当前资源。回调收到资源类型 `kind`（`image`、`audio`、`video` 或 `attachment`）、地址 `url`、原始 ProseMirror 节点 `node` 和 `replace` 方法。

例如，应用提供裁剪函数 `crop`，返回裁剪后的图片地址。调用 `replace(newUrl)` 只更新原节点的地址，可以撤销。如果原节点已变化或删除、编辑器变为只读或地址无效，`replace` 会返回 `false`。

```tsx
<Editor
  renderAssetActions={({ kind, url, replace }) => {
    if (kind !== 'image') return null
    return (
      <button type="button" onClick={async () => {
        const newUrl = await crop(url)
        if (!replace(newUrl)) alert('未能替换图片，请重新选择。')
      }}>裁剪</button>
    )
  }}
/>
```

## 自定义图片操作

如果应用有自己的图片库，可以单独接管下列操作。未传入对应回调时，编辑器沿用内置行为。

<div class="parameter-table" style="--field-2: '类型'">

| 回调 | 类型 | 接管的操作 |
| --- | --- | --- |
| `onImageFiles` | `(files: File[], position: number) => void` | 接收粘贴或拖入的图片。与 `onUpload` 同时配置时，这两种操作优先交给 `onImageFiles`。 |
| `onInsertImage` | `(position: number) => void` | 从块菜单插入图片时，打开应用自己的图片选择器。 |
| `onReplaceImage` | `(position: number) => void` | 替换图片时，收到原图片节点的位置。 |

</div>

`position` 表示编辑器文档中的位置，不能直接用作 Markdown 字符串下标。接管操作后，应用负责将图片插入或替换到对应位置。

## TypeScript 类型

包直接导出 `EditorTheme`、`EditorOutlineItem`、`FileUploadHandler`、`FileUploadResult` 和 `EditorAsset`。自定义块相关类型包括 `CustomBlockDefinition`、`CustomBlockAttributes`、容器块的 `CustomContainerRenderProps` 和单行块的 `CustomBlockRenderProps`。需要完整的组件参数类型或单个回调的签名时，可以从 `Editor` 推导。

```ts
import type { ComponentProps } from 'react'
import type Editor from '@dingshaohuax/md-editor'

type EditorProps = ComponentProps<typeof Editor>
type UpdateHandler = NonNullable<EditorProps['onUpdate']>
```

主入口还导出 [`EditorDialog` 和 `EditorDialogProps`](../utilities/#编辑器弹窗)，以及 [`ScopedSelectAll` 和 `ScopedSelectAllOptions`](../utilities/#分层全选)。`Editor` 已内置分层全选，无需额外注册。
