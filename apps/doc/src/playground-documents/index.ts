type DocumentFolder = {
  type: 'folder'
  id: string
  title: string
  children: PlaygroundDocumentNode[]
}

type MarkdownDocument = {
  type: 'markdown'
  id: string
  title: string
}

export type PlaygroundDocumentNode = DocumentFolder | MarkdownDocument

const chapters = [
  {
    id: 'getting-started',
    title: '第一章 编辑入门',
    documents: [
      {
        id: 'overview',
        title: '编辑器使用指南',
        load: () => import('./getting-started/overview.md?raw'),
      },
      {
        id: 'editing',
        title: '编辑正文与格式',
        load: () => import('./getting-started/editing.md?raw'),
      },
      {
        id: 'contents',
        title: '组织文章目录',
        load: () => import('./getting-started/contents.md?raw'),
      },
    ],
  },
  {
    id: 'writing-workflow',
    title: '第二章 文档工作流',
    documents: [
      {
        id: 'navigation',
        title: '在长文中导航',
        load: () => import('./writing-workflow/navigation.md?raw'),
      },
      {
        id: 'markdown',
        title: '使用 Markdown 写作',
        load: () => import('./writing-workflow/markdown.md?raw'),
      },
      {
        id: 'workflow',
        title: '整理并保存文章',
        load: () => import('./writing-workflow/workflow.md?raw'),
      },
    ],
  },
]

export async function listPlaygroundDocuments(): Promise<PlaygroundDocumentNode[]> {
  return chapters.map(({ id, title, documents }) => ({
    type: 'folder',
    id,
    title,
    children: documents.map(({ id, title }) => ({ type: 'markdown', id, title })),
  }))
}

export async function readPlaygroundDocument(id: string): Promise<string> {
  for (const { documents } of chapters) {
    const document = documents.find((item) => item.id === id)
    if (document) return (await document.load()).default
  }

  throw new Error('找不到指定的演示文档')
}
