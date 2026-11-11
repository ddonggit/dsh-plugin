import assert from 'node:assert/strict'
import test from 'node:test'
import { guard } from '../lib/routes.js'

function response() {
  const res = {
    code: 0,
    ended: false,
    writeHead(code) {
      res.code = code
    },
    end() {
      res.ended = true
    },
  }
  return res
}

function request(headers = {}) {
  return { headers, url: '/plugins/dsh-remote-ssh/api/state', method: 'GET' }
}

test('uses the connection trust gate when it exists', () => {
  const passing = { get: () => ({ requestRejection: () => undefined }) }
  const res = response()
  assert.equal(guard(passing, request(), res), true)

  const unauthorized = { get: () => ({ requestRejection: () => 401 }) }
  const denied = response()
  assert.equal(guard(unauthorized, request(), denied), false)
  assert.equal(denied.code, 401)

  const broken = { get: () => ({ requestRejection: () => { throw new Error('boom') } }) }
  const rejected = response()
  assert.equal(guard(broken, request(), rejected), false)
  assert.equal(rejected.code, 403)
})

test('fallback blocks cross-site, foreign origins and non-loopback hosts', () => {
  const ctx = { get: () => undefined }

  const ok = response()
  assert.equal(guard(ctx, request({ host: '127.0.0.1:3001', origin: 'http://127.0.0.1:3001' }), ok), true)

  const crossSite = response()
  assert.equal(guard(ctx, request({ host: '127.0.0.1:3001', 'sec-fetch-site': 'cross-site' }), crossSite), false)
  assert.equal(crossSite.code, 403)

  const foreignOrigin = response()
  assert.equal(guard(ctx, request({ host: '127.0.0.1:3001', origin: 'https://evil.example' }), foreignOrigin), false)

  const publicHost = response()
  assert.equal(guard(ctx, request({ host: 'api.comptar.cn:3000' }), publicHost), false)
  assert.equal(publicHost.code, 403)
})
