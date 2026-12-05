import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { Editor, Range } from '@tiptap/react'
import type {} from '@tiptap/starter-kit' // Load the link command declarations.
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { LuCheck, LuExternalLink, LuUnlink2, LuX } from 'react-icons/lu'

export type LinkDraft = {
    doc: ProseMirrorNode
    range: Range
    href?: string
}

type Props = {
    editor: Editor
    draft: LinkDraft
    onClose: () => void
}

export default function LinkDialog({ editor, draft, onClose }: Props) {
    const dialogRef = useRef<HTMLDialogElement>(null)
    const inputRef = useRef<HTMLInputElement>(null)
    const errorId = useId()
    const [error, setError] = useState('')

    useLayoutEffect(() => {
        dialogRef.current?.showModal()
        inputRef.current?.focus()
        inputRef.current?.select()
    }, [])

    function updateLink(href: string | null) {
        if (!editor.isDestroyed && editor.isEditable && editor.state.doc === draft.doc) {
            const chain = editor.chain().setTextSelection(draft.range)
            if (href === null) chain.unsetLink().run()
            else chain.setLink({ href }).run()
        }
        dialogRef.current?.close()
    }

    function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const input = inputRef.current
        if (!input || editor.isDestroyed) return
        const href = input.value.trim()
        if (!href || !editor.can().setLink({ href })) {
            setError(href ? '链接地址无效' : '请输入链接地址')
            input.focus()
            return
        }
        updateLink(href)
    }

    const canVisit = draft.href && editor.can().setLink({ href: draft.href })

    return (
        <dialog
            ref={dialogRef}
            className="md-editor-link-dialog"
            aria-label={draft.href ? '编辑链接' : '添加链接'}
            onClose={(event) => {
                onClose()
                if (event.currentTarget.returnValue !== 'visit' && !editor.isDestroyed && editor.isEditable) {
                    editor.commands.focus()
                }
            }}
        >
            <form onSubmit={save} noValidate>
                <header className="md-editor-link-header">
                    {canVisit && (
                        <a
                            className="md-editor-link-action"
                            aria-label="打开链接"
                            title="打开链接"
                            href={draft.href}
                            target={draft.href?.startsWith('#') ? '_self' : '_blank'}
                            rel="noopener noreferrer"
                            onClick={() => dialogRef.current?.close('visit')}
                        >
                            <LuExternalLink aria-hidden="true" />
                            <span>打开</span>
                        </a>
                    )}
                    {draft.href && (
                        <button
                            type="button"
                            className="md-editor-link-action md-editor-link-remove"
                            aria-label="移除链接"
                            title="移除链接"
                            onClick={() => updateLink(null)}
                        >
                            <LuUnlink2 aria-hidden="true" />
                            <span>移除</span>
                        </button>
                    )}
                    <button
                        type="button"
                        className="md-editor-link-close"
                        aria-label="取消"
                        title="取消"
                        onClick={() => dialogRef.current?.close()}
                    >
                        <LuX aria-hidden="true" />
                    </button>
                    <button type="submit" className="md-editor-link-save" aria-label="保存" title="保存">
                        <LuCheck aria-hidden="true" />
                    </button>
                </header>
                <div className="md-editor-link-field">
                    <input
                        ref={inputRef}
                        type="text"
                        inputMode="url"
                        autoComplete="off"
                        spellCheck={false}
                        defaultValue={draft.href}
                        placeholder="https://example.com"
                        aria-label="链接地址"
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? errorId : undefined}
                        required
                        onChange={() => setError('')}
                    />
                    {error && <p id={errorId} role="alert">{error}</p>}
                </div>
            </form>
        </dialog>
    )
}
