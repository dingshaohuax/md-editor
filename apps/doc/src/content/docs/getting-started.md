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

编辑和只读模式都支持 `![替代文字](图片地址)`。在编辑模式下，打开指定块的六点菜单，选择「插入 → 图片」。在弹窗中填写「图片地址」，再点击右上角带勾号的「插入」按钮。编辑器会直接引用该地址，此功能无需配置 `onUpload`。

传入 `<Editor onUpload={uploadFile} />` 后，可点击图片地址下方的「上传」选择本地图片，也可直接粘贴截图或拖入图片。`uploadFile` 的类型是 `FileUploadHandler`，接收文件和 `AbortSignal`，返回 `Promise<string>`。编辑器会把返回的浏览器可访问 URL 写入 Markdown。发起请求时可透传 `signal`，让请求随编辑器取消。在线演示通过[文档 API](../backend/worker/)上传到 File Hub 的 R2 存储桶。编辑器上传按文档 ID 归类，ZIP 导入的附件按导入批次归类。

点选已有图片并点击「替换」，「替换图片」弹窗会显示当前地址。修改地址后，点击右上角带勾号的「保存」按钮，无需配置 `onUpload`。启用上传后，也可以点击地址下方的「上传」选择本地图片，上传成功后会自动替换。

点选图片并打开「宽度」，输入像素值后点「应用」。桌面端也可以拖动图片右侧中间的手柄调整宽度。图片会等比缩放，宽度随 Markdown 保存。

在六点菜单中选择「插入 → 音频」或「插入 → 视频」，填入可直接播放的文件地址。传入 `onUpload` 后，也可以选择本地音频或视频文件，上传成功后会自动插入。播放器和图片一样可以与同一段落或列表项中的文字并排显示。需要播放器独占一行时，可在播放器前后换行。点选播放器后会显示选中边框，可以在浮动菜单中替换或删除。播放器在编辑和只读模式下都可用，地址随 Markdown 中的 `<audio>` 或 `<video>` 标签保存。

点选音频或视频后，可以在浮动菜单中选择「宽度」，输入像素值并点击「应用」。桌面端也可以拖动播放器右侧中间的手柄。音频调整宽度，视频等比缩放，播放器宽度会随 Markdown 保存。

桌面端把鼠标移到图片、音频或视频上，就能打开包含「替换」「宽度」「删除」的浮动菜单。触屏端可点选媒体打开同一个菜单。

图片和音视频的宽度弹窗都提供 25%、50%、75% 和 100% 快捷选项。应用后会以 `width="25%"` 这样的形式保存，显示宽度随容器变化。也可以手动输入像素或百分比。选择「原始尺寸」并应用会清除保存的宽度和高度，恢复默认显示。

用可选的 `theme` 属性设置编辑器主题，支持 `'light'` 和 `'dark'`，默认使用日间模式。应用可以通过自己的主题状态切换编辑器主题。

```tsx
import Editor from '@dingshaohuax/md-editor'

export function MarkdownEditor({ darkMode = false }: { darkMode?: boolean }) {
  return <Editor theme={darkMode ? 'dark' : 'light'} initialMarkdown={'# 第一篇文档'} />
}
```

- [在线演示](../playground/)
- [在线演示使用指南](../playground-guide/)
- [本地运行模板](../foundation/)
