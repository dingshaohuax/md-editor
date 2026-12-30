import type { CustomBlockDefinition } from '@dingshaohuax/md-editor'
import { closeHistory } from '@tiptap/pm/history'
import { DOMSerializer } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import type { NodeViewConstructor } from '@tiptap/pm/view'
import { LuStickyNote } from 'react-icons/lu'
import './memo.css'

export const memo: CustomBlockDefinition = {
  name: 'memo',
  label: '便签',
  icon: <LuStickyNote />,
  content: 'markdown',
  getTitle: ({ attrs }) => attrs.title || '便签',
}

const colors = {
  red: ['红色', '#d9413b'],
  orange: ['橙色', '#e57e23'],
  yellow: ['黄色', '#e8b424'],
  green: ['绿色', '#20985b'],
  blue: ['蓝色', '#3878df'],
  purple: ['紫色', '#9056d7'],
  pink: ['粉色', '#dd478a'],
}

const memoView: NodeViewConstructor = (node, view, getPos) => {
  // Keep the editor's original title and editable body. Only the demo view gets buttons.
  const doc = view.dom.ownerDocument
  const rendered = DOMSerializer.renderSpec(doc, node.type.spec.toDOM!(node))
  const header = rendered.dom.querySelector('.md-editor-custom-container-header')
  if (node.attrs.kind !== memo.name || !header) return rendered

  const { attributes } = node.attrs
  const selected = Object.hasOwn(colors, attributes.color) ? attributes.color : 'yellow'
  const palette = doc.createElement('div')
  palette.className = 'memo-colors'
  palette.setAttribute('role', 'group')
  palette.setAttribute('aria-label', '便签颜色')
  palette.onmousedown = event => event.preventDefault()

  for (const [color, [label, swatch]] of Object.entries(colors)) {
    const button = doc.createElement('button')
    button.type = 'button'
    button.title = label
    button.setAttribute('aria-label', label)
    button.setAttribute('aria-pressed', String(color === selected))
    button.style.color = swatch
    button.onclick = event => {
      if (view.isDestroyed || !view.editable || color === attributes.color) return
      const pos = getPos()
      if (pos === undefined) return
      const tr = view.state.tr.setNodeAttribute(pos, 'attributes', { ...attributes, color })
      view.dispatch(closeHistory(tr))
      // Enable undo on the first click without opening the touch keyboard.
      if (event.pointerType !== 'touch' && !view.hasFocus()) view.focus()
    }
    palette.append(button)
  }
  header.append(palette)
  return { ...rendered, stopEvent: event => palette.contains(event.target as Node) }
}

export const memoColors = new Plugin({ props: { nodeViews: { customContainer: memoView } } })
