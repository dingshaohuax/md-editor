import { createContext, type RefObject } from 'react'

export const EditorControlsContext = createContext<{
    editable: boolean
    portalContainer: RefObject<HTMLDivElement | null>
} | null>(null)
