---
title: 发布与部署
description: 把文档部署到 GitHub Pages，把组件包发布到 npm。
---

## GitHub Pages 发站点

在仓库 **Settings → Pages** 中将 **Source** 设为 **GitHub Actions**，将 **Custom domain** 设为 `editor.dingshaohua.com`。推送 `main` 后，`deploy-pages.yml` 先构建组件库，再将 `apps/doc/dist/` 部署到域名根路径。Astro 的 `site` 用于生成站点的规范 URL 和 sitemap。[GitHub Pages 自定义域名](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site#configuring-a-subdomain)

在仓库根目录构建并启动本地预览。

```bash
pnpm build
pnpm -F doc build
pnpm -F doc preview
```

打开终端显示的本地地址，访问首页 `/` 和在线演示 `/playground/`。如需在预览中加载演示文档，构建时设置 [`PUBLIC_DOCUMENTS_API_ORIGIN`](../../backend/worker/) 指向 Worker。

## npm 发组件包

1. 在目标 npm 包的 **Settings → Trusted publishing** 填实际 GitHub owner、repo 和 `publish-npm.yml`，允许 `npm publish`。新包先完成首发。[npm 首发](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages/) · [Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)
2. 改 `packages/core/package.json` 的版本。先构建，再检查包里有入口、类型和 CSS。
3. 提交并推送和版本一致的新标签。例如 `0.2.0` 对应 `v0.2.0`，工作流会校验并发布。

```bash
pnpm build
(cd packages/core && npm pack --dry-run)
```

如果同时换包名，先[同步脚本、依赖和发布校验](../workspace/#换包名时一起改)。
