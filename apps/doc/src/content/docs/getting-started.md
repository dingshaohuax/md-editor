---
title: 快速开始
description: 在 React 项目中使用 Markdown 编辑器，或在线试用。
---

`@dingshaohuax/md-editor` 提供 Markdown 编辑器，要求 React `^19.3.1`。组件包发布到 npm 后，可用以下命令安装。

```bash
pnpm add @dingshaohuax/md-editor
```

在支持 CSS 导入的 React 项目中，从包入口导入默认导出的 `Editor` 即可加载样式。用 `defaultValue` 设置编辑器的初始内容。

```tsx
import Editor from '@dingshaohuax/md-editor'

export function MarkdownEditor() {
  return <Editor defaultValue={'# 第一篇文档\n\n开始写作。'} />
}
```

运行后就可以编辑「第一篇文档」了。要切换只读模式、设置深色主题或读取修改后的 Markdown，请看[参数说明](../editor-props/)。

## 相关文档

- [在线演示](../playground/)
- [使用指南](../playground-guide/)
- [编辑操作](../editing/)（块菜单、分层全选、表格和提示块）
- [图表与公式](../diagrams/)（Mermaid 画布和公式编辑器）
- <a id="插入和调整媒体" href="../media/">媒体操作</a>
- [自定义块](../custom-blocks/)（便签、工单和投票示例）
- [扩展与工具](../utilities/)（Tiptap 分层全选、弹窗和滚动容器）
- [本地运行模板](../foundation/)
