import type { EditorTheme } from '@dingshaohuax/md-editor'

export const playgroundColorThemes = [
  { id: 'blue', label: '经典蓝' },
  { id: 'orange', label: '活力橙' },
  { id: 'pink', label: '可爱粉' },
  { id: 'green', label: '微信绿' },
] as const

export type PlaygroundThemePreference = {
  color: typeof playgroundColorThemes[number]['id']
  appearance: EditorTheme
}

export const defaultPlaygroundTheme: PlaygroundThemePreference = { color: 'blue', appearance: 'light' }
export const playgroundThemeStorageKey = 'md-editor:playground-theme'
