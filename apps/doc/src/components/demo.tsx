import Editor, { getEditorScrollTarget, scrollToAnchor, type EditorOutlineItem } from '@dingshaohuax/md-editor'
import { useCallback, useEffect, useState, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import { LuSave } from 'react-icons/lu'
import OutlineMenu from './outline-menu'

type EditorCreate = NonNullable<ComponentProps<typeof Editor>['onCreate']>
type EditorInstance = Parameters<EditorCreate>[0]['editor']

const initialMarkdown = `# 编辑器使用指南

编辑文章标题时，目录会自动更新。点击目录里的任意标题，可以跳到对应章节。

## 快速开始

直接在编辑区输入内容，按 Enter 开始新的段落。行首输入井号和空格可以创建 Markdown 标题。

用鼠标选中一段文字，或把光标放在空行里，试试两种不同的浮动菜单。

### 标题级别

一级标题适合作为文章标题，二级标题用来划分章节，三级标题可以展开某个章节的细节。

比如「编辑内容」下面有几个小节。把某个小节改成二级标题，看看目录里的缩进如何变化。

## 编辑内容

选中一段文字即可打开格式工具栏。试着把这段文字设为 **粗体** 或 *斜体*。

### 移动段落

将鼠标移到段落左侧，拖动六点手柄可以调整段落顺序。点击手柄可以打开块菜单。

### 插入内容

将光标放在空白段落中，可以使用插入菜单添加标题等内容。

### 列表与引用

行首输入短横线和空格可以创建无序列表。按 Enter 添加新的一项，在空条目按 Enter 可以结束列表。

- 把相关要点放在同一个列表中。
- 用有序列表记录需要按顺序完成的步骤。

> 引用可以标记一段原话或需要单独呈现的说明。

## 组织一篇长文档

文章变长之后，读者通常会先扫一眼目录，再挑需要的章节。先把几个主要问题写成二级标题，每个章节只回答一个问题，然后再补正文和例子。

### 先写提纲

以项目交接说明为例，可以依次写「项目概览」「本地运行」「常见问题」。如果「本地运行」包括安装和启动，就把它们写成三级标题。提纲能成立，再逐段填充内容。

### 拆分过长的段落

一段介绍尽量聚焦一个话题。把前提条件、操作步骤和预期结果放在各自的段落里，读者回到这一节时能更快找到需要的信息。

#### 让标题带上具体动作

「启动本地服务」比「操作」更容易定位。把重要词放在标题前半段，目录空间比较窄时也能快速识别。

## 编写操作指南

操作指南通常按读者实际执行的顺序排列。先写准备事项，再说明具体步骤，最后告诉读者怎样确认操作成功。

### 列出准备事项

- 明确需要安装的工具和版本。
- 说明命令应在哪个目录执行。
- 提前列出要准备的配置和文件。

### 写下操作步骤

1. 打开项目工作区，确认当前分支和要修改的文件。
2. 保存改动，再启动项目的本地开发任务。
3. 打开预览页面，逐项检查内容、交互和浏览器控制台。

每一步写一个主要动作。需要补充解释时，可以用步骤后面的段落交代原因或常见结果。

### 记录验证结果

写清楚读者会看到什么。比如预览页加载后，鼠标滚动到这一段，右侧目录应高亮「记录验证结果」。点击目录里的其他条目后，能回到相应位置。

## 放入示例与参考

有些信息适合放进代码块、引用或列表。正文解释上下文，示例给出可直接对照的写法。

### 展示 Markdown 源码

代码块适合展示行首的井号、短横线等符号。下面这段示例里的标题语法会作为代码显示。

~~~markdown
## 本地预览

1. 启动开发服务。
2. 打开浏览器预览。

> 修改标题后，检查目录里的名称和缩进。
~~~

### 保留有用的引用

> 一份交接文档应该让第一次接手的人能顺着步骤跑通项目。

引用下面可以补一段自己的理解，或者注明来源。独立出引用块之后，翻阅长文档时更容易辨别哪些是引文、哪些是说明。

### 集中整理常见问题

检查文档时，试着站在第一次阅读的人角度提问。把反复出现的问题放在同一节，先给答案，再补背景和具体例子。

#### 目录如何随编辑更新

改动标题文本、级别或顺序，目录会重新显示。可以试着把这一小节改成三级标题，或使用六点手柄把它拖到其他章节。

## 检查整篇文章

写完后沿着目录读一遍，看看章节顺序是否符合预期。有些信息需要提前交代，有些细节更适合留在最后，方便按需查看。

### 检查章节之间的衔接

上一节结束时，读者应该已经具备理解下一节需要的信息。若要来回翻找前提，可以考虑调整章节顺序，或把相关解释放到同一节。

### 从目录跳到文末

用右侧目录依次点击开头、中间和末尾的章节，检查每次跳转的位置。再向上滚动几屏，对照右侧高亮是否跟随当前章节。

## 保存 Markdown

点击右上角的「保存」，或使用 Ctrl+S（Mac 上用 ⌘S），即可在浏览器控制台查看当前文章的 Markdown。

### 查看保存结果

在控制台找到「[md-editor] 保存内容」，可以查看标题、段落和行内格式对应的 Markdown。尝试改一个标题，再保存一次。
`

export default function Demo() {
  const [editor, setEditor] = useState<EditorInstance | null>(null)
  const [saveTarget, setSaveTarget] = useState<HTMLElement | null>(null)
  const [hasOutput, setHasOutput] = useState(false)
  const [outline, setOutline] = useState<EditorOutlineItem[]>([])
  const [activeAnchor, setActiveAnchor] = useState<string | null>(null)

  useEffect(() => {
    setSaveTarget(document.getElementById('playground-save-controls'))
  }, [])

  const save = useCallback(() => {
    if (!editor || editor.isDestroyed) return

    console.log('[md-editor] 保存内容', editor.getMarkdown())
    setHasOutput(true)
  }, [editor])

  useEffect(() => {
    if (!editor) return

    function handleSaveShortcut(event: KeyboardEvent) {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.isComposing ||
        event.key.toLowerCase() !== 's'
      ) return

      event.preventDefault()
      if (!event.repeat) save()
    }

    window.addEventListener('keydown', handleSaveShortcut)
    return () => window.removeEventListener('keydown', handleSaveShortcut)
  }, [editor, save])

  function handleOutlineChange(items: EditorOutlineItem[]) {
    setOutline(items)
    console.log('[md-editor] 目录', items)
  }

  function handleAnchorSelect(id: string) {
    if (editor) scrollToAnchor(editor, id)
  }

  function handleBackToTop() {
    if (editor) scrollToAnchor(editor, null)
  }

  return (
    <>
      <div className="playground-workspace">
        <div className="playground-editor">
          <Editor
            initialMarkdown={initialMarkdown}
            scrollMode="page"
            onCreate={({ editor }) => setEditor(editor)}
            onUpdate={() => setHasOutput(false)}
            onOutlineChange={handleOutlineChange}
            onActiveAnchorChange={setActiveAnchor}
          />
        </div>
        <OutlineMenu
          items={outline}
          activeId={activeAnchor}
          scrollTarget={editor ? getEditorScrollTarget(editor) : null}
          onSelect={handleAnchorSelect}
          onBackToTop={handleBackToTop}
        />
      </div>
      {saveTarget && createPortal(
        <div className="playground-save-controls">
          <span className="playground-save-status" role="status">
            {hasOutput ? '已输出' : ''}
          </span>
          <button
            type="button"
            className="playground-save-button"
            aria-keyshortcuts="Control+S Meta+S"
            disabled={!editor}
            onClick={save}
          >
            <LuSave size={16} strokeWidth={1.75} aria-hidden="true" />
            保存
          </button>
        </div>,
        saveTarget,
      )}
    </>
  )
}
