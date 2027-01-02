import { useLayoutEffect, useRef, type ComponentProps, type ReactElement, type ReactNode, type RefObject } from 'react'

type DialogParts = { header: ReactElement; actions: ReactElement }

export type EditorDialogProps = Pick<ComponentProps<'dialog'>, 'aria-describedby' | 'onCancel' | 'onKeyDownCapture'> & (
    { title: string } | { label: string }
) & {
    title?: string
    label?: string
    className?: string
    /** Additional content beside the title. */
    headerStart?: ReactNode
    /** Secondary actions before the cancel and confirm buttons. */
    footerStart?: ReactNode
    confirmLabel?: string
    destructive?: boolean
    confirmDisabled?: boolean
    busy?: boolean
    busyLabel?: string
    /** Use native form validation and Enter submission. */
    form?: boolean | { noValidate?: boolean }
    dialogRef?: RefObject<HTMLDialogElement | null>
    initialFocusRef?: RefObject<HTMLElement | null>
    cancelRef?: RefObject<HTMLButtonElement | null>
    onConfirm: () => void | Promise<void>
    onDismiss: () => void
    children: ReactNode | ((parts: DialogParts) => ReactNode)
}

/** Mount while open and unmount after dismissal or a successful confirmation. */
export default function EditorDialog({
    title, label, className, headerStart, footerStart, confirmLabel = '确定', destructive, confirmDisabled, busy, busyLabel, form,
    dialogRef, initialFocusRef, cancelRef, onConfirm, onDismiss, onCancel, onKeyDownCapture,
    'aria-describedby': describedBy, children,
}: EditorDialogProps): ReactElement {
    const internalRef = useRef<HTMLDialogElement>(null)
    const ref = dialogRef ?? internalRef

    useLayoutEffect(() => {
        const dialog = ref.current
        if (!dialog) return

        dialog.showModal()
        const initialFocus = initialFocusRef?.current ?? cancelRef?.current
        initialFocus?.focus()
        return () => dialog.close()
    }, [ref, initialFocusRef, cancelRef])

    function confirm() {
        if (!busy && !confirmDisabled) void onConfirm()
    }

    const header = (
        <header className="md-editor-dialog-header">
            {title && <h2 className="md-editor-dialog-title" title={title}>{title}</h2>}
            {headerStart}
        </header>
    )

    const actions = (
        <footer className="md-editor-dialog-actions">
            {footerStart}
            <button
                ref={cancelRef}
                type="button"
                className="md-editor-dialog-button"
                disabled={busy}
                onClick={onDismiss}
            >
                取消
            </button>
            <button
                type={form ? 'submit' : 'button'}
                className="md-editor-dialog-button md-editor-dialog-confirm"
                data-destructive={destructive || undefined}
                disabled={busy || confirmDisabled}
                onClick={form ? undefined : confirm}
            >
                <span aria-live="polite">{busy && busyLabel ? busyLabel : confirmLabel}</span>
            </button>
        </footer>
    )

    const content = typeof children === 'function' ? children({ header, actions }) : <>{header}{children}{actions}</>

    return (
        <dialog
            ref={ref}
            className={className ? `md-editor-dialog ${className}` : 'md-editor-dialog'}
            aria-label={label ?? title}
            aria-describedby={describedBy}
            closedby={busy ? 'none' : undefined}
            onCancel={(event) => {
                // File inputs also emit cancel when their picker closes without a selection.
                if (event.target !== event.currentTarget) return
                if (!busy) onCancel?.(event)
                if (event.defaultPrevented) return
                event.preventDefault()
                if (!busy) onDismiss()
            }}
            onKeyDownCapture={onKeyDownCapture}
        >
            {form ? (
                <form
                    className="md-editor-dialog-form"
                    noValidate={typeof form === 'object' && form.noValidate}
                    onSubmit={(event) => {
                        event.preventDefault()
                        confirm()
                    }}
                >
                    {content}
                </form>
            ) : content}
        </dialog>
    )
}
