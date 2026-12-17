import { Tabs } from '@base-ui/react/tabs'
import type { Node } from '@tiptap/pm/model'
import { useContext, useLayoutEffect, useRef, useState } from 'react'
import { LuPencil, LuPin, LuPlus, LuTrash2 } from 'react-icons/lu'
import EditorDialog from '../../components/editor-dialog'
import { EditorControlsContext } from '../../components/editor-controls'
import type { TabAction } from './actions'

export type HeaderProps = {
    id: string
    tabs: Node
    selected: number
    onSelect: (index: number) => void
    onChange: (action: TabAction) => void
}

function EditTab({ title, active, onChange, onDismiss }: {
    title: string
    active: boolean
    onChange: HeaderProps['onChange']
    onDismiss: () => void
}) {
    const [name, setName] = useState<string>(title)
    const [isDefault, setDefault] = useState<boolean>(active)
    const input = useRef<HTMLInputElement>(null)

    return (
        <EditorDialog title="编辑选项卡" form initialFocusRef={input} className="md-editor-tab-dialog"
            confirmLabel="保存选项卡" confirmDisabled={!name.trim()} onDismiss={onDismiss}
            onConfirm={() => onChange({ type: 'edit', title: name, active: isDefault })}>
            <input ref={input} type="text" aria-label="选项卡名称" placeholder="选项卡名称" required
                value={name} onFocus={event => event.currentTarget.select()} onChange={event => setName(event.target.value)} />
            <label>
                <input type="checkbox" checked={isDefault} onChange={event => setDefault(event.target.checked)} />
                默认选中
            </label>
        </EditorDialog>
    )
}

export function TabHeader({ id, tabs, selected, onSelect, onChange }: HeaderProps) {
    const editable = useContext(EditorControlsContext)?.editable
    const [dialog, setDialog] = useState<'edit' | 'remove' | null>(null)
    const { title, active } = tabs.child(selected).attrs
    const list = useRef<HTMLDivElement>(null)

    function change(action: TabAction) {
        setDialog(null)
        onChange(action)
    }

    useLayoutEffect(() => {
        const bar = list.current
        const item = bar?.children[selected]
        if (!bar || !item) return
        // Only scroll the strip, never the document when opening a tab.
        const { left, right } = item.getBoundingClientRect()
        const bounds = bar.getBoundingClientRect()
        if (left < bounds.left) bar.scrollLeft += left - bounds.left
        else if (right > bounds.right) bar.scrollLeft += right - bounds.right
    }, [selected, tabs])

    return (
        <Tabs.Root value={selected} onValueChange={onSelect} className="md-editor-tab-bar">
            <Tabs.List ref={list} className="md-editor-tab-list" aria-label="选项卡" activateOnFocus>
                {tabs.children.map(({ attrs }, index) => (
                    <Tabs.Tab key={index} value={index} id={`${id}-tab-${index}`} aria-controls={`${id}-panel-${index}`}
                        title={attrs.title} onDoubleClick={() => editable && setDialog('edit')}>
                        <span>{attrs.title}</span>
                        {editable && attrs.active && <LuPin aria-hidden="true" />}
                    </Tabs.Tab>
                ))}
            </Tabs.List>
            {editable && (
                <div className="md-editor-tab-actions">
                    <button type="button" title="添加选项卡" aria-label="添加选项卡" onClick={() => onChange({ type: 'add' })}>
                        <LuPlus />
                    </button>
                    <button type="button" title="编辑选项卡" aria-label="编辑选项卡" onClick={() => setDialog('edit')}>
                        <LuPencil />
                    </button>
                    <button type="button" title="删除选项卡" aria-label="删除选项卡" disabled={tabs.childCount === 1}
                        onClick={() => setDialog('remove')}>
                        <LuTrash2 />
                    </button>
                </div>
            )}
            {editable && dialog === 'edit' && (
                <EditTab title={title} active={active} onChange={change} onDismiss={() => setDialog(null)} />
            )}
            {editable && dialog === 'remove' && (
                <EditorDialog title="删除选项卡" confirmLabel="确认删除" onDismiss={() => setDialog(null)}
                    onConfirm={() => change({ type: 'remove' })}>
                    删除「{title}」及其中的所有内容？
                </EditorDialog>
            )}
        </Tabs.Root>
    )
}
