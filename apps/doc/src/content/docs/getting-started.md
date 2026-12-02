---
title: 快速开始
description: 在 React 项目中使用 Markdown 编辑器，或在线试用。
---

`@dingshaohuax/md-editor` 提供 Markdown 编辑器，要求 React `^19.3.1`。组件包发布到 npm 后，可用以下命令安装。

```bash
pnpm add @dingshaohuax/md-editor
```

在支持 CSS 导入的 React 项目中，从包入口导入默认导出的 `Editor` 即可加载样式。用 `initialMarkdown` 设置编辑器的初始内容。

```tsx
import Editor from '@dingshaohuax/md-editor'

export function MarkdownEditor() {
  return <Editor initialMarkdown={'# 第一篇文档\n\n开始写作。'} />
}
```

用 `editable` 切换编辑和只读模式，默认值为 `true`。传入 `editable={false}` 进入只读模式，切换时会保留当前内容。

编辑和只读模式都支持 `![替代文字](图片地址)`。传入 `<Editor onUpload={uploadFile} />` 可开启图片上传。`uploadFile` 的类型是 `FileUploadHandler`，接收文件和 `AbortSignal`，返回 `Promise<string>`。编辑器会把返回的浏览器可访问 URL 写入 Markdown。发起请求时可透传 `signal`，让请求随编辑器取消。

启用上传后，可粘贴截图、拖入图片，或在指定块的六点菜单中选择「插入」再选「图片」。在线演示把文件上传到 File Hub R2 的 `md-editor/` 目录，使用该存储空间的「免登录操作」。[File Hub 接入说明](https://github.com/dingshaohuax/file-hub#免登录操作)

桌面端可拖动图片右下角调整宽度。移动端点选图片，选择「调整宽度」，输入像素值后点「应用」。图片会等比缩放，宽度随 Markdown 保存。

用可选的 `theme` 属性设置编辑器主题，支持 `'light'` 和 `'dark'`，默认使用日间模式。应用可以通过自己的主题状态切换编辑器主题。

```tsx
import Editor from '@dingshaohuax/md-editor'

export function MarkdownEditor({ darkMode = false }: { darkMode?: boolean }) {
  return <Editor theme={darkMode ? 'dark' : 'light'} initialMarkdown={'# 第一篇文档'} />
}
```

- [在线演示](../playground/)
- [本地运行模板](../foundation/)
