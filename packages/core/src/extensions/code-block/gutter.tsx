import { Popover } from '@base-ui/react/popover'
import type { Editor } from '@tiptap/react'
import { useContext, useLayoutEffect, useState } from 'react'
import { LuCircleX, LuEllipsis, LuEraser, LuFocus, LuHighlighter, LuMinus, LuPlus, LuTriangleAlert } from 'react-icons/lu'
import { EditorControlsContext } from '../../components/editor-controls'
import { diffSuffix, type CodeLineMark } from './diff'
import { canMarkLine, selectedLines, setLineDiff } from './diff-commands'

export type CodeGutterProps = {
    editor: Editor
    getPos: () => number | undefined
    body: HTMLElement
    code: HTMLElement
    language: string | null
    diffs: readonly CodeLineMark[] | null
}

const actions = {
    add: { label: '新增', Icon: LuPlus },
    remove: { label: '删除', Icon: LuMinus },
    highlight: { label: '高亮', Icon: LuHighlighter },
    focus: { label: '聚焦', Icon: LuFocus },
    warning: { label: '警告', Icon: LuTriangleAlert },
    error: { label: '错误', Icon: LuCircleX },
} satisfies Record<CodeLineMark['kind'], { label: string; Icon: typeof LuPlus }>
const kinds = Object.keys(actions) as CodeLineMark['kind'][]

export function CodeGutter({ editor, getPos, body, code, language, diffs }: CodeGutterProps) {
    const controls = useContext(EditorControlsContext)
    const editable = controls?.editable && !!diffSuffix(language, 'add')
    const [hover, setHover] = useState<number | null>(null)
    const [touch, setTouch] = useState(false)
    const [caret, setCaret] = useState<number | null>(null)
    const [menu, setMenu] = useState<number | null>(null)

    useLayoutEffect(() => {
        if (!editable) {
            setHover(null)
            setMenu(null)
            return
        }

        function point(event: PointerEvent) {
            setTouch(event.pointerType !== 'mouse')
            if (event.pointerType !== 'mouse') {
                setHover(null)
                return
            }
            if (event.buttons) return
            const rect = code.getBoundingClientRect()
            const y = event.clientY - rect.top
            const height = parseFloat(getComputedStyle(code).lineHeight)
            setHover(y >= 0 && y < rect.height ? Math.floor(y / height) : null)
        }
        function leave() { setHover(null) }
        body.addEventListener('pointermove', point)
        body.addEventListener('pointerleave', leave)
        body.addEventListener('pointerdown', point)
        return () => {
            body.removeEventListener('pointermove', point)
            body.removeEventListener('pointerleave', leave)
            body.removeEventListener('pointerdown', point)
        }
    }, [body, code, editable])

    useLayoutEffect(() => {
        if (!editable || !touch) return
        function followCaret() {
            const pos = getPos()
            const range = pos !== undefined && editor.isFocused ? selectedLines(editor.state, pos) : null
            const { head, anchor } = editor.state.selection
            setCaret(range ? (head < anchor ? range.first : range.last) : null)
            setMenu(null)
        }
        editor.on('selectionUpdate', followCaret)
        editor.on('focus', followCaret)
        editor.on('blur', followCaret)
        followCaret()
        return () => {
            editor.off('selectionUpdate', followCaret)
            editor.off('focus', followCaret)
            editor.off('blur', followCaret)
        }
    }, [editable, editor, getPos, touch])

    if (!editable && !diffs?.length) return null

    function apply(line: number, action: CodeLineMark['kind'] | 'clear') {
        setMenu(null)
        const pos = getPos()
        if (pos === undefined || !editor.isEditable || editor.view.composing) return
        const { state, view } = editor
        const selection = selectedLines(state, pos)
        const range = selection && selection.first <= line && line <= selection.last ? selection : { first: line, last: line }
        const tr = setLineDiff(state, pos, range.first, range.last, action)
        if (tr) view.dispatch(tr)
    }

    // Keep the original row under the open menu while the pointer crosses into the portal.
    const active = editable ? menu ?? (touch ? caret : hover) : null
    const current = diffs?.find(mark => mark.line === active)?.kind
    const pos = active === null || current ? undefined : getPos()
    const node = pos === undefined ? null : editor.state.doc.nodeAt(pos)

    function trigger(line: number, kind?: CodeLineMark['kind']) {
        const Icon = kind ? actions[kind].Icon : LuEllipsis
        const label = `第 ${line + 1} 行，${kind ? actions[kind].label : '设置行标记'}`
        if (!editable) return <span className="md-editor-code-sign" role="img" aria-label={label}><Icon aria-hidden /></span>
        return (
            <Popover.Trigger openOnHover delay={150} closeDelay={120} data-line={line}
                className={kind ? 'md-editor-code-sign' : 'md-editor-code-more'}
                style={kind ? undefined : { gridRow: line + 1 }} aria-label={label}>
                <Icon aria-hidden />
            </Popover.Trigger>
        )
    }

    return (
        <Popover.Root open={menu !== null} onOpenChange={(open, details) => {
            const line = details.trigger?.getAttribute('data-line')
            setMenu(open && line != null ? Number(line) : null)
        }}>
            <div className="md-editor-code-rows" onPointerDown={event => event.preventDefault()} onMouseDown={event => event.preventDefault()}>
                {diffs?.map(({ line, kind }) => (
                    <div key={line} className={`md-editor-code-diff-${kind}`} style={{ gridRow: line + 1 }}>
                        {trigger(line, kind)}
                    </div>
                ))}
                {active !== null && node && canMarkLine(node, active) && trigger(active)}
                {editable && menu !== null && (
                    <Popover.Portal container={controls.portalContainer}>
                        <Popover.Positioner positionMethod="fixed" side="top" align="start" sideOffset={6}
                            collisionPadding={8} className="md-editor-code-positioner">
                            <Popover.Popup className="md-editor-code-menu" aria-label="代码行标记" initialFocus={false} finalFocus={false}>
                                {kinds.map(kind => {
                                    const { Icon, label } = actions[kind]
                                    return (
                                        <button type="button" key={kind} data-action={kind} aria-pressed={current === kind}
                                            onClick={() => apply(menu, kind)}>
                                            <Icon aria-hidden />{label}
                                        </button>
                                    )
                                })}
                                <button type="button" data-action="clear" onClick={() => apply(menu, 'clear')}><LuEraser aria-hidden />清除</button>
                            </Popover.Popup>
                        </Popover.Positioner>
                    </Popover.Portal>
                )}
            </div>
        </Popover.Root>
    )
}
