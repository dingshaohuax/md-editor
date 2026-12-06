import { createContext, type RefObject } from 'react'
import type { EditorTheme } from './editor'

export const EditorControlsContext = createContext<{
    editable: boolean
    theme: EditorTheme
    portalContainer: RefObject<HTMLDivElement | null>
} | null>(null)
