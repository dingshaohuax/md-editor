# Wiki 阅读页布局与 md-editor 同步指南

本文记录 2026-12-13 的 Wiki 布局，供后续调整 md-editor 的 `/playground` 使用。以下尺寸是同步目标，当前 Playground 仍使用原布局。

**页面最大宽度 1280px。** 宽屏保留两侧目录，变窄时先收起右侧的本文目录，再收起左侧的文档目录。首页、顶栏和阅读页共用一套外边距，切换页面时左右边缘保持对齐。

## 1. 从正文宽度推算页面宽度

下图是容器达到上限时的普通阅读和可视化编辑布局。所有数值均为 CSS 像素，按默认字号 16px 计算。

```text
                           页面 1280
┌────────────┬───────────────────────────────────┬────────────┐
│  文档目录  │             中间栏 832            │  本文目录  │
│    256     │    32  │  正文净宽 768  │  32     │    192     │
└────────────┴───────────────────────────────────┴────────────┘
```

- **正文 768px**。16px 字号下，一行大约容纳 48 个全角汉字。[W3C《中文排版需求》§7.1.1.5](https://www.w3.org/TR/clreq/#considerations_in_designing_type_area) 将 48 字作为横排正文行长的建议上限，也提示要结合字体、版式和媒介判断。这里用它估算宽屏阅读的行长，混排、标点和字距都会影响实际字数。
- **左侧 256px，右侧 192px**。左侧要容纳文档标题、层级缩进和编辑操作。试排时 200px 容易让短标题也换行。右侧只需展示当前文档的标题层级，可以更窄。
- **左右各留 32px**。正文与两侧分隔线保持距离，编辑时左边还能容纳拖拽手柄。合计 `256 + 32 + 768 + 32 + 192 = 1280`。

固定两侧目录和内边距后，1200px 容器只剩 688px 正文，1440px 则达到 928px，约 58 个汉字。选择 1280px 是为了兼顾中文段落、代码和表格。大屏多出的空间留在页面两侧。

### 同一视口下的实际比较

以下是 Chrome 中普通中文段落的实测净宽，单位为 px。对比的是页面渲染结果，各项目的主题和版本都可能影响数值。

| 浏览器视口宽度 | Wiki | [VitePress 快速开始](https://vitepress.dev/zh/guide/getting-started) | [Rspress 快速开始](https://rspress.rs/zh/guide/start/getting-started) |
| ---: | ---: | ---: | ---: |
| 1280 | 736 | 624 | 532 |
| 1440 | 768 | 688 | 692 |
| 1728 | 768 | 688 | 840 |

1440px 视口下，Wiki 的外层容器更窄，正文却更宽。比较阅读空间时，应直接量段落，避免把侧栏和内边距算进去。

## 2. 外层容器与响应式断点

顶栏内层、首页内容和阅读页使用相同的居中规则。下式中的 `100%` 取父容器可用宽度。浏览器缩放、分屏和传统滚动条都会影响实际可用空间。

```css
:root {
  --playground-page-max-width: 1280px;
  scrollbar-gutter: stable;
}

.page-width {
  width: min(calc(100% - 2rem), var(--playground-page-max-width));
  margin-inline: auto;
}
```

桌面端每侧至少留 16px。可用宽度达到 **1312px** 时，容器才达到 1280px。在 1280px 窗口里，容器实际为 1248px。原先首页按 92% 计算，每侧约留 51px，进入阅读页后缩到 16px，导致横向跳动。共用公式后，再通过 [`scrollbar-gutter: stable`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/scrollbar-gutter) 为传统滚动条预留空间，避免长短页面切换时再次偏移。

[web.dev 的响应式设计指南](https://web.dev/articles/responsive-web-design-basics#breakpoints) 建议根据内容何时需要调整来选择断点。下表中的条件按[浏览器视口宽度](https://developer.mozilla.org/zh-CN/docs/Web/CSS/Reference/At-rules/@media/width)判断。960 和 1152 是这套布局的取值，其他站点可以按内容调整。

| CSS 条件 | 默认字号下的视口 | 网格列宽 | 目录入口 |
| --- | --- | --- | --- |
| `width > 72rem` | 大于 1152px | `256px minmax(0, 1fr) 192px` | 两侧常驻 |
| `60rem <= width <= 72rem` | 960px 至 1152px，含两端 | `256px minmax(0, 1fr)` | 左侧常驻，顶栏按钮打开本文目录 |
| `width < 60rem` | 小于 960px | `minmax(0, 1fr)` | 顶栏下方的移动导航分别打开两个目录 |

**为什么两个断点相差 192px？** 在 1153px 视口下，三栏的中间栏宽 `1153 − 32 − 256 − 192 = 673px`。在 960px 视口下，两栏的中间栏宽 `960 − 32 − 256 = 672px`。两个断点相差一个右侧目录的宽度，让每次收起目录前的中间栏都能保留约 672px，含内边距。先收起右栏，方便读者继续用左栏切换文档。

单栏下，正文和移动导航用 `margin-inline: -1rem` 抵消外层留白。只读正文、首页内容和顶栏通常各留 14px。视口宽度不超过 370px 时，只有顶栏缩到每侧 6px。阅读页顶栏高 49px，单栏再加 46px 移动导航，锚点滚动和目录浮层都要避开这两行。

## 3. 同步到 Playground

页面宽度和目录由 Playground 管理。保留编辑器可嵌入任意宽度容器的能力。[Starlight 文档站](apps/doc/src/styles/custom.css) 另有自己的布局变量，单独处理。

### 先对齐网格、快照和正文

1. [playground.astro](apps/doc/src/pages/playground.astro) 已在 `.page-width` 上设置居中公式，根元素也已预留滚动条空间。将 `--playground-page-max-width` 从 `90rem` 调整为 `1280px`，把原先的弹性左栏和最大 268px 的右栏改为上表的网格。首屏快照 `.playground-snapshot` 和 React 工作区 `.playground-workspace` 共用规则。列间距设为 0，中间列保留 `min-width: 0`，避免长代码撑宽页面。
2. [demo/style.css](apps/doc/src/components/demo/style.css) 当前用 `margin-inline: -0.5rem` 借用两侧列间距。移除原有 `1rem` 列间距时，一并去掉快照文章和编辑区的这条负边距。仅单栏保留 `-1rem` 的外边距补偿。
3. [编辑器内边距](packages/core/src/components/editor/style.css) 由 `--md-editor-padding-inline` 提供。宽屏默认左 32px、右 16px。三栏时只在编辑区外层的右侧补 16px，快照文章也要实现相同的最终留白。两栏和源码模式不补。标题、骨架、正文和[上下篇导航](apps/doc/src/components/document-navigation/style.css) 应对齐，避免重复叠加内边距。
4. **保留编辑器自己的 62rem 断点。** 在不超过 992px 时，只读内边距为 14px / 14px，可编辑时为 32px / 14px，左侧给拖拽手柄留位。[源码查找替换](apps/doc/src/components/demo/source-search-panel.ts) 的 62rem 也有独立用途。只调整控制侧栏、导航和页面排版的规则，避免全局替换。

### 再拆分两个目录的交互

- [左侧文档目录](apps/doc/src/components/document-sidebar/style.css) 只在 `width < 60rem` 时变成抽屉。[右侧本文目录](apps/doc/src/components/outline-menu/style.css) 在 `width <= 72rem` 时变成浮层。同步调整 Astro 中的显示条件、遮罩和定位。两栏浮层从顶栏下方开始，单栏再让出 46px。
- [demo/index.tsx](apps/doc/src/components/demo/index.tsx) 当前只有移动导航里的本文目录入口。两栏需在顶栏提供入口，复用 `mobilePanel`。保留 `aria-controls`、`aria-expanded` 和 Esc 关闭，关闭后把焦点交还给可见的按钮。用 `matchMedia` 跟随 CSS 条件，左栏在 `width >= 60rem`、右栏在 `width > 72rem` 时恢复常驻，清掉对应浮层、遮罩和滚动锁。
- 源码模式隐藏本文目录及其入口。视口达到 60rem 时，`[data-source] > .playground-editor` 用 `grid-column: 2 / -1` 占满左栏以外的空间。单栏时只占第一列。

## 4. 验收对照

下表是 Wiki **只读模式**的参考值，单位为 px。默认字号 16px，浏览器缩放 100%，滚动条不占宽。中间栏按文章外框测量，正文净宽按 `.md-editor-content > p` 的普通段落测量。

| 视口 | 常驻目录 | 中间栏 | 正文净宽 | 核对重点 |
| ---: | --- | ---: | ---: | --- |
| 390 | 无 | 390 | 362 | 每侧只留 14px |
| 959 | 无 | 959 | 931 | 两个目录都能从移动导航打开 |
| 960 | 左 | 672 | 644 | 恰好 960px 仍显示左栏 |
| 992 | 左 | 704 | 676 | 编辑器仍用窄屏内边距 |
| 993 | 左 | 705 | 657 | 编辑器恢复桌面内边距 |
| 1152 | 左 | 864 | 816 | 本文目录从顶栏打开 |
| 1153 | 左、右 | 673 | 609 | 两侧常驻，右边补 16px |
| 1280 | 左、右 | 800 | 736 | 页面两侧各留 16px |
| 1312 | 左、右 | 832 | 768 | 容器刚好达到上限 |
| 1440 | 左、右 | 832 | 768 | 页面两侧各留 80px |

**核对时留意两处宽度变化。** 从 992px 到 993px，编辑器两侧内边距合计增加 20px，正文净宽反而减少 19px。收起目录后，正文会填满释放出的空间，因此两栏或单栏的正文可能超过三栏的 768px。

- [ ] 首屏快照切到编辑器、长短文档切换时，标题和正文左边缘稳定。
- [ ] 目录打开时来回跨过 959/960、1152/1153，遮罩能消失，键盘和页面滚动恢复正常。
- [ ] 依次切换只读、可视化编辑和源码，核对拖拽手柄、目录入口和源码跨列。
- [ ] 用长标题、长代码行和宽表格检查溢出。需要横向滚动时，滚动范围应限于内容块。

Wiki 对照文件位于同级仓库的 `wiki/frontend/src/`。外层宽度见 `style.css` 和 `components/reader-theme.css`，网格、断点及目录状态见 `pages/reader.css`、`pages/Reader.tsx` 和 `components/ReaderTools.tsx`。
