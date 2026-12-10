# Md Editor

Md Editor 是一款基于 React 和 Tiptap 的可视化 Markdown 编辑器。你可以在正文里绘制 Mermaid 流程图、编辑 LaTeX 公式，也可以插入高亮代码块、表格、任务清单、图片和音视频。

[打开在线编辑器](https://editor.dingshaohua.com/playground/) · [使用指南](https://editor.dingshaohua.com/playground-guide/) · [文档首页](https://editor.dingshaohua.com/)

打开在线编辑器（Playground），选一篇文档，点「编辑」即可开始写作。

- **编辑正文**时可以随时切换到「源码」，用正则表达式查找和替换。标题和正文会自动保存。
- **整理文档**时可以拖动章节调整目录层级。导入支持 Markdown 和 ZIP，导出时可以把文档和附件一起打包。
- **分享某一节**时，先在「本文目录」里点选标题，再复制地址栏里的链接。读者打开链接就能跳到该节。

## 本地开发

使用 Node.js 24 和 [package.json](package.json) 指定的 pnpm 版本。以下命令都在仓库根目录运行。

```bash
pnpm install
```

### 只预览文档站

预览文档无需登录 Cloudflare。先构建组件库，再启动 Astro 文档站。

```bash
pnpm build
pnpm -F doc astro dev --background
```

用 `pnpm -F doc astro dev status` 查看访问地址，用 `pnpm -F doc astro dev stop` 停止服务。

### 联调 Playground 和文档 API

**本地 Worker 会写入远程数据。** 文档保存在 D1 数据库 `one-db`，附件上传到 R2 存储桶 `file-hub`。

使用有这两项资源访问权限的 Cloudflare 账号，首次运行前在 Workers & Pages 注册账号的 [`workers.dev` 子域名](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/#configure-workersdev)。

```bash
pnpm wrangler:login
pnpm dev
```

`pnpm dev`（或 `npm run dev`）会先构建组件库，再同时启动组件监听、文档站和 Worker。打开终端显示的文档站地址，访问 `/playground/`。Astro 会将文档请求转发到本地 Worker，默认地址为 `http://localhost:8787`。[文档 API 与写入授权](https://editor.dingshaohua.com/backend/worker/)

## 在 React 项目中使用

组件要求 React `^19.3.1`，构建工具需支持导入 CSS。在本仓库安装依赖后，运行以下命令生成本地安装包。

```bash
pnpm build
pnpm -F @dingshaohuax/md-editor pack --out dist/md-editor.tgz
```

把 `dist/md-editor.tgz` 复制到目标项目根目录，在该目录运行 `pnpm add ./md-editor.tgz`。从包入口导入 `Editor` 时会自动加载样式。

```tsx
import Editor from '@dingshaohuax/md-editor'

export default function App() {
  return (
    <Editor
      initialMarkdown={'# 写作清单\n\n- [ ] 整理提纲'}
      onUpdate={({ editor }) => console.log(editor.getMarkdown())}
    />
  )
}
```

`initialMarkdown` 只在初始化时生效。正文变化时，在 `onUpdate` 中用 `editor.getMarkdown()` 读取最新内容，交给应用保存。要启用只读模式、切换主题或接入文件上传，见 [Editor 参数说明](https://editor.dingshaohua.com/editor-props/)。

## 构建与测试

| 目标 | 在仓库根目录运行 |
| --- | --- |
| 构建 [React 组件](packages/core/) | `pnpm build` |
| 构建 [文档站和 Playground](apps/doc/) | 先运行 `pnpm build`，再运行 `pnpm -F doc build` |
| 测试组件 | `pnpm -F @dingshaohuax/md-editor test` |
| 测试 [Worker](apps/worker/) | `pnpm -F md-editor-worker test` |
| 检查 Worker 类型 | `pnpm -F md-editor-worker typecheck` |
