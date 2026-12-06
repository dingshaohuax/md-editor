import { Popover } from '@base-ui/react/popover'
import type { Editor } from '@tiptap/react'
import { VIZEL_HIGHLIGHT_COLORS, VIZEL_TEXT_COLORS, addVizelRecentColor, applyVizelColorToEditor, getVizelRecentColors } from '@vizel/core'
import { VizelColorPicker } from '@vizel/react'
import { useRef, useState, type CSSProperties, type RefObject } from 'react'
import { LuBaseline, LuHighlighter } from 'react-icons/lu'

export type TextColorKind = 'textColor' | 'highlight'

const palettes = {
    textColor: {
        label: '文字颜色',
        Icon: LuBaseline,
        none: ['inherit'],
        colors: VIZEL_TEXT_COLORS.map((entry) => entry.color === 'inherit' ? { ...entry, name: '默认文字颜色' } : entry),
    },
    highlight: {
        label: '背景色',
        Icon: LuHighlighter,
        none: ['transparent'],
        colors: VIZEL_HIGHLIGHT_COLORS.map((entry) => entry.color === 'transparent' ? { ...entry, name: '清除背景色' } : entry),
    },
}

interface Props {
    editor: Editor
    container: RefObject<HTMLDivElement | null>
    kind: TextColorKind
    value?: string
    open: boolean
    onOpenChange(open: boolean): void
}

export default function TextColorPicker({ editor, container, kind, value, open, onOpenChange }: Props) {
    const { label, Icon, colors, none } = palettes[kind]
    const [recent, setRecent] = useState<string[]>([])
    const applying = useRef(false)

    function applyColor(color: string) {
        if (editor.isDestroyed || !editor.isEditable || editor.state.selection.empty) return

        applying.current = true
        if (kind === 'textColor') {
            applyVizelColorToEditor(editor, kind, color)
        } else if (none.includes(color)) {
            editor.chain().focus().unsetMark('highlight').run()
        } else {
            editor.chain().focus().setMark('highlight', { color }).run()
            addVizelRecentColor(kind, color)
        }

        onOpenChange(false)
    }

    return (
        <Popover.Root open={open} onOpenChange={(nextOpen) => {
            if (nextOpen) {
                applying.current = false
                setRecent(getVizelRecentColors(kind))
            }
            onOpenChange(nextOpen)
        }}>
            <Popover.Trigger
                className="md-editor-color-trigger"
                aria-label={label}
                title={label}
                style={value ? { '--md-editor-selection-color': value } as CSSProperties : undefined}
            >
                <Icon aria-hidden="true" />
            </Popover.Trigger>
            <Popover.Portal container={container}>
                <Popover.Positioner className="md-editor-color-positioner" side="bottom" sideOffset={8} collisionPadding={8}>
                    <Popover.Popup className="md-editor-color-popup" aria-label={label} finalFocus={() => !applying.current}>
                        <VizelColorPicker
                            colors={colors}
                            value={value}
                            onChange={applyColor}
                            label={`${label}色板`}
                            recentColors={recent}
                            noneValues={none}
                            recentLabel="最近使用"
                            applyTitle="应用"
                            applyAriaLabel="应用自定义颜色"
                        />
                    </Popover.Popup>
                </Popover.Positioner>
            </Popover.Portal>
        </Popover.Root>
    )
}
