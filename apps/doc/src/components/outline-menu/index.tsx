import type { EditorOutlineItem } from '@dingshaohuax/md-editor'
import { useEffect, useRef, useState } from 'react'
import { LuCircleChevronUp } from 'react-icons/lu'
import Skeleton from 'react-loading-skeleton'
import './style.css'

export type PlaygroundOutlineItem = EditorOutlineItem & { fragment: string }

export function withOutlineFragments(items: EditorOutlineItem[]): PlaygroundOutlineItem[] {
  const usedFragments = new Set<string>()
  const nextSuffix = new Map<string, number>()

  return items.map((item) => {
    const text = item.title.normalize('NFC').toLowerCase().normalize('NFC')
    const base = text.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu)?.join('-') ?? 'section'
    let fragment = base
    let suffix = nextSuffix.get(base) ?? 2
    while (usedFragments.has(fragment)) {
      fragment = `${base}-${suffix}`
      suffix += 1
    }
    usedFragments.add(fragment)
    nextSuffix.set(base, suffix)
    return { ...item, fragment }
  })
}

interface OutlineMenuProps {
  id: string
  items: PlaygroundOutlineItem[]
  activeId: string | null
  loading: boolean
  showSkeleton: boolean
  scrollTarget: HTMLElement | Window | null
  mobileOpen: boolean
  onSelect: (id: string) => void
  onBackToTop: () => void
}

export function OutlineProgress({ scrollTarget }: { scrollTarget: HTMLElement | Window | null }) {
  const icon = useRef<SVGSVGElement>(null)
  const [visible, setVisible] = useState(false)
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    if (!icon.current) return
    // 跟随 CSS 控制的图标显隐，避免重复维护布局断点。
    const observer = new ResizeObserver(([entry]) => setVisible(entry.contentRect.width > 0))
    observer.observe(icon.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!visible || !scrollTarget) return
    const scrollElement = 'document' in scrollTarget ? scrollTarget.document.scrollingElement : scrollTarget
    if (!scrollElement) return

    const updateProgress = () => {
      const range = scrollElement.scrollHeight - scrollElement.clientHeight
      const percent = range > 0 ? Math.round(scrollElement.scrollTop / range * 100) : 0
      setProgress(Math.max(0, Math.min(100, percent)))
    }

    updateProgress()
    scrollTarget.addEventListener('scroll', updateProgress, { passive: true })
    const observer = new ResizeObserver(updateProgress)
    observer.observe('document' in scrollTarget ? scrollTarget.document.body : scrollElement)
    window.addEventListener('resize', updateProgress)
    return () => {
      observer.disconnect()
      scrollTarget.removeEventListener('scroll', updateProgress)
      window.removeEventListener('resize', updateProgress)
    }
  }, [visible, scrollTarget])

  return (
    <svg
      ref={icon}
      className="playground-outline-progress"
      viewBox="0 0 14 14"
      fill="none"
      strokeWidth="2"
      aria-hidden="true"
      focusable="false"
    >
      {progress < 100 && (
        <circle cx="7" cy="7" r="6" stroke="var(--playground-divider)" />
      )}
      {progress > 0 && (
        <circle
          cx="7"
          cy="7"
          r="6"
          stroke="var(--playground-progress)"
          strokeLinecap="round"
          pathLength="100"
          strokeDasharray={progress < 100 ? `${progress} 100` : undefined}
          transform="rotate(-90 7 7)"
        />
      )}
    </svg>
  )
}

export default function OutlineMenu({
  id,
  items,
  activeId,
  loading,
  showSkeleton,
  scrollTarget,
  mobileOpen,
  onSelect,
  onBackToTop,
}: OutlineMenuProps) {
  const listRef = useRef<HTMLUListElement>(null)
  const firstLevel = items.reduce((level, item) => Math.min(level, item.level), 6)

  useEffect(() => {
    const list = listRef.current
    const current = list?.querySelector('[aria-current="location"]')
    if (!list || !current) return

    // Keep the current item visible by scrolling the directory alone.
    const listBounds = list.getBoundingClientRect()
    const itemBounds = current.getBoundingClientRect()
    if (itemBounds.top < listBounds.top) {
      list.scrollTop += itemBounds.top - listBounds.top
    } else if (itemBounds.bottom > listBounds.bottom) {
      list.scrollTop += itemBounds.bottom - listBounds.bottom
    }
  }, [activeId, items, mobileOpen])

  return (
    <nav id={id} className="playground-outline" aria-label="本文目录" aria-busy={loading || undefined}>
      <h2 className="playground-outline-title">
        目录
        <OutlineProgress scrollTarget={scrollTarget} />
      </h2>
      {showSkeleton ? (
        <div className="playground-navigation-skeleton" aria-hidden="true">
          <p><Skeleton width="72%" /></p>
          <p><Skeleton width="56%" /></p>
          <p><Skeleton width="64%" /></p>
        </div>
      ) : items.length > 0 ? (
        <ul className="playground-outline-list" ref={listRef}>
          {items.map(({ id, title, level, fragment }) => (
            <li key={id}>
              <a
                href={loading ? undefined : `#${encodeURIComponent(fragment)}`}
                className="playground-outline-item"
                aria-current={id === activeId ? 'location' : undefined}
                aria-disabled={loading || undefined}
                style={{ paddingInlineStart: `${(level - firstLevel) * 12}px` }}
                onClick={(event) => {
                  if (loading || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
                  event.preventDefault()
                  onSelect(id)
                }}
              >
                {title}
              </a>
            </li>
          ))}
        </ul>
      ) : scrollTarget && (
        <p className="playground-outline-empty">添加标题后，目录会显示在这里。</p>
      )}
      <hr className="playground-outline-divider" />
      <button type="button" className="playground-outline-top" disabled={!scrollTarget} onClick={onBackToTop}>
        <LuCircleChevronUp size={16} strokeWidth={2} aria-hidden="true" />
        回到顶部
      </button>
    </nav>
  )
}
