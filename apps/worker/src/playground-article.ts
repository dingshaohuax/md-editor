import type { Context } from 'hono'
import { parsePlaygroundDocumentKey } from '../../../shared/playground-path'
import { renderPlaygroundArticle } from './playground-render'
import type { WorkerEnvironment } from './router'
import { readPlaygroundArticle } from './store'

export async function playgroundArticle(c: Context<WorkerEnvironment>) {
  c.header('Cache-Control', 'no-store')
  const key = parsePlaygroundDocumentKey(c.req.param('document') ?? '')
  const document = key === null ? null : await readPlaygroundArticle(c.env.DB, key)
  return document ? renderPlaygroundArticle(c, document) : c.text('文档不存在。', 404)
}
