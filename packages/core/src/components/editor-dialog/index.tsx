import { useLayoutEffect, useRef, type ComponentProps, type ReactElement, type ReactNode, type RefObject } from 'react'
import { LuCheck, LuX } from 'react-icons/lu'

type DialogParts = { header: ReactElement; actions: ReactElement }

export type EditorDialogProps = Pick<ComponentProps<'dialog'>, 'aria-describedby' | 'onCancel' | 'onKeyDownCapture'> & (
    { title: string } | { label: string }
) & {
    title?: string
    label?: string
    className?: string
    /** Additional content beside the title. */
    headerStart?: ReactNode
    confirmLabel: string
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
    title, label, className, headerStart, confirmLabel, confirmDisabled, busy, busyLabel, form,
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

    const actionLabel = busy && busyLabel ? busyLabel : confirmLabel
    const actions = (
        <div className="md-editor-dialog-actions">
            <button
                ref={cancelRef}
                type="button"
                className="md-editor-dialog-button"
                aria-label="取消"
                title="取消"
                disabled={busy}
                onClick={onDismiss}
            >
                <LuX aria-hidden="true" />
            </button>
            <button
                type={form ? 'submit' : 'button'}
                className="md-editor-dialog-button md-editor-dialog-confirm"
                aria-label={actionLabel}
                title={actionLabel}
                disabled={busy || confirmDisabled}
                onClick={form ? undefined : confirm}
            >
                <LuCheck aria-hidden="true" />
            </button>
        </div>
    )

    const header = (
        <header className="md-editor-dialog-header">
            <div className="md-editor-dialog-header-start">
                {title && <h2 className="md-editor-dialog-title" title={title}>{title}</h2>}
                {headerStart}
                {busy && busyLabel && <span className="md-editor-dialog-status" role="status">{busyLabel}</span>}
            </div>
            {actions}
        </header>
    )

    const content = typeof children === 'function' ? children({ header, actions }) : <>{header}{children}</>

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
