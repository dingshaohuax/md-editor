import { useEffect, useState } from 'react'
import { LuCheck, LuCircleAlert, LuCopy } from 'react-icons/lu'

type CodeCopyButtonProps = {
    readCode: () => string
    label?: string
}

export default function CodeCopyButton({ readCode, label = '复制代码' }: CodeCopyButtonProps) {
    const [feedback, setFeedback] = useState<'copied' | 'error' | null>(null)

    useEffect(() => {
        if (!feedback) return
        const timeout = window.setTimeout(() => setFeedback(null), 2000)
        return () => window.clearTimeout(timeout)
    }, [feedback])

    async function copyCode() {
        try {
            await navigator.clipboard.writeText(readCode())
            setFeedback('copied')
        } catch {
            setFeedback('error')
        }
    }

    const message = feedback === 'copied' ? '已复制' : feedback === 'error' ? '复制失败' : ''
    const Icon = feedback === 'copied' ? LuCheck : feedback === 'error' ? LuCircleAlert : LuCopy

    return (
        <>
            <button
                type="button"
                className="md-editor-code-copy"
                aria-label={label}
                title={message || label}
                onMouseDown={(event) => event.preventDefault()}
                onClick={copyCode}
            >
                <Icon aria-hidden="true" />
            </button>
            <span className="md-editor-code-copy-feedback" role="status">{message}</span>
        </>
    )
}
