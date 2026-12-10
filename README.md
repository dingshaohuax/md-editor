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
  return <Editor initialMarkdown="# 第一篇文档" />
}
```

## 核心依赖

| 功能 | 依赖 |
| --- | --- |
| Markdown 编辑 | Tiptap、Vizel |
| 流程图绘制 | Mermaid、Visimer |
| 公式输入与排版 | MathLive、KaTeX |
| 代码高亮 | lowlight、highlight.js |
