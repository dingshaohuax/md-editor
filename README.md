<h1 align="center">
  <img src="https://editor.dingshaohua.com/favicon.svg" width="30" alt="" />
  Md Editor
</h1>

<p align="center">
  <strong>适用于 React 的可视化 Markdown 编辑器</strong><br />
  支持 Mermaid 图表、LaTeX 公式和代码高亮。
</p>

<p align="center">
  <img alt="npm 版本" src="https://img.shields.io/npm/v/@dingshaohuax/md-editor?logo=npm&logoColor=white&color=cb3837" />
  <img alt="npm 包解压大小" src="https://img.shields.io/npm/unpacked-size/@dingshaohuax/md-editor?label=unpacked&color=087b56" />
  <img alt="GitHub Stars" src="https://img.shields.io/github/stars/dingshaohuax/md-editor?style=flat&logo=github&color=ac7415" />
  <img alt="近一个月的提交数" src="https://img.shields.io/github/commit-activity/m/dingshaohuax/md-editor?label=commits&color=4669aa" />
  <img alt="文档部署状态" src="https://img.shields.io/github/actions/workflow/status/dingshaohuax/md-editor/deploy-pages.yml?branch=main&label=docs&logo=githubactions&logoColor=white" />
</p>

<p align="center">
  <a href="https://editor.dingshaohua.com"><strong>在官网查看示例与文档 ↗</strong></a>
</p>

## 快速开始

需要 React `^19.3.1`，其余依赖自动安装。

```bash
pnpm add @dingshaohuax/md-editor
```

```tsx
import Editor from '@dingshaohuax/md-editor'

export default function App() {
  return <Editor defaultValue="# 第一篇文档" />
}
```

## 在 Tiptap 中使用分层全选

Md Editor 已内置 `ScopedSelectAll`。其他 Tiptap 3 编辑器可从独立入口导入扩展，该入口只加载 Tiptap 和 ProseMirror 代码。

```ts
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { ScopedSelectAll } from '@dingshaohuax/md-editor/scoped-select-all'

const editor = new Editor({
  extensions: [StarterKit, ScopedSelectAll],
})
```

按 `Ctrl+A`（macOS 用 `⌘A`）先选中当前容器的内容，再按一次向外扩大一级，直到全文。默认支持引用块和代码块。编辑器已注册表格节点时，全选顺序为当前单元格内容 → 全表单元格 → 外层容器或全文。选中所有格后按删除键会清空内容并保留网格。

在扩展列表中用 `ScopedSelectAll.configure(...)` 替换上例的 `ScopedSelectAll` 即可调整行为。

```ts
ScopedSelectAll.configure({
  containers: ['blockquote', 'codeBlock', 'callout', 'tab', 'customContainer'],
  tables: true,
  selectionClass: 'scoped-select-all',
})
```

- `containers` 会替换默认列表，填写已注册的可编辑节点名。选项卡应填写单个面板的节点名，例如 `tab`。扩展不会创建这些节点。
- `tables` 设为 `false` 时，表格全选和删除沿用编辑器原有行为。
- `selectionClass` 供宿主为整段块内容或空选区自定义高亮样式，设为 `null` 可关闭这个类名。

只读模式下，点击正文后按全选键会选中当前编辑器的全部正文。扩展仅监听编辑器内的按键。

工具栏或页面快捷键可调用 `editor.commands.selectAllInScope()`，编辑时逐级全选，只读时直接选中正文。`editor.commands.selectAll()` 仍直接选中全文。

## 核心依赖

| 功能 | 依赖 |
| --- | --- |
| Markdown 编辑 | Tiptap、Vizel |
| 流程图绘制 | Mermaid、Visimer |
| 公式输入与排版 | MathLive、KaTeX |
| 代码高亮 | lowlight、highlight.js |
