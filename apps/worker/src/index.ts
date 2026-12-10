import { Hono } from 'hono'
import { playgroundArticle } from './playground-article'
import { documentCors, documentsPath, router, type WorkerEnvironment } from './router'

const app = new Hono<WorkerEnvironment>({ strict: false })

// The production route also covers the static Playground entry and its legacy query links.
app.on('GET', ['/playground', '/playground/index.html'], (c) => {
  // A standalone development Worker has no Pages origin to serve the file.
  if (c.req.header('X-Md-Editor-Static-Fetch') === '1') return c.notFound()
  return fetch(new URL('/playground/index.html', c.req.url), {
    method: c.req.method,
    headers: { 'X-Md-Editor-Static-Fetch': '1' },
    redirect: 'manual',
  })
})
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
