import { createContext, type ReactNode, type RefObject } from 'react'
import type { EditorAsset } from '../extensions/editor-asset'
import type { EditorTheme } from './editor'

export const EditorControlsContext = createContext<{
    editable: boolean
    theme: EditorTheme
    portalContainer: RefObject<HTMLDivElement | null>
} | null>(null)

export const AssetActionsContext = createContext<((asset: EditorAsset) => ReactNode) | undefined>(undefined)
