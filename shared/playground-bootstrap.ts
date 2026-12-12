// Astro provides the slot, the Worker fills it, and React reads it on startup.
export const initialArticleId = 'playground-initial-article'
export const initialDataId = 'playground-initial-data'
export type InitialArticleData = { id: number; title: string; markdown: string; version: number }
