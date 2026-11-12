import assert from 'node:assert/strict'
import test from 'node:test'
import { createTrustStore } from '../lib/trust.js'

test('a machine window covers later commands until it expires', () => {
  const trust = createTrustStore({ minutes: 30 })
  const now = 1_000_000
  assert.equal(trust.covers('m1', undefined, now), false)
  trust.trustMachine('m1', now)
  assert.equal(trust.covers('m1', undefined, now + 60_000), true)
  assert.equal(trust.covers('m1', undefined, now + 30 * 60_000), false)
  assert.equal(trust.covers('m2', undefined, now + 60_000), false)
})

test('a session window covers one agent only', () => {
  const trust = createTrustStore()
  const agent = {}
  trust.trustSession(agent)
  assert.equal(trust.covers('m1', agent), true)
  assert.equal(trust.covers('m1', {}), false)
})
