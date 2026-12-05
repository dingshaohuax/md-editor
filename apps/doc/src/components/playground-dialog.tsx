import { Dialog } from '@base-ui/react/dialog'
import type { ReactNode, RefObject } from 'react'
import { LuCheck, LuX } from 'react-icons/lu'

interface PlaygroundDialogProps {
  className: string
  title: string
  headerDetails?: ReactNode
  busy: boolean
  busyLabel: string
  confirmLabel: string
  onConfirm: () => void | Promise<void>
  onClose: () => void
  initialFocus?: Dialog.Popup.Props['initialFocus']
  cancelRef?: RefObject<HTMLButtonElement | null>
  children: ReactNode
}

export default function PlaygroundDialog({
  className, title, headerDetails, busy, busyLabel, confirmLabel, onConfirm, onClose, initialFocus, cancelRef, children,
}: PlaygroundDialogProps) {
  const actionLabel = busy ? busyLabel : confirmLabel

  return (
    <Dialog.Root open disablePointerDismissal onOpenChange={(open, details) => {
      if (open) return
      if (busy) details.cancel()
      else onClose()
    }}>
      <Dialog.Portal container={document.querySelector('.playground')} className="playground-dialog-layer">
        <Dialog.Backdrop className="playground-dialog-backdrop" />
        <Dialog.Popup className={`playground-dialog ${className}`} initialFocus={initialFocus ?? cancelRef}>
          <form onSubmit={(event) => {
            event.preventDefault()
            if (!busy) void onConfirm()
          }}>
            <header className="md-editor-dialog-header">
              <div className="md-editor-dialog-header-start">
                <Dialog.Title className="md-editor-dialog-title" title={title}>{title}</Dialog.Title>
                {(busy || headerDetails) && (
                  <div className="playground-dialog-detail">
                    {busy ? <span role="status">{busyLabel}</span> : headerDetails}
                  </div>
                )}
              </div>
              <div className="md-editor-dialog-actions">
                <Dialog.Close ref={cancelRef} className="md-editor-dialog-button" aria-label="取消" title="取消" disabled={busy}>
                  <LuX aria-hidden="true" />
                </Dialog.Close>
                <button type="submit" className="md-editor-dialog-button md-editor-dialog-confirm" aria-label={actionLabel} title={actionLabel} disabled={busy}>
                  <LuCheck aria-hidden="true" />
                </button>
              </div>
            </header>
            {children}
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
