import type { CustomBlockAttributes, CustomContainerRenderProps } from '@dingshaohuax/md-editor'
import './memo.css'

const colors = {
  red: ['红色', '#d9413b'],
  orange: ['橙色', '#e57e23'],
  yellow: ['黄色', '#e8b424'],
  green: ['绿色', '#20985b'],
  blue: ['蓝色', '#3878df'],
  purple: ['紫色', '#9056d7'],
  pink: ['粉色', '#dd478a'],
}

export const memoTitle = (attrs: CustomBlockAttributes) => attrs.title || '便签'

export function MemoCard({ attrs, children, editable, updateAttributes }: CustomContainerRenderProps) {
  const selected = Object.hasOwn(colors, attrs.color) ? attrs.color : 'yellow'

  return (
    <div className="memo-card" data-color={selected}>
      <div className="memo-header" contentEditable={false}>
        <span className="memo-title">{memoTitle(attrs)}</span>
        {editable && (
          <div className="memo-colors" role="group" aria-label="便签颜色"
            onMouseDown={event => event.preventDefault()}>
            {Object.entries(colors).map(([color, [label, swatch]]) => (
              <button key={color} type="button" title={label} aria-label={label}
                aria-pressed={color === selected} style={{ color: swatch }}
                onClick={() => updateAttributes({ color })} />
            ))}
          </div>
        )}
      </div>
      {children}
    </div>
  )
}
