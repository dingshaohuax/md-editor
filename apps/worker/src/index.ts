import { Hono } from 'hono'
import { playgroundArticle } from './playground-article'
import { documentCors, documentsPath, router, type WorkerEnvironment } from './router'

const app = new Hono<WorkerEnvironment>({ strict: false })

app.get('/playground/:document', playgroundArticle)

// The document routes validate preflight paths before applying CORS.
app.use('*', (c, next) => c.req.method === 'OPTIONS' ? next() : documentCors(c, next))
app.route(documentsPath, router)

app.notFound((c) => c.json({ error: 'Route not found' }, 404))
app.onError((error, c) => {
  console.error('Documents request failed', error)
  return c.json({ error: 'Database request failed' }, 500)
})

export default app
