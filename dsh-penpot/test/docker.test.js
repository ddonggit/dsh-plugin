import test from 'node:test'
import assert from 'node:assert/strict'

import { run } from '../lib/docker.js'

test('a missing Docker binary produces an actionable message', async () => {
  await assert.rejects(
    () => run('dsh-penpot-binary-that-does-not-exist', ['info']),
    /没有找到 Docker/,
  )
})
