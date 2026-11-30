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

用可选的 `theme` 属性设置编辑器主题，支持 `'light'` 和 `'dark'`，默认使用日间模式。应用可以通过自己的主题状态切换编辑器主题。

```tsx
import Editor from '@dingshaohuax/md-editor'

export function MarkdownEditor({ darkMode = false }: { darkMode?: boolean }) {
  return <Editor theme={darkMode ? 'dark' : 'light'} initialMarkdown={'# 第一篇文档'} />
}
```

- [在线演示](../playground/)
- [本地运行模板](../foundation/)
