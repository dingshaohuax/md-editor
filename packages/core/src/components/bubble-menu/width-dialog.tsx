import { useRef, useState, type RefObject } from 'react'
import { readMediaWidth, type MediaWidth } from '../../extensions/media-width'
import EditorDialog from '../editor-dialog'

const widthLabels = { image: '图片宽度', audio: '音频宽度', video: '视频宽度' }
const percentages = ['25%', '50%', '75%', '100%'] as const

export type WidthKind = keyof typeof widthLabels
type WidthPreset = typeof percentages[number] | 'original'

type Props = {
    kind: WidthKind
    frame: Element | null
    savedWidth: unknown
    savedHeight: unknown
    dialogRef: RefObject<HTMLDialogElement | null>
    onApply: (width: MediaWidth | null) => string | null
    onDismiss: () => void
}

export default function WidthDialog({ kind, frame, savedWidth, savedHeight, dialogRef, onApply, onDismiss }: Props) {
    const element = frame?.querySelector(kind === 'image' ? 'img' : kind) ?? null
    const input = useRef<HTMLInputElement>(null)
    const presetButton = useRef<HTMLButtonElement>(null)
    const [applyError, setApplyError] = useState<string | null>(null)
    const label = widthLabels[kind]
    const saved = readMediaWidth(savedWidth)
    const savedPreset = percentages.find((percent) => percent === saved) ?? (saved === null && savedHeight == null ? 'original' : null)
    const [size, setSize] = useState<{ value: string; preset: WidthPreset | null }>(() => {
        const width = savedPreset === 'original' ? null : saved ?? Math.round(element?.getBoundingClientRect().width ?? 0)
        return { value: width ? String(width) : '', preset: savedPreset }
    })
    const width = readMediaWidth(size.value)
    const useOriginalSize = size.preset === 'original'

    function setWidth(value: string, preset: WidthPreset | null = null) {
        input.current?.setCustomValidity('')
        setApplyError(null)
        setSize({ value, preset })
    }

    function applyWidth() {
        if (!useOriginalSize && width === null) {
            input.current?.setCustomValidity('请输入正整数像素值，或大于 0% 且不超过 100% 的百分比。')
            input.current?.reportValidity()
            return
        }

        const error = onApply(useOriginalSize ? null : width)
        if (error) setApplyError(error)
    }

    return (
        <EditorDialog
            className="md-editor-image-width-dialog"
            title={label}
            dialogRef={dialogRef}
            initialFocusRef={savedPreset ? presetButton : input}
            form
            confirmLabel="应用"
            onConfirm={applyWidth}
            onDismiss={onDismiss}
        >
            <div className="md-editor-width-actions" role="group" aria-label="宽度预设">
                <div className="md-editor-width-presets">
                    {percentages.map((percent) => (
                        <button
                            key={percent}
                            ref={percent === savedPreset ? presetButton : undefined}
                            type="button"
                            aria-pressed={size.preset === percent}
                            onClick={() => setWidth(percent, percent)}
                        >
                            {percent}
                        </button>
                    ))}
                </div>
                <button
                    ref={savedPreset === 'original' ? presetButton : undefined}
                    type="button"
                    aria-pressed={useOriginalSize}
                    onClick={() => setWidth('', 'original')}
                >
                    原始尺寸
                </button>
            </div>
            <input
                ref={input}
                type="text"
                inputMode="decimal"
                aria-label={label}
                value={size.value}
                placeholder={useOriginalSize ? '默认宽度' : '像素或百分比'}
                required={!useOriginalSize}
                onChange={(event) => setWidth(event.currentTarget.value)}
            />
            {applyError && <p className="md-editor-width-error" role="alert">{applyError}</p>}
        </EditorDialog>
    )
}
