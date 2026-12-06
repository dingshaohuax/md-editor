---
title: 文档站与在线演示
description: 知道去哪里写文档、改导航、接组件演示。
---

Astro 把文档和演示打成一个静态站。Starlight 提供侧栏和搜索，React 集成负责渲染组件。

## 加一页文档

1. 在 `apps/doc/src/content/docs/` 新增文件。例如 `components/example.mdx` 对应 `/components/example/`。
2. 写好 `title` 和 `description`，再到 `apps/doc/astro.config.mjs` 的 `sidebar` 加上 `components/example`。

站点标题、中文根路径和 Rapide 主题都在 `astro.config.mjs`。文档布局样式放在 `src/styles/custom.css`。

## 演示怎么接组件

`src/pages/playground.astro` 对应 [`/playground/`](../../playground/)。它渲染 `src/components/demo/index.tsx`，后者从 `@dingshaohuax/md-editor` 导入默认导出的 `Editor`。演示组件样式在同目录的 `style.css`。`client:load` 让编辑器在浏览器中支持交互。

```astro
---
import Demo from "../components/demo";
---

<Demo client:load />
```

正文链接用相对路径，Astro 页面用 `import.meta.env.BASE_URL` 拼站内链接。本地预览和 Pages 都从根路径提供文档和演示。
