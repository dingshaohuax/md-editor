---
title: 文档站与演示
description: 知道去哪里写文档、改导航、接组件演示。
---

Astro 构建静态文档站和演示入口 `/playground/`。Starlight 提供文档侧栏和搜索。访问具体文章时，Worker 从 D1 读取已保存的标题和正文，将它们填入演示入口的 HTML，再返回文章页面。

## 加一页文档

1. 在 `apps/doc/src/content/docs/` 新增文件。例如 `components/example.mdx` 对应 `/components/example/`。
2. 填写 `title` 和 `description`。文档标题最多 6 个字，详细说明写在 `description` 中。
3. 把 `components/example` 加到 `apps/doc/astro.config.mjs` 的 `sidebar` 中对应的分组下。侧栏按配置顺序显示「产品介绍」「使用说明」和「项目基建」。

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

在仓库根目录运行 `pnpm dev` 后，从 Astro 开发服务器打开一篇文档并刷新。Astro 会把文章请求转发给本地 Worker。查看网页源代码即可看到文章标题和正文，编辑器会用页面内嵌的 Markdown 初始化。生产环境的路由配置见[部署 Worker](../../backend/worker/#部署-worker)。
