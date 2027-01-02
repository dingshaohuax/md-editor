import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { isProjectDevCommand } from './stop-dev.mjs'

test('restart targets only the dev commands in this workspace', () => {
  const root = resolve(import.meta.dirname, '..')
  const worker = root + '/apps/worker/node_modules/.bin/../wrangler/bin/wrangler.js'
  const tsdown = root + '/packages/core/node_modules/tsdown/dist/run.mjs'

  assert.ok(isProjectDevCommand(`node   "${worker}" dev`))
  assert.ok(isProjectDevCommand(`node ${worker} dev --port 8787`))
  assert.ok(isProjectDevCommand(`node "${tsdown}" --watch --no-clean`))
  assert.ok(!isProjectDevCommand(`node "${worker}" deploy`))
  assert.ok(!isProjectDevCommand(`node "${worker}" dev --config ../other/wrangler.jsonc`))
  assert.ok(!isProjectDevCommand(`node "${worker}" dev --port 9000`))
  assert.ok(!isProjectDevCommand(`node "${tsdown}"`))
  assert.ok(!isProjectDevCommand(`node "${tsdown}" --watch --config other.ts`))
  assert.ok(!isProjectDevCommand(`node "${worker.replace(root, root + '-other')}" dev`))
  assert.ok(!isProjectDevCommand(`node -e "console.log('${worker} dev')"`))
})
