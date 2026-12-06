import { useMemo } from 'react'
import { LuChevronLeft, LuChevronRight } from 'react-icons/lu'
import type { PlaygroundDocumentNode } from '../../api'
import { playgroundDocumentPath } from '../../playground-path'
import './style.css'

interface DocumentNavigationProps {
  nodes: PlaygroundDocumentNode[]
  selectedId: number
  onSelect: (id: number) => void
}

function sidebarOrder(nodes: PlaygroundDocumentNode[]): PlaygroundDocumentNode[] {
  return nodes.flatMap((node) => [node, ...sidebarOrder(node.children)])
}

export default function DocumentNavigation({ nodes, selectedId, onSelect }: DocumentNavigationProps) {
  const [previous, next] = useMemo(() => {
    const documents = sidebarOrder(nodes)
    const index = documents.findIndex((node) => node.id === selectedId)
    return index < 0 ? [] : [documents[index - 1], documents[index + 1]]
  }, [nodes, selectedId])

  if (!previous && !next) return null

  const links = [
    { node: previous, rel: 'prev', label: '上一篇', Icon: LuChevronLeft },
    { node: next, rel: 'next', label: '下一篇', Icon: LuChevronRight },
  ]

  return (
    <nav className="playground-document-nav" aria-label="相邻文档">
      {links.map(({ node, rel, label, Icon }) => node && (
        <a
          key={rel}
          rel={rel}
          className="playground-document-nav-link"
          href={playgroundDocumentPath(node.slug ?? String(node.id))}
          onClick={(event) => {
            if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
            event.preventDefault()
            onSelect(node.id)
          }}
        >
          <Icon size={18} aria-hidden="true" />
          <span className="playground-document-nav-text">
            <span className="playground-document-nav-label">{label}</span>
            <span className="playground-document-nav-title">{node.title}</span>
          </span>
        </a>
      ))}
    </nav>
  )
}
