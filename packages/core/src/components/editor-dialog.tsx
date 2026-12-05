import { useLayoutEffect, useRef, type ComponentProps, type ReactNode, type RefObject } from 'react'
import { LuCheck, LuX } from 'react-icons/lu'

type EditorDialogProps = Pick<ComponentProps<'dialog'>, 'onCancel' | 'onKeyDownCapture'> & {
    label: string
    className?: string
    dialogRef?: RefObject<HTMLDialogElement | null>
    initialFocusRef?: RefObject<HTMLElement | null>
    onDismiss: () => void
    children: ReactNode
}

type DialogActionsProps = {
    confirm: { label: string; disabled?: boolean } & (
        { type: 'submit'; onClick?: never } | { type?: 'button'; onClick: () => void }
    )
    onDismiss: () => void
}

export function EditorDialogActions({ confirm, onDismiss }: DialogActionsProps) {
    return (
        <div className="md-editor-dialog-actions">
            <button type="button" className="md-editor-dialog-button" aria-label="取消" title="取消" onClick={onDismiss}>
                <LuX aria-hidden="true" />
            </button>
            <button
                type={confirm.type ?? 'button'}
                className="md-editor-dialog-button md-editor-dialog-confirm"
                aria-label={confirm.label}
                title={confirm.label}
                disabled={confirm.disabled}
                onClick={confirm.onClick}
            >
                <LuCheck aria-hidden="true" />
            </button>
        </div>
    )
}

export function EditorDialogHeader({ title, children, ...actions }: DialogActionsProps & { title?: string; children?: ReactNode }) {
    return (
        <header className="md-editor-dialog-header">
            <div className="md-editor-dialog-header-start">
                {title && <h2 className="md-editor-dialog-title" title={title}>{title}</h2>}
                {children}
            </div>
            <EditorDialogActions {...actions} />
        </header>
    )
}

export default function EditorDialog({ label, className, dialogRef, initialFocusRef, onDismiss, onCancel, onKeyDownCapture, children }: EditorDialogProps) {
    const internalRef = useRef<HTMLDialogElement>(null)
    const ref = dialogRef ?? internalRef

    useLayoutEffect(() => {
        const dialog = ref.current
        if (!dialog) return

        dialog.showModal()
        initialFocusRef?.current?.focus()
        return () => dialog.close()
    }, [ref, initialFocusRef])

    return (
        <dialog
            ref={ref}
            className={className ? `md-editor-dialog ${className}` : 'md-editor-dialog'}
            aria-label={label}
            onCancel={(event) => {
                onCancel?.(event)
                if (event.defaultPrevented) return
                event.preventDefault()
                onDismiss()
            }}
            onKeyDownCapture={onKeyDownCapture}
        >
            {children}
        </dialog>
    )
}
